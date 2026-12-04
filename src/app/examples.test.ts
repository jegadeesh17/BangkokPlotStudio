import { describe, expect, it } from 'vitest';
import { evaluate } from '../rules';
import type { EvaluateResult, LngLat, Ring } from '../rules';
import { EXAMPLES, findExample } from './examples';
import { appReducer, INITIAL_APP_STATE } from './store';

const METRES_PER_DEGREE_LAT = 110_574;

function evaluateExample(id: string): Extract<EvaluateResult, { status: 'ok' }> {
  const example = findExample(id);
  if (!example) throw new Error(`no example ${id}`);
  const result = evaluate({ plot: example.vertices, roads: example.roads.map((r) => ({ edgeIndex: r.edgeIndex, widthM: r.widthM })), buildingType: 'condominium' });
  if (result.status !== 'ok') throw new Error(`example ${id} gave ${result.status}`);
  return result;
}

function edgeLengthM(a: LngLat, b: LngLat): number {
  const dx = (b[0] - a[0]) * 111_320 * Math.cos((a[1] * Math.PI) / 180);
  const dy = (b[1] - a[1]) * METRES_PER_DEGREE_LAT;
  return Math.hypot(dx, dy);
}

/** Interior angle at vertex i, in degrees. */
function cornerAngle(ring: Ring, i: number): number {
  const n = ring.length;
  const here = ring[i];
  const before = ring[(i + n - 1) % n];
  const after = ring[(i + 1) % n];
  const kx = 111_320 * Math.cos((here[1] * Math.PI) / 180);
  const a = [(before[0] - here[0]) * kx, (before[1] - here[1]) * METRES_PER_DEGREE_LAT];
  const b = [(after[0] - here[0]) * kx, (after[1] - here[1]) * METRES_PER_DEGREE_LAT];
  const cos = (a[0] * b[0] + a[1] * b[1]) / (Math.hypot(a[0], a[1]) * Math.hypot(b[0], b[1]));
  return (Math.acos(Math.max(-1, Math.min(1, cos))) * 180) / Math.PI;
}

describe('example plots', () => {
  // AC-70: three examples, named as the control shows them.
  it('AC-70 offers "Regular plot", "Corner plot" and "Narrow road"', () => {
    expect(EXAMPLES.map((e) => e.label)).toEqual(['Regular plot', 'Corner plot', 'Narrow road']);
  });

  // AC-71: each example lies wholly inside the zone, so no outside-zone warning.
  it.each(EXAMPLES.map((e) => e.id))('AC-71 the %s example is inside zone ย.10-7 and gives no warning', (id) => {
    const result = evaluateExample(id);
    expect(result.plot.outsideZone).toBe(false);
    expect(result.warnings).toEqual([]);
  });

  // AC-72
  it('AC-72 the regular plot is a rectangle with a road edge of at least 12 m on a road of at least 12 m, and both designs are generated', () => {
    const example = findExample('regular')!;
    expect(example.vertices).toHaveLength(4);
    const road = example.roads[0];
    expect(road.widthM).toBeGreaterThanOrEqual(12);
    expect(edgeLengthM(example.vertices[road.edgeIndex], example.vertices[(road.edgeIndex + 1) % 4])).toBeGreaterThanOrEqual(12);
    angles(example.vertices).forEach((angle) => expect(angle).toBeCloseTo(90, 1));
    const result = evaluateExample('regular');
    expect(result.regimes.A.design.floors.length).toBeGreaterThan(0);
    expect(result.regimes.B.design.floors.length).toBeGreaterThan(0);
  });

  // AC-73
  it('AC-73 the corner plot has five or more vertices, a corner that is not square, and two roads of different widths', () => {
    const example = findExample('corner')!;
    expect(example.vertices.length).toBeGreaterThanOrEqual(5);
    expect(angles(example.vertices).some((angle) => Math.abs(angle - 90) > 1)).toBe(true);
    expect(example.roads).toHaveLength(2);
    expect(new Set(example.roads.map((r) => r.widthM)).size).toBe(2);
    expect(evaluateExample('corner').rules.find((r) => r.id === 'building-line')).toBeDefined();
  });

  // AC-74
  it('AC-74 the narrow-road plot is on a road under 10 m, Design B fails its access line with a reason and Design A is generated', () => {
    expect(findExample('narrow')!.roads[0].widthM).toBeLessThan(10);
    const result = evaluateExample('narrow');
    const access = result.regimes.B.design.checklist.find((c) => c.ruleId === 'tower-access');
    expect(access?.pass).toBe(false);
    expect(access?.reason).toEqual(expect.any(String));
    expect(result.regimes.B.design.pass).toBe(false);
    expect(result.regimes.A.design.floors.length).toBeGreaterThan(0);
  });

  it('finds an example by id and returns nothing for an unknown id', () => {
    expect(findExample('corner')?.label).toBe('Corner plot');
    expect(findExample('nope')).toBeUndefined();
  });

  // AC-71: loading replaces the plot, closes it, and keeps the building type.
  it('AC-71 every example loads as a closed plot with its roads, widths filled in', () => {
    for (const example of EXAMPLES) {
      const state = appReducer(INITIAL_APP_STATE, { type: 'loadPlot', vertices: example.vertices, roads: example.roads });
      expect(state.editor.closed).toBe(true);
      expect(state.editor.roads.map((r) => [r.edgeIndex, r.widthM])).toEqual(example.roads.map((r) => [r.edgeIndex, r.widthM]));
      expect(state.editor.roads.every((r) => r.error === null && !r.suggested)).toBe(true);
    }
  });
});

function angles(ring: Ring): number[] {
  return ring.map((_, i) => cornerAngle(ring, i));
}
