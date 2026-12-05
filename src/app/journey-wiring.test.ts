// End-to-end wiring for the building type, rule stepper, road-edge suggestion, example plots and shareable link. The app is
// mounted the way main.ts mounts it: store, frame scheduler with the real rules engine, buildScene, watchPlotClose and
// bindShareLink, with only the animation frame and the address bar replaced. Each test names the acceptance criteria
// (SPEC sections 4b and 4c) it exercises.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { evaluate, ZONE_OUTLINE } from '../rules';
import type { BuildingType, EnvelopeStageId, EvaluateInput, Ring } from '../rules';
import { expectOk, plotFromMetres, rectangle, TEST_ORIGIN } from '../rules/test-helpers';
import { RecordingRenderer } from '../render/recording-renderer';
import type { Scene } from '../render/scene-types';
import { formatArea } from '../ui/format';
import { floorAreaLimits, openSpaceNeeds, ruleCopy } from '../ui/rule-copy';
import { summaryModel } from '../ui/summary';
import { designVerdict } from '../ui/verdict';
import { HEIGHT_PLANE_EXPLANATION, stageCaption } from '../ui/stepper';
import { EXAMPLES, findExample } from './examples';
import { watchPlotClose } from './road-suggestion';
import type { RoadLine, RoadLineSource } from './road-suggestion';
import { buildScene } from './scene';
import { createScheduler } from './scheduler';
import type { Frame } from './scheduler';
import { bindShareLink, decodeShareHash, LINK_FAILED_MESSAGE, linkFailedMessage } from './share-link';
import type { AddressBar } from './share-link';
import { createStore } from './store';
import type { AppAction, Store } from './store';

const BASE_ADDRESS = 'https://plot-studio.example.com/app?test';

interface App {
  store: Store;
  renderer: RecordingRenderer;
  frames: Frame[];
  /** Every input the scheduler sent to the rules engine, in order. */
  engineInputs: EvaluateInput[];
  /** Makes the next engine call throw once, as the ?test hook does in main.ts. */
  failNextEvaluate(): void;
  /** Dispatches the actions, then runs the pending animation frame, as the browser does before the next paint. */
  act(...actions: AppAction[]): void;
  /** The address the share link writes, with its fragment, after pending changes are flushed. */
  link(): string;
  readonly latest: Frame;
  readonly scene: Scene;
}

interface MountOptions {
  /** The map's road lines; the road-edge suggestion reads them when a plot closes. Empty when omitted. */
  roadLines?: RoadLineSource;
}

