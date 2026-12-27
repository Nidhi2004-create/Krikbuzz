import { Router, Response } from 'express';
import { z } from 'zod';
import { ObjectId } from 'mongodb';
import { FIRST_OVER, MAX_OVERS, type BallEvent, type PredictionBucket } from '@krikbuzz/shared';
import { requireAuth, type AuthRequest } from './auth.js';
import { col, logger } from './db.js';

export const BUCKETS: PredictionBucket[] = ['0-5', '6-10', '11+'];

const predictionSchema = z.object({
  innings: z.union([z.literal(1), z.literal(2)]),
  over: z.number().int().min(FIRST_OVER).max(MAX_OVERS),
  bucket: z.enum(['0-5', '6-10', '11+']),
});

export function bucketForRuns(runs: number): PredictionBucket {
  if (runs <= 5) return '0-5';
  if (runs <= 10) return '6-10';
  return '11+';
}

export function pointsForPrediction(predicted: PredictionBucket, actualRuns: number): number {
  const actual = bucketForRuns(actualRuns);
  const diff = Math.abs(BUCKETS.indexOf(predicted) - BUCKETS.indexOf(actual));
  if (diff === 0) return 10;
  if (diff === 1) return 3;
  return 0;
}

export interface MatchPredictionState {
  cycle: number;
  currentInnings: 1 | 2;
  /** Highest over number that already has at least 1 delivery in (cycle, currentInnings), or 0 if none yet */
  currentOver: number;
}

export type PredictionResolution =
  | { ok: true; cycle: number; innings: 1 | 2; over: number }
  | { ok: false; status: 400 | 409; error: string };

/**
 * Pure boundary resolver for which (cycle, innings, over) is open for prediction.
 * - While over O is in play, over O+1 of the same innings is open.
 * - Before ball 1 of an innings is bowled (currentOver === 0), over 1 is open.
 * - During the last over (MAX_OVERS) of innings 1, over 1 of innings 2 (same cycle) opens.
 * - During the last over (MAX_OVERS) of innings 2, over 1 of innings 1 (next cycle) opens.
 */
export function resolvePredictionTarget(
  state: MatchPredictionState,
  req: { innings: 1 | 2; over: number }
): PredictionResolution {
  const { cycle, currentInnings, currentOver } = state;

  // Opening over before first ball of the innings is bowled
  if (currentOver === 0) {
    if (req.innings === currentInnings && req.over === FIRST_OVER) {
      return { ok: true, cycle, innings: req.innings, over: req.over };
    }
    return {
      ok: false,
      status: 400,
      error: `Only over ${FIRST_OVER} of innings ${currentInnings} is open right now.`,
    };
  }

  // Last over transition window
  if (currentOver === MAX_OVERS) {
    if (currentInnings === 1 && req.innings === 2 && req.over === FIRST_OVER) {
      return { ok: true, cycle, innings: 2, over: FIRST_OVER };
    }
    if (currentInnings === 2 && req.innings === 1 && req.over === FIRST_OVER) {
      return { ok: true, cycle: cycle + 1, innings: 1, over: FIRST_OVER };
    }
  }

  // Same innings check
  if (req.innings === currentInnings) {
    if (req.over <= currentOver) {
      return {
        ok: false,
        status: 409,
        error: `Predictions closed for over ${req.over}.`,
      };
    }
    if (req.over === currentOver + 1 && req.over <= MAX_OVERS) {
      return { ok: true, cycle, innings: currentInnings, over: req.over };
    }
    return {
      ok: false,
      status: 400,
      error: `You can only predict over ${currentOver + 1} right now.`,
    };
  }

  return {
    ok: false,
    status: 400,
    error: `Predictions for innings ${req.innings} over ${req.over} are not open yet.`,
  };
}

/**
 * Idempotently scores all unscored predictions for a completed over.
 * Safe to run multiple times because it only updates docs where scoredAt does not exist.
 */
