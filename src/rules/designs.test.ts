import { describe, expect, it } from 'vitest';
import { MIN_FLOOR_PLATE_M2 } from './designs';
import { areaOfM2, boundsM, expectOk, plotFromMetres, rectangle, run, TEST_ORIGIN } from './test-helpers';
import type { CheckLine, Design, EvaluateResult, RoadInput } from './types';

const south = (widthM: number): RoadInput[] => [{ edgeIndex: 0, widthM }];

function designs(result: EvaluateResult): { A: Design; B: Design } {
  const ok = expectOk(result);
  return { A: ok.regimes.A.design, B: ok.regimes.B.design };
}

const line = (d: Design, id: CheckLine['ruleId'], index = 0): CheckLine => {
  const found = d.checklist.filter((c) => c.ruleId === id)[index];
  if (!found) throw new Error(`no ${id} line in design ${d.id}`);
  return found;
};

describe('P1 on a 12 m road', () => {
  const { A, B } = designs(run(rectangle(40, 50), south(12)));

  it('AC-28: both designs exist, A mid-rise and B tower', () => {
    expect(A.id).toBe('A');
    expect(B.id).toBe('B');
    expect(A.floors.length).toBeGreaterThan(0);
    expect(B.floors.length).toBeGreaterThan(0);
  });

  it('AC-29: A is under 23 m and 10,000 m2, and both lines pass', () => {
    expect(A.heightM).toBe(21);
    expect(A.totalFloorAreaM2).toBeLessThan(10000);
    expect(line(A, 'mid-rise', 0)).toMatchObject({ pass: true });
    expect(line(A, 'mid-rise', 1)).toMatchObject({ pass: true });
    expect(A.pass).toBe(true);
  });

  it('AC-15: A uses the 1,400 m2 footprint cap, 7 floors of about 1,400 m2 (shown rounded down), and 600 m2 of open space is required', () => {
    expect(A.floors).toHaveLength(7);
    for (const f of A.floors) expect(f.areaM2).toBeGreaterThanOrEqual(1399);
    for (const f of A.floors) expect(f.areaM2).toBeLessThanOrEqual(1400);
    expect(A.totalFloorAreaM2).toBeGreaterThanOrEqual(9793);
    expect(A.totalFloorAreaM2).toBeLessThanOrEqual(9800);
    expect(line(A, 'open-space').required.value).toBeCloseTo(600, 6);
    expect(A.footprintAreaM2).toBeLessThanOrEqual(1400 + 1e-6);
    expect(A.footprintAreaM2).toBeGreaterThan(1399.5);
  });

  it('AC-13, AC-14, AC-30: B reaches 8 x 2,000 = 16,000 m2 without exceeding it, needing 640 m2 of open space', () => {
    expect(B.totalFloorAreaM2).toBeLessThanOrEqual(16000);
    expect(B.totalFloorAreaM2).toBeGreaterThanOrEqual(16000 - B.floors.length);
    expect(line(B, 'far').required).toMatchObject({ comparator: '<=' });
    expect(line(B, 'far').required.value).toBeCloseTo(16000, 3);
    expect(line(B, 'open-space').required.value).toBeCloseTo(0.04 * B.totalFloorAreaM2, 6);
    expect(line(B, 'open-space').required.value).toBeLessThanOrEqual(640);
    expect(B.footprintAreaM2).toBeLessThanOrEqual(1360);
    expect(B.openSpaceM2).toBeGreaterThanOrEqual(640);
    expect(B.pass).toBe(true);
  });

  it('B is slimmer than A: a smaller footprint, more open ground, taller (ADR-0016)', () => {
    expect(B.footprintAreaM2).toBeLessThan(A.footprintAreaM2);
    expect(B.openSpaceM2).toBeGreaterThan(A.openSpaceM2);
    expect(B.heightM).toBeGreaterThan(A.heightM);
    // The 532 m2 slim plate cannot reach 16,000 m2 under the height plane, so the plate grows (ADR-0016).
    expect(B.footprintAreaM2).toBeGreaterThan(532);
  });

  it('AC-32: floor areas are whole m2 and sum exactly to the total used in the FAR and open-space checks', () => {
    for (const d of [A, B]) {
      expect(d.floors.every((f) => Number.isInteger(f.areaM2))).toBe(true);
      expect(d.floors.reduce((s, f) => s + f.areaM2, 0)).toBe(d.totalFloorAreaM2);
      expect(Number.isInteger(d.totalFloorAreaM2)).toBe(true);
      expect(line(d, 'far').achieved.value).toBe(d.totalFloorAreaM2);
      expect(line(d, 'open-space').required.value).toBeCloseTo(Math.max(600, 0.04 * d.totalFloorAreaM2), 6);
    }
  });

  it('AC-33: open space is the plot minus the ground footprint, with at least half of it permeable', () => {
    for (const d of [A, B]) {
      expect(d.openSpaceM2).toBeCloseTo(2000 - d.footprintAreaM2, 3);
      expect(d.permeableM2).toBeGreaterThanOrEqual(0.5 * d.openSpaceM2 - 1e-9);
      expect(line(d, 'permeable').pass).toBe(true);
      expect(line(d, 'permeable').achieved.value).toBeGreaterThanOrEqual(50 - 1e-9);
      expect(line(d, 'open-space-definition').pass).toBe(true);
    }
  });

  it('every floor lies above the ground footprint and inside its own height-plane step (AC-23)', () => {
    for (const d of [A, B]) {
      const ground = boundsM(d.floors[0]!.footprint);
      for (const f of d.floors) {
        expect(f.baseM).toBe(3 * (f.level - 1));
        expect(f.topM).toBe(3 * f.level);
        const b = boundsM(f.footprint);
        const dFromRoad = b.minY + 25;
        expect(f.topM).toBeLessThanOrEqual(2 * (12 + dFromRoad) + 0.01);
        expect(b.minX).toBeGreaterThanOrEqual(ground.minX - 0.01);
        expect(b.maxX).toBeLessThanOrEqual(ground.maxX + 0.01);
        expect(b.minY).toBeGreaterThanOrEqual(ground.minY - 0.01);
        expect(b.maxY).toBeLessThanOrEqual(ground.maxY + 0.01);
      }
    }
  });

  it('AC-31: each checklist has one line per applicable rule, with required, achieved and pass, and the overall pass is their AND', () => {
    const idsA = A.checklist.map((c) => c.ruleId);
    expect(idsA).toEqual(
      expect.arrayContaining(['buildable-area', 'setbacks', 'building-line', 'height-plane', 'mid-rise', 'far', 'open-space', 'open-space-definition', 'permeable']),
    );
    const idsB = B.checklist.map((c) => c.ruleId);
    expect(idsB).toEqual(
      expect.arrayContaining(['buildable-area', 'setbacks', 'building-line', 'height-plane', 'tower', 'tower-access', 'far', 'open-space', 'open-space-definition', 'permeable']),
    );
    for (const d of [A, B]) {
      for (const c of d.checklist) {
        expect(c.label.length).toBeGreaterThan(0);
        expect(['<', '<=', '>=']).toContain(c.required.comparator);
        expect(Number.isFinite(c.required.value)).toBe(true);
        expect(Number.isFinite(c.achieved.value)).toBe(true);
        expect(typeof c.pass).toBe('boolean');
      }
      expect(d.pass).toBe(d.checklist.every((c) => c.pass));
    }
  });

  it('measures setbacks from the finished geometry: A keeps 3 m and B 6 m from the plot sides', () => {
    expect(line(A, 'setbacks').achieved.value).toBeGreaterThanOrEqual(3 - 0.01);
    expect(line(B, 'setbacks').achieved.value).toBeGreaterThanOrEqual(6 - 0.01);
    expect(line(A, 'building-line').required.value).toBe(3);
    expect(line(B, 'building-line').required.value).toBe(6);
    expect(line(B, 'height-plane').achieved.value).toBeGreaterThanOrEqual(-0.01);
  });

  it('B access passes with the 40 m side on a 12 m road', () => {
    expect(line(B, 'tower-access')).toMatchObject({ pass: true });
    expect(line(B, 'tower-access').required.value).toBe(10);
    expect(line(B, 'tower-access').achieved.value).toBe(12);
  });
});

