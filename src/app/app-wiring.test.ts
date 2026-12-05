// End-to-end wiring: the store, the frame scheduler, the real rules engine, buildScene and the renderer
// seam, driven the way main.ts drives them. Only the animation frame is replaced, by a queue the test runs by hand.
// Each test names the acceptance criteria (SPEC section 4) it exercises.
import { describe, expect, it } from 'vitest';
import { MAP_SETTINGS } from '../config';
import { evaluate, ZONE_OUTLINE } from '../rules';
import type { EvaluateInput, LngLat, MultiPolygon, Ring } from '../rules';
import { areaOfM2, boundsM, expectOk, plotFromMetres, rectangle, ringsM, TEST_ORIGIN } from '../rules/test-helpers';
import { RecordingRenderer } from '../render/recording-renderer';
import type { Scene } from '../render/scene-types';
import { buildScene } from './scene';
import { createScheduler } from './scheduler';
import type { Frame } from './scheduler';
import { createStore } from './store';
import type { AppAction, Store } from './store';

interface App {
  store: Store;
  renderer: RecordingRenderer;
  frames: Frame[];
  /** Every input the scheduler sent to the rules engine, in order. */
  engineInputs: EvaluateInput[];
  /** Dispatches the actions, then runs the pending animation frame, as the browser does before the next paint. */
  act(...actions: AppAction[]): void;
  readonly latest: Frame;
  readonly scene: Scene;
}

/** The same wiring as main.ts: store, scheduler (with the real engine), buildScene and the renderer seam. */
function mountApp(): App {
  const store = createStore();
  const renderer = new RecordingRenderer();
  const frames: Frame[] = [];
  const engineInputs: EvaluateInput[] = [];
  const queued: { id: number; run: () => void }[] = [];
  let nextId = 1;
  const scheduler = createScheduler({
    store,
    onFrame: (frame) => {
      frames.push(frame);
      renderer.render(buildScene(frame.state, frame.result));
    },
    evaluate: (input) => {
      engineInputs.push(input);
      return evaluate(input);
    },
    requestFrame: (run) => {
      const id = nextId++;
      queued.push({ id, run });
      return id;
    },
    cancelFrame: (id) => {
      const at = queued.findIndex((q) => q.id === id);
      if (at >= 0) queued.splice(at, 1);
    },
  });
  scheduler.flush();
  return {
    store,
    renderer,
    frames,
    engineInputs,
    act(...actions) {
      for (const action of actions) store.dispatch(action);
      while (queued.length > 0) queued.shift()!.run();
    },
    get latest() {
      return frames[frames.length - 1]!;
    },
    get scene() {
      return renderer.lastScene!;
    },
  };
}

function drawPlot(app: App, ring: Ring): void {
  app.act(...ring.map((point): AppAction => ({ type: 'addVertex', point })), { type: 'closePlot' });
}

function chooseRoad(app: App, edgeIndex: number, widthText: string): void {
  app.act({ type: 'toggleRoadEdge', index: edgeIndex }, { type: 'setRoadWidthText', edgeIndex, text: widthText });
}

/** A point of the plot in metres from the map centre, as a longitude/latitude pair. */
function at(x: number, y: number): LngLat {
  return plotFromMetres(TEST_ORIGIN, [[x, y]])[0]!;
}

function areaOf(mp: MultiPolygon | null): number {
  if (mp === null) throw new Error('expected an outline, got null');
  return areaOfM2(mp);
}

function maxTop(blocks: readonly { topM: number }[]): number {
  return Math.max(...blocks.map((b) => b.topM));
}

/** Ray-casting test in longitude/latitude. */
function insideRing(p: LngLat, ring: Ring): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]!;
    const [xj, yj] = ring[j]!;
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

const P1 = rectangle(40, 50);

