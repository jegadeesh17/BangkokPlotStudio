import { describe, expect, it } from 'vitest';
import { evaluate } from './evaluate';
import { TEST_ORIGIN, plotFromMetres } from './test-helpers';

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

describe('invariants over random plots', () => {
  it('never throws; floors sum to the total; F <= 8A; Design A stays under 23 m and 10,000 m2', () => {
    const random = rng(20261204);
    let ok = 0;
    for (let run = 0; run < 150; run++) {
      const n = 3 + Math.floor(random() * 10);
      const points = Array.from({ length: n }, (_, i) => {
        const angle = (2 * Math.PI * (i + random() * 0.6)) / n;
        const radius = 8 + random() * 45;
        return [radius * Math.cos(angle), radius * Math.sin(angle)] as const;
      });
      const roads = [{ edgeIndex: Math.floor(random() * n), widthM: 2 + random() * 40 }];
      if (random() < 0.4) roads.push({ edgeIndex: Math.floor(random() * n), widthM: 2 + random() * 40 });
      const result = evaluate({ plot: plotFromMetres(TEST_ORIGIN, points), roads, buildingType: 'condominium' });
      if (result.status !== 'ok') continue;
      ok++;
      for (const regime of [result.regimes.A, result.regimes.B]) {
        const d = regime.design;
        expect(d.floors.reduce((s, f) => s + f.areaM2, 0)).toBe(d.totalFloorAreaM2);
        expect(d.totalFloorAreaM2).toBeLessThanOrEqual(8 * result.plot.areaM2 + 0.01);
        expect(d.pass).toBe(d.checklist.every((c) => c.pass));
        if (d.id === 'A') {
          expect(d.heightM).toBeLessThan(23);
          expect(d.totalFloorAreaM2).toBeLessThan(10000);
        }
        for (const f of d.floors) expect(f.areaM2).toBeGreaterThanOrEqual(0);
      }
    }
    expect(ok).toBeGreaterThan(50);
  });
});
