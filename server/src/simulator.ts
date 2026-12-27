import {
  BALLS_PER_OVER,
  DEMO_MATCH_ID,
  FIRST_OVER,
  MAX_OVERS,
  MAX_WICKETS,
  type BallEvent,
  type TeamInfo,
} from '@krikbuzz/shared';
import { col, logger } from './db.js';

function getSquadLists(team?: TeamInfo): { batters: string[]; bowlers: string[] } {
  if (!team || team.players.length === 0) {
    return {
      batters: Array.from({ length: 11 }, (_, i) => `Player ${i + 1}`),
      bowlers: Array.from({ length: 5 }, (_, i) => `Bowler ${i + 1}`),
    };
  }
  const batters = team.players.map((p) => p.name);
  const specialistBowlers = team.players
    .filter((p) => p.role === 'bowler' || p.role === 'all-rounder')
    .map((p) => p.name);
  const bowlers = specialistBowlers.length >= 5 ? specialistBowlers.slice(-5) : batters.slice(-5);
  return { batters, bowlers };
}

export function createRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s += 0x6d2b79f5;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Outcome {
  runs: number;
  extras: { type?: 'wd' | 'nb'; runs: number };
  isLegal: boolean;
  isWicket: boolean;
  wicketKind?: string;
}

export function pickOutcome(rand: () => number): Outcome {
  const r = rand();
  if (r < 0.34) return { runs: 0, extras: { runs: 0 }, isLegal: true, isWicket: false };
  if (r < 0.64) return { runs: 1, extras: { runs: 0 }, isLegal: true, isWicket: false };
  if (r < 0.76) return { runs: 2, extras: { runs: 0 }, isLegal: true, isWicket: false };
  if (r < 0.79) return { runs: 3, extras: { runs: 0 }, isLegal: true, isWicket: false };
  if (r < 0.89) return { runs: 4, extras: { runs: 0 }, isLegal: true, isWicket: false };
  if (r < 0.94) return { runs: 6, extras: { runs: 0 }, isLegal: true, isWicket: false };
  if (r < 0.965) return { runs: 0, extras: { type: 'wd', runs: 1 }, isLegal: false, isWicket: false };
  if (r < 0.98) return { runs: 1, extras: { type: 'nb', runs: 1 }, isLegal: false, isWicket: false };
  const kinds = ['caught', 'bowled', 'lbw', 'run out'];
  const wicketKind = kinds[Math.floor(rand() * kinds.length)];
  return { runs: 0, extras: { runs: 0 }, isLegal: true, isWicket: true, wicketKind };
}

export class MatchSimulator {
  private timers = new Map<string, NodeJS.Timeout>();
  private rngs = new Map<string, () => number>();
  private onBall?: (ball: BallEvent) => void;
  private onOverComplete?: (info: {
    matchId: string;
    cycle: number;
    innings: 1 | 2;
    over: number;
  }) => void;

  constructor(onBall?: (ball: BallEvent) => void) {
    this.onBall = onBall;
  }

  setOnBall(cb: (ball: BallEvent) => void): void {
    this.onBall = cb;
  }

  setOnOverComplete(
    cb: (info: { matchId: string; cycle: number; innings: 1 | 2; over: number }) => void
  ): void {
    this.onOverComplete = cb;
  }

  isRunning(matchId: string): boolean {
    return this.timers.has(matchId);
  }

  start(matchId: string, intervalMs = 2500, seed?: number): void {
    if (seed !== undefined) {
      this.rngs.set(matchId, createRng(seed));
    } else if (!this.rngs.has(matchId)) {
      this.rngs.set(matchId, createRng(Date.now()));
    }
    if (this.timers.has(matchId)) return;

    const timer = setInterval(() => {
      this.step(matchId).catch((err) => {
        logger.error({ err, matchId }, 'Simulator step failed');
      });
    }, intervalMs);
    this.timers.set(matchId, timer);
    logger.info({ matchId, intervalMs }, 'Simulator started');
  }

  stop(matchId: string): boolean {
    if (matchId === DEMO_MATCH_ID) {
      // Demo match must always stay live
      return false;
    }
    const timer = this.timers.get(matchId);
    if (timer) {
      clearInterval(timer);
      this.timers.delete(matchId);
      logger.info({ matchId }, 'Simulator stopped');
    }
    return true;
  }

  stopAll(): void {
    for (const timer of this.timers.values()) {
      clearInterval(timer);
    }
    this.timers.clear();
  }