describe('App wiring: a plot from first corner to both designs', () => {
  // AC-03, AC-08, AC-09, AC-12, AC-13, AC-22, AC-28, AC-29, AC-30, AC-31, AC-32, AC-33
  it('draws P1, shows rules but no designs until a road is chosen, then shows both regimes through the scene', () => {
    const app = mountApp();
    drawPlot(app, P1);

    // AC-08: no road edge chosen gives the rules and no envelope or design.
    expect(app.latest.result!.status).toBe('needs-road');
    expect(app.scene.envelope).toEqual([]);
    expect(app.scene.design).toBeNull();
    expect(app.scene.setbackOutline).toBeNull();
    // AC-12: the only building type the engine receives is the condominium.
    expect(app.engineInputs[0]!.buildingType).toBe('condominium');

    chooseRoad(app, 0, '12');
    const result = expectOk(app.latest.result!);

    // AC-03: P1 is 2,000 m2 within 0.5%.
    expect(Math.abs(result.plot.areaM2 - 2000)).toBeLessThanOrEqual(10);
    // AC-13: the FAR limit for P1 is 16,000 m2.
    expect(result.rules.find((r) => r.id === 'far')!.valueForPlot).toBeCloseTo(16000, 3);
    // AC-09: the chosen edge is the road in the scene; the other three are plain.
    expect(app.scene.edges.map((e) => e.role)).toEqual(['road', 'plain', 'plain', 'plain']);
    // AC-22 through the scene: the shown regime (A) is inset 3 m, 34 x 44 m.
    expect(areaOf(app.scene.setbackOutline)).toBeCloseTo(1496, 0);
    expect(app.scene.design!.floors).toBe(result.regimes.A.design.floors);

    for (const regime of ['A', 'B'] as const) {
      const design = result.regimes[regime].design;
      // AC-32: floors sum exactly to the total, and the FAR check uses that same total.
      expect(design.floors.reduce((sum, f) => sum + f.areaM2, 0)).toBe(design.totalFloorAreaM2);
      expect(design.checklist.find((l) => l.ruleId === 'far')!.achieved.value).toBe(design.totalFloorAreaM2);
      // AC-31: an overall pass only when every line passes; every line carries required and achieved values.
      expect(design.pass).toBe(design.checklist.every((l) => l.pass));
      for (const line of design.checklist) {
        expect(typeof line.required.value).toBe('number');
        expect(typeof line.achieved.value).toBe('number');
      }
      // AC-33: open space is the plot minus the ground footprint, and at least half of it is permeable.
      expect(Math.abs(design.openSpaceM2 + design.footprintAreaM2 - 2000)).toBeLessThanOrEqual(1);
      expect(design.permeableM2).toBeGreaterThanOrEqual(design.openSpaceM2 / 2);
    }

    // AC-29: Design A is under 23 m and 10,000 m2, and passes.
    const a = result.regimes.A.design;
    expect(a.heightM).toBeLessThan(23);
    expect(a.totalFloorAreaM2).toBeLessThan(10000);
    expect(a.pass).toBe(true);
    // AC-30: Design B stays within 8 x A and passes on P1.
    const b = result.regimes.B.design;
    expect(b.totalFloorAreaM2).toBeLessThanOrEqual(16000);
    expect(b.pass).toBe(true);

    // AC-28: switching the shown design swaps the envelope and design in the scene, without another engine run.
    const runs = app.engineInputs.length;
    app.act({ type: 'showDesign', regime: 'B' });
    expect(app.engineInputs.length).toBe(runs);
    expect(app.scene.design!.floors).toBe(result.regimes.B.design.floors);
    expect(areaOf(app.scene.setbackOutline)).toBeCloseTo(1064, 0);
  });

  // AC-37: hover and design switches reuse the engine result; a vertex move or a road change re-runs the engine.
  it('AC-37 re-runs the engine only when the plot or a valid road width changes', () => {
    const app = mountApp();
    drawPlot(app, P1);
    chooseRoad(app, 0, '12');
    const before = app.engineInputs.length;
    app.act({ type: 'hover', target: { kind: 'edge', index: 2 } }, { type: 'showDesign', regime: 'B' });
    expect(app.engineInputs.length).toBe(before);

    // Moving corner 2 from (20, 25) to (20, 20) takes 100 m2 off a trapezoid: 1,900 m2.
    app.act({ type: 'moveVertex', index: 2, point: at(20, 20) });
    expect(app.engineInputs.length).toBe(before + 1);
    expect(Math.abs(expectOk(app.latest.result!).plot.areaM2 - 1900)).toBeLessThanOrEqual(10);

    // A road edge with no width yet is left out of the engine input, so toggling it runs nothing; its width then does.
    chooseRoad(app, 1, '20');
    expect(app.engineInputs.length).toBe(before + 2);
    expect(expectOk(app.latest.result!).regimes.A.envelope.buildable).toBe(true);
  });

  it('coalesces a burst of vertex moves in one frame into one engine run on the latest state', () => {
    const app = mountApp();
    drawPlot(app, P1);
    chooseRoad(app, 0, '12');
    const before = app.engineInputs.length;
    const last = at(15.5, 25);
    app.act(...Array.from({ length: 10 }, (_, step): AppAction => ({ type: 'moveVertex', index: 2, point: at(20 - step * 0.5, 25) })));
    expect(app.engineInputs.length).toBe(before + 1);
    expect(app.engineInputs.at(-1)!.plot[2]).toEqual(last);
  });

  // AC-02: the centre the map opens at lies inside the ย.10-7 outline.
  it('AC-02 the map opens at a point inside the ย.10-7 outline', () => {
    expect(insideRing(MAP_SETTINGS.center, ZONE_OUTLINE)).toBe(true);
  });
});