export async function scoreOverPredictions(
  matchId: string,
  cycle: number,
  innings: 1 | 2,
  over: number
): Promise<{ scoredCount: number; actualRuns: number }> {
  const overBalls = await col('balls')
    .find<BallEvent>({ matchId, cycle, innings, over })
    .toArray();

  const actualRuns = overBalls.reduce(
    (sum, b) => sum + b.runs + (b.extras?.runs ?? 0),
    0
  );

  const predictionsCol = col('predictions');
  const pending = await predictionsCol
    .find<{ _id: ObjectId; bucket: PredictionBucket }>({
      matchId,
      cycle,
      innings,
      over,
      scoredAt: { $exists: false },
    })
    .toArray();

  let scoredCount = 0;
  const now = new Date();
  for (const pred of pending) {
    const points = pointsForPrediction(pred.bucket, actualRuns);
    const result = await predictionsCol.updateOne(
      { _id: pred._id, scoredAt: { $exists: false } },
      { $set: { points, actualRuns, scoredAt: now } }
    );
    if (result.modifiedCount === 1) {
      scoredCount += 1;
    }
  }

  if (scoredCount > 0) {
    logger.info({ matchId, cycle, innings, over, actualRuns, scoredCount }, 'Scored over predictions');
  }
  return { scoredCount, actualRuns };
}

export const predictionsRouter = Router({ mergeParams: true });

predictionsRouter.post(
  '/matches/:id/predictions',
  requireAuth,
  async (req: AuthRequest, res: Response) => {
    const matchId = req.params.id as string;
    const parsed = predictionSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid prediction payload', details: parsed.error.flatten() });
      return;
    }

    const match = await col('matches').findOne<{
      _id: string;
      cycle: number;
      currentInnings: 1 | 2;
    }>({ _id: matchId as unknown as any });

    if (!match) {
      res.status(404).json({ error: 'Match not found' });
      return;
    }

    const latestBall = await col('balls')
      .find<BallEvent>({ matchId, cycle: match.cycle, innings: match.currentInnings })
      .sort({ seq: -1 })
      .limit(1)
      .next();

    const state: MatchPredictionState = {
      cycle: match.cycle,
      currentInnings: match.currentInnings,
      currentOver: latestBall?.over ?? 0,
    };

    const resolution = resolvePredictionTarget(state, {
      innings: parsed.data.innings,
      over: parsed.data.over,
    });

    if (!resolution.ok) {
      res.status(resolution.status).json({ error: resolution.error });
      return;
    }

    // Re-check lock at the moment of writing: no delivery may exist yet for target (cycle, innings, over)
    const alreadyStarted = await col('balls').findOne({
      matchId,
      cycle: resolution.cycle,
      innings: resolution.innings,
      over: resolution.over,
    });
    if (alreadyStarted) {
      res.status(409).json({ error: `Predictions closed for over ${resolution.over}.` });
      return;
    }

    try {
      const doc = {
        userId: req.user!.id,
        userName: req.user!.name,
        matchId,
        cycle: resolution.cycle,
        innings: resolution.innings,
        over: resolution.over,
        bucket: parsed.data.bucket,
        createdAt: new Date(),
      };
      await col('predictions').insertOne(doc);
      res.status(201).json({
        prediction: {
          matchId,
          cycle: resolution.cycle,
          innings: resolution.innings,
          over: resolution.over,
          bucket: parsed.data.bucket,
        },
      });
    } catch (err: any) {
      if (err?.code === 11000) {
        res.status(409).json({ error: `Already predicted over ${resolution.over}.` });
        return;
      }
      throw err;
    }
  }
);

/**
 * Leaderboard aggregates total points per match ACROSS ALL CYCLES (not just current cycle).
 */
predictionsRouter.get('/matches/:id/leaderboard', async (req, res: Response) => {
  const matchId = req.params.id as string;

  const rows = await col('predictions')
    .aggregate<{
      _id: string;
      name: string;
      points: number;
      predictionsCount: number;
      firstCreatedAt: Date;
    }>([
      { $match: { matchId } },
      {
        $group: {
          _id: '$userId',
          name: { $first: '$userName' },
          points: { $sum: { $ifNull: ['$points', 0] } },
          predictionsCount: { $sum: 1 },
          firstCreatedAt: { $min: '$createdAt' },
        },
      },
      { $sort: { points: -1, firstCreatedAt: 1 } },
      { $limit: 50 },
    ])
    .toArray();

  const leaderboard = rows.map((row, idx) => ({
    rank: idx + 1,
    userId: row._id,
    name: row.name ?? 'Fan',
    points: row.points,
    predictionsCount: row.predictionsCount,
  }));

  res.json({ leaderboard });
});
