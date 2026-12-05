import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EvaluateInput, EvaluateResult } from '../rules';
import { createPlane } from '../rules/geo/local-plane';
import { FIXTURE_INPUT, FIXTURE_RESULT } from '../rules/fixture';
import { createWhatIfRunner, whatIfVariants } from './what-if';
import type { WhatIfSet } from './what-if';

const plot = FIXTURE_INPUT.plot;
const input = (widths: number[], buildingType: EvaluateInput['buildingType'] = 'condominium'): EvaluateInput => ({
  plot,
  roads: widths.map((widthM, edgeIndex) => ({ edgeIndex, widthM })),
  buildingType,
});

describe('whatIfVariants (AC-116, AC-117, AC-118, AC-122)', () => {
  it('AC-116 AC-117 builds a 10 m and a 12 m variant below 10 m, 12 m only from 10 m up to 12 m, and none at 12 m or wider', () => {
    const roadWidths = (widths: number[]) => whatIfVariants(input(widths)).flatMap((v) => (v.kind === 'road' ? [v.widthM] : []));
    expect(roadWidths([8])).toEqual([10, 12]);
    expect(roadWidths([10])).toEqual([12]);
    expect(roadWidths([11.5])).toEqual([12]);
    expect(roadWidths([12])).toEqual([]);
    expect(roadWidths([15])).toEqual([]);
  });

  it('AC-119 builds one variant with the other building type and everything else the same', () => {
    const base = input([8], 'office');
    const types = whatIfVariants(base).filter((v) => v.kind === 'type');
    expect(types).toHaveLength(1);
    expect(types[0]!.input).toEqual({ ...base, buildingType: 'condominium' });
    const condo = whatIfVariants(input([8], 'condominium')).find((v) => v.kind === 'type');
    expect(condo?.input.buildingType).toBe('office');
  });

  it('AC-116 changes only the widest road, and leaves the base input untouched', () => {
    const base = input([6, 9]);
    const copy = JSON.parse(JSON.stringify(base));
    const road = whatIfVariants(base).filter((v) => v.kind === 'road');
    expect(road.map((v) => v.input.roads)).toEqual([
      [{ edgeIndex: 0, widthM: 6 }, { edgeIndex: 1, widthM: 10 }],
      [{ edgeIndex: 0, widthM: 6 }, { edgeIndex: 1, widthM: 12 }],
    ]);
    expect(base).toEqual(copy);
  });

  it('AC-122 takes the first road of equal widths as the widest one, as the engine does', () => {
    const road = whatIfVariants(input([8, 8])).filter((v) => v.kind === 'road');
    expect(road[0]!.input.roads).toEqual([{ edgeIndex: 0, widthM: 10 }, { edgeIndex: 1, widthM: 8 }]);
  });

  it('AC-116 widens only a road the engine accepts: not a repeated edge, a width over 100 m or an edge too short to be a frontage', () => {
    const roadsOf = (roads: EvaluateInput['roads'], withPlot: EvaluateInput['plot'] = plot) =>
      whatIfVariants({ plot: withPlot, roads, buildingType: 'condominium' }).filter((v) => v.kind === 'road');
    // The engine keeps the first listing of an edge, so the later, wider listing never governs.
    const repeated = roadsOf([{ edgeIndex: 0, widthM: 8 }, { edgeIndex: 0, widthM: 15 }]);
    expect(repeated.map((v) => v.widthM)).toEqual([10, 12]);
    expect(repeated[0]!.input.roads[0]).toEqual({ edgeIndex: 0, widthM: 10 });
    // A width the engine refuses is ignored, not treated as the widest road.
    const tooWide = roadsOf([{ edgeIndex: 0, widthM: 8 }, { edgeIndex: 1, widthM: 120 }]);
    expect(tooWide.map((v) => (v.kind === 'road' ? v.edgeIndex : -1))).toEqual([0, 0]);
    expect(tooWide[0]!.input.roads).toEqual([{ edgeIndex: 0, widthM: 10 }, { edgeIndex: 1, widthM: 120 }]);
    // An edge that is not on the plot, or a width of 0 m, is ignored as well.
    expect(roadsOf([{ edgeIndex: 9, widthM: 15 }, { edgeIndex: 1, widthM: 0 }, { edgeIndex: 0, widthM: 8 }]).map((v) => (v.kind === 'road' ? v.edgeIndex : -1))).toEqual([0, 0]);
    // Edge 1 of this plot runs between two corners 1 mm apart, which the engine merges, so it cannot be a road.
    const plane = createPlane([100.5635, 13.7295]);
    const corners = [{ x: 0, y: 0 }, { x: 40, y: 0 }, { x: 40.001, y: 0 }, { x: 40, y: 50 }, { x: 0, y: 50 }].map((p) => plane.toLngLat(p));
    const short = roadsOf([{ edgeIndex: 0, widthM: 8 }, { edgeIndex: 1, widthM: 20 }], corners);
    expect(short.map((v) => (v.kind === 'road' ? v.edgeIndex : -1))).toEqual([0, 0]);
    expect(short.map((v) => (v.kind === 'road' ? v.roadCount : -1))).toEqual([1, 1]);
  });

  it('AC-116 AC-117 records which road changed and how many roads the engine accepts, for naming the road in the line', () => {
    const [ten] = whatIfVariants(input([6, 9])).filter((v) => v.kind === 'road');
    expect(ten).toMatchObject({ kind: 'road', widthM: 10, edgeIndex: 1, roadCount: 2 });
    const [single] = whatIfVariants(input([6])).filter((v) => v.kind === 'road');
    expect(single).toMatchObject({ edgeIndex: 0, roadCount: 1 });
  });

  it('AC-116 builds only the type variant when no road has a width yet', () => {
    expect(whatIfVariants(input([])).map((v) => v.kind)).toEqual(['type']);
  });
});