describe('AC-34: tower access', () => {
  it('a road under 10 m fails B with the reason, while A is still generated and passes', () => {
    const { A, B } = designs(run(rectangle(40, 50), south(8)));
    const access = line(B, 'tower-access');
    expect(access.pass).toBe(false);
    expect(access.reason).toContain('8');
    expect(access.reason).toContain('10 m');
    expect(B.pass).toBe(false);
    expect(B.floors.length).toBeGreaterThan(0); // still generated and drawn
    expect(A.pass).toBe(true);
    expect(A.floors.length).toBeGreaterThan(0);
  });

  it('a road side shorter than 12 m fails B with the frontage reason', () => {
    const plot = plotFromMetres(TEST_ORIGIN, [
      [-20, -25],
      [-9, -25],
      [20, -10],
      [20, 25],
      [-20, 25],
    ]);
    const { A, B } = designs(run(plot, south(12)));
    const access = line(B, 'tower-access');
    expect(access.pass).toBe(false);
    expect(access.reason).toContain('12 m');
    expect(B.pass).toBe(false);
    expect(A.pass).toBe(true);
  });

  it('a road of exactly 10 m on a side of exactly 12 m passes', () => {
    // 20 m wide plot so B is buildable; make the road edge exactly 12 m with a chamfer.
    const plot = plotFromMetres(TEST_ORIGIN, [
      [-20, -25],
      [-8, -25],
      [20, -15],
      [20, 25],
      [-20, 25],
    ]);
    const { B } = designs(run(plot, south(10)));
    expect(line(B, 'tower-access').pass).toBe(true);
  });
});

