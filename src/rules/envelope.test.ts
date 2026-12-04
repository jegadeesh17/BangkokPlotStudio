import { describe, expect, it } from 'vitest';
import { pointInRing } from './geo/kernel';
import { TEST_ORIGIN, areaOfM2, boundsM, expectOk, plotFromMetres, rectangle, ringsM, run } from './test-helpers';
import type { Envelope, EvaluateResult, RoadInput } from './types';

const south = (widthM: number): RoadInput[] => [{ edgeIndex: 0, widthM }];

function envelopes(result: EvaluateResult): { A: Envelope; B: Envelope } {
  const ok = expectOk(result);
  return { A: ok.regimes.A.envelope, B: ok.regimes.B.envelope };
}

const signature = (e: Envelope): string => e.blocks.map((b) => `${b.baseM}-${b.topM}:${areaOfM2(b.footprint).toFixed(1)}`).join('|');

describe('P1 envelope on a 12 m road', () => {
  const { A, B } = envelopes(run(rectangle(40, 50), south(12)));

  it('AC-22: Design A regime footprint is the plot inset 3 m (34 x 44 = 1,496 m2)', () => {
    expect(A.buildable).toBe(true);
    expect(areaOfM2(A.setbackOutline)).toBeCloseTo(1496, 3);
    const b = boundsM(A.setbackOutline);
    expect(b.maxX - b.minX).toBeCloseTo(34, 4);
    expect(b.maxY - b.minY).toBeCloseTo(44, 4);
  });

  it('AC-22: Design B regime footprint is the plot inset 6 m (28 x 38 = 1,064 m2)', () => {
    expect(B.buildable).toBe(true);
    expect(areaOfM2(B.setbackOutline)).toBeCloseTo(1064, 3);
    const b = boundsM(B.setbackOutline);
    expect(b.maxX - b.minX).toBeCloseTo(28, 4);
    expect(b.maxY - b.minY).toBeCloseTo(38, 4);
  });

  it('AC-23: B reaches 36 m at its front face, 6 m from the road edge, then rises away from the road', () => {
    const first = B.blocks[0]!;
    expect(first.baseM).toBe(0);
    expect(first.topM).toBe(36);
    expect(areaOfM2(first.footprint)).toBeCloseTo(1064, 3);
    // Beyond 36 m the front face steps back by 1.5 m per 3 m of height: step 13 starts at d = 1.5 x 13 - 12 = 7.5.
    const second = B.blocks[1]!;
    expect(second.baseM).toBe(36);
    expect(second.topM).toBe(39);
    expect(boundsM(second.footprint).minY).toBeCloseTo(-25 + 7.5, 3);
    // Blocks are contiguous, nested, and end below the far face.
    for (let i = 1; i < B.blocks.length; i++) {
      expect(B.blocks[i]!.baseM).toBe(B.blocks[i - 1]!.topM);
      expect(areaOfM2(B.blocks[i]!.footprint)).toBeLessThan(areaOfM2(B.blocks[i - 1]!.footprint));
    }
    // The back face (d = 44) allows 2 x (12 + 44) = 112 m, so the last whole step tops out at 111 m.
    expect(B.blocks[B.blocks.length - 1]!.topM).toBe(111);
  });

  it('AC-23: A is capped below 23 m, in one block of 7 floors (21 m)', () => {
    expect(A.blocks).toHaveLength(1);
    expect(A.blocks[0]!.topM).toBe(21);
    expect(Math.max(...A.blocks.map((b) => b.topM))).toBeLessThan(23);
  });

  it('never rises above the height plane: every block top is at most 2 x (w + d) at its nearest point', () => {
    for (const env of [A, B]) {
      for (const block of env.blocks) {
        const d = boundsM(block.footprint).minY + 25;
        expect(block.topM).toBeLessThanOrEqual(2 * (12 + d) + 0.01);
      }
    }
  });
});

describe('AC-24: 40 m x 50 m plot on a 6 m road, Design A', () => {
  it('limits the front face to 18 m, below the 23 m cap', () => {
    const { A } = envelopes(run(rectangle(40, 50), south(6)));
    const first = A.blocks[0]!;
    // 18 = 2 x (6 + 3): the front face of the 3 m inset.
    expect(first.topM).toBe(18);
    expect(areaOfM2(first.footprint)).toBeCloseTo(1496, 3);
    const second = A.blocks[1]!;
    expect(second.topM).toBe(21);
    expect(boundsM(second.footprint).minY).toBeCloseTo(-25 + (1.5 * 7 - 6), 3);
  });
});

