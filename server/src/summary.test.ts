import { describe, it, expect } from 'vitest';
import type { BallEvent } from '@krikbuzz/shared';
import { buildInningsSummary } from './summary.js';

function makeBall(overrides: Partial<BallEvent> = {}): BallEvent {
  return {
    matchId: 'demo',
    seq: 1,
    cycle: 1,
    innings: 1,
    over: 1,
    ballInOver: 1,
    batter: 'Arjun Kulkarni',
    nonStriker: 'Rohan Deshmukh',
    bowler: 'Ishaan Sen',
    runs: 0,
    extras: { runs: 0 },
    isLegal: true,
    isWicket: false,
    createdAt: new Date().toISOString(),
    ...overrides,
  };
}

describe('buildInningsSummary', () => {
  it('returns exactly 3 highlights from the innings balls', () => {
    const balls: BallEvent[] = [
      makeBall({ seq: 1, over: 1, ballInOver: 1, batter: 'Arjun Kulkarni', runs: 4 }),
      makeBall({ seq: 2, over: 1, ballInOver: 2, batter: 'Arjun Kulkarni', runs: 6 }),
      makeBall({ seq: 3, over: 2, ballInOver: 1, batter: 'Rohan Deshmukh', bowler: 'Kunal Ghosh', isWicket: true, wicketKind: 'bowled' }),
    ];

    const summary = buildInningsSummary(balls, {
      innings: 1,
      battingTeam: 'DEC',
      bowlingTeam: 'MAL',
    });

    expect(summary.runs).toBe(10);
    expect(summary.wickets).toBe(1);
    expect(summary.highlights).toHaveLength(3);
    expect(summary.highlights[0]).toContain('Arjun Kulkarni');
    expect(summary.highlights[1]).toContain('Kunal Ghosh');
    expect(summary.highlights[2]).toContain('Over 1 went for 10 runs');
  });
});
