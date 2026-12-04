import { describe, expect, it } from 'vitest';
import { evaluate } from './index';
import type { BuildingType, Envelope, EnvelopeStage, EnvelopeStageId } from './index';
import { AWKWARD_PLOTS, areaOfM2, expectOk, p1, rectangle, run } from './test-helpers';

const IDS: EnvelopeStageId[] = ['plot', 'building-line', 'setbacks', 'height-plane', 'far-cap'];
const LABELS = ['Plot', 'Road building line', 'Setbacks', 'Height plane', 'Floor-area cap'];

function stagesOf(envelope: Envelope): EnvelopeStage[] {
  if (!envelope.stages) throw new Error('evaluate left the stages out');
  return envelope.stages;
}

function stage(stages: EnvelopeStage[], id: EnvelopeStageId): EnvelopeStage {
  const found = stages.find((s) => s.id === id);
  if (!found) throw new Error(`no ${id} stage`);
  return found;
}

describe('envelope stages on plot P1 (40 m x 50 m, 40 m side on a 12 m road)', () => {
  const result = expectOk(p1(12));
  const a = stagesOf(result.regimes.A.envelope);
  const b = stagesOf(result.regimes.B.envelope);

  it('comes in five stages in a fixed order with the stepper labels, for both regimes', () => {
    for (const stages of [a, b]) {
      expect(stages.map((s) => s.id)).toEqual(IDS);
      expect(stages.map((s) => s.label)).toEqual(LABELS);
    }
  });

  it('AC-51: the plot stage is the plot, 2,000 m2, with no blocks', () => {
    for (const stages of [a, b]) {
      const plot = stage(stages, 'plot');
      expect(plot.groundAreaM2).toBeCloseTo(2000, 3);
      expect(areaOfM2(plot.outline)).toBeCloseTo(2000, 3);
      expect(plot.blocks).toEqual([]);
      expect(plot.removed).toBeUndefined();
    }
  });

  it('AC-52: the building line removes 48 m2 (1.2 m x 40 m), the same ground for both regimes, as one prism', () => {
    for (const stages of [a, b]) {
      const line = stage(stages, 'building-line');
      expect(line.groundAreaM2).toBeCloseTo(1952, 3);
      expect(line.removed?.unit).toBe('m2');
      expect(line.removed?.value).toBeCloseTo(48, 3);
      expect(areaOfM2(line.outline)).toBeCloseTo(1952, 3);
      expect(line.blocks).toHaveLength(1);
      expect(line.blocks[0]!.baseM).toBe(0);
      expect(line.blocks[0]!.footprint).toEqual(line.outline);
    }
    expect(stage(a, 'building-line').outline).toEqual(stage(b, 'building-line').outline);
  });

  it('AC-53: the setbacks remove 888 m2 for Design B (1,952 to 1,064) and 456 m2 for Design A (1,952 to 1,496)', () => {
    const setbacksB = stage(b, 'setbacks');
    expect(setbacksB.groundAreaM2).toBeCloseTo(1064, 3);
    expect(setbacksB.removed?.value).toBeCloseTo(888, 3);
    const setbacksA = stage(a, 'setbacks');
    expect(setbacksA.groundAreaM2).toBeCloseTo(1496, 3);
    expect(setbacksA.removed?.value).toBeCloseTo(456, 3);
    expect(setbacksA.outline).toEqual(result.regimes.A.envelope.setbackOutline);
    expect(setbacksB.outline).toEqual(result.regimes.B.envelope.setbackOutline);
  });

  it('the setback and building-line prisms rise to the height of the final envelope, at least 3 m', () => {
    const topB = Math.max(...result.regimes.B.envelope.blocks.map((blk) => blk.topM));
    const topA = Math.max(...result.regimes.A.envelope.blocks.map((blk) => blk.topM));
    expect(stage(b, 'building-line').blocks[0]!.topM).toBe(topB);
    expect(stage(b, 'setbacks').blocks[0]!.topM).toBe(topB);
    expect(stage(a, 'setbacks').blocks[0]!.topM).toBe(topA);
    expect(topA).toBe(21);
  });

  it('AC-54: the height plane at the front face is 36 m for Design B and 30 m for Design A (the 23 m cap is in the blocks), with a volume', () => {
    const planeB = stage(b, 'height-plane');
    expect(planeB.frontHeightM).toBe(36);
    expect(planeB.volumeM3).toBeGreaterThan(0);
    expect(planeB.blocks).toEqual(result.regimes.B.envelope.blocks);
    expect(planeB.removed).toBeUndefined();
    const planeA = stage(a, 'height-plane');
    expect(planeA.frontHeightM).toBe(30);
    expect(Math.max(...planeA.blocks.map((blk) => blk.topM))).toBeLessThan(23);
  });

  it('the height-plane volume is the sum of every block footprint times its height', () => {
    for (const id of ['A', 'B'] as const) {
      const envelope = result.regimes[id].envelope;
      const expected = envelope.blocks.reduce((sum, blk) => sum + areaOfM2(blk.footprint) * (blk.topM - blk.baseM), 0);
      expect(stage(stagesOf(envelope), 'height-plane').volumeM3).toBeCloseTo(expected, 1);
    }
  });

  it('AC-55: the floor-area cap removes capacity minus limit when that is positive', () => {
    const capA = stage(a, 'far-cap');
    expect(capA.capacityM2).toBe(10472); // 7 steps of 1,496 m2
    expect(capA.limitM2).toBe(10000);
    expect(capA.removed).toEqual({ value: 472, unit: 'm2' });
    const capB = stage(b, 'far-cap');
    expect(capB.limitM2).toBe(16000);
    expect(capB.capacityM2).toBeGreaterThan(16000);
    expect(capB.removed).toEqual({ value: capB.capacityM2! - 16000, unit: 'm2' });
  });

  it('the last stage carries the envelope blocks exactly', () => {
    for (const id of ['A', 'B'] as const) {
      const envelope = result.regimes[id].envelope;
      expect(stagesOf(envelope)[4]!.blocks).toEqual(envelope.blocks);
      expect(stagesOf(envelope)[4]!.outline).toEqual(envelope.setbackOutline);
    }
  });

  it('is plain JSON data', () => {
    expect(JSON.parse(JSON.stringify(result.regimes.B.envelope.stages))).toEqual(b);
  });
});

