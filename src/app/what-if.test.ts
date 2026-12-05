import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EvaluateInput, EvaluateResult } from '../rules';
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
