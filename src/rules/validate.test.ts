import { describe, expect, it } from 'vitest';
import { evaluate } from './evaluate';
import { TEST_ORIGIN, plotFromMetres, rectangle, run } from './test-helpers';
import type { EvaluateResult, IssueCode } from './types';

function invalid(result: EvaluateResult): { codes: IssueCode[]; messages: string[]; area: number | null } {
  if (result.status !== 'invalid') throw new Error(`expected invalid, got ${result.status}`);
  return { codes: result.issues.map((i) => i.code), messages: result.issues.map((i) => i.message), area: result.plotAreaM2 };
}

describe('plot validation', () => {
  it('AC-05: fewer than 3 distinct vertices is invalid (too-few-vertices)', () => {
    const two = run(plotFromMetres(TEST_ORIGIN, [[0, 0], [10, 0]]), []);
    expect(invalid(two).codes).toEqual(['too-few-vertices']);
    const empty = run([], []);
    expect(invalid(empty).codes).toEqual(['too-few-vertices']);
    // Three vertices of which two coincide are only two distinct corners.
    const dup = run(plotFromMetres(TEST_ORIGIN, [[0, 0], [20, 0], [20.001, 0]]), []);
    expect(invalid(dup).codes).toEqual(['too-few-vertices']);
  });

  it('AC-05: a bow-tie is rejected with the edges-must-not-cross message and no area', () => {
    const bowtie = plotFromMetres(TEST_ORIGIN, [[-20, -20], [20, 20], [20, -20], [-20, 20]]);
    const result = run(bowtie, [{ edgeIndex: 0, widthM: 12 }]);
    const info = invalid(result);
    expect(info.codes).toEqual(['edges-cross']);
    expect(info.messages[0]).toBe('Plot edges must not cross.');
    expect(info.area).toBeNull();
  });

  it('AC-05: a polygon whose edge touches another vertex also counts as crossing', () => {
    const touching = plotFromMetres(TEST_ORIGIN, [[0, 0], [30, 0], [30, 30], [15, 0], [0, 30]]);
    expect(invalid(run(touching, [])).codes).toEqual(['edges-cross']);
  });

  it('AC-06: under 100 m2 is rejected, naming the minimum and the actual area', () => {
    const info = invalid(run(rectangle(9, 10), []));
    expect(info.codes).toEqual(['too-small']);
    expect(info.messages[0]).toContain('100 m²');
    expect(info.messages[0]).toContain('90 m²');
    expect(info.area).toBeCloseTo(90, 3);
  });

  it('AC-06: exactly 100 m2 is accepted', () => {
    expect(run(rectangle(10, 10), []).status).toBe('needs-road');
  });

  it('rejects a plot over 1,000,000 m2 as too-large (guard for the local plane)', () => {
    const info = invalid(run(rectangle(1200, 1000), []));
    expect(info.codes).toEqual(['too-large']);
    expect(info.area).toBeCloseTo(1_200_000, -2);
  });

  it('rejects more than 50 vertices', () => {
    const many = Array.from({ length: 51 }, (_, i) => {
      const a = (2 * Math.PI * i) / 51;
      return [30 * Math.cos(a), 30 * Math.sin(a)] as const;
    });
    expect(invalid(run(plotFromMetres(TEST_ORIGIN, many), [])).codes).toEqual(['too-many-vertices']);
    expect(run(plotFromMetres(TEST_ORIGIN, many.slice(0, 50)), []).status).toBe('needs-road');
  });

  it('turns malformed input into an issue instead of throwing', () => {
    const bad = [
      { plot: [[Number.NaN, 13.7], [100.5, 13.7], [100.5, 13.8]], roads: [], buildingType: 'condominium' },
      { plot: [[100.5, 13.7], [100.5, Infinity], [100.4, 13.8]], roads: [], buildingType: 'condominium' },
      { plot: [[500, 13.7], [100.5, 13.7], [100.5, 13.8]], roads: [], buildingType: 'condominium' },
      { plot: null, roads: [], buildingType: 'condominium' },
      { plot: [[100.5], [100.5, 13.7], [100.5, 13.8]], roads: [], buildingType: 'condominium' },
    ] as unknown as Parameters<typeof evaluate>[0][];
    for (const input of bad) {
      expect(() => evaluate(input)).not.toThrow();
      expect(evaluate(input).status).toBe('invalid');
    }
  });

  it('AC-39: results return as soon as an invalid plot is fixed', () => {
    const roads = [{ edgeIndex: 0, widthM: 12 }];
    const bowtie = plotFromMetres(TEST_ORIGIN, [[-20, -25], [20, 25], [20, -25], [-20, 25]]);
    const fixed = rectangle(40, 50);
    expect(run(bowtie, roads).status).toBe('invalid');
    expect(run(fixed, roads).status).toBe('ok');
  });

  it('accepts clockwise and counter-clockwise plots alike, with the same road edge meaning', () => {
    const ccw = rectangle(40, 50);
    const cw = [...ccw].reverse();
    // In the reversed ring, the south side is edge 2 (from the original vertex 1 to 0 is edge 1... find by index).
    const a = run(ccw, [{ edgeIndex: 0, widthM: 12 }]);
    const b = run(cw, [{ edgeIndex: 2, widthM: 12 }]);
    if (a.status !== 'ok' || b.status !== 'ok') throw new Error('expected ok');
    expect(b.regimes.A.design.totalFloorAreaM2).toBe(a.regimes.A.design.totalFloorAreaM2);
    expect(b.regimes.B.design.totalFloorAreaM2).toBe(a.regimes.B.design.totalFloorAreaM2);
  });
});

