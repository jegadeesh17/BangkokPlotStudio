// The ground left uncovered by each design (AC-125, AC-126): the plot minus the ground-floor footprint, with the same
// area as the open-space figure the checklist uses.
import { describe, expect, it } from 'vitest';
import type { BuildingType, LngLat, RoadInput, Ring } from './types';
import { AWKWARD_PLOTS, areaOfM2, expectOk, run } from './test-helpers';

interface Case {
  name: string;
  plot: Ring;
  roads: RoadInput[];
}

// The three example plots of the app, as literal corners (the engine's tests may not import the app).
const EXAMPLE_CASES: Case[] = [
  {
    name: 'Regular plot',
    plot: [
      [100.5672358, 13.7247034],
      [100.5670892, 13.7243225],
      [100.5674787, 13.7241791],
      [100.5676253, 13.72456],
    ],
    roads: [{ edgeIndex: 0, widthM: 12 }],
  },
  {
    name: 'Corner plot',
    plot: [
      [100.5641759, 13.7240664],
      [100.564375, 13.7238907],
      [100.5644, 13.7241609],
      [100.5641597, 13.7243729],
      [100.5641397, 13.7241568],
    ],
    roads: [
      { edgeIndex: 0, widthM: 12 },
      { edgeIndex: 3, widthM: 8 },
    ],
  },
  {
    name: 'Narrow road',
    plot: [
      [100.564568, 13.7220399],
      [100.5646074, 13.722445],
      [100.5641932, 13.7224836],
      [100.5641537, 13.7220785],
    ],
    roads: [{ edgeIndex: 0, widthM: 7 }],
  },
];

const CASES: Case[] = [...EXAMPLE_CASES, ...AWKWARD_PLOTS.map((p) => ({ name: p.name, plot: p.plot, roads: p.roads }))];
const TYPES: BuildingType[] = ['condominium', 'office'];

/** The centre of the plot's bounding box, the origin the engine measures the plot from. */
function originOf(plot: Ring): LngLat {
  const lngs = plot.map((p) => p[0]);
  const lats = plot.map((p) => p[1]);
  return [(Math.min(...lngs) + Math.max(...lngs)) / 2, (Math.min(...lats) + Math.max(...lats)) / 2];
}

describe('open-space ground shape', () => {
  let checkedDesigns = 0;

  for (const c of CASES) {
    for (const type of TYPES) {
      it(`AC-125 AC-126 ${c.name}, ${type}: the shape has the area of openSpaceM2, and only a design with floors has one`, () => {
        const result = expectOk(run(c.plot, c.roads, type));
        for (const design of [result.regimes.A.design, result.regimes.B.design]) {
          if (design.floors.length === 0) {
            expect(design.openSpaceGround).toBeUndefined();
            expect('openSpaceGround' in design).toBe(false);
            continue;
          }
          expect(design.openSpaceGround).toBeDefined();
          const area = areaOfM2(design.openSpaceGround!, originOf(c.plot));
          expect(Math.abs(area - design.openSpaceM2)).toBeLessThanOrEqual(1);
          checkedDesigns++;
        }
      });
    }
  }

  it('AC-125 checked at least one design with floors for every plot and building type', () => {
    // Runs after the cases above (same file, in order): each run has at least Design A with floors on these plots.
    expect(checkedDesigns).toBeGreaterThanOrEqual(CASES.length * TYPES.length);
  });

  it('AC-126 Corner plot, Design B has no floors and no open-space shape, while Design A has both', () => {
    const corner = EXAMPLE_CASES.find((c) => c.name === 'Corner plot')!;
    for (const type of TYPES) {
      const result = expectOk(run(corner.plot, corner.roads, type));
      const { A: a, B: b } = { A: result.regimes.A.design, B: result.regimes.B.design };
      expect(b.floors).toHaveLength(0);
      expect(b.openSpaceGround).toBeUndefined();
      expect(a.floors.length).toBeGreaterThan(0);
      expect(a.openSpaceGround).toBeDefined();
    }
  });

  it('AC-125 the open-space shape covers the plot minus the footprint, not the footprint itself', () => {
    const regular = EXAMPLE_CASES[0]!;
    const result = expectOk(run(regular.plot, regular.roads));
    const design = result.regimes.A.design;
    const origin = originOf(regular.plot);
    const plotArea = areaOfM2([[regular.plot]], origin);
    expect(areaOfM2(design.openSpaceGround!, origin) + areaOfM2(design.floors[0]!.footprint, origin)).toBeCloseTo(plotArea, 0);
  });
});