describe('App wiring: rules that visibly change the output', () => {
  it('AC-22, AC-27: changing the road width from 12 m to 4 m changes the building line, the height and the designs', () => {
    const app = mountApp();
    drawPlot(app, P1);
    chooseRoad(app, 0, '12');
    const wide = expectOk(app.latest.result!);
    expect(areaOf(app.scene.setbackOutline)).toBeCloseTo(1496, 0);

    app.act({ type: 'setRoadWidthText', edgeIndex: 0, text: '4' });
    const narrow = expectOk(app.latest.result!);
    // A 4 m road sets a building line 4 m from its boundary (6 m from the centreline), larger than the 3 m regime setback,
    // so Design A's inset on that side grows to 4 m: 34 x 43 m.
    expect(areaOf(narrow.regimes.A.envelope.setbackOutline)).toBeCloseTo(1462, 0);
    expect(narrow.regimes.A.envelope.setbackOutline).not.toEqual(wide.regimes.A.envelope.setbackOutline);
    // The height plane follows the road: a 4 m road caps the envelope lower than a 12 m road.
    expect(maxTop(narrow.regimes.B.envelope.blocks)).toBeLessThan(maxTop(wide.regimes.B.envelope.blocks));
    // The designs follow the envelope.
    expect(JSON.stringify(narrow.regimes.B.design.floors)).not.toBe(JSON.stringify(wide.regimes.B.design.floors));
  });

  it('AC-27: changing the road edge from the 40 m side to the 50 m side changes the envelope', () => {
    const onSouth = mountApp();
    drawPlot(onSouth, P1);
    chooseRoad(onSouth, 0, '12');
    const onEast = mountApp();
    drawPlot(onEast, P1);
    chooseRoad(onEast, 1, '12');
    const south = expectOk(onSouth.latest.result!);
    const east = expectOk(onEast.latest.result!);
    // Both 12 m roads leave the same 6 m setback in regime B, so the outline is shared; the height plane is what moves.
    expect(JSON.stringify(east.regimes.B.envelope.blocks)).not.toBe(JSON.stringify(south.regimes.B.envelope.blocks));
    expect(maxTop(east.regimes.B.envelope.blocks)).not.toBe(maxTop(south.regimes.B.envelope.blocks));
  });

  it('AC-27: moving a plot corner inward changes the plot area and the envelope', () => {
    const app = mountApp();
    drawPlot(app, P1);
    chooseRoad(app, 0, '12');
    const before = expectOk(app.latest.result!);
    // Corner 2 moves from (20, 25) to (20, 15): a trapezoid of 40 m x 45 m average height, 1,800 m2.
    app.act({ type: 'moveVertex', index: 2, point: at(20, 15) });
    const after = expectOk(app.latest.result!);
    expect(Math.abs(after.plot.areaM2 - 1800)).toBeLessThanOrEqual(10);
    expect(after.regimes.A.envelope.setbackOutline).not.toEqual(before.regimes.A.envelope.setbackOutline);
  });

  // AC-34: a road under 10 m fails Design B's access line, and a 12 m road passes it. Design A is unaffected.
  it('AC-34: switching the road between 6 m and 12 m flips Design B access check and Design B pass', () => {
    const app = mountApp();
    drawPlot(app, P1);
    chooseRoad(app, 0, '6');
    const narrow = expectOk(app.latest.result!);
    const access6 = narrow.regimes.B.design.checklist.find((l) => l.ruleId === 'tower-access')!;
    expect(access6.pass).toBe(false);
    expect(access6.reason).toBeTruthy();
    expect(narrow.regimes.B.design.pass).toBe(false);
    expect(narrow.regimes.A.design.floors.length).toBeGreaterThan(0);
    expect(narrow.regimes.A.design.pass).toBe(true);

    app.act({ type: 'setRoadWidthText', edgeIndex: 0, text: '12' });
    const wide = expectOk(app.latest.result!);
    expect(wide.regimes.B.design.checklist.find((l) => l.ruleId === 'tower-access')!.pass).toBe(true);
    expect(wide.regimes.B.design.pass).toBe(true);
  });

  // AC-36: the access line passes when a plot side of 12 m or more sits on a road of 10 m or more; a corner plot has two sides.
  it('AC-36: on a 20 m x 50 m corner plot, a 12 m road on the short side passes access; 6 m on both sides fails', () => {
    const corner = rectangle(20, 50);
    const passing = mountApp();
    drawPlot(passing, corner);
    chooseRoad(passing, 0, '12');
    chooseRoad(passing, 1, '6');
    expect(expectOk(passing.latest.result!).regimes.B.design.checklist.find((l) => l.ruleId === 'tower-access')!.pass).toBe(true);

    const failing = mountApp();
    drawPlot(failing, corner);
    chooseRoad(failing, 0, '6');
    chooseRoad(failing, 1, '6');
    const access = expectOk(failing.latest.result!).regimes.B.design.checklist.find((l) => l.ruleId === 'tower-access')!;
    expect(access.pass).toBe(false);
    expect(access.reason).toBeTruthy();
  });

  // AC-11: two roads. Each road sets its own building line; the wider road alone sets the height plane.
  it('AC-11: a corner plot with a 4 m and a 16 m road applies each building line and takes the height from the 16 m road', () => {
    const both = mountApp();
    drawPlot(both, P1);
    chooseRoad(both, 0, '4');
    chooseRoad(both, 1, '16');
    const corner = expectOk(both.latest.result!);
    expect(both.scene.edges.map((e) => e.role)).toEqual(['road', 'road', 'plain', 'plain']);

    const wideOnly = mountApp();
    drawPlot(wideOnly, P1);
    chooseRoad(wideOnly, 1, '16');
    const narrowOnly = mountApp();
    drawPlot(narrowOnly, P1);
    chooseRoad(narrowOnly, 0, '4');

    // Regime A: the 4 m road on the south side sets a 4 m line (y = -21); the 16 m road's line is 1.6 m, so the
    // 3 m setback applies on the east side (x = 17). Regime B keeps 6 m on both (y = -19, x = 14).
    const aBounds = boundsM(corner.regimes.A.envelope.setbackOutline);
    expect(aBounds.minY).toBeCloseTo(-21, 3);
    expect(aBounds.maxX).toBeCloseTo(17, 3);
    const bBounds = boundsM(corner.regimes.B.envelope.setbackOutline);
    expect(bBounds.minY).toBeCloseTo(-19, 3);
    expect(bBounds.maxX).toBeCloseTo(14, 3);

    // The height plane uses the wider road: the corner's tops match the 16 m road alone and exceed the 4 m road alone.
    expect(maxTop(corner.regimes.B.envelope.blocks)).toBe(maxTop(expectOk(wideOnly.latest.result!).regimes.B.envelope.blocks));
    expect(maxTop(expectOk(narrowOnly.latest.result!).regimes.B.envelope.blocks)).toBeLessThan(maxTop(corner.regimes.B.envelope.blocks));
    // No point rises above 2 x (16 + d), with d the distance from the 16 m road's line at x = 20.
    for (const block of corner.regimes.B.envelope.blocks) {
      for (const ring of ringsM(block.footprint)) {
        for (const p of ring) expect(block.topM).toBeLessThanOrEqual(2 * (16 + (20 - p.x)) + 0.01);
      }
    }
  });

  // AC-23: the envelope top follows the height plane on a 12 m road.
  it('AC-23: on a 12 m road, Design B reaches 36 m at 6 m from the road edge and rises away from it; A stays under 23 m', () => {
    const app = mountApp();
    drawPlot(app, P1);
    chooseRoad(app, 0, '12');
    const result = expectOk(app.latest.result!);
    const blocksB = result.regimes.B.envelope.blocks;
    const front = blocksB.filter((b) => boundsM(b.footprint).minY < -18.5);
    expect(front.length).toBeGreaterThan(0);
    expect(maxTop(front)).toBe(36);
    expect(maxTop(blocksB)).toBeGreaterThan(36);
    expect(maxTop(result.regimes.A.envelope.blocks)).toBeLessThan(23);
  });

  // AC-24: on a 6 m road Design A's front face is limited to 18 m.
  it('AC-24: on a 6 m road, Design A front face is 18 m, below the 23 m cap', () => {
    const app = mountApp();
    drawPlot(app, P1);
    chooseRoad(app, 0, '6');
    const blocksA = expectOk(app.latest.result!).regimes.A.envelope.blocks;
    const front = blocksA.filter((b) => boundsM(b.footprint).minY < -21.5);
    expect(front.length).toBeGreaterThan(0);
    expect(maxTop(front)).toBe(18);
  });

  // AC-25: a plot whose inset is empty for one regime shows "no buildable area" there and that design fails.
  it('AC-25: a 10 m x 20 m plot is unbuildable for Design B only; its design is blank and fails in the scene', () => {
    const app = mountApp();
    drawPlot(app, rectangle(10, 20));
    chooseRoad(app, 0, '12');
    const result = expectOk(app.latest.result!);
    expect(result.regimes.B.envelope.buildable).toBe(false);
    // Design A has a 56 m2 inset, so it is buildable, but no 400 m2 floor fits (ADR-0021); its design fails with that reason.
    expect(result.regimes.A.envelope.buildable).toBe(true);
    expect(result.regimes.A.design.floors.length).toBe(0);
    expect(result.regimes.A.design.pass).toBe(false);
    expect(result.regimes.A.design.checklist.find((l) => l.ruleId === 'buildable-area')!.reason).toContain('400 m²');

    app.act({ type: 'showDesign', regime: 'B' });
    expect(app.scene.setbackOutline).toBeNull();
    expect(app.scene.envelope).toEqual([]);
    expect(app.scene.design).toEqual({ floors: [], pass: false });
    expect(result.regimes.B.design.checklist.find((l) => l.ruleId === 'buildable-area')!.pass).toBe(false);
    expect(result.regimes.B.design.pass).toBe(false);
  });

  // AC-35: a 10 to 18 m road caps Design B's floor area at 30,000 m2 when the plot allows more (8 x A > 30,000).
  it('AC-35: on a 4,500 m2 plot, a 12 m road caps Design B at 30,000 m2 and says so; a 20 m road does not', () => {
    const big = rectangle(75, 60);
    const narrow = mountApp();
    drawPlot(narrow, big);
    chooseRoad(narrow, 0, '12');
    const capped = expectOk(narrow.latest.result!).regimes.B.design;
    expect(capped.totalFloorAreaM2).toBeLessThanOrEqual(30000);
    // The floors are trimmed against the measured geometry, so the total may fall short of the limit by under 1 m2 a floor.
    expect(capped.totalFloorAreaM2).toBeGreaterThanOrEqual(30000 - capped.floors.length);
    expect(capped.notes.join(' ')).toContain('Road width capped floor area at 30,000 m²');

    const wide = mountApp();
    drawPlot(wide, big);
    chooseRoad(wide, 0, '20');
    expect(expectOk(wide.latest.result!).regimes.B.design.notes.join(' ')).not.toContain('capped');
  });
});