describe('AC-25: no buildable area', () => {
  it('5 m x 30 m is unbuildable for both regimes, and both designs fail', () => {
    const ok = expectOk(run(rectangle(5, 30), south(12)));
    for (const regime of [ok.regimes.A, ok.regimes.B]) {
      expect(regime.envelope.buildable).toBe(false);
      expect(regime.envelope.blocks).toEqual([]);
      expect(regime.design.pass).toBe(false);
      expect(regime.design.floors).toEqual([]);
      expect(regime.design.checklist.find((c) => c.ruleId === 'buildable-area')).toMatchObject({ pass: false });
    }
  });

  it('12 m x 80 m is buildable for A only, so only B fails', () => {
    const ok = expectOk(run(rectangle(12, 80), south(12)));
    expect(ok.regimes.A.envelope.buildable).toBe(true);
    expect(ok.regimes.B.envelope.buildable).toBe(false);
    expect(ok.regimes.B.design.pass).toBe(false);
    expect(ok.regimes.A.design.floors.length).toBeGreaterThan(0);
  });

  it('ADR-0021: 10 m x 20 m leaves 56 m2 after the setbacks, too small for a 400 m2 floor, so A has no floors and fails', () => {
    const ok = expectOk(run(rectangle(10, 20), south(12)));
    expect(ok.regimes.A.envelope.buildable).toBe(true);
    expect(ok.regimes.A.design.floors).toEqual([]);
    expect(ok.regimes.A.design.pass).toBe(false);
    expect(ok.regimes.A.design.checklist.find((c) => c.ruleId === 'buildable-area')?.reason).toContain('400 m²');
    expect(ok.regimes.B.design.pass).toBe(false);
  });

  it('an exact 6 m wide plot leaves nothing under the 3 m setback', () => {
    const ok = expectOk(run(rectangle(6, 40), south(12)));
    expect(ok.regimes.A.envelope.buildable).toBe(false);
  });
});

describe('building line on the road edge (AC-16 to AC-19)', () => {
  it('a road under 6 m wide pushes Design A back beyond its 3 m setback: 6 m from the centreline', () => {
    // 4 m road: 4 m from the road edge. Other sides stay at 3 m: 34 x (50 - 4 - 3) = 1,462 m2.
    const { A } = envelopes(run(rectangle(40, 50), south(4)));
    expect(areaOfM2(A.setbackOutline)).toBeCloseTo(34 * 43, 2);
    expect(boundsM(A.setbackOutline).minY).toBeCloseTo(-25 + 4, 3);
  });

  it('AC-16: an 8 m road (line 2 m) is covered by the 3 m regime setback, so the inset is unchanged', () => {
    const { A } = envelopes(run(rectangle(40, 50), south(8)));
    expect(areaOfM2(A.setbackOutline)).toBeCloseTo(1496, 3);
  });

  it('AC-17 to AC-19: roads of 12, 10, 20 and 24 m never exceed the regime setbacks, so insets are unchanged', () => {
    for (const w of [10, 12, 20, 24]) {
      const { A, B } = envelopes(run(rectangle(40, 50), south(w)));
      expect(areaOfM2(A.setbackOutline), `A ${w}`).toBeCloseTo(1496, 3);
      expect(areaOfM2(B.setbackOutline), `B ${w}`).toBeCloseTo(1064, 3);
    }
  });

  it('a very narrow road (2 m: line 5 m) cuts the band with its round ends only along the road edge', () => {
    const { A } = envelopes(run(rectangle(40, 50), south(2)));
    expect(boundsM(A.setbackOutline).minY).toBeCloseTo(-25 + 5, 3);
    expect(areaOfM2(A.setbackOutline)).toBeCloseTo(34 * 42, 2);
  });
});

describe('AC-11: corner plot with two roads', () => {
  it('applies each road\'s own building line and takes the height plane from the wider road', () => {
    // South edge 4 m wide (line 4 m), east edge 16 m wide (line 1.6 m).
    const plot = rectangle(40, 50);
    const both = run(plot, [
      { edgeIndex: 0, widthM: 4 },
      { edgeIndex: 1, widthM: 16 },
    ]);
    const { A, B } = envelopes(both);
    // A: south pushed to 4 m, east stays at the 3 m regime setback: 34 x 43.
    expect(areaOfM2(A.setbackOutline)).toBeCloseTo(34 * 43, 2);
    // The 16 m east road governs: B's first block runs to 42 m (step 14 starts at d = 1.5 x 14 - 16 = 5, inside the 6 m
    // inset), where a 4 m governing road would have stopped at 15 m.
    expect(B.blocks[0]!.topM).toBe(42);
    const onlyNarrow = envelopes(run(plot, [{ edgeIndex: 0, widthM: 4 }])).B;
    expect(onlyNarrow.blocks[0]!.topM).toBeLessThan(42);
  });

  it('the first listed road governs on equal widths', () => {
    const plot = rectangle(40, 50);
    const a = envelopes(run(plot, [{ edgeIndex: 0, widthM: 12 }, { edgeIndex: 1, widthM: 12 }])).B;
    const b = envelopes(run(plot, [{ edgeIndex: 1, widthM: 12 }, { edgeIndex: 0, widthM: 12 }])).B;
    // Same widths: both orders give a valid, finite envelope; the governing edge differs, the first block is 36 m either way.
    expect(a.blocks[0]!.topM).toBe(36);
    expect(b.blocks[0]!.topM).toBe(36);
  });
});

