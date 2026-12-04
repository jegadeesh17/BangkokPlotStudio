import { describe, expect, it } from 'vitest';
import { evaluate } from './evaluate';
import { TEST_ORIGIN, areaOfM2, expectSetbacksHold, plotFromMetres } from './test-helpers';
import type { BuildingType, Design, EvaluateResult, LngLat, Ring } from './types';

const TYPES: BuildingType[] = ['condominium', 'office'];
/** The office floor-area cap on a road under 12 m, in m2. */
const OFFICE_NARROW_ROAD_CAP_M2 = 5000;

// Seeded fuzz: random star-shaped (hence simple) polygons and road choices. evaluate must never throw, and the
// documented invariants must hold for every result.
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The drawn footprints measured from their coordinates, and the invariants every design must keep (F <= 8A, F consistent with the geometry). */
function expectMeasuredWithinLimits(plot: Ring, result: Extract<EvaluateResult, { status: 'ok' }>, d: Design): void {
  // Measure in the engine's own plane (centred on the plot's bounding box), so large plots are not skewed by a different origin.
  const lngs = plot.map((p) => p[0]);
  const lats = plot.map((p) => p[1]);
  const origin: LngLat = [(Math.min(...lngs) + Math.max(...lngs)) / 2, (Math.min(...lats) + Math.max(...lats)) / 2];
  const areaOf = (f: Design['floors'][number]): number => areaOfM2(f.footprint, origin);
  const measured = d.floors.reduce((s, f) => s + areaOf(f), 0);
  expect(measured).toBeLessThanOrEqual(8 * result.plot.areaM2 + 0.01);
  expect(d.totalFloorAreaM2).toBeLessThanOrEqual(measured + 1e-6);
  for (const f of d.floors) {
    const m = areaOf(f);
    expect(Math.abs(m - f.areaM2)).toBeLessThan(1);
    expect(f.areaM2).toBeLessThanOrEqual(m + 1e-6);
  }
}

describe('invariants over random plots', () => {
  for (const type of TYPES) {
    it(`${type}: never throws; floors sum to the total; F <= 8A; Design A stays under 23 m and 10,000 m2; setbacks hold (AC-85)`, () => {
      const random = rng(20261204);
      let ok = 0;
      let narrowOffice = 0;
      for (let run = 0; run < 150; run++) {
        const n = 3 + Math.floor(random() * 10);
        const points = Array.from({ length: n }, (_, i) => {
          const angle = (2 * Math.PI * (i + random() * 0.6)) / n;
          const radius = 8 + random() * 45;
          return [radius * Math.cos(angle), radius * Math.sin(angle)] as const;
        });
        const roads = [{ edgeIndex: Math.floor(random() * n), widthM: 2 + random() * 40 }];
        if (random() < 0.4) roads.push({ edgeIndex: Math.floor(random() * n), widthM: 2 + random() * 40 });
        const plot = plotFromMetres(TEST_ORIGIN, points);
        const result = evaluate({ plot, roads, buildingType: type });
        if (result.status !== 'ok') continue;
        ok++;
        expectSetbacksHold(plot, result);
        const widest = Math.max(...roads.map((r) => r.widthM));
        for (const regime of [result.regimes.A, result.regimes.B]) {
          const d = regime.design;
          expect(d.floors.reduce((s, f) => s + f.areaM2, 0)).toBe(d.totalFloorAreaM2);
          expect(d.totalFloorAreaM2).toBeLessThanOrEqual(8 * result.plot.areaM2 + 0.01);
          expect(d.pass).toBe(d.checklist.every((c) => c.pass));
          if (d.id === 'A') {
            expect(d.heightM).toBeLessThan(23);
            expect(d.totalFloorAreaM2).toBeLessThan(10000);
          }
          if (type === 'office' && widest < 12) {
            narrowOffice++;
            expect(d.totalFloorAreaM2).toBeLessThanOrEqual(OFFICE_NARROW_ROAD_CAP_M2);
          }
          for (const f of d.floors) expect(f.areaM2).toBeGreaterThanOrEqual(0);
          expectMeasuredWithinLimits(plot, result, d);
        }
      }
      expect(ok).toBeGreaterThan(50);
      if (type === 'office') expect(narrowOffice).toBeGreaterThan(10);
    });

    it(`${type}: sharp corners: a triangle with a 2 to 30 degree wedge keeps its setbacks, F <= 8A and consistent floors`, () => {
      const random = rng(7);
      let withFloors = 0;
      for (let run = 0; run < 120; run++) {
        const long = 150 + random() * 600;
        const other = 150 + random() * 600;
        const angle = ((2 + random() * 28) * Math.PI) / 180;
        const points = [
          [0, 0],
          [long, 0],
          [other * Math.cos(angle), other * Math.sin(angle)],
        ] as const;
        const roads = [{ edgeIndex: Math.floor(random() * 3), widthM: 4 + random() * 30 }];
        const plot = plotFromMetres(TEST_ORIGIN, points);
        const result = evaluate({ plot, roads, buildingType: type });
        if (result.status !== 'ok') continue;
        expectSetbacksHold(plot, result);
        for (const regime of [result.regimes.A, result.regimes.B]) {
          const d = regime.design;
          expectMeasuredWithinLimits(plot, result, d);
          const setbacks = d.checklist.find((c) => c.ruleId === 'setbacks');
          if (setbacks) {
            withFloors++;
            // Sub-millimetre: the finished footprint is no closer to the boundary than the setback asks for.
            expect(setbacks.achieved.value).toBeGreaterThanOrEqual(setbacks.required.value - 0.001);
          }
        }
      }
      expect(withFloors).toBeGreaterThan(40);
    });
  }
});
