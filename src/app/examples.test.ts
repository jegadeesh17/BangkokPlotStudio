import { describe, expect, it } from 'vitest';
import { evaluate } from '../rules';
import type { EvaluateResult, LngLat, Ring } from '../rules';
import { EXAMPLES, exampleSiteProblems, findExample, NO_ROAD_LINES_PROBLEM } from './examples';
import type { ExamplePlot } from './examples';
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

// AC-93: the site check, with fake road lines and building outlines around a 40 m by 50 m plot whose south edge is its road edge.
describe('exampleSiteProblems', () => {
  const ORIGIN: LngLat = [100.565, 13.727];
  const at = ([x, y]: readonly [number, number]): LngLat => [
    ORIGIN[0] + x / (111_320 * Math.cos((ORIGIN[1] * Math.PI) / 180)),
    ORIGIN[1] + y / METRES_PER_DEGREE_LAT,
  ];
  const ring = (points: [number, number][]): Ring => points.map(at);
  const site: ExamplePlot = {
    id: 'regular',
    label: 'Test plot',
    vertices: ring([[0, 0], [40, 0], [40, 50], [0, 50]]),
    roads: [{ edgeIndex: 0, widthM: 12 }],
  };
  // A street 10 m south of the plot's road edge, parallel to it.
  const street = ring([[-60, -10], [100, -10]]);
  const goodLines = [street];

  it('AC-93 reports nothing for a plot on open land beside a street', () => {
    expect(exampleSiteProblems(site, goodLines, [])).toEqual([]);
    const farBuilding = ring([[60, 0], [80, 0], [80, 20], [60, 20]]);
    expect(exampleSiteProblems(site, goodLines, [farBuilding])).toEqual([]);
  });

  it('AC-93 reports a road that runs through the plot, and one that only ends inside it', () => {
    const through = ring([[20, -30], [20, 80]]);
    expect(exampleSiteProblems(site, [street, through], [])).toEqual(['Test plot: a mapped road crosses or lies inside the plot.']);
    const endsInside = ring([[20, -30], [20, 10]]);
    expect(exampleSiteProblems(site, [street, endsInside], [])).toHaveLength(1);
    const alongside = ring([[41, -30], [41, 80]]);
    expect(exampleSiteProblems(site, [street, alongside], [])).toEqual([]);
  });

  it('AC-93 reports a building that overlaps the plot by more than 1 m², and tolerates a sliver', () => {
    const over = ring([[30, 40], [60, 40], [60, 70], [30, 70]]); // 10 m by 10 m inside the plot
    expect(exampleSiteProblems(site, goodLines, [over])).toEqual(['Test plot: a mapped building overlaps the plot by 100.0 m².']);
    const sliver = ring([[39.6, 10], [60, 10], [60, 12], [39.6, 12]]); // 0.4 m by 2 m = 0.8 m², under the 1 m² tolerance
    expect(exampleSiteProblems(site, goodLines, [sliver])).toEqual([]);
    const wider = ring([[39, 10], [60, 10], [60, 12], [39, 12]]); // 2 m by 2 m = 4 m²
    expect(exampleSiteProblems(site, goodLines, [wider])).toHaveLength(1);
    const around = ring([[-10, -5], [50, -5], [50, 60], [-10, 60]]); // swallows the plot
    expect(exampleSiteProblems(site, goodLines, [around])[0]).toContain('2000.0 m²');
  });

  it('AC-93 measures overlap against a plot that is not convex', () => {
    const lShape: ExamplePlot = { ...site, vertices: ring([[0, 0], [40, 0], [40, 20], [20, 20], [20, 50], [0, 50]]) };
    const inTheNotch = ring([[25, 25], [45, 25], [45, 45], [25, 45]]); // beside the L, over its missing corner
    expect(exampleSiteProblems(lShape, goodLines, [inTheNotch])).toEqual([]);
    const onTheArm = ring([[10, 30], [30, 30], [30, 40], [10, 40]]); // 10 m by 10 m over the tall arm
    expect(exampleSiteProblems(lShape, goodLines, [onTheArm])[0]).toContain('100.0 m²');
  });

  it('AC-93 reports a road edge that faces no mapped road: too far, or at the wrong angle', () => {
    const far = [ring([[-60, -40], [100, -40]])];
    expect(exampleSiteProblems(site, far, [])).toEqual(['Test plot: road edge 1 does not face a mapped street.']);
    const across = [ring([[20, -40], [20, -5]])]; // within reach of the edge's midpoint but at a right angle to it
    expect(exampleSiteProblems(site, across, [])).toEqual(['Test plot: road edge 1 does not face a mapped street.']);
    const twoRoads: ExamplePlot = { ...site, roads: [{ edgeIndex: 0, widthM: 12 }, { edgeIndex: 1, widthM: 8 }] };
    expect(exampleSiteProblems(twoRoads, goodLines, [])).toEqual(['Test plot: road edge 2 does not face a mapped street.']);
  });

  it('AC-93 never passes silently when there are no road lines', () => {
    expect(exampleSiteProblems(site, [], [])).toEqual([NO_ROAD_LINES_PROBLEM]);
  });

  it('AC-93 copes with a degenerate building outline and a one-point road line', () => {
    expect(exampleSiteProblems(site, [street, [at([20, 20])]], [ring([[5, 5], [6, 5]])])).toEqual([]);
  });
});

// AC-75: a loaded example is an ordinary plot; the editor and store behave as for one the user drew.
describe('a loaded example is edited like a drawn plot', () => {
  it('AC-71 loading keeps the building type the user chose', () => {
    const example = EXAMPLES[0];
    const office = appReducer(INITIAL_APP_STATE, { type: 'setBuildingType', buildingType: 'office' });
    const loaded = appReducer(office, { type: 'loadPlot', vertices: example.vertices, roads: example.roads });
    expect(loaded.buildingType).toBe('office');
  });

  it('AC-75 dragging a vertex, toggling a road edge and typing a width behave as for a drawn plot', () => {
    const example = findExample('corner')!;
    let state = appReducer(INITIAL_APP_STATE, { type: 'loadPlot', vertices: example.vertices, roads: example.roads });
    const moved: LngLat = [example.vertices[1][0] + 1e-5, example.vertices[1][1]];
    state = appReducer(state, { type: 'moveVertex', index: 1, point: moved });
    expect(state.editor.vertices[1]).toEqual(moved);
    expect(state.editor.roads.map((r) => r.edgeIndex)).toEqual(example.roads.map((r) => r.edgeIndex));
    state = appReducer(state, { type: 'toggleRoadEdge', index: example.roads[1].edgeIndex });
    expect(state.editor.roads.map((r) => r.edgeIndex)).toEqual([example.roads[0].edgeIndex]);
    state = appReducer(state, { type: 'setRoadWidthText', edgeIndex: example.roads[0].edgeIndex, text: '15' });
    expect(state.editor.roads[0].widthM).toBe(15);
    state = appReducer(state, { type: 'setRoadWidthText', edgeIndex: example.roads[0].edgeIndex, text: 'wide' });
    expect(state.editor.roads[0].error).not.toBeNull();
  });
});