describe('AC-35: floor area cap on roads 10 to under 18 m', () => {
  const big = rectangle(50, 100); // 5,000 m2: full FAR 40,000 m2

  it('caps B at 30,000 m2 on a 12 m road and says why', () => {
    const { B } = designs(run(big, south(12)));
    expect(B.totalFloorAreaM2).toBeLessThanOrEqual(30000);
    expect(B.totalFloorAreaM2).toBeGreaterThanOrEqual(30000 - B.floors.length);
    expect(B.notes.join(' ')).toContain('Road width capped floor area at 30,000');
    expect(line(B, 'tower').required.value).toBe(30000);
    expect(line(B, 'tower-access').pass).toBe(true);
    expect(B.pass).toBe(true);
  });

  it('does not cap on a road of 18 m or more: B reaches 40,000 m2 and needs an 18 m road for access', () => {
    const { B } = designs(run(big, south(20)));
    expect(B.totalFloorAreaM2).toBeLessThanOrEqual(40000);
    expect(B.totalFloorAreaM2).toBeGreaterThanOrEqual(40000 - B.floors.length);
    expect(B.notes.join(' ')).not.toContain('capped');
    expect(line(B, 'tower-access').required.value).toBe(18);
    expect(line(B, 'tower-access').pass).toBe(true);
  });

  it('does not cap at exactly 18 m', () => {
    const { B } = designs(run(big, south(18)));
    expect(B.notes.join(' ')).not.toContain('capped');
    expect(B.totalFloorAreaM2).toBeGreaterThan(30000);
  });

  it('does not cap a plot whose full FAR is under 30,000 m2', () => {
    const { B } = designs(run(rectangle(40, 50), south(12)));
    expect(B.notes).toEqual([]);
  });
});

