import { describe, it, expect } from 'vitest';
import { createRng, pickOutcome } from './simulator.js';

describe('simulator', () => {
  it('produces deterministic outcomes for a given seed', () => {
    const rng1 = createRng(42);
    const rng2 = createRng(42);
    const seq1 = Array.from({ length: 20 }, () => pickOutcome(rng1));
    const seq2 = Array.from({ length: 20 }, () => pickOutcome(rng2));
    expect(seq1).toEqual(seq2);
  });

  it('produces valid cricket outcomes', () => {
    const rng = createRng(12345);
    for (let i = 0; i < 200; i++) {
      const o = pickOutcome(rng);
      expect(o.runs).toBeGreaterThanOrEqual(0);
      expect(o.runs).toBeLessThanOrEqual(6);
      if (o.extras.type === 'wd') expect(o.isLegal).toBe(false);
      if (o.extras.type === 'nb') expect(o.isLegal).toBe(false);
      if (o.isWicket) expect(o.wicketKind).toBeTruthy();
    }
  });
});