describe('App wiring: plot states the user can reach', () => {
  // AC-04: an L-shaped plot is accepted, and every later result uses its real outline (the notch stays empty).
  it('AC-04: an L-shaped plot is accepted with its real area and its envelope stays out of the notch', () => {
    const l = plotFromMetres(TEST_ORIGIN, [
      [-20, -25],
      [20, -25],
      [20, 0],
      [0, 0],
      [0, 25],
      [-20, 25],
    ]);
    const app = mountApp();
    drawPlot(app, l);
    chooseRoad(app, 0, '12');
    const result = expectOk(app.latest.result!);
    expect(Math.abs(result.plot.areaM2 - 1500)).toBeLessThanOrEqual(7.5);
    const points = result.regimes.A.envelope.blocks.flatMap((b) => ringsM(b.footprint).flat());
    expect(points.length).toBeGreaterThan(0);
    // The notch is x > 0 and y > 0; an inset of the L never reaches into it.
    for (const p of points) expect(p.x > 0 && p.y > 0).toBe(false);
  });

  // AC-05 and AC-39: a self-crossing edge is refused with no envelope or designs; results return once it is fixed.
  it('AC-05, AC-39: a plot whose edges cross is refused, then results return unchanged when the corner is put back', () => {
    const app = mountApp();
    drawPlot(app, P1);
    chooseRoad(app, 0, '12');
    const valid = expectOk(app.latest.result!);

    // Corner 1 is dragged from (20, -25) to (20, 30): edge 0 now crosses edge 2.
    app.act({ type: 'moveVertex', index: 1, point: at(20, 30) });
    const crossed = app.latest.result!;
    expect(crossed.status).toBe('invalid');
    if (crossed.status !== 'invalid') throw new Error('expected invalid');
    expect(crossed.issues.map((i) => i.code)).toEqual(['edges-cross']);
    expect(crossed.issues[0]!.message).toBe('Plot edges must not cross.');
    expect(app.scene.plot!.valid).toBe(false);
    expect(app.scene.envelope).toEqual([]);
    expect(app.scene.design).toBeNull();
    expect(app.scene.setbackOutline).toBeNull();

    app.act({ type: 'moveVertex', index: 1, point: P1[1]! });
    expect(app.scene.plot!.valid).toBe(true);
    expect(expectOk(app.latest.result!)).toEqual(valid);
  });

  // AC-06: a plot under 100 m2 is refused, and the message names the minimum and the actual area.
  it('AC-06: an 8 m x 10 m plot (80 m2) is refused with the 100 m2 minimum and no designs', () => {
    const app = mountApp();
    drawPlot(app, rectangle(8, 10));
    chooseRoad(app, 0, '12');
    const result = app.latest.result!;
    expect(result.status).toBe('invalid');
    if (result.status !== 'invalid') throw new Error('expected invalid');
    expect(result.issues[0]!.code).toBe('too-small');
    expect(result.issues[0]!.message).toContain('at least 100 m²');
    expect(result.plotAreaM2).toBeCloseTo(80, 6);
    expect(app.scene.design).toBeNull();
  });

  // AC-07: part of the plot outside the zone triggers the warning, and results are still computed.
  it('AC-07: a plot that sticks out of the zone by half is warned about and still gets designs', () => {
    const east = ZONE_OUTLINE.reduce((a, b) => (b[0] > a[0] ? b : a));
    const app = mountApp();
    drawPlot(app, rectangle(40, 50, [east[0], east[1]]));
    chooseRoad(app, 0, '12');
    const result = expectOk(app.latest.result!);
    expect(result.plot.outsideZone).toBe(true);
    expect(result.warnings.map((w) => w.code)).toEqual(['outside-zone']);
    expect(app.scene.design).not.toBeNull();
    expect(result.regimes.A.design.floors.length).toBeGreaterThan(0);
  });

  // AC-10: an invalid road width keeps the previous result on screen and marks the field; the engine is not run again.
  it('AC-10: a non-number, zero, negative or over-100 road width is refused and the previous results stay', () => {
    const app = mountApp();
    drawPlot(app, P1);
    chooseRoad(app, 0, '12');
    const shown = app.latest.result;
    const runs = app.engineInputs.length;
    for (const text of ['abc', '', '0', '-3', '101']) {
      app.act({ type: 'setRoadWidthText', edgeIndex: 0, text });
      expect(app.latest.result).toBe(shown);
      const road = app.latest.state.editor.roads[0]!;
      expect(road.widthM).toBe(12);
      expect(road.error).toBeTruthy();
    }
    expect(app.engineInputs.length).toBe(runs);
    expect(app.scene.design).not.toBeNull();
  });

  // AC-08: a road whose width is not yet valid is left out of the engine input, so the plot waits for it.
  it('AC-08: a road with no valid width yet is left out of the engine input', () => {
    const app = mountApp();
    drawPlot(app, P1);
    app.act({ type: 'toggleRoadEdge', index: 0 });
    expect(app.engineInputs.at(-1)!.roads).toEqual([]);
    expect(app.latest.result!.status).toBe('needs-road');
  });
});
