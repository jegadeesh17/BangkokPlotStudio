import { describe, expect, it } from 'vitest';
import { evaluate } from './evaluate';
import { TEST_ORIGIN, expectOk, plotFromMetres } from './test-helpers';

// AC-38: the whole computation (rules, envelope, both designs, checklists) for a 50-vertex plot, in Node, no rendering.
describe('performance (AC-38)', () => {
  const star = plotFromMetres(
    TEST_ORIGIN,
    Array.from({ length: 50 }, (_, i) => {
      const angle = (2 * Math.PI * i) / 50;
      const radius = i % 2 === 0 ? 40 : 28;
      return [radius * Math.cos(angle), radius * Math.sin(angle)] as const;
    }),
  );
  const input = { plot: star, roads: [{ edgeIndex: 0, widthM: 12 }, { edgeIndex: 10, widthM: 8 }], buildingType: 'condominium' as const };

  it('evaluates a 50-vertex star-shaped plot in under 100 ms (median of 20 runs after warm-up)', () => {
    expectOk(evaluate(input));
    for (let i = 0; i < 5; i++) evaluate(input);
    const times: number[] = [];
    for (let i = 0; i < 20; i++) {
      const start = performance.now();
      evaluate(input);
      times.push(performance.now() - start);
    }
    times.sort((a, b) => a - b);
    const median = times[10]!;
    expect(median).toBeLessThan(100);
    expect(times[19]!).toBeLessThan(250);
  });
});
