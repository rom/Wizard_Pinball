import { describe, expect, it } from 'vitest';
import { lengthFractions, rampHeight } from '../renderer3d';

describe('3D helpers', () => {
  it('ramps start and end at playfield level and rise in between', () => {
    expect(rampHeight(0)).toBeCloseTo(0, 6);
    expect(rampHeight(1)).toBeCloseTo(0, 6);
    expect(rampHeight(0.5)).toBeGreaterThan(2);
    // monotonic up to the top, then down
    expect(rampHeight(0.25)).toBeLessThan(rampHeight(0.5));
    expect(rampHeight(0.75)).toBeLessThan(rampHeight(0.5));
    // clamped outside the ramp
    expect(rampHeight(-1)).toBe(0);
    expect(rampHeight(2)).toBeCloseTo(0, 6);
  });

  it('length fractions run from 0 to 1 along a polyline', () => {
    const f = lengthFractions([
      { x: 0, y: 0 },
      { x: 3, y: 0 },
      { x: 3, y: 1 },
    ]);
    expect(f).toEqual([0, 0.75, 1]);
  });
});
