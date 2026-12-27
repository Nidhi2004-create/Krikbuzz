import { describe, it, expect } from 'vitest';
import {
  bucketForRuns,
  pointsForPrediction,
  resolvePredictionTarget,
} from './predictions.js';

describe('predictions scoring', () => {
  it('maps over runs (including extras) to the right bucket', () => {
    expect(bucketForRuns(0)).toBe('0-5');
    expect(bucketForRuns(5)).toBe('0-5');
    expect(bucketForRuns(6)).toBe('6-10');
    expect(bucketForRuns(10)).toBe('6-10');
    expect(bucketForRuns(11)).toBe('11+');
    expect(bucketForRuns(24)).toBe('11+');
  });

  it('awards 10 for exact bucket, 3 for adjacent, 0 otherwise', () => {
    expect(pointsForPrediction('0-5', 3)).toBe(10);
    expect(pointsForPrediction('6-10', 5)).toBe(3);
    expect(pointsForPrediction('0-5', 8)).toBe(3);
    expect(pointsForPrediction('6-10', 14)).toBe(3);
    expect(pointsForPrediction('11+', 7)).toBe(3);
    expect(pointsForPrediction('0-5', 12)).toBe(0);
    expect(pointsForPrediction('11+', 2)).toBe(0);
  });
});

describe('resolvePredictionTarget boundaries', () => {
  it('opens over 1 before the first ball of an innings is bowled', () => {
    expect(
      resolvePredictionTarget({ cycle: 1, currentInnings: 1, currentOver: 0 }, { innings: 1, over: 1 })
    ).toEqual({ ok: true, cycle: 1, innings: 1, over: 1 });

    expect(
      resolvePredictionTarget({ cycle: 1, currentInnings: 1, currentOver: 0 }, { innings: 1, over: 2 })
    ).toMatchObject({ ok: false, status: 400 });
  });

  it('allows predicting O+1 while O is in play and locks O once started', () => {
    const state = { cycle: 1, currentInnings: 1 as const, currentOver: 7 };
    expect(resolvePredictionTarget(state, { innings: 1, over: 8 })).toEqual({
      ok: true,
      cycle: 1,
      innings: 1,
      over: 8,
    });
    expect(resolvePredictionTarget(state, { innings: 1, over: 7 })).toMatchObject({
      ok: false,
      status: 409,
    });
    expect(resolvePredictionTarget(state, { innings: 1, over: 6 })).toMatchObject({
      ok: false,
      status: 409,
    });
    expect(resolvePredictionTarget(state, { innings: 1, over: 9 })).toMatchObject({
      ok: false,
      status: 400,
    });
  });

  it('opens innings 2 over 1 (same cycle) during the last over of innings 1', () => {
    const state = { cycle: 2, currentInnings: 1 as const, currentOver: 20 };
    expect(resolvePredictionTarget(state, { innings: 2, over: 1 })).toEqual({
      ok: true,
      cycle: 2,
      innings: 2,
      over: 1,
    });
    expect(resolvePredictionTarget(state, { innings: 1, over: 20 })).toMatchObject({
      ok: false,
      status: 409,
    });
  });

  it('opens next cycle innings 1 over 1 during the last over of innings 2', () => {
    const state = { cycle: 3, currentInnings: 2 as const, currentOver: 20 };
    expect(resolvePredictionTarget(state, { innings: 1, over: 1 })).toEqual({
      ok: true,
      cycle: 4,
      innings: 1,
      over: 1,
    });
  });
});
