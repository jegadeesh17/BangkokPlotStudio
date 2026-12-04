import { describe, expect, it } from 'vitest';
import { FIXTURE_INPUT, FIXTURE_RESULT, fixtureEvaluate } from './fixture';
import { areaOfM2, expectOk, run } from './test-helpers';

// The fixture stands in for the engine while the UI is built, so its headline numbers must match the engine's.
describe('P1 fixture', () => {
  const fixture = expectOk(FIXTURE_RESULT);
  const engine = expectOk(run(FIXTURE_INPUT.plot, FIXTURE_INPUT.roads));

  it('is returned whatever the input', () => {
    expect(fixtureEvaluate(FIXTURE_INPUT)).toBe(FIXTURE_RESULT);
  });

  it('has the same rule lines as the engine', () => {
    expect(fixture.rules).toEqual(engine.rules);
  });

  it('has the same totals, regime footprints and heights as the engine', () => {
    expect(fixture.regimes.A.design.totalFloorAreaM2).toBe(engine.regimes.A.design.totalFloorAreaM2);
    expect(fixture.regimes.B.design.totalFloorAreaM2).toBe(engine.regimes.B.design.totalFloorAreaM2);
    expect(fixture.regimes.A.design.heightM).toBe(21);
    expect(areaOfM2(fixture.regimes.A.envelope.setbackOutline)).toBeCloseTo(areaOfM2(engine.regimes.A.envelope.setbackOutline), 2);
    expect(areaOfM2(fixture.regimes.B.envelope.setbackOutline)).toBeCloseTo(areaOfM2(engine.regimes.B.envelope.setbackOutline), 2);
    expect(fixture.regimes.B.envelope.blocks.map((b) => [b.baseM, b.topM])).toEqual(
      engine.regimes.B.envelope.blocks.map((b) => [b.baseM, b.topM]),
    );
  });

  it('keeps its floors consistent: whole m2 that sum to the total', () => {
    for (const r of [fixture.regimes.A, fixture.regimes.B]) {
      expect(r.design.floors.reduce((s, f) => s + f.areaM2, 0)).toBe(r.design.totalFloorAreaM2);
    }
  });
});