  async step(matchId: string, seed?: number): Promise<BallEvent> {
    if (seed !== undefined) {
      this.rngs.set(matchId, createRng(seed));
    }
    const rand = this.rngs.get(matchId) ?? createRng(Date.now());
    this.rngs.set(matchId, rand);

    const matches = col('matches');
    const match = await matches.findOne<{
      _id: string;
      teams: [string, string];
      teamDetails?: [TeamInfo, TeamInfo];
      cycle: number;
      currentInnings: 1 | 2;
      lastSeq: number;
      target?: number;
    }>({ _id: matchId as unknown as any });

    if (!match) {
      throw new Error(`Match ${matchId} not found`);
    }

    const ballsCol = col('balls');
    const inningsBalls = await ballsCol
      .find<BallEvent>({ matchId, cycle: match.cycle, innings: match.currentInnings })
      .sort({ seq: 1 })
      .toArray();

    const batTeamInfo =
      match.currentInnings === 1 ? match.teamDetails?.[0] : match.teamDetails?.[1];
    const bowlTeamInfo =
      match.currentInnings === 1 ? match.teamDetails?.[1] : match.teamDetails?.[0];
    const batRoster = getSquadLists(batTeamInfo).batters;
    const bowlRoster = getSquadLists(bowlTeamInfo).bowlers;

    let legalBalls = 0;
    let wickets = 0;
    let totalRuns = 0;
    let strikerIdx = 0;
    let nonStrikerIdx = 1;
    let nextBatterIdx = 2;

    for (const b of inningsBalls) {
      totalRuns += b.runs + (b.extras?.runs ?? 0);
      if (b.isLegal) legalBalls += 1;
      if (b.isWicket) {
        wickets += 1;
        strikerIdx = nextBatterIdx;
        nextBatterIdx += 1;
      } else if (b.runs % 2 === 1) {
        [strikerIdx, nonStrikerIdx] = [nonStrikerIdx, strikerIdx];
      }
      if (b.isLegal && legalBalls % BALLS_PER_OVER === 0) {
        [strikerIdx, nonStrikerIdx] = [nonStrikerIdx, strikerIdx];
      }
    }

    const over = Math.floor(legalBalls / BALLS_PER_OVER) + FIRST_OVER;
    const ballInOver = (legalBalls % BALLS_PER_OVER) + 1;
    const bowler = bowlRoster[(over - FIRST_OVER) % bowlRoster.length];
    const batter = batRoster[strikerIdx % batRoster.length];
    const nonStriker = batRoster[nonStrikerIdx % batRoster.length];

    const outcome = pickOutcome(rand);
    // Deterministic shot direction (0..359 deg) stored with the ball so every fan sees the same shot
    const shotAngleDeg = Math.floor(rand() * 360);
    const nextSeq = match.lastSeq + 1;
    const now = new Date();

    const ball: BallEvent = {
      matchId,
      seq: nextSeq,
      cycle: match.cycle,
      innings: match.currentInnings,
      over,
      ballInOver,
      batter,
      nonStriker,
      bowler,
      runs: outcome.runs,
      extras: outcome.extras,
      isLegal: outcome.isLegal,
      isWicket: outcome.isWicket,
      ...(outcome.wicketKind ? { wicketKind: outcome.wicketKind } : {}),
      shotAngleDeg,
      createdAt: now.toISOString(),
    };

    // Persist first
    await ballsCol.insertOne({ ...ball, createdAtDate: now });

    // Check innings / match transitions
    const newLegalBalls = legalBalls + (ball.isLegal ? 1 : 0);
    const newWickets = wickets + (ball.isWicket ? 1 : 0);
    const newTotalRuns = totalRuns + ball.runs + ball.extras.runs;

    const inningsEnded =
      newWickets >= MAX_WICKETS ||
      newLegalBalls >= MAX_OVERS * BALLS_PER_OVER ||
      (match.currentInnings === 2 && match.target !== undefined && newTotalRuns >= match.target);

    const updateFields: Record<string, unknown> = {
      lastSeq: nextSeq,
      updatedAt: now,
    };

    if (inningsEnded) {
      if (match.currentInnings === 1) {
        updateFields.currentInnings = 2;
        updateFields.target = newTotalRuns + 1;
      } else {
        // Loop demo match (or any simulated match) into next cycle
        updateFields.cycle = match.cycle + 1;
        updateFields.currentInnings = 1;
        updateFields.target = undefined;
      }
    }

    await matches.updateOne(
      { _id: matchId as unknown as any },
      { $set: updateFields }
    );

    if (this.onBall) {
      this.onBall(ball);
    }

    const overEnded = (ball.isLegal && newLegalBalls % BALLS_PER_OVER === 0) || inningsEnded;
    if (overEnded && this.onOverComplete) {
      this.onOverComplete({
        matchId,
        cycle: match.cycle,
        innings: match.currentInnings,
        over,
      });
    }
    return ball;
  }
}
