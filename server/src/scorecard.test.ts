import { describe, it, expect } from 'vitest';
import type { BallEvent } from '@krikbuzz/shared';
import { deriveScorecard, formatOvers } from './scorecard.js';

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

describe('scorecard', () => {
  it('formats overs as 12.3', () => {
    expect(formatOvers(0)).toBe('0.0');
    expect(formatOvers(6)).toBe('1.0');
    expect(formatOvers(75)).toBe('12.3');
  });

  it('adds runs for wides and no-balls without counting legal balls', () => {
    const balls: BallEvent[] = [
      makeBall({ seq: 1, runs: 4, ballInOver: 1 }),
      makeBall({ seq: 2, runs: 0, extras: { type: 'wd', runs: 1 }, isLegal: false, ballInOver: 1 }),
      makeBall({ seq: 3, runs: 2, extras: { type: 'nb', runs: 1 }, isLegal: false, ballInOver: 1 }),
      makeBall({ seq: 4, runs: 1, ballInOver: 2 }),
    ];

    const sc = deriveScorecard(balls, {
      innings: 1,
      battingTeam: 'DEC',
      bowlingTeam: 'MAL',
    });

    expect(sc.runs).toBe(9); // 4 + 1(wd) + 2+1(nb) + 1
    expect(sc.legalBalls).toBe(2);
    expect(sc.overs).toBe('0.2');
    expect(sc.runRate).toBe(27); // 9 / (2/6) = 27
    expect(sc.batters['Arjun Kulkarni'].balls).toBe(3); // 2 legal + 1 nb (wd not counted)
  });

  it('marks innings over on 10 wickets or chased target', () => {
    const wickets = Array.from({ length: 10 }, (_, i) =>
      makeBall({ seq: i + 1, isWicket: true, ballInOver: (i % 6) + 1, over: Math.floor(i / 6) + 1 })
    );
    const sc1 = deriveScorecard(wickets, {
      innings: 1,
      battingTeam: 'DEC',
      bowlingTeam: 'MAL',
    });
    expect(sc1.isInningsOver).toBe(true);

    const chase = [makeBall({ innings: 2, runs: 6 })];
    const sc2 = deriveScorecard(chase, {
      innings: 2,
      battingTeam: 'MAL',
      bowlingTeam: 'DEC',
      target: 6,
    });
    expect(sc2.isInningsOver).toBe(true);
  });
});