describe('road validation', () => {
  const plot = rectangle(40, 50);
  it('AC-08: no roads gives needs-road with the rules listed and no regimes', () => {
    const result = run(plot, []);
    expect(result.status).toBe('needs-road');
    if (result.status === 'needs-road') {
      expect(result.rules).toHaveLength(9);
      expect(result.plot.areaM2).toBeCloseTo(2000, 3);
      expect(result.plot.edgeLengthsM).toHaveLength(4);
    }
    expect('regimes' in result).toBe(false);
  });

  it('ignores roads with a bad edge index or width, warning about each, and falls back to needs-road', () => {
    const result = run(plot, [
      { edgeIndex: 7, widthM: 12 },
      { edgeIndex: -1, widthM: 12 },
      { edgeIndex: 1.5, widthM: 12 },
      { edgeIndex: 0, widthM: 0 },
      { edgeIndex: 1, widthM: 101 },
      { edgeIndex: 2, widthM: Number.NaN },
    ]);
    expect(result.status).toBe('needs-road');
    if (result.status === 'needs-road') {
      expect(result.warnings.map((w) => w.code).sort()).toEqual([
        'bad-road-edge',
        'bad-road-edge',
        'bad-road-edge',
        'bad-road-width',
        'bad-road-width',
        'bad-road-width',
      ]);
    }
  });

  it('keeps the valid road when another one is bad, and ignores a duplicated edge', () => {
    const result = run(plot, [
      { edgeIndex: 0, widthM: 12 },
      { edgeIndex: 0, widthM: 20 },
      { edgeIndex: 3, widthM: -2 },
    ]);
    expect(result.status).toBe('ok');
    if (result.status === 'ok') expect(result.warnings.map((w) => w.code).sort()).toEqual(['bad-road-edge', 'bad-road-width']);
  });

  it('refuses an edge collapsed by duplicate vertices as a road', () => {
    const pts = plotFromMetres(TEST_ORIGIN, [[-20, -25], [20, -25], [20.002, -25], [20, 25], [-20, 25]]);
    const bad = run(pts, [{ edgeIndex: 1, widthM: 12 }]);
    expect(bad.status).toBe('needs-road');
    // Road indexes still refer to the caller's edges even after the duplicate is dropped.
    const good = run(pts, [{ edgeIndex: 0, widthM: 12 }]);
    expect(good.status).toBe('ok');
    const sameWithoutDuplicate = run(rectangle(40, 50), [{ edgeIndex: 0, widthM: 12 }]);
    if (good.status === 'ok' && sameWithoutDuplicate.status === 'ok') {
      expect(good.regimes.B.design.totalFloorAreaM2).toBe(sameWithoutDuplicate.regimes.B.design.totalFloorAreaM2);
    }
  });
});
