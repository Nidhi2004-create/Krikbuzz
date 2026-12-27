import { Router, Response } from 'express';
import type { BallEvent } from '@krikbuzz/shared';
import { col } from './db.js';
import { deriveScorecard } from './scorecard.js';

export interface InningsSummary {
  innings: 1 | 2;
  battingTeam: string;
  bowlingTeam: string;
  runs: number;
  wickets: number;
  overs: string;
  runRate: number;
  highlights: [string, string, string];
}

export function buildInningsSummary(
  balls: BallEvent[],
  meta: { innings: 1 | 2; battingTeam: string; bowlingTeam: string; target?: number }
): InningsSummary {
  const sc = deriveScorecard(balls, meta);
  const inningsBalls = balls.filter((b) => b.innings === meta.innings);

  // 1. Top batting knock
  const topBatter = Object.values(sc.batters).sort((a, b) => b.runs - a.runs)[0];
  const h1 = topBatter
    ? `Top knock: ${topBatter.name} scored ${topBatter.runs} (${topBatter.balls}) with ${topBatter.fours}x4 and ${topBatter.sixes}x6.`
    : 'Top knock: No batting score recorded yet.';

  // 2. Best bowling spell
  const bestBowler = Object.values(sc.bowlers).sort(
    (a, b) => b.wickets - a.wickets || a.economy - b.economy
  )[0];
  const h2 = bestBowler
    ? `Best spell: ${bestBowler.name} took ${bestBowler.wickets}/${bestBowler.runsConceded} in ${bestBowler.overs} overs.`
    : 'Best spell: No overs bowled yet.';

  // 3. Highest-scoring over
  const overRuns = new Map<number, number>();
  for (const b of inningsBalls) {
    overRuns.set(b.over, (overRuns.get(b.over) ?? 0) + b.runs + (b.extras?.runs ?? 0));
  }
  let peakOver = 0;
  let peakRuns = -1;
  for (const [over, runs] of overRuns.entries()) {
    if (runs > peakRuns) {
      peakOver = over;
      peakRuns = runs;
    }
  }
  const h3 =
    peakOver > 0
      ? `Biggest over: Over ${peakOver} went for ${peakRuns} runs.`
      : 'Biggest over: Waiting for the first over.';

  return {
    innings: meta.innings,
    battingTeam: meta.battingTeam,
    bowlingTeam: meta.bowlingTeam,
    runs: sc.runs,
    wickets: sc.wickets,
    overs: sc.overs,
    runRate: sc.runRate,
    highlights: [h1, h2, h3],
  };
}

export const summaryRouter = Router({ mergeParams: true });

summaryRouter.get('/matches/:id/summary', async (req, res: Response) => {
  const matchId = req.params.id as string;
  const match = await col('matches').findOne<{
    _id: string;
    teams: [string, string];
    cycle: number;
    currentInnings: 1 | 2;
    target?: number;
  }>({ _id: matchId as unknown as any });

  if (!match) {
    res.status(404).json({ error: 'Match not found' });
    return;
  }

  const balls = await col('balls')
    .find<BallEvent>({ matchId, cycle: match.cycle })
    .sort({ seq: 1 })
    .toArray();

  const battingTeam = match.currentInnings === 1 ? match.teams[0] : match.teams[1];
  const bowlingTeam = match.currentInnings === 1 ? match.teams[1] : match.teams[0];

  const summary = buildInningsSummary(balls, {
    innings: match.currentInnings,
    battingTeam,
    bowlingTeam,
    target: match.currentInnings === 2 ? match.target : undefined,
  });

  res.json({ summary });
});