describe('AC-36: corner plot access', () => {
  it('passes when either road edge is long enough on a wide enough road', () => {
    const plot = rectangle(40, 50);
    // South edge: 40 m on a 8 m road (too narrow); east edge: 50 m on a 12 m road (fine).
    const { B } = designs(
      run(plot, [
        { edgeIndex: 0, widthM: 8 },
        { edgeIndex: 1, widthM: 12 },
      ]),
    );
    expect(line(B, 'tower-access').pass).toBe(true);
    expect(line(B, 'building-line', 0).label).toContain('edge 1');
    expect(line(B, 'building-line', 1).label).toContain('edge 2');
  });

  it('fails when each road has only one of the two qualities', () => {
    const plot = plotFromMetres(TEST_ORIGIN, [
      [-20, -25],
      [-9, -25],
      [20, -10],
      [20, 25],
      [-20, 25],
    ]);
    // Edge 0 is 11 m long on a wide 20 m road; edge 3 (long) on a 8 m road.
    const { B } = designs(
      run(plot, [
        { edgeIndex: 0, widthM: 20 },
        { edgeIndex: 3, widthM: 8 },
      ]),
    );
    expect(line(B, 'tower-access').pass).toBe(false);
  });
});

describe('design generation edge cases', () => {
  it('B notes when the height plane limits the floor area below the target', () => {
    // A very shallow plot on a narrow road: the envelope cannot hold 8 x A of floor area.
    const { B } = designs(run(rectangle(60, 22), south(10)));
    expect(B.totalFloorAreaM2).toBeLessThan(8 * 60 * 22);
    expect(B.notes.some((n) => n.includes('limit'))).toBe(true);
    expect(B.pass).toBe(true); // reaching the target is not a pass/fail rule; every rule line holds
  });

  it('is deterministic: the same input gives the same result', () => {
    const a = run(rectangle(40, 50), south(12));
    const b = run(rectangle(40, 50), south(12));
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });

  it('keeps A under 10,000 m2 on a big plot', () => {
    const { A } = designs(run(rectangle(80, 100), south(12)));
    expect(A.totalFloorAreaM2).toBeLessThan(10000);
    expect(A.heightM).toBeLessThan(23);
    expect(A.floors.length).toBeLessThanOrEqual(7);
    expect(A.pass).toBe(true);
  });

  it('never exceeds 8 x plot area on a small plot', () => {
    const ok = expectOk(run(rectangle(15, 20), south(12)));
    for (const r of [ok.regimes.A, ok.regimes.B]) {
      expect(r.design.totalFloorAreaM2).toBeLessThanOrEqual(8 * ok.plot.areaM2 + 0.01);
    }
  });
});