describe('floor-area cap figures (AC-55)', () => {
  it('is absent when the envelope holds less than the limit (14 m x 150 m strip, Design A)', () => {
    const result = expectOk(run(rectangle(14, 150), [{ edgeIndex: 0, widthM: 12 }]));
    const cap = stage(stagesOf(result.regimes.A.envelope), 'far-cap');
    expect(cap.capacityM2).toBeLessThan(cap.limitM2!);
    expect(cap.removed).toBeUndefined();
  });

  it('is capacity minus limit when the envelope holds more, for both types and both regimes', () => {
    for (const type of ['condominium', 'office'] as BuildingType[]) {
      const result = expectOk(p1(12, type));
      for (const id of ['A', 'B'] as const) {
        const cap = stage(stagesOf(result.regimes[id].envelope), 'far-cap');
        expect(cap.capacityM2).toBeGreaterThan(cap.limitM2!);
        expect(cap.removed?.value).toBe(cap.capacityM2! - cap.limitM2!);
      }
    }
  });

  it('uses the mid-rise limit for Design A, 8 x plot area for Design B and 30,000 m2 for a narrow-road tower on a large plot', () => {
    const large = expectOk(run(rectangle(100, 100), [{ edgeIndex: 0, widthM: 12 }]));
    expect(stage(stagesOf(large.regimes.A.envelope), 'far-cap').limitM2).toBe(10000);
    expect(stage(stagesOf(large.regimes.B.envelope), 'far-cap').limitM2).toBe(30000);
    const small = expectOk(p1(12));
    expect(stage(stagesOf(small.regimes.B.envelope), 'far-cap').limitM2).toBe(16000);
  });

  it('an office on a road under 12 m is limited to 5,000 m2 in both regimes; a condominium is not', () => {
    const office = expectOk(p1(8, 'office'));
    const condo = expectOk(p1(8, 'condominium'));
    for (const id of ['A', 'B'] as const) {
      const cap = stage(stagesOf(office.regimes[id].envelope), 'far-cap');
      expect(cap.limitM2).toBe(5000);
      expect(cap.removed?.value).toBe(cap.capacityM2! - 5000);
      expect(stage(stagesOf(condo.regimes[id].envelope), 'far-cap').limitM2).toBeGreaterThan(5000);
    }
  });
});