/** The same wiring as main.ts, with a fake address bar in place of the page address. */
function mountApp(options: MountOptions = {}): App {
  const store = createStore();
  const renderer = new RecordingRenderer();
  const frames: Frame[] = [];
  const engineInputs: EvaluateInput[] = [];
  const queued: { id: number; run: () => void }[] = [];
  let nextId = 1;
  let failNext = false;
  const scheduler = createScheduler({
    store,
    onFrame: (frame) => {
      frames.push(frame);
      renderer.render(buildScene(frame.state, frame.result));
    },
    evaluate: (input) => {
      engineInputs.push(input);
      if (failNext) {
        failNext = false;
        throw new Error('Forced engine failure (test hook)');
      }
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
  watchPlotClose(store, options.roadLines ?? (() => []));
  let fragment = '';
  const address: AddressBar = {
    read: () => BASE_ADDRESS + fragment,
    replace: (hash) => {
      fragment = hash;
    },
  };
  const share = bindShareLink({ store, address });
  scheduler.flush();
  return {
    store,
    renderer,
    frames,
    engineInputs,
    failNextEvaluate() {
      failNext = true;
    },
    act(...actions) {
      for (const action of actions) store.dispatch(action);
      while (queued.length > 0) queued.shift()!.run();
    },
    link() {
      const full = share.flush();
      return full.slice(full.indexOf('#'));
    },
    get latest() {
      return frames[frames.length - 1]!;
    },
    get scene() {
      return renderer.lastScene!;
    },
  };
}

/** Opens a link the way main.ts does: a good one loads its plot, a damaged one shows the fallback message. */
function openLink(app: App, hash: string): void {
  const decoded = decodeShareHash(hash, evaluate);
  if (decoded.ok) {
    const { vertices, roads, buildingType } = decoded.state;
    app.act({ type: 'loadPlot', vertices, roads, buildingType });
    return;
  }
  app.act({ type: 'showNotice', text: linkFailedMessage(app.store.getState().editor.vertices.length > 0) });
}

function drawPlot(app: App, ring: Ring): void {
  app.act(...ring.map((point): AppAction => ({ type: 'addVertex', point })), { type: 'closePlot' });
}

function chooseRoad(app: App, edgeIndex: number, widthText: string): void {
  app.act({ type: 'toggleRoadEdge', index: edgeIndex }, { type: 'setRoadWidthText', edgeIndex, text: widthText });
}

function sumOfFloors(floors: readonly { areaM2: number }[]): number {
  return floors.reduce((sum, f) => sum + f.areaM2, 0);
}

/** The formatters put a non-breaking space before the unit; assertions compare plain text. */
const plain = (text: string): string => text.replace(/\u00a0/g, ' ');

/** A road centreline running east-west, `y` metres north of the map centre. */
const eastWestRoad = (y: number): RoadLine => plotFromMetres(TEST_ORIGIN, [[-50, y], [50, y]]);
/** P1 is 40 m by 50 m; its south side (edge 0) is 40 m long and 5 m from this road. */
const SOUTH_ROAD: RoadLineSource = () => [eastWestRoad(-30)];
const NO_ROAD_LINES: RoadLineSource = () => [];

const P1 = rectangle(40, 50);
const P1_SUGGESTED = [{ edgeIndex: 0, widthM: null, text: '', error: null, suggested: true }];

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('example plot, building type and rule stepper', () => {
  const STEPS = ['plot', 'building-line', 'setbacks', 'height-plane', 'far-cap'] as const;

  // AC-70, AC-71, AC-72, AC-40, AC-41, AC-42, AC-43, AC-47: the Regular plot example, switched to Office and back.
  it('AC-41 AC-47 switching the example from Condominium to Office updates both designs and leaves the plot and roads alone', () => {
    const example = findExample('regular')!;
    const app = mountApp();
    app.act({ type: 'loadPlot', vertices: example.vertices, roads: example.roads });
    const condo = expectOk(app.latest.result!);
    expect(condo.plot.areaM2).toBeGreaterThan(1900);
    expect(condo.rules.some((r) => r.id === 'office-floor-area')).toBe(false);
    expect(condo.regimes.A.design.checklist.some((l) => l.ruleId === 'office-floor-area')).toBe(false);

    const roadsBefore = app.store.getState().editor.roads;
    const verticesBefore = app.store.getState().editor.vertices;
    app.act({ type: 'setBuildingType', buildingType: 'office' });

    expect(app.engineInputs.at(-1)!.buildingType).toBe('office');
    const office = expectOk(app.latest.result!);
    expect(office.plot.areaM2).toBe(condo.plot.areaM2);
    expect(app.store.getState().editor.roads).toBe(roadsBefore);
    expect(app.store.getState().editor.vertices).toBe(verticesBefore);
    // AC-43: the office rule line names its source; AC-46: the regular example's road is 12 m, so no cap applies.
    expect(office.rules.some((r) => r.id === 'office-floor-area')).toBe(true);
    for (const regime of ['A', 'B'] as const) {
      const design = office.regimes[regime].design;
      expect(design.checklist.some((l) => l.ruleId === 'office-floor-area')).toBe(true);
      expect(design.notes.some((n) => n.includes('5,000'))).toBe(false);
      expect(sumOfFloors(design.floors)).toBe(design.totalFloorAreaM2);
    }
    expect(office.regimes.A.design.totalFloorAreaM2).toBeLessThan(10000);
    expect(app.scene.design!.floors).toBe(office.regimes.A.design.floors);

    app.act({ type: 'setBuildingType', buildingType: 'condominium' });
    const back = expectOk(app.latest.result!);
    expect(back.regimes.A.design.totalFloorAreaM2).toBe(condo.regimes.A.design.totalFloorAreaM2);
    expect(back.regimes.B.design.totalFloorAreaM2).toBe(condo.regimes.B.design.totalFloorAreaM2);
  });

  // AC-49, AC-50, AC-51 to AC-55: every step of the office example, through the store and the scene.
  it('AC-49 AC-50 AC-51 AC-52 AC-53 AC-54 AC-55 each step of the Regular plot in Office gives its caption and its part of the scene', () => {
    const example = findExample('regular')!;
    const app = mountApp();
    app.act({ type: 'loadPlot', vertices: example.vertices, roads: example.roads }, { type: 'setBuildingType', buildingType: 'office' });
    expect(app.latest.state.step).toBe('far-cap');
    const result = expectOk(app.latest.result!);
    const regime = result.regimes.A;
    const stageFor = (id: (typeof STEPS)[number]) => regime.envelope.stages!.find((s) => s.id === id)!;

    for (const id of STEPS) {
      app.act({ type: 'showStage', stage: id });
      const stage = stageFor(id);
      const caption = plain(stageCaption(stage, 'A', 'office'));
      const scene = app.scene;
      if (id === 'plot') {
        // AC-51: the outline and no envelope; the caption states the plot area.
        const figure = Number(/^Plot: ([\d,.]+) m²$/.exec(caption)![1]!.replace(/,/g, ''));
        expect(Math.abs(figure - result.plot.areaM2) / result.plot.areaM2).toBeLessThan(0.005);
        expect(scene.envelope).toEqual([]);
        expect(scene.design).toBeNull();
        expect(scene.setbackOutline).toBeNull();
      } else if (id === 'building-line') {
        // AC-52: the building line step draws its strip as a block from the ground, with no design.
        expect(caption.startsWith('Road building line: removes ')).toBe(true);
        expect(scene.envelope).toEqual(stage.blocks);
        expect(scene.envelope.length).toBeGreaterThan(0);
        expect(scene.design).toBeNull();
      } else if (id === 'setbacks') {
        // AC-53: the caption names the shown design and the ground the setbacks remove.
        expect(caption.startsWith('Setbacks (Design A): removes ')).toBe(true);
        expect(scene.setbackOutline).toEqual(stage.outline);
        expect(scene.design).toBeNull();
      } else if (id === 'height-plane') {
        // AC-54: the plain line comes first, then the front-face height and the envelope volume.
        expect(caption.startsWith(HEIGHT_PLANE_EXPLANATION)).toBe(true);
        expect(caption).toMatch(/m³ envelope$/);
        expect(scene.envelope).toEqual(stage.blocks);
        expect(scene.design).toBeNull();
      } else {
        // AC-55: the cap step is the final envelope and the design, with its removed floor area or "not binding".
        expect(caption === 'Floor-area cap: not binding' || /^Floor-area cap: removes [\d,]+ m² of floor area/.test(caption)).toBe(true);
        expect(scene.envelope).toEqual(regime.envelope.blocks);
        expect(scene.design!.floors).toBe(regime.design.floors);
      }
    }

    // AC-56: the step stays when the design changes, and the caption and scene show Design B's regime.
    app.act({ type: 'showStage', stage: 'setbacks' }, { type: 'showDesign', regime: 'B' });
    expect(app.latest.state.step).toBe('setbacks');
    const setbacksB = plain(stageCaption(result.regimes.B.envelope.stages!.find((s) => s.id === 'setbacks')!, 'B', 'office'));
    expect(setbacksB.startsWith('Setbacks (Design B): removes ')).toBe(true);
    expect(app.scene.setbackOutline).toEqual(result.regimes.B.envelope.stages!.find((s) => s.id === 'setbacks')!.outline);
  });

  // AC-57, AC-59: a road width change recomputes the selected step without leaving it; no road width shows no stages.
  it('AC-57 AC-59 a new road width recomputes the selected step, and before a width is chosen there are no stages', () => {
    const app = mountApp();
    drawPlot(app, P1);
    expect(app.latest.result!.status).toBe('needs-road');
    expect(app.scene.envelope).toEqual([]);
    expect(app.scene.design).toBeNull();

    chooseRoad(app, 0, '12');
    app.act({ type: 'showStage', stage: 'setbacks' });
    const at12 = plain(stageCaption(expectOk(app.latest.result!).regimes.A.envelope.stages!.find((s) => s.id === 'setbacks')!, 'A', 'condominium'));
    expect(at12).toBe('Setbacks (Design A): removes 456 m² of buildable ground, from 1,952 m² to 1,496 m²');

    app.act({ type: 'setRoadWidthText', edgeIndex: 0, text: '10' });
    expect(app.latest.state.step).toBe('setbacks');
    const at10 = plain(stageCaption(expectOk(app.latest.result!).regimes.A.envelope.stages!.find((s) => s.id === 'setbacks')!, 'A', 'condominium'));
    expect(at10).not.toBe(at12);
    expect(at10.startsWith('Setbacks (Design A): removes ')).toBe(true);
  });

  // AC-44: Design A's footprint ceiling on P1 rises from 1,400 to 1,496 m² when the type becomes Office, read from the engine.
  it('AC-44 switching P1 on a 12 m road to Office raises Design A footprint from 1,400 to 1,496 m2, and Design B stays at 16,000 m2', () => {
    const app = mountApp();
    drawPlot(app, P1);
    chooseRoad(app, 0, '12');
    const condo = expectOk(app.latest.result!).regimes.A.design;
    expect(condo.footprintAreaM2).toBeCloseTo(1400, 0);
    expect(condo.openSpaceM2).toBeCloseTo(600, 0);

    app.act({ type: 'setBuildingType', buildingType: 'office' });
    const office = expectOk(app.latest.result!);
    // The ceiling is the ground left by the 3 m setbacks; the open-space minimum no longer binds above 1,400 m2.
    const setbacksA = office.regimes.A.envelope.stages!.find((s) => s.id === 'setbacks')!;
    expect(setbacksA.groundAreaM2).toBeCloseTo(1496, 0);
    expect(office.regimes.A.design.footprintAreaM2).toBeGreaterThan(1400);
    expect(office.regimes.A.design.footprintAreaM2).toBeLessThanOrEqual(1496);
    expect(office.regimes.A.design.totalFloorAreaM2).toBeLessThan(10000);
    expect(office.regimes.B.design.totalFloorAreaM2).toBeLessThanOrEqual(16000);
    expect(office.regimes.B.design.totalFloorAreaM2).toBeGreaterThanOrEqual(15900);
  });

  // ADR-0026: the office Design A total is the widest plate that reaches the 10,000 m² limit, and the scene draws its floors.
  it('ADR-0026 an office on P1 with a 12 m road fills Design A to just under 10,000 m2 in seven floors, and the scene draws those floors', () => {
    const app = mountApp();
    drawPlot(app, P1);
    chooseRoad(app, 0, '12');
    app.act({ type: 'setBuildingType', buildingType: 'office' });
    const design = expectOk(app.latest.result!).regimes.A.design;
    expect(design.totalFloorAreaM2).toBeGreaterThanOrEqual(0.99 * 9999);
    expect(design.totalFloorAreaM2).toBeLessThan(10000);
    expect(design.floors).toHaveLength(7);
    expect(sumOfFloors(design.floors)).toBe(design.totalFloorAreaM2);
    expect(app.scene.design!.floors).toBe(design.floors);
  });

  // AC-45, AC-46: an office on an 8 m road is capped at 5,000 m² with the cap in the checklist, and 12 m lifts the cap.
  it('AC-45 AC-46 an office on an 8 m road is capped at 5,000 m2 in both designs, and widening the road to 12 m lifts the cap', () => {
    const app = mountApp();
    drawPlot(app, P1);
    app.act({ type: 'setBuildingType', buildingType: 'office' });
    chooseRoad(app, 0, '8');
    const narrow = expectOk(app.latest.result!);
    for (const regime of ['A', 'B'] as const) {
      const design = narrow.regimes[regime].design;
      expect(design.totalFloorAreaM2).toBeLessThanOrEqual(5000);
      expect(design.notes).toContain('Road width capped floor area at 5,000 m².');
      expect(design.checklist.find((l) => l.ruleId === 'office-floor-area')!.pass).toBe(true);
    }
    expect(app.scene.design!.floors.reduce((sum, f) => sum + f.areaM2, 0)).toBeLessThanOrEqual(5000);

    app.act({ type: 'setRoadWidthText', edgeIndex: 0, text: '12' });
    const wide = expectOk(app.latest.result!);
    expect(wide.regimes.A.design.notes.some((n) => n.includes('5,000'))).toBe(false);
    expect(wide.regimes.A.design.totalFloorAreaM2).toBeGreaterThan(5000);
  });

  // AC-74, AC-84: a narrow-road example fails Design B's access line with its reason, and Design A is still generated.
  it('AC-74 the Narrow road example gives Design A a result and Design B a plain failure reason through the verdict', () => {
    const example = findExample('narrow')!;
    const app = mountApp();
    app.act({ type: 'loadPlot', vertices: example.vertices, roads: example.roads });
    const result = expectOk(app.latest.result!);
    const verdictB = designVerdict(result.regimes.B.design, result.regimes.B.envelope.buildable, 'condominium');
    expect(verdictB.pass).toBe(false);
    expect(verdictB.text.startsWith('Design B fails')).toBe(true);
    expect(result.regimes.A.design.pass).toBe(true);
    expect(result.regimes.A.design.heightM).toBeLessThan(23);
  });

  // AC-72, AC-73: the corner example's two roads keep their widths through a vertex drag, and a building line applies on each.
  it('AC-73 AC-75 the Corner plot example keeps both roads and their widths through a vertex drag, in Office', () => {
    const example = findExample('corner')!;
    const app = mountApp();
    app.act({ type: 'loadPlot', vertices: example.vertices, roads: example.roads }, { type: 'setBuildingType', buildingType: 'office' });
    const roadsBefore = app.store.getState().editor.roads;
    expect(roadsBefore.map((r) => [r.edgeIndex, r.widthM])).toEqual([
      [0, 12],
      [3, 8],
    ]);
    const before = expectOk(app.latest.result!);
    expect(app.scene.edges.filter((e) => e.role === 'road').map((e) => e.index)).toEqual([0, 3]);

    const v = example.vertices[2]!;
    // AC-75: a drag of about one metre is handled as for a drawn plot.
    app.act({ type: 'moveVertex', index: 2, point: [v[0] + 0.00001, v[1]] });
    expect(app.store.getState().editor.roads).toEqual(roadsBefore);
    const after = expectOk(app.latest.result!);
    expect(after.plot.areaM2).not.toBe(before.plot.areaM2);
    expect(app.scene.edges.filter((e) => e.role === 'road').map((e) => e.index)).toEqual([0, 3]);
    expect(app.latest.state.buildingType).toBe('office');

    // Invalid input: a vertex that does not exist is ignored and no engine run follows.
    const runs = app.engineInputs.length;
    app.act({ type: 'moveVertex', index: 99, point: v });
    expect(app.engineInputs.length).toBe(runs);
  });

  // AC-58, AC-83, AC-48, AC-84: awkward plots in Office show "No buildable area" or the minimum-floor message, and no error.
  it('AC-58 AC-83 AC-84 AC-48 an awkward plot in Office has no error, says "No buildable area" on the later steps, and names an office when a floor is too small', () => {
    const thin = mountApp();
    drawPlot(thin, rectangle(5, 400));
    thin.act({ type: 'setBuildingType', buildingType: 'office' });
    chooseRoad(thin, 0, '12');
    const none = expectOk(thin.latest.result!);
    expect(thin.latest.error).toBeNull();
    for (const regime of ['A', 'B'] as const) {
      expect(none.regimes[regime].envelope.buildable).toBe(false);
      for (const id of ['height-plane', 'far-cap'] as const) {
        const stage = none.regimes[regime].envelope.stages!.find((s) => s.id === id)!;
        expect(plain(stageCaption(stage, regime, 'office'))).toContain('No buildable area');
      }
    }

    const narrowPlate = mountApp();
    drawPlot(narrowPlate, rectangle(14, 150));
    narrowPlate.act({ type: 'setBuildingType', buildingType: 'office' });
    chooseRoad(narrowPlate, 0, '12');
    const small = expectOk(narrowPlate.latest.result!);
    expect(narrowPlate.latest.error).toBeNull();
    expect(small.regimes.A.envelope.buildable).toBe(true);
    const verdictB = designVerdict(small.regimes.B.design, small.regimes.B.envelope.buildable, 'office');
    expect(plain(verdictB.text)).toContain('Too small for an office floor (400 m² minimum)');
  });
});

describe('road-edge suggestion and shareable link', () => {
  // AC-60, AC-61, AC-62, AC-65: the suggestion can be replaced or removed, and a drag never brings it back.
  it('AC-62 AC-65 a suggested edge is replaced by a click, removed by a second click, and never suggested again', () => {
    const app = mountApp({ roadLines: SOUTH_ROAD });
    drawPlot(app, P1);
    expect(app.store.getState().editor.roads).toEqual(P1_SUGGESTED);
    expect(app.scene.design).toBeNull();

    app.act({ type: 'toggleRoadEdge', index: 1 });
    expect(app.store.getState().editor.roads).toEqual([{ edgeIndex: 1, widthM: null, text: '', error: null, suggested: false }]);

    app.act({ type: 'toggleRoadEdge', index: 1 });
    expect(app.store.getState().editor.roads).toEqual([]);

    // AC-65: dragging a corner after the user removed every road does not bring a suggestion back.
    const v = P1[1]!;
    app.act({ type: 'moveVertex', index: 1, point: [v[0] + 0.00005, v[1]] });
    expect(app.store.getState().editor.roads).toEqual([]);
  });

  // AC-60, AC-61, AC-64, AC-76, AC-77, AC-65: a suggested edge with a typed width, in Office, round-trips through the link.
  it('AC-60 AC-61 AC-76 AC-77 AC-65 a suggested edge with its typed width, in Office, restores to the same results from the link', () => {
    const app = mountApp({ roadLines: SOUTH_ROAD });
    drawPlot(app, P1);
    app.act({ type: 'setBuildingType', buildingType: 'office' });
    expect(app.scene.design).toBeNull();
    app.act({ type: 'setRoadWidthText', edgeIndex: 0, text: '12' });
    const original = expectOk(app.latest.result!);
    expect(app.store.getState().editor.roads).toEqual([{ edgeIndex: 0, widthM: 12, text: '12', error: null, suggested: false }]);

    const link = app.link();
    expect(link).toMatch(/^#v=1&t=office&p=[A-Za-z0-9_-]+&r=0:12$/);

    const restored = mountApp({ roadLines: SOUTH_ROAD });
    openLink(restored, link);
    expect(restored.store.getState().editor.roads).toEqual([{ edgeIndex: 0, widthM: 12, text: '12', error: null, suggested: false }]);
    const again = expectOk(restored.latest.result!);
    expect(again.plot.areaM2).toBe(original.plot.areaM2);
    for (const regime of ['A', 'B'] as const) {
      expect(again.regimes[regime].design.totalFloorAreaM2).toBe(original.regimes[regime].design.totalFloorAreaM2);
      expect(again.regimes[regime].design.footprintAreaM2).toBe(original.regimes[regime].design.footprintAreaM2);
    }
    expect(restored.store.getState().buildingType).toBe('office');
    expect(restored.store.getState().editor.vertices).toEqual(P1);
  });

  // AC-79, AC-76: a 50-vertex plot with two roads gives a link of at most 2,000 characters that opens to the same plot.
  it('AC-79 a 50-vertex plot with two road edges links in at most 2,000 characters and opens to the same plot', () => {
    const star = plotFromMetres(
      TEST_ORIGIN,
      Array.from({ length: 50 }, (_, i) => {
        const angle = (2 * Math.PI * i) / 50;
        const radius = i % 2 === 0 ? 40 : 28;
        return [radius * Math.cos(angle), radius * Math.sin(angle)] as const;
      }),
    );
    const app = mountApp();
    drawPlot(app, star);
    chooseRoad(app, 0, '12');
    chooseRoad(app, 10, '8');
    const link = app.link();
    expect(BASE_ADDRESS.length + link.length).toBeLessThanOrEqual(2000);
    const decoded = decodeShareHash(link, evaluate);
    expect(decoded.ok).toBe(true);
    if (!decoded.ok) return;
    expect(decoded.state.vertices).toEqual(star);
    expect(decoded.state.roads).toEqual([
      { edgeIndex: 0, widthM: 12 },
      { edgeIndex: 10, widthM: 8 },
    ]);
  });

  // AC-80, AC-88, AC-77: an engine error shows no result, the road rows stay editable, a damaged link shows the message, and a good link restores.
  it('AC-88 AC-80 AC-77 after an engine error the road stays editable, a damaged link shows the message, and a good link restores the plot', () => {
    const app = mountApp();
    drawPlot(app, P1);
    app.failNextEvaluate();
    chooseRoad(app, 0, '12');
    expect(app.latest.result).toBeNull();
    expect(app.latest.error).toContain('Forced engine failure');
    expect(app.scene.design).toBeNull();
    expect(app.store.getState().editor.roads[0]).toMatchObject({ edgeIndex: 0, widthM: 12, text: '12' });

    app.act({ type: 'setRoadWidthText', edgeIndex: 0, text: '10' });
    expect(app.latest.error).toBeNull();
    expect(expectOk(app.latest.result!).plot.areaM2).toBeCloseTo(2000, -1);

    const damaged = '#v=1&t=office&p=abc$def!&r=';
    openLink(app, damaged);
    expect(app.store.getState().editor.notice).toBe('This link could not be opened.');

    const good = mountApp();
    drawPlot(good, P1);
    chooseRoad(good, 0, '12');
    const goodLink = good.link();
    openLink(app, goodLink);
    expect(app.store.getState().editor.notice).toBeNull();
    expect(app.latest.error).toBeNull();
    expect(app.store.getState().editor.roads).toEqual([{ edgeIndex: 0, widthM: 12, text: '12', error: null, suggested: false }]);
    expect(expectOk(app.latest.result!).regimes.A.design.totalFloorAreaM2).toBe(expectOk(good.latest.result!).regimes.A.design.totalFloorAreaM2);
  });

  // AC-81, AC-82: a link to a plot partly outside the zone restores with the outside-zone warning and results.
  it('AC-81 a link to a plot partly outside the zone restores with the outside-zone warning and results', () => {
    const east = ZONE_OUTLINE.reduce((a, b) => (b[0] > a[0] ? b : a));
    const straddling = rectangle(40, 50, [east[0], east[1]]);
    const source = mountApp();
    drawPlot(source, straddling);
    chooseRoad(source, 0, '12');
    expect(expectOk(source.latest.result!).warnings.some((w) => w.code === 'outside-zone')).toBe(true);

    const restored = mountApp();
    openLink(restored, source.link());
    const result = expectOk(restored.latest.result!);
    expect(result.warnings.some((w) => w.code === 'outside-zone')).toBe(true);
    expect(result.regimes.A.design.totalFloorAreaM2).toBe(expectOk(source.latest.result!).regimes.A.design.totalFloorAreaM2);
  });

  // AC-63, AC-77: a plot linked before any road edge was chosen restores without one, even where the map has a road beside it.
  it('AC-63 AC-77 a link of a plot with no road edge restores with no road edge', () => {
    const source = mountApp({ roadLines: NO_ROAD_LINES });
    drawPlot(source, P1);
    expect(source.store.getState().editor.roads).toEqual([]);
    const link = source.link();
    expect(link).toMatch(/&r=$/);

    const restored = mountApp({ roadLines: SOUTH_ROAD });
    openLink(restored, link);
    expect(restored.store.getState().editor.roads).toEqual([]);
  });

  // AC-65, AC-77: loading a link does not use up the suggestion for the next plot the user draws.
  it('AC-60 AC-77 after a link opens, closing a drawn plot still suggests the road edge', () => {
    const source = mountApp({ roadLines: NO_ROAD_LINES });
    drawPlot(source, P1);
    const app = mountApp({ roadLines: SOUTH_ROAD });
    openLink(app, source.link());
    app.act({ type: 'clearPlot' });
    drawPlot(app, P1);
    expect(app.store.getState().editor.roads.map((r) => [r.edgeIndex, r.suggested])).toEqual([[0, true]]);
  });

  // AC-80: with a plot still on screen, "Draw a plot to start." would be wrong, so the message stops after the first sentence.
  it('AC-80 a damaged link opened over a plot keeps the plot and leaves out "Draw a plot to start."', () => {
    const app = mountApp();
    drawPlot(app, P1);
    chooseRoad(app, 0, '12');
    openLink(app, '#v=1&t=office&p=abc$def!&r=');
    expect(app.store.getState().editor.closed).toBe(true);
    expect(app.store.getState().editor.notice).toBe('This link could not be opened.');
    expect(app.store.getState().editor.notice).not.toContain('Draw a plot');
  });

  it('AC-80 a damaged link opened on a fresh page keeps the full message and the empty start state', () => {
    const app = mountApp();
    openLink(app, '#v=1&t=office&p=abc$def!&r=');
    expect(app.store.getState().editor.vertices).toEqual([]);
    expect(app.store.getState().editor.notice).toBe(LINK_FAILED_MESSAGE);
  });
});

describe('example plots against the rules engine', () => {
  // AC-71, AC-72: every example, loaded through the store with Office selected, gives a result inside the zone with both designs.
  it.each(EXAMPLES.map((example) => [example.id, example.label] as const))('AC-71 AC-72 the %s example loads with its roads and gives both designs inside the zone', (id) => {
    const example = findExample(id)!;
    const app = mountApp();
    app.act({ type: 'setBuildingType', buildingType: 'office' }, { type: 'loadPlot', vertices: example.vertices, roads: example.roads });
    expect(app.latest.state.buildingType).toBe('office');
    const result = expectOk(app.latest.result!);
    expect(result.warnings.some((w) => w.code === 'outside-zone')).toBe(false);
    expect(result.regimes.A.design.floors.length).toBeGreaterThan(0);
    expect(app.scene.edges.filter((e) => e.role === 'road').map((e) => e.index)).toEqual(example.roads.map((r) => r.edgeIndex));
    expect(app.latest.error).toBeNull();
  });

  // AC-71, AC-75: a map road along the opposite side would be suggested for a drawn plot, but a loaded example keeps its own road edge.
  it('AC-71 AC-75 loading an example keeps its own road edge when the map has a road along another side', () => {
    const example = findExample('regular')!;
    const [, , v2, v3] = example.vertices;
    const app = mountApp({ roadLines: () => [[v2!, v3!]] });
    app.act({ type: 'loadPlot', vertices: example.vertices, roads: example.roads });
    expect(app.store.getState().editor.roads.map((r) => [r.edgeIndex, r.widthM, r.suggested])).toEqual([[0, 12, false]]);
  });
});

describe('invalid input on each journey', () => {
  // AC-41: the building-type control only sends the two options; any other value is computed as a condominium, with no error.
  it('AC-41 a building type that is neither option is computed as a condominium, with no error', () => {
    const app = mountApp();
    drawPlot(app, P1);
    chooseRoad(app, 0, '12');
    const condo = expectOk(app.latest.result!).regimes.A.design.totalFloorAreaM2;
    app.act({ type: 'setBuildingType', buildingType: 'warehouse' as BuildingType });
    expect(app.latest.error).toBeNull();
    expect(expectOk(app.latest.result!).regimes.A.design.totalFloorAreaM2).toBe(condo);
  });

  // AC-49, AC-50: a step that does not exist shows the final envelope and no step-specific figures.
  it('AC-49 a step that does not exist shows the final envelope and its design', () => {
    const app = mountApp();
    drawPlot(app, P1);
    chooseRoad(app, 0, '12');
    const final = app.scene.envelope;
    app.act({ type: 'showStage', stage: 'roof' as EnvelopeStageId });
    expect(app.scene.envelope).toEqual(final);
    expect(app.scene.design).not.toBeNull();
    expect(app.latest.error).toBeNull();
  });

  // AC-61, AC-64: text that is not a width leaves the suggested edge unconfirmed and keeps the designs hidden.
  it('AC-61 AC-64 a suggested edge with text that is not a width stays unconfirmed, with no designs', () => {
    const app = mountApp({ roadLines: SOUTH_ROAD });
    drawPlot(app, P1);
    app.act({ type: 'setRoadWidthText', edgeIndex: 0, text: 'wide' });
    const road = app.store.getState().editor.roads[0]!;
    expect(road).toMatchObject({ edgeIndex: 0, widthM: null, text: 'wide', suggested: true });
    expect(road.error).not.toBeNull();
    expect(app.latest.result!.status).toBe('needs-road');
    expect(app.scene.design).toBeNull();
  });

  // AC-71, AC-75: a loaded plot whose road edge is not on the plot is refused, and the plot on screen stays as it was.
  it('AC-71 a loaded plot whose road edge is not on the plot is refused and the plot on screen stays', () => {
    const app = mountApp();
    drawPlot(app, P1);
    chooseRoad(app, 0, '12');
    const before = app.store.getState().editor;
    const example = findExample('regular')!;
    app.act({ type: 'loadPlot', vertices: example.vertices, roads: [{ edgeIndex: 7, widthM: 12 }] });
    expect(app.store.getState().editor).toBe(before);
    expect(expectOk(app.latest.result!).plot.areaM2).toBeCloseTo(2000, -1);
  });

  // AC-05, AC-88: a plot whose edges cross gives no envelope and no error, and the road rows stay editable.
  it('AC-05 AC-88 a plot whose edges cross shows no envelope and no error, and the road width can still be edited', () => {
    const app = mountApp();
    const bowtie = plotFromMetres(TEST_ORIGIN, [[-20, -25], [20, 25], [20, -25], [-20, 25]]);
    drawPlot(app, bowtie);
    chooseRoad(app, 0, '12');
    expect(app.latest.result!.status).toBe('invalid');
    expect(app.latest.error).toBeNull();
    expect(app.scene.envelope).toEqual([]);
    expect(app.scene.design).toBeNull();
    app.act({ type: 'setRoadWidthText', edgeIndex: 0, text: '0' });
    expect(app.store.getState().editor.roads[0]!.error).not.toBeNull();
    expect(app.store.getState().editor.roads[0]!.widthM).toBe(12);
  });
});

describe('results summary, plain-language rules and road-edge confirmation', () => {
  // AC-94, AC-95, AC-99: on the Regular plot the summary table and the open-space rule quote the same designs, for each building type.
  it.each(['condominium', 'office'] as const)('AC-94 AC-95 AC-99 the summary and the open-space rule quote the same figures in %s', (buildingType) => {
    const example = findExample('regular')!;
    const app = mountApp();
    app.act({ type: 'loadPlot', vertices: example.vertices, roads: example.roads }, { type: 'setBuildingType', buildingType });
    const result = expectOk(app.latest.result!);
    const model = summaryModel(result, buildingType);
    const allowed = model.allowedFloorAreaM2!;
    // AC-94: the Regular plot's road is 12 m, so neither type has a cap and the binding limit is 8 x the plot area, from the floor area ratio rule.
    expect(model.limitReason).toBeNull();
    expect(Math.abs(allowed - 8 * result.plot.areaM2)).toBeLessThanOrEqual(1);
    const regimes = ['A', 'B'] as const;
    regimes.forEach((regime, i) => {
      const design = result.regimes[regime].design;
      const column = model.columns[i]!;
      // AC-95: the table's figures are the design's own, and its share is its floor area over the allowed floor area.
      expect(column.id).toBe(regime);
      expect(column.floorAreaM2).toBe(design.totalFloorAreaM2);
      expect(sumOfFloors(design.floors)).toBe(column.floorAreaM2);
      expect(column.percentOfLimit).toBe(Math.round((design.totalFloorAreaM2 / allowed) * 100));
      expect(column.floors).toBe(design.floors.length);
      expect(column.heightM).toBe(design.heightM);
      expect(column.footprintM2).toBe(design.footprintAreaM2);
    });
    // AC-99: each design's requirement is read from its own open-space checklist line, and the sentence quotes both.
    const openSpace = (regime: 'A' | 'B'): number => result.regimes[regime].design.checklist.find((line) => line.ruleId === 'open-space')!.required.value;
    const needs = openSpaceNeeds(result);
    expect(needs).toEqual({ A: openSpace('A'), B: openSpace('B') });
    const rule = result.rules.find((r) => r.id === 'open-space');
    expect(rule).toBeDefined();
    const percentOfPlot = buildingType === 'office' ? 10 : 30;
    expect(plain(ruleCopy(rule!, needs).sentence)).toBe(
      `Design A needs ${plain(formatArea(openSpace('A')))}, Design B needs ${plain(formatArea(openSpace('B')))} (the larger of ${percentOfPlot}% of the plot and 4% of the floor area).`,
    );
  });

  // AC-94, AC-95, AC-102: on the Narrow road example an office is capped at 5,000 m², and the summary and the stepper both say so.
  it('AC-94 AC-95 AC-102 an office on the Narrow road example has the 5,000 m² cap as its headline, shares against it and a caption that names it', () => {
    const example = findExample('narrow')!;
    const app = mountApp();
    app.act({ type: 'loadPlot', vertices: example.vertices, roads: example.roads }, { type: 'setBuildingType', buildingType: 'office' });
    const result = expectOk(app.latest.result!);
    expect(result.plot.areaM2 * 8).toBeGreaterThan(5000);
    const model = summaryModel(result, 'office');
    expect(model.allowedFloorAreaM2).toBe(5000);
    expect(plain(model.limitReason!)).toBe('Office on a road under 12 m: capped at 5,000 m²');
    model.columns.forEach((column, i) => {
      const design = result.regimes[i === 0 ? 'A' : 'B'].design;
      expect(design.totalFloorAreaM2).toBeLessThanOrEqual(5000);
      expect(column.percentOfLimit).toBe(Math.round((design.totalFloorAreaM2 / 5000) * 100));
    });
    // AC-102: Design A's floor-area cap caption names the office cap, never the mid-rise limit.
    const stage = result.regimes.A.envelope.stages!.find((s) => s.id === 'far-cap')!;
    const caption = plain(stageCaption(stage, 'A', 'office', floorAreaLimits(result.rules)));
    expect(caption).toContain('(an office on a road under 12 m may have at most 5,000 m²)');
    expect(caption).not.toContain('mid-rise');

    // Widening the road to 12 m lifts the cap: the headline is the ratio again, with no reason line.
    app.act({ type: 'setRoadWidthText', edgeIndex: example.roads[0]!.edgeIndex, text: '12' });
    const wide = summaryModel(expectOk(app.latest.result!), 'office');
    expect(wide.allowedFloorAreaM2).toBeCloseTo(8 * result.plot.areaM2, 0);
    expect(wide.limitReason).toBeNull();
  });

  // AC-104, AC-61, AC-94, AC-95, AC-98: clicking a suggested edge confirms it; typing its width then gives the summary and both designs.
  it('AC-104 AC-94 AC-95 AC-98 confirming a suggested edge and then typing its width gives the summary, both designs and the building-line figure', () => {
    const app = mountApp({ roadLines: SOUTH_ROAD });
    drawPlot(app, P1);
    app.act({ type: 'toggleRoadEdge', index: 0 });
    expect(app.store.getState().editor.roads).toEqual([{ edgeIndex: 0, widthM: null, text: '', error: null, suggested: false }]);
    expect(app.scene.design).toBeNull();

    app.act({ type: 'setRoadWidthText', edgeIndex: 0, text: '12' });
    const result = expectOk(app.latest.result!);
    const model = summaryModel(result, 'condominium');
    expect(model.columns.map((c) => c.label)).toEqual(['Design A', 'Design B']);
    expect(model.columns.map((c) => c.floorAreaM2)).toEqual([result.regimes.A.design.totalFloorAreaM2, result.regimes.B.design.totalFloorAreaM2]);
    expect(model.allowedFloorAreaM2).not.toBeNull();
    expect(app.scene.design).not.toBeNull();
    // AC-98: once a width is known the building-line sentence names the distance, not the placeholder.
    const buildingLine = result.rules.find((r) => r.id === 'building-line');
    expect(buildingLine).toBeDefined();
    expect(plain(ruleCopy(buildingLine!).sentence)).toMatch(/^Keep the building [\d.,]+ m back from the road boundary\.$/);
  });

  // Invalid input: a width that is not a number leaves the edge unconfirmed, and no summary or design is produced.
  it('AC-61 AC-104 a confirmed edge with a width that is not a number shows no summary and no designs', () => {
    const app = mountApp({ roadLines: SOUTH_ROAD });
    drawPlot(app, P1);
    app.act({ type: 'toggleRoadEdge', index: 0 }, { type: 'setRoadWidthText', edgeIndex: 0, text: 'wide' });
    expect(app.store.getState().editor.roads[0]).toMatchObject({ edgeIndex: 0, text: 'wide', suggested: false });
    expect(app.store.getState().editor.roads[0]!.error).not.toBeNull();
    expect(app.latest.result!.status).not.toBe('ok');
    expect(app.scene.design).toBeNull();
  });

  // AC-94, AC-95, AC-98, AC-99, AC-76, AC-77: a shared link in the unchanged version 1 format opens to the same summary and rules.
  it('AC-94 AC-95 AC-98 AC-99 AC-77 a shared Office link opens to the same summary totals and plain rules', () => {
    const sharer = mountApp();
    drawPlot(sharer, P1);
    chooseRoad(sharer, 0, '12');
    sharer.act({ type: 'setBuildingType', buildingType: 'office' });
    const original = expectOk(sharer.latest.result!);
    const link = sharer.link();
    expect(link).toMatch(/^#v=1&t=office&p=[A-Za-z0-9_-]+&r=0:12$/);

    const restored = mountApp();
    openLink(restored, link);
    const opened = expectOk(restored.latest.result!);
    expect(summaryModel(opened, 'office')).toEqual(summaryModel(original, 'office'));
    const plainRules = (result: typeof original) => result.rules.map((rule) => ruleCopy(rule, openSpaceNeeds(result)));
    expect(plainRules(opened)).toEqual(plainRules(original));
    expect(plainRules(opened).every((copy) => copy.sentence.length > 0 && copy.title.length > 0)).toBe(true);
  });

  // Invalid input: a damaged shared link produces no result, so no summary or plain rules are shown.
  it('AC-80 a damaged shared link gives no summary and no design', () => {
    const restored = mountApp();
    openLink(restored, '#v=2&t=office&p=AAAA&r=0:12');
    expect(restored.latest.result?.status ?? null).not.toBe('ok');
    expect(restored.scene.design).toBeNull();
  });
});