describe('ADR-0021: minimum floor plate of 400 m2', () => {
  it('pins the constant at 400 m2', () => {
    expect(MIN_FLOOR_PLATE_M2).toBe(400);
  });

  for (const roadWidthM of [6, 12, 20]) {
    describe(`P1 on a ${roadWidthM} m road`, () => {
      const { A, B } = designs(run(rectangle(40, 50), south(roadWidthM)));

      it('every floor of both designs is at least 400 m2, and the sums match the totals (AC-32)', () => {
        for (const d of [A, B]) {
          expect(d.floors.length).toBeGreaterThan(0);
          for (const f of d.floors) expect(f.areaM2).toBeGreaterThanOrEqual(400);
          expect(d.floors.reduce((s, f) => s + f.areaM2, 0)).toBe(d.totalFloorAreaM2);
          expect(line(d, 'far').achieved.value).toBe(d.totalFloorAreaM2);
        }
      });

      it('B still reaches 8 x 2,000 = 16,000 m2 (AC-30), with the tower line passing', () => {
        expect(B.totalFloorAreaM2).toBeLessThanOrEqual(16000);
        expect(B.totalFloorAreaM2).toBeGreaterThanOrEqual(16000 - B.floors.length);
        expect(line(B, 'tower').pass).toBe(true);
        expect(B.notes.join(' ')).not.toContain('minimum floor');
      });

      it('floors never overhang the floor below and shrink or stay equal going up', () => {
        for (const d of [A, B]) {
          for (let i = 1; i < d.floors.length; i++) {
            expect(d.floors[i]!.areaM2).toBeLessThanOrEqual(d.floors[i - 1]!.areaM2);
            const below = boundsM(d.floors[i - 1]!.footprint);
            const above = boundsM(d.floors[i]!.footprint);
            expect(above.minY).toBeGreaterThanOrEqual(below.minY - 0.01);
            expect(above.minX).toBeGreaterThanOrEqual(below.minX - 0.01);
            expect(above.maxX).toBeLessThanOrEqual(below.maxX + 0.01);
            expect(above.maxY).toBeLessThanOrEqual(below.maxY + 0.01);
          }
        }
      });
    });
  }

  it('B on a 12 m road no longer ends in slivers: its top floors are at least 400 m2', () => {
    const { B } = designs(run(rectangle(40, 50), south(12)));
    expect(Math.min(...B.floors.map((f) => f.areaM2))).toBeGreaterThanOrEqual(400);
  });

  it('A drops a floor that the height plane cuts under 400 m2', () => {
    // On a 6 m road the 1,400 m2 plate is cut by the height plane, so no sliver is drawn above it.
    const { A } = designs(run(rectangle(40, 50), south(6)));
    expect(A.floors.every((f) => f.areaM2 >= 400)).toBe(true);
  });

  it('when even the largest plate cannot reach the target, B shows what it reaches with a note, and the floor-area line passes', () => {
    const { B } = designs(run(rectangle(60, 22), south(10)));
    expect(B.totalFloorAreaM2).toBeLessThan(8 * 60 * 22);
    for (const f of B.floors) expect(f.areaM2).toBeGreaterThanOrEqual(400);
    const note = B.notes.find((n) => n.includes('minimum floor'));
    expect(note).toBeDefined();
    expect(note).toContain(B.totalFloorAreaM2.toLocaleString('en-US'));
    expect(line(B, 'tower').pass).toBe(true);
    expect(B.floors.reduce((s, f) => s + f.areaM2, 0)).toBe(B.totalFloorAreaM2);
  });

  it('a plot too small for a 400 m2 floor gives no floors and a clear reason, not a sliver', () => {
    const ok = expectOk(run(rectangle(20, 30), south(12)));
    for (const r of [ok.regimes.A, ok.regimes.B]) {
      expect(r.design.floors).toEqual([]);
      expect(r.design.pass).toBe(false);
    }
  });

  it('checklist: the buildable-area line reads naturally and no longer says "1 m²"', () => {
    const { A, B } = designs(run(rectangle(40, 50), south(12)));
    for (const d of [A, B]) {
      const l = line(d, 'buildable-area');
      expect(l.label).not.toContain('1 m²');
      expect(l.label).toContain('400 m²');
      expect(l.required).toEqual({ comparator: '>=', value: 400, unit: 'm2' });
      expect(l.achieved.value).toBeGreaterThanOrEqual(400);
      expect(l.pass).toBe(true);
    }
  });
});

/** Summed polygon area of a design's floor footprints, measured from the drawn geometry. */
const measuredTotalM2 = (d: Design): number => d.floors.reduce((s, f) => s + areaOfM2(f.footprint), 0);

