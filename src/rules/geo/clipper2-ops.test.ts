import { describe, expect, it } from 'vitest';
import { clipper2Ops as ops } from './clipper2-ops';
import type { XY } from './local-plane';
import { segmentSegmentDistance } from './kernel';

const rect = (x0: number, y0: number, x1: number, y1: number): XY[] => [
  { x: x0, y: y0 },
  { x: x1, y: y0 },
  { x: x1, y: y1 },
  { x: x0, y: y1 },
];

describe('clipper2 adapter', () => {
  it('erodes a 50 m x 40 m rectangle by 6 m to 1,064 m2 (AC-22)', () => {
    const plot = ops.fromRing(rect(-25, -20, 25, 20));
    expect(ops.area(ops.erode(plot, 6))).toBeCloseTo(1064, 6);
  });

  it('returns nothing when the erosion consumes the shape', () => {
    const plot = ops.fromRing(rect(0, 0, 10, 30));
    expect(ops.area(ops.erode(plot, 6))).toBe(0);
  });

  it('accepts a clockwise ring and normalises it', () => {
    const cw = rect(0, 0, 10, 10).reverse();
    expect(ops.area(ops.fromRing(cw))).toBeCloseTo(100, 9);
  });

  it('clips with a half-plane facing either way', () => {
    const plot = ops.fromRing(rect(0, 0, 10, 10));
    const upper = ops.intersection(plot, ops.halfPlane({ x: 0, y: 0 }, { x: 0, y: 1 }, 4));
    expect(ops.area(upper)).toBeCloseTo(60, 6);
    const left = ops.intersection(plot, ops.halfPlane({ x: 10, y: 0 }, { x: -1, y: 0 }, 3));
    expect(ops.area(left)).toBeCloseTo(70, 6);
  });

  it('builds a round-ended band from an open two-point path (EndType.Round)', () => {
    const band = ops.band({ x: 0, y: 0 }, { x: 10, y: 0 }, 2);
    // Capsule: 10 x 4 rectangle plus a full circle of radius 2.
    expect(ops.area(band)).toBeGreaterThan(10 * 4 + Math.PI * 4 - 0.2);
    expect(ops.area(band)).toBeLessThan(10 * 4 + Math.PI * 4 + 0.2);
    // Subtracting it from a plot removes exactly the strip along the edge.
    const plot = ops.fromRing(rect(0, 0, 10, 10));
    expect(ops.area(ops.difference(plot, band))).toBeCloseTo(80, 3);
  });

  it('keeps an L-shaped plot as one outer path with the reflex corner mitred', () => {
    const l: XY[] = [
      { x: 0, y: 0 },
      { x: 30, y: 0 },
      { x: 30, y: 10 },
      { x: 10, y: 10 },
      { x: 10, y: 30 },
      { x: 0, y: 30 },
    ];
    const plot = ops.fromRing(l);
    const inset = ops.erode(plot, 2);
    expect(inset).toHaveLength(1);
    // Arms 6 wide after the inset: 26 x 6 plus 6 x 20 = 276. The exact inset also has a rounded corner worth
    // 4 - pi = 0.86 m2 more; the mitre leaves it out, so the result is never larger than the true inset.
    expect(ops.area(inset)).toBeCloseTo(276, 6);
  });

  it('splits a dumbbell into two parts when eroded', () => {
    const dumbbell: XY[] = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 4 },
      { x: 20, y: 4 },
      { x: 20, y: 0 },
      { x: 30, y: 0 },
      { x: 30, y: 10 },
      { x: 20, y: 10 },
      { x: 20, y: 6 },
      { x: 10, y: 6 },
      { x: 10, y: 10 },
      { x: 0, y: 10 },
    ];
    expect(ops.erode(ops.fromRing(dumbbell), 2.5)).toHaveLength(2);
  });

  // Smallest distance between the result's outline and the original outline.
  const gap = (inner: readonly (readonly XY[])[], outer: readonly (readonly XY[])[]): number => {
    let best = Infinity;
    for (const a of inner) for (let i = 0; i < a.length; i++) for (const b of outer) for (let j = 0; j < b.length; j++) {
      best = Math.min(best, segmentSegmentDistance(a[i]!, a[(i + 1) % a.length]!, b[j]!, b[(j + 1) % b.length]!));
    }
    return best;
  };

  it('erodes very sharp corners by the full distance (a 2 degree wedge and a thin triangle)', () => {
    const t2 = Math.tan((2 * Math.PI) / 180);
    const wedge = ops.fromRing([{ x: 0, y: 0 }, { x: 400, y: 400 * t2 }, { x: 400, y: 0 }]);
    const triangle = ops.fromRing([
      { x: 20.85, y: 26.36 },
      { x: 612.42, y: 90.26 },
      { x: -279.12, y: -41.33 },
    ]);
    for (const [shape, t] of [[wedge, 3], [triangle, 3], [triangle, 6]] as const) {
      const eroded = ops.erode(shape, t);
      expect(ops.area(eroded)).toBeGreaterThan(0);
      expect(gap(eroded, shape)).toBeGreaterThanOrEqual(t - 0.0005);
    }
  });
});