describe('createWhatIfRunner (AC-123)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  // The runner never reads a result, so one fixed result stands in for every engine call.
  const fakeResult = (): EvaluateResult => FIXTURE_RESULT;

  function setup(evaluate?: (input: EvaluateInput) => EvaluateResult) {
    const calls: EvaluateInput[] = [];
    const sets: (WhatIfSet | null)[] = [];
    const run = evaluate ?? fakeResult;
    const runner = createWhatIfRunner({
      evaluate: (i) => {
        calls.push(i);
        return run(i);
      },
      onResult: (set) => sets.push(set),
    });
    return { runner, calls, sets };
  }

  it('AC-123 waits 300 ms after an input, then runs each variant in its own task and delivers one set', () => {
    const { runner, calls, sets } = setup();
    runner.update(input([8]));
    vi.advanceTimersByTime(299);
    expect(calls).toHaveLength(0);
    // The wait ends; the variants then run one per task.
    vi.advanceTimersToNextTimer();
    expect(calls).toHaveLength(0);
    vi.advanceTimersToNextTimer();
    expect(calls).toHaveLength(1);
    vi.advanceTimersToNextTimer();
    expect(calls).toHaveLength(2);
    expect(sets).toHaveLength(0);
    vi.advanceTimersToNextTimer();
    expect(calls).toHaveLength(3);
    expect(sets).toHaveLength(1);
    expect(sets[0]!.key).toBe(JSON.stringify(input([8])));
    expect(sets[0]!.results.map((r) => r.variant.kind)).toEqual(['road', 'road', 'type']);
  });

  it('AC-123 does nothing when the same input arrives again', () => {
    const { runner, calls, sets } = setup();
    runner.update(input([8]));
    vi.advanceTimersByTime(1000);
    const delivered = sets.length;
    const evaluated = calls.length;
    runner.update({ ...input([8]) });
    vi.advanceTimersByTime(1000);
    expect(calls).toHaveLength(evaluated);
    expect(sets).toHaveLength(delivered);
  });

  it('AC-123 restarts the wait when the input changes before it ends, and runs only the newest', () => {
    const { runner, calls } = setup();
    runner.update(input([8]));
    vi.advanceTimersByTime(200);
    runner.update(input([9]));
    vi.advanceTimersByTime(200);
    expect(calls).toHaveLength(0);
    vi.advanceTimersByTime(1000);
    expect(calls.length).toBeGreaterThan(0);
    expect(calls.some((c) => c.roads[0]!.widthM === 8)).toBe(false);
  });

  it('AC-123 serves an input seen before from the cache without running the engine again', () => {
    const { runner, calls, sets } = setup();
    runner.update(input([8]));
    vi.advanceTimersByTime(1000);
    runner.update(input([9]));
    vi.advanceTimersByTime(1000);
    const evaluated = calls.length;
    const delivered = sets.length;
    runner.update(input([8]));
    vi.advanceTimersByTime(1000);
    expect(calls).toHaveLength(evaluated);
    expect(sets).toHaveLength(delivered + 1);
    expect(sets.at(-1)!.key).toBe(JSON.stringify(input([8])));
  });

  it('AC-123 keeps only the last 32 inputs in the cache', () => {
    const { runner, calls } = setup();
    for (let i = 0; i < 33; i++) {
      runner.update(input([3 + i * 0.1]));
      vi.advanceTimersByTime(1000);
    }
    const evaluated = calls.length;
    runner.update(input([3]));
    vi.advanceTimersByTime(1000);
    expect(calls.length).toBeGreaterThan(evaluated);
  });

  it('AC-123 drops a result for an input that is no longer the latest', () => {
    const { runner, sets, calls } = setup();
    runner.update(input([8]));
    vi.advanceTimersByTime(299);
    vi.advanceTimersToNextTimer();
    vi.advanceTimersToNextTimer();
    // The first variant of the old input has run; a new input arrives before the rest.
    expect(calls).toHaveLength(1);
    runner.update(input([9]));
    vi.advanceTimersByTime(1000);
    expect(sets).toHaveLength(1);
    expect(sets[0]!.key).toBe(JSON.stringify(input([9])));
  });

  it('AC-123 leaves out a variant whose engine call throws and still delivers the others', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { runner, sets } = setup((i) => {
      if (i.roads[0]?.widthM === 12) throw new Error('boom');
      return fakeResult();
    });
    runner.update(input([8]));
    vi.advanceTimersByTime(1000);
    expect(sets).toHaveLength(1);
    const kinds = sets[0]!.results.map((r) => (r.variant.kind === 'road' ? `road${r.variant.widthM}` : 'type'));
    expect(kinds).toEqual(['road10', 'type']);
    expect(error).toHaveBeenCalled();
  });

  it('AC-123 clears at once when the input goes away, and drops what was still running', () => {
    const { runner, sets, calls } = setup();
    runner.update(input([8]));
    vi.advanceTimersByTime(299);
    vi.advanceTimersToNextTimer();
    vi.advanceTimersToNextTimer();
    runner.update(null);
    expect(sets).toEqual([null]);
    const evaluated = calls.length;
    vi.advanceTimersByTime(1000);
    expect(calls).toHaveLength(evaluated);
    expect(sets).toEqual([null]);
  });

  it('AC-123 does not repeat a clear when there is nothing to clear', () => {
    const { runner, sets } = setup();
    runner.update(null);
    runner.update(null);
    expect(sets).toEqual([]);
  });
});