describe('stages without a buildable regime (AC-58)', () => {
  const result = expectOk(run(rectangle(5, 400), [{ edgeIndex: 0, widthM: 12 }]));

  it('keeps five stages; the plot and building line still show, the later stages are empty', () => {
    for (const id of ['A', 'B'] as const) {
      const envelope = result.regimes[id].envelope;
      expect(envelope.buildable).toBe(false);
      const stages = stagesOf(envelope);
      expect(stages.map((s) => s.id)).toEqual(IDS);
      expect(stage(stages, 'plot').groundAreaM2).toBeCloseTo(2000, 3);
      expect(stage(stages, 'building-line').removed?.value).toBeCloseTo(6, 3);
      for (const later of ['setbacks', 'height-plane', 'far-cap'] as const) {
        expect(stage(stages, later).outline).toEqual([]);
        expect(stage(stages, later).blocks).toEqual([]);
        expect(stage(stages, later).groundAreaM2).toBe(0);
      }
      expect(stage(stages, 'setbacks').removed?.value).toBeCloseTo(1994, 3);
      expect(stage(stages, 'height-plane').frontHeightM).toBeUndefined();
      expect(stage(stages, 'far-cap').removed).toBeUndefined();
      expect(stages[4]!.blocks).toEqual(envelope.blocks);
    }
  });
});

describe('stages on every awkward plot and both building types', () => {
  const plots = [
    ...AWKWARD_PLOTS.map((p) => ({ name: p.name, plot: p.plot, roads: p.roads })),
    { name: 'P1 corner roads', plot: rectangle(40, 50), roads: [{ edgeIndex: 0, widthM: 12 }, { edgeIndex: 1, widthM: 8 }] },
  ];
  for (const { name, plot, roads } of plots) {
    for (const type of ['condominium', 'office'] as BuildingType[]) {
      it(`${name}, ${type}: five ordered stages, ground never grows, last blocks equal the envelope's`, () => {
        const result = expectOk(run(plot, roads, type));
        for (const id of ['A', 'B'] as const) {
          const envelope = result.regimes[id].envelope;
          const stages = stagesOf(envelope);
          expect(stages.map((s) => s.id)).toEqual(IDS);
          expect(stages[4]!.blocks).toEqual(envelope.blocks);
          const ground = stages.map((s) => s.groundAreaM2);
          for (let i = 1; i < ground.length; i++) expect(ground[i]!).toBeLessThanOrEqual(ground[i - 1]! + 1e-6);
          for (const s of stages) expect(Math.abs(areaOfM2(s.outline) - s.groundAreaM2)).toBeLessThan(0.01);
        }
      });
    }
  }
});

describe('invalid input', () => {
  it('an invalid plot or a plot without a road returns no stages and does not throw', () => {
    const invalid = evaluate({ plot: [[100.56, 13.73], [100.57, 13.73]], roads: [], buildingType: 'condominium' });
    expect(invalid.status).toBe('invalid');
    const noRoad = run(rectangle(40, 50), []);
    expect(noRoad.status).toBe('needs-road');
    expect(JSON.stringify(noRoad)).not.toContain('"stages"');
  });

  it('a building type from outside the typed code falls back without throwing, and still fills stages', () => {
    const result = expectOk(run(rectangle(40, 50), [{ edgeIndex: 0, widthM: 12 }], 'warehouse' as unknown as BuildingType));
    expect(stagesOf(result.regimes.A.envelope)).toHaveLength(5);
  });
});
