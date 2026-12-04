import { describe, expect, it } from 'vitest';
import {
  dedupeRing,
  distanceRange,
  hasSelfIntersection,
  orientCcw,
  pathsAreaAbove,
  pointInRing,
  segmentSegmentDistance,
  signedArea,
} from './kernel';

const sq = [
  { x: 0, y: 0 },
  { x: 10, y: 0 },
  { x: 10, y: 10 },
  { x: 0, y: 10 },
];

describe('kernel', () => {
  it('computes signed area and orients rings counter-clockwise', () => {
    expect(signedArea(sq)).toBe(100);
    expect(signedArea([...sq].reverse())).toBe(-100);
    expect(signedArea(orientCcw([...sq].reverse()))).toBe(100);
  });

  it('detects bow-ties and touching edges as self-intersections, and accepts simple polygons', () => {
    expect(hasSelfIntersection(sq)).toBe(false);
    const bowtie = [sq[0]!, sq[2]!, sq[1]!, sq[3]!];
    expect(hasSelfIntersection(bowtie)).toBe(true);
    // A vertex lying on another edge.
    const touching = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 10 },
      { x: 5, y: 0 },
      { x: 0, y: 10 },
    ];
    expect(hasSelfIntersection(touching)).toBe(true);
  });

  it('accepts a concave polygon', () => {
    const l = [
      { x: 0, y: 0 },
      { x: 30, y: 0 },
      { x: 30, y: 10 },
      { x: 10, y: 10 },
      { x: 10, y: 30 },
      { x: 0, y: 30 },
    ];
    expect(hasSelfIntersection(l)).toBe(false);
  });

  it('flags a spike that folds back along its own edge', () => {
    const spike = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 5, y: 0 },
      { x: 5, y: 10 },
    ];
    expect(hasSelfIntersection(spike)).toBe(true);
  });

  it('tests points against concave rings', () => {
    const c = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 10 },
      { x: 5, y: 4 },
      { x: 0, y: 10 },
    ];
    expect(pointInRing({ x: 2, y: 2 }, c)).toBe(true);
    expect(pointInRing({ x: 5, y: 8 }, c)).toBe(false);
  });

  it('measures segment-to-segment distance', () => {
    expect(segmentSegmentDistance({ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 0, y: 3 }, { x: 10, y: 3 })).toBe(3);
    expect(segmentSegmentDistance({ x: 0, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }, { x: 10, y: 0 })).toBe(0);
    expect(segmentSegmentDistance({ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 4, y: 4 }, { x: 4, y: 8 })).toBe(5);
  });

  it('clips area above a half-plane, including a concave ring', () => {
    const line = { origin: { x: 0, y: 0 }, normal: { x: 0, y: 1 } };
    expect(pathsAreaAbove([sq], line, 4)).toBeCloseTo(60, 9);
    expect(pathsAreaAbove([sq], line, -5)).toBeCloseTo(100, 9);
    expect(pathsAreaAbove([sq], line, 20)).toBe(0);
    const l = [
      { x: 0, y: 0 },
      { x: 30, y: 0 },
      { x: 30, y: 10 },
      { x: 10, y: 10 },
      { x: 10, y: 30 },
      { x: 0, y: 30 },
    ];
    // Above y = 5: horizontal arm 30 x 5 plus vertical arm 10 x 20.
    expect(pathsAreaAbove([l], line, 5)).toBeCloseTo(150 + 200, 9);
  });

  it('reports the range of distances and removes near-duplicate vertices', () => {
    const line = { origin: { x: 0, y: 0 }, normal: { x: 0, y: 1 } };
    expect(distanceRange([sq], line)).toEqual({ min: 0, max: 10 });
    expect(distanceRange([], line)).toBeNull();
    const dup = [sq[0]!, { x: 0.001, y: 0 }, sq[1]!, sq[2]!, sq[3]!, { x: 0, y: 0.002 }];
    expect(dedupeRing(dup)).toHaveLength(4);
  });
});