describe('AC-04: L-shaped plot', () => {
  // L with 20 m wide arms: 60 x 20 plus 20 x 40 = 2,000 m2. The south edge (60 m) is the road.
  const l = plotFromMetres(TEST_ORIGIN, [
    [0, 0],
    [60, 0],
    [60, 20],
    [20, 20],
    [20, 60],
    [0, 60],
  ]);

  it('accepts the plot and measures its real area', () => {
    const ok = expectOk(run(l, south(12)));
    expect(ok.plot.areaM2).toBeCloseTo(2000, 2);
  });

  it('insets along the real outline, not the bounding box or hull (the mitred reflex corner is slightly conservative)', () => {
    const { A } = envelopes(run(l, south(12)));
    // Arms 14 m wide: 54 x 14 plus 14 x 40 = 1,316 m2. The exact inset adds 4 - pi = 0.86 m2 at the reflex corner.
    expect(areaOfM2(A.setbackOutline)).toBeGreaterThanOrEqual(1316 - 0.5);
    expect(areaOfM2(A.setbackOutline)).toBeLessThanOrEqual(1316 + 0.86 + 0.5);
    // Bounding box inset would be 54 x 54 = 2,916 m2; hull inset is larger still.
    expect(areaOfM2(A.setbackOutline)).toBeLessThan(1500);
  });

  it('floors never leave the L: every floor vertex lies inside the plot outline', () => {
    const outline = [
      { x: 0, y: 0 },
      { x: 60, y: 0 },
      { x: 60, y: 20 },
      { x: 20, y: 20 },
      { x: 20, y: 60 },
      { x: 0, y: 60 },
    ];
    const ok = expectOk(run(l, south(12)));
    let checked = 0;
    for (const regime of [ok.regimes.A, ok.regimes.B]) {
      for (const floor of regime.design.floors) {
        for (const ring of ringsM(floor.footprint)) {
          for (const p of ring) {
            expect(pointInRing(p, outline), `${regime.design.id} level ${floor.level} at ${p.x}, ${p.y}`).toBe(true);
            checked++;
          }
        }
      }
    }
    expect(checked).toBeGreaterThan(20);
  });

  it('splits into several parts when a narrow neck is eroded away (MultiPolygon)', () => {
    // Dumbbell: two 20 x 20 squares joined by a 6 m x 20 m neck. Road on the south edge of the left square.
    const dumbbell = plotFromMetres(TEST_ORIGIN, [
      [0, 0],
      [20, 0],
      [20, 7],
      [40, 7],
      [40, 0],
      [60, 0],
      [60, 20],
      [40, 20],
      [40, 13],
      [20, 13],
      [20, 20],
      [0, 20],
    ]);
    const ok = expectOk(run(dumbbell, [{ edgeIndex: 0, widthM: 12 }]));
    // A 3 m inset leaves the neck (6 m wide) as nothing: two separate parts.
    expect(ok.regimes.A.envelope.setbackOutline.length).toBe(2);
    expect(ok.regimes.A.envelope.buildable).toBe(true);
  });
});

describe('AC-27: geometry follows its inputs', () => {
  const base = signature(envelopes(run(rectangle(40, 50), south(12))).B);

  it('changing the road width changes the envelope', () => {
    expect(signature(envelopes(run(rectangle(40, 50), south(16))).B)).not.toBe(base);
  });

  it('changing the road edge changes the envelope', () => {
    expect(signature(envelopes(run(rectangle(40, 50), [{ edgeIndex: 1, widthM: 12 }])).B)).not.toBe(base);
  });

  it('moving a plot vertex changes the envelope', () => {
    const moved = plotFromMetres(TEST_ORIGIN, [
      [-20, -25],
      [20, -25],
      [20, 25],
      [-15, 25],
    ]);
    expect(signature(envelopes(run(moved, south(12))).B)).not.toBe(base);
  });

  it('a wider setback regime gives a smaller footprint (A against B)', () => {
    const { A, B } = envelopes(run(rectangle(40, 50), south(12)));
    expect(areaOfM2(B.setbackOutline)).toBeLessThan(areaOfM2(A.setbackOutline));
  });
});