describe('drawn floors respect F <= 8A (measured geometry)', () => {
  const lPlot = plotFromMetres(TEST_ORIGIN, [
    [0, 0],
    [60, 0],
    [60, 30],
    [30, 30],
    [30, 60],
    [0, 60],
  ]);
  const cases: [string, ReturnType<typeof run>, number][] = [
    ['P1 on an 8 m road', run(rectangle(40, 50), south(8)), 16000],
    ['P1 on a 12 m road', run(rectangle(40, 50), south(12)), 16000],
    [
      'the L-plot with 8 m and 16 m roads',
      run(lPlot, [
        { edgeIndex: 0, widthM: 8 },
        { edgeIndex: 5, widthM: 16 },
      ]),
      8 * 2700,
    ],
  ];
  for (const [name, result, limit] of cases) {
    it(`${name}: the measured footprint sum is at most 8A, within 1 m2 per floor of the reported total`, () => {
      const ok = expectOk(result);
      expect(8 * ok.plot.areaM2).toBeCloseTo(limit, 1);
      for (const d of [ok.regimes.A.design, ok.regimes.B.design]) {
        const measured = measuredTotalM2(d);
        expect(measured).toBeLessThanOrEqual(8 * ok.plot.areaM2 + 0.01);
        expect(d.totalFloorAreaM2).toBeLessThanOrEqual(measured + 1e-6);
        expect(measured - d.totalFloorAreaM2).toBeLessThan(d.floors.length);
        for (const f of d.floors) {
          expect(areaOfM2(f.footprint) - f.areaM2).toBeGreaterThanOrEqual(-1e-6);
          expect(areaOfM2(f.footprint) - f.areaM2).toBeLessThan(1);
        }
      }
    });
  }

  it('the 30,000 m2 road cap also bounds the drawn geometry', () => {
    const { B } = designs(run(rectangle(50, 100), south(12)));
    expect(measuredTotalM2(B)).toBeLessThanOrEqual(30000 + 0.01);
  });
});

describe('notes and flags', () => {
  it('a plot with buildable area but no 400 m2 floor sets tooSmallForMinFloor, with no capped or limit note', () => {
    // 10 m x 20 m: Design A keeps 4 m x 14 m after its 3 m setbacks, far under 400 m2.
    const ok = expectOk(run(rectangle(10, 20), south(12)));
    expect(ok.regimes.A.envelope.buildable).toBe(true);
    expect(ok.regimes.A.design.floors).toEqual([]);
    expect(ok.regimes.A.design.tooSmallForMinFloor).toBe(true);
    for (const r of [ok.regimes.A, ok.regimes.B]) {
      expect(r.design.notes.join(' ')).not.toMatch(/capped|limit this tower/);
    }
  });

  it('a plot with no buildable area at all does not set tooSmallForMinFloor', () => {
    // Design B's 6 m setbacks consume the whole 10 m width.
    const ok = expectOk(run(rectangle(10, 20), south(12)));
    expect(ok.regimes.B.envelope.buildable).toBe(false);
    expect(ok.regimes.B.design.tooSmallForMinFloor).toBeUndefined();
  });

  it('a normal design does not set tooSmallForMinFloor', () => {
    const { A, B } = designs(run(rectangle(40, 50), south(12)));
    expect(A.tooSmallForMinFloor).toBeUndefined();
    expect(B.tooSmallForMinFloor).toBeUndefined();
  });

  it('the buildable-area reason says the area is left after the setbacks only', () => {
    const ok = expectOk(run(rectangle(20, 30), south(12)));
    const l = ok.regimes.A.design.checklist.find((c) => c.ruleId === 'buildable-area')!;
    expect(l.pass).toBe(false);
    expect(l.reason).toContain('left after the setbacks.');
    expect(l.reason).not.toContain('open-space');
  });

  it('user-facing strings use the multiplication sign, not "x"', () => {
    const { A, B } = designs(run(rectangle(40, 50), south(12)));
    for (const d of [A, B]) for (const c of d.checklist) expect(`${c.label} ${c.reason ?? ''}`).not.toMatch(/\dx|\bx\b/);
    expect(line(A, 'far').label).toContain('8 × plot area');
  });

  it('the height-plane line is a margin: at least 0, positive when under the limit, and never -0', () => {
    for (const road of [6, 12, 20]) {
      const { A, B } = designs(run(rectangle(40, 50), south(road)));
      for (const d of [A, B]) {
        const l = line(d, 'height-plane');
        expect(l.label).toContain('Margin under the height limit');
        expect(l.required).toEqual({ comparator: '>=', value: 0, unit: 'm' });
        expect(l.achieved.value).toBeGreaterThanOrEqual(0);
        expect(Object.is(l.achieved.value, -0)).toBe(false);
        expect(l.pass).toBe(true);
      }
    }
  });
});
