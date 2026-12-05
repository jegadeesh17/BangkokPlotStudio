import { describe, expect, it } from 'vitest';
import { evaluate } from './evaluate';
import { AWKWARD_PLOTS, TEST_ORIGIN, expectOk, plotFromMetres } from './test-helpers';
import type { BuildingType, EvaluateInput } from './types';

// AC-38, AC-92: the whole computation (rules, envelope, both designs, checklists) in Node, no rendering, for a
// 50-vertex plot and the awkward plots, for both building types.
const WARM_UP_RUNS = 5;
const TIMED_RUNS = 20;
const MEDIAN_BOUND_MS = 100;
/** The 18th of 20 sorted runs: three slow runs are needed to move it, one descheduled run is not. */
const P90_BOUND_MS = 250;

const star = plotFromMetres(
  TEST_ORIGIN,
  Array.from({ length: 50 }, (_, i) => {
    const angle = (2 * Math.PI * i) / 50;
    const radius = i % 2 === 0 ? 40 : 28;
    return [radius * Math.cos(angle), radius * Math.sin(angle)] as const;
  }),
);

// The what-if lines run the same computation again with the widest road at 10 m and at 12 m, and with the other building type,
// so each of those is timed here on the 50-vertex plot; every plot below runs for both building types, which covers the type change.
const plots = [
  { name: '50-vertex star', plot: star, roads: [{ edgeIndex: 0, widthM: 12 }, { edgeIndex: 10, widthM: 8 }] },
  { name: '50-vertex star, widest road at 10 m', plot: star, roads: [{ edgeIndex: 0, widthM: 10 }, { edgeIndex: 10, widthM: 6 }] },
  { name: '50-vertex star, widest road at 12 m', plot: star, roads: [{ edgeIndex: 0, widthM: 12 }, { edgeIndex: 10, widthM: 6 }] },
  ...AWKWARD_PLOTS,
];
const types: BuildingType[] = ['condominium', 'office'];

describe('performance (AC-38, AC-92, AC-123)', () => {
  for (const { name, plot, roads } of plots) {
    for (const buildingType of types) {
      it(`${name}, ${buildingType}: median under ${MEDIAN_BOUND_MS} ms and 90th percentile under ${P90_BOUND_MS} ms over ${TIMED_RUNS} runs after warm-up`, () => {
        const input: EvaluateInput = { plot, roads, buildingType };
        expectOk(evaluate(input));
        for (let i = 0; i < WARM_UP_RUNS; i++) evaluate(input);
        const times: number[] = [];
        for (let i = 0; i < TIMED_RUNS; i++) {
          const start = performance.now();
          evaluate(input);
          times.push(performance.now() - start);
        }
        times.sort((a, b) => a - b);
        expect(times[TIMED_RUNS / 2]!).toBeLessThan(MEDIAN_BOUND_MS);
        expect(times[Math.ceil(TIMED_RUNS * 0.9) - 1]!).toBeLessThan(P90_BOUND_MS);
      });
    }
  }
});
