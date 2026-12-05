// Visible rules, wired end to end: the road-width slider's text, the store, the frame scheduler, the rules engine, the
// what-if runner and lines, the summary model, the open-space layer and the shareable link. The app is mounted the way
// main.ts mounts it, with only the animation frame and the address bar replaced. The DOM-only parts (the slider element,
// the Details disclosures, the legend element) are checked in the browser check; here the legend markup and the swatch
// colour are read from the page and stylesheet sources. Each test names the acceptance criteria (SPEC section 4d) it covers.
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { evaluate } from '../rules';
import type { BuildingType, EvaluateInput, EvaluateResult, LngLat, Ring } from '../rules';
import { areaOfM2, expectOk, rectangle } from '../rules/test-helpers';
import { RecordingRenderer } from '../render/recording-renderer';
import type { Scene } from '../render/scene-types';
import { OPEN_SPACE } from '../render/colours';
import { summaryModel } from '../ui/summary';
import { linesAfterResultChange, whatIfLines } from '../ui/what-if-lines';
import { createWhatIfRunner, whatIfVariants } from './what-if';
import type { WhatIfSet } from './what-if';
import { findExample } from './examples';
import { toEvaluateInput } from './input';
import { buildScene } from './scene';
import { createScheduler } from './scheduler';
import type { Frame } from './scheduler';
import { bindShareLink, decodeShareHash, linkFailedMessage } from './share-link';
import type { AddressBar } from './share-link';
import { createStore } from './store';
import type { AppAction, Store } from './store';

type Ok = Extract<EvaluateResult, { status: 'ok' }>;

interface App {
  store: Store;
  renderer: RecordingRenderer;
  /** Dispatches the actions, then runs the pending animation frame, as the browser does before the next paint. */
  act(...actions: AppAction[]): void;
  /** Lets the what-if runner's wait and its per-variant tasks finish, as they do within a second in the page. */
  settle(): void;
  readonly latest: Frame;
  readonly scene: Scene;
  /** The what-if lines the panel shows: the last delivered set, read against the latest result. */
  readonly lines: string[];
  /** Whether the lines shown belong to an earlier input (the panel dims them and marks the list aria-busy). */
  readonly pending: boolean;
  /** The input key of the last delivered what-if set. */
  readonly deliveredKey: string | null;
  /** The fragment the share link writes for the current plot. */
  link(): string;
}

/** The same wiring as main.ts for the store, scene, engine input, what-if runner and share link. */
function mountApp(): App {
  const store = createStore();
  const renderer = new RecordingRenderer();
  const frames: Frame[] = [];
  const queued: { id: number; run: () => void }[] = [];
  let nextId = 1;
  let shownLines: string[] = [];
  let shownPending = false;
  let roadEdges: number[] = [];
  let lastResult: EvaluateResult | null | undefined;
  let deliveredKey: string | null = null;
  let latestOk: { result: Ok; buildingType: BuildingType } | null = null;

  const whatIf = createWhatIfRunner({
    evaluate,
    onResult: (set: WhatIfSet | null) => {
      deliveredKey = set?.key ?? null;
      // The panel names a road by its place in its list of roads.
      const title = (edgeIndex: number): string | undefined => (roadEdges.includes(edgeIndex) ? `Road ${roadEdges.indexOf(edgeIndex) + 1}` : undefined);
      shownLines = set === null || latestOk === null ? [] : whatIfLines(latestOk.result, set, latestOk.buildingType, title);
      shownPending = false;
    },
  });
  const scheduler = createScheduler({
    store,
    evaluate,
    onFrame: (frame) => {
      frames.push(frame);
      renderer.render(buildScene(frame.state, frame.result));
      const earlierType = latestOk?.buildingType ?? null;
      latestOk = frame.result?.status === 'ok' ? { result: frame.result, buildingType: frame.state.buildingType } : null;
      roadEdges = frame.state.editor.roads.map((road) => road.edgeIndex);
      // What the panel does when a new result arrives: keep the earlier lines dimmed, or clear them after a building-type change.
      if (frame.result !== lastResult) {
        lastResult = frame.result;
        ({ lines: shownLines, pending: shownPending } = latestOk === null ? { lines: [], pending: false } : linesAfterResultChange(shownLines, earlierType, latestOk.buildingType));
      }
      whatIf.update(frame.result?.status === 'ok' ? toEvaluateInput(frame.state) : null);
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
  let fragment = '';
  const address: AddressBar = {
    read: () => `https://plot-studio.example.com/app?test${fragment}`,
    replace: (hash) => {
      fragment = hash;
    },
  };
  const share = bindShareLink({ store, address });
  scheduler.flush();

  return {
    store,
    renderer,
    act(...actions) {
      for (const action of actions) store.dispatch(action);
      while (queued.length > 0) queued.shift()!.run();
    },
    settle() {
      vi.advanceTimersByTime(1_000);
    },
    get latest() {
      return frames[frames.length - 1]!;
    },
    get scene() {
      return renderer.lastScene!;
    },
    get lines() {
      return shownLines;
    },
    get pending() {
      return shownPending;
    },
    get deliveredKey() {
      return deliveredKey;
    },
    link() {
      const full = share.flush();
      return full.slice(full.indexOf('#'));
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

function drawPlot(ring: Ring): AppAction[] {
  return [...ring.map((point): AppAction => ({ type: 'addVertex', point })), { type: 'closePlot' }];
}

/** The formatters put a non-breaking space before the unit; assertions compare plain text. */
const plain = (text: string): string => text.replace(/ /g, ' ');

/** The plot's centre, used as the local plane origin when measuring a drawn shape. */
function centreOf(ring: Ring): LngLat {
  const lngs = ring.map((p) => p[0]);
  const lats = ring.map((p) => p[1]);
  return [(Math.min(...lngs) + Math.max(...lngs)) / 2, (Math.min(...lats) + Math.max(...lats)) / 2];
}

/** A direct computation of what the what-if lines must say for an input: the same variants through the real engine. */
function linesDirectly(input: EvaluateInput, roadEdges: readonly number[] = []): string[] {
  const current = expectOk(evaluate(input));
  const set: WhatIfSet = {
    key: JSON.stringify(input),
    results: whatIfVariants(input).map((variant) => ({ variant, result: evaluate(variant.input) })),
  };
  return whatIfLines(current, set, input.buildingType, (edgeIndex) => (roadEdges.includes(edgeIndex) ? `Road ${roadEdges.indexOf(edgeIndex) + 1}` : undefined));
}

const P1 = rectangle(40, 50);

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('road-width slider into the what-if lines and the summary (AC-111, AC-113, AC-116, AC-122)', () => {
  // AC-111, AC-116: the slider writes the same text as typing, so the 12 m line follows the slider and disappears at 12 m.
  it('AC-111 AC-116 moving the slider to 12 m removes the 12 m road line, and moving it to 10.5 m brings it back against 10.5 m', () => {
    const app = mountApp();
    app.act(...drawPlot(P1), { type: 'toggleRoadEdge', index: 0 }, { type: 'setRoadWidthText', edgeIndex: 0, text: '8' }, { type: 'setBuildingType', buildingType: 'office' });
    app.settle();
    expect(app.lines.map(plain)).toContain('On a 12 m road: up to 16,000 m² (now 5,000 m²).');

    // The slider's value goes in as the text a user would have typed (the box and the slider share one action).
    app.act({ type: 'setRoadWidthText', edgeIndex: 0, text: '12' });
    app.settle();
    expect(app.lines.some((line) => line.startsWith('On a '))).toBe(false);
    expect(app.deliveredKey).toBe(JSON.stringify(toEvaluateInput(app.latest.state)));
    expect(summaryModel(expectOk(app.latest.result!), 'office').allowedFloorAreaM2).toBe(16_000);

    app.act({ type: 'setRoadWidthText', edgeIndex: 0, text: '10.5' });
    app.settle();
    expect(app.lines.map(plain)).toContain('On a 12 m road: up to 16,000 m² (now 5,000 m²).');
    expect(app.deliveredKey).toBe(JSON.stringify(toEvaluateInput(app.latest.state)));
  });

  // AC-111, AC-122: a slider value reaches the page address, so the link opens to the same road.
  it('AC-111 the slider value is written to the page address as the road width', () => {
    const app = mountApp();
    app.act(...drawPlot(P1), { type: 'toggleRoadEdge', index: 0 }, { type: 'setRoadWidthText', edgeIndex: 0, text: '10.5' });
    expect(app.link()).toContain('r=0:10.5');
  });

  // AC-113, invalid input: a rejected width keeps the previous results and the previous lines, and asks the runner for nothing.
  it('AC-113 a rejected width keeps the previous lines and the previous results', () => {
    const app = mountApp();
    app.act(...drawPlot(P1), { type: 'toggleRoadEdge', index: 0 }, { type: 'setRoadWidthText', edgeIndex: 0, text: '8' }, { type: 'setBuildingType', buildingType: 'office' });
    app.settle();
    const before = app.lines.map(plain);
    const resultBefore = app.latest.result;
    expect(before).toContain('On a 12 m road: up to 16,000 m² (now 5,000 m²).');

    app.act({ type: 'setRoadWidthText', edgeIndex: 0, text: '12x' });
    app.settle();
    expect(app.latest.state.editor.roads[0]).toMatchObject({ widthM: 8, error: expect.any(String) });
    expect(app.latest.result).toEqual(resultBefore);
    expect(app.lines.map(plain)).toEqual(before);
  });

  // AC-113, invalid input: a width outside the slider's range but accepted by the width rule is used as typed; the slider end is only a position.
  it('AC-113 a width of 2 m typed in the box is used by the results and the what-if input, not clamped to the slider end', () => {
    const app = mountApp();
    app.act(...drawPlot(P1), { type: 'toggleRoadEdge', index: 0 }, { type: 'setRoadWidthText', edgeIndex: 0, text: '2' });
    app.settle();
    expect(app.latest.state.editor.roads[0]).toMatchObject({ widthM: 2, error: null });
    expect(JSON.parse(app.deliveredKey!).roads).toEqual([{ edgeIndex: 0, widthM: 2 }]);
  });

  // AC-122: applying the change a line describes gives the figures it stated, through the same wiring the user sees.
  it('AC-122 applying the 12 m line by moving the slider gives the summary the allowed floor area the line stated', () => {
    const app = mountApp();
    app.act(...drawPlot(P1), { type: 'toggleRoadEdge', index: 0 }, { type: 'setRoadWidthText', edgeIndex: 0, text: '8' }, { type: 'setBuildingType', buildingType: 'office' });
    app.settle();
    const stated = app.lines.map(plain).find((line) => line.startsWith('On a 12 m road'));
    expect(stated).toBe('On a 12 m road: up to 16,000 m² (now 5,000 m²).');
    expect(summaryModel(expectOk(app.latest.result!), 'office').allowedFloorAreaM2).toBe(5000);
    app.act({ type: 'setRoadWidthText', edgeIndex: 0, text: '12' });
    app.settle();
    expect(summaryModel(expectOk(app.latest.result!), 'office').allowedFloorAreaM2).toBe(16_000);
  });
});

describe('the Corner plot and the type line together (AC-107, AC-119, AC-121)', () => {
  // AC-107, AC-121: the Corner plot's Design B has no floors (its column reads dashes in the summary), and the type line
  // still reads the "same here" reason for the other building type.
  it.each(['condominium', 'office'] as const)('AC-107 AC-121 the Corner plot as %s: Design B has no floors and the type line reads "the same here"', (buildingType) => {
    const example = findExample('corner')!;
    const app = mountApp();
    app.act({ type: 'loadPlot', vertices: example.vertices, roads: example.roads }, { type: 'setBuildingType', buildingType });
    app.settle();
    const result = expectOk(app.latest.result!);
    expect(result.regimes.B.design.floors).toHaveLength(0);
    const model = summaryModel(result, buildingType);
    expect(model.columns[1]!.floors).toBe(0);
    expect(model.columns[0]!.floors).toBeGreaterThan(0);
    const typeLine = app.lines.map(plain).at(-1)!;
    const otherLabel = buildingType === 'office' ? 'As a condominium' : 'As an office';
    expect(typeLine).toMatch(new RegExp(`^${otherLabel}: the same here, because the 3 m setbacks already leave about \\d+% of the plot open\\.$`));
  });

  // AC-119, AC-121: on the Regular plot a condominium's type line reads "nearly the same", with the mid-rise limit as the reason.
  it('AC-121 AC-119 the Regular plot as a condominium reads "nearly the same" with the mid-rise reason, delivered through the runner', () => {
    const example = findExample('regular')!;
    const app = mountApp();
    app.act({ type: 'loadPlot', vertices: example.vertices, roads: example.roads });
    app.settle();
    expect(app.lines.map(plain)).toEqual(['As an office: nearly the same here, because a mid-rise building must stay under 10,000 m².']);
    expect(app.lines).toEqual(linesDirectly(toEvaluateInput(app.latest.state)!));
  });

  // AC-119, invalid input: switching the Regular plot to an office changes the type line to the condominium comparison and is never stale.
  it('AC-119 switching the Regular plot to an office names the condominium in the type line once the runner has settled', () => {
    const example = findExample('regular')!;
    const app = mountApp();
    app.act({ type: 'loadPlot', vertices: example.vertices, roads: example.roads });
    app.settle();
    app.act({ type: 'setBuildingType', buildingType: 'office' });
    app.settle();
    const typeLines = app.lines.map(plain).filter((line) => line.startsWith('As a '));
    expect(typeLines).toHaveLength(1);
    expect(typeLines[0]).toMatch(/^As a condominium: /);
    expect(app.lines).toEqual(linesDirectly(toEvaluateInput(app.latest.state)!));
  });
});

describe('what-if lines while the input changes (AC-123)', () => {
  // AC-123: a building-type change clears the earlier lines at once; they are never shown for the type the user has just left.
  it('AC-123 switching the building type clears the lines at once and the new set arrives within a second', () => {
    const app = mountApp();
    app.act(...drawPlot(P1), { type: 'toggleRoadEdge', index: 0 }, { type: 'setRoadWidthText', edgeIndex: 0, text: '8' }, { type: 'setBuildingType', buildingType: 'office' });
    app.settle();
    expect(app.lines.map(plain).some((line) => line.startsWith('As a condominium'))).toBe(true);

    app.act({ type: 'setBuildingType', buildingType: 'condominium' });
    expect(app.lines).toEqual([]);
    expect(app.pending).toBe(false);

    app.settle();
    expect(app.lines.map(plain).some((line) => line.startsWith('As an office'))).toBe(true);
    expect(app.lines.map(plain).some((line) => line.startsWith('As a condominium'))).toBe(false);
    expect(app.pending).toBe(false);
    expect(app.lines).toEqual(linesDirectly(toEvaluateInput(app.latest.state)!));
  });

  // AC-123: while a width is typed or dragged the earlier lines stay, marked as updating, and are replaced by the new set.
  it('AC-123 changing the road width keeps the earlier lines marked as updating until the new set arrives', () => {
    const app = mountApp();
    app.act(...drawPlot(P1), { type: 'toggleRoadEdge', index: 0 }, { type: 'setRoadWidthText', edgeIndex: 0, text: '8' }, { type: 'setBuildingType', buildingType: 'office' });
    app.settle();
    const earlier = app.lines;
    expect(earlier.length).toBeGreaterThan(0);
    expect(app.pending).toBe(false);

    app.act({ type: 'setRoadWidthText', edgeIndex: 0, text: '10.5' });
    expect(app.lines).toEqual(earlier);
    expect(app.pending).toBe(true);

    app.settle();
    expect(app.pending).toBe(false);
    expect(app.lines).toEqual(linesDirectly(toEvaluateInput(app.latest.state)!));
    expect(app.lines).not.toEqual(earlier);
  });

  // AC-123, invalid input: a type change after a width change that has not settled still clears everything.
  it('AC-123 switching the building type while the lines are still updating clears them', () => {
    const app = mountApp();
    app.act(...drawPlot(P1), { type: 'toggleRoadEdge', index: 0 }, { type: 'setRoadWidthText', edgeIndex: 0, text: '8' }, { type: 'setBuildingType', buildingType: 'office' });
    app.settle();
    app.act({ type: 'setRoadWidthText', edgeIndex: 0, text: '9' });
    expect(app.pending).toBe(true);
    app.act({ type: 'setBuildingType', buildingType: 'condominium' });
    expect(app.lines).toEqual([]);
    expect(app.pending).toBe(false);
  });
});

describe('what-if lines name the road on a plot with two roads (AC-116, AC-117)', () => {
  it('AC-116 the 12 m line starts with the title of the wider road, whichever of the two it is', () => {
    const app = mountApp();
    app.act(...drawPlot(P1), { type: 'toggleRoadEdge', index: 0 }, { type: 'toggleRoadEdge', index: 1 }, { type: 'setBuildingType', buildingType: 'office' });
    app.act({ type: 'setRoadWidthText', edgeIndex: 0, text: '6' }, { type: 'setRoadWidthText', edgeIndex: 1, text: '8' });
    app.settle();
    expect(app.lines.map(plain)).toContain('Road 2 at 12 m: up to 16,000 m² (now 5,000 m²).');
    expect(app.lines).toEqual(linesDirectly(toEvaluateInput(app.latest.state)!, [0, 1]));

    app.act({ type: 'setRoadWidthText', edgeIndex: 0, text: '8' }, { type: 'setRoadWidthText', edgeIndex: 1, text: '6' });
    app.settle();
    expect(app.lines.map(plain)).toContain('Road 1 at 12 m: up to 16,000 m² (now 5,000 m²).');
    expect(app.lines.some((line) => line.startsWith('On a '))).toBe(false);
  });
});

describe('open space follows the slider and the building type (AC-124, AC-125, AC-126, AC-127)', () => {
  /** The open space drawn for the shown design, measured the way AC-125 measures it. */
  function drawnOpenSpace(app: App): number {
    const ring = app.latest.state.editor.vertices;
    return areaOfM2(app.scene.openSpace!, centreOf(ring));
  }
  function shownDesign(app: App) {
    return expectOk(app.latest.result!).regimes[app.latest.state.shown].design;
  }

  // AC-125: moving the slider from 8 m to 12 m changes the office's Design A footprint, and the drawn open space follows the engine's figure.
  it('AC-125 AC-124 moving the slider from 8 m to 12 m redraws the open space for the new design', () => {
    const app = mountApp();
    app.act(...drawPlot(P1), { type: 'toggleRoadEdge', index: 0 }, { type: 'setRoadWidthText', edgeIndex: 0, text: '8' }, { type: 'setBuildingType', buildingType: 'office' });
    const at8 = drawnOpenSpace(app);
    expect(Math.abs(at8 - shownDesign(app).openSpaceM2)).toBeLessThanOrEqual(1);

    app.act({ type: 'setRoadWidthText', edgeIndex: 0, text: '12' });
    const at12 = drawnOpenSpace(app);
    const engineAt12 = expectOk(evaluate({ plot: P1, roads: [{ edgeIndex: 0, widthM: 12 }], buildingType: 'office' })).regimes.A.design.openSpaceM2;
    expect(Math.abs(at12 - engineAt12)).toBeLessThanOrEqual(1);
    expect(Math.abs(at12 - shownDesign(app).openSpaceM2)).toBeLessThanOrEqual(1);
    expect(Math.abs(at12 - at8)).toBeGreaterThan(100);
  });

  // AC-125: switching the building type redraws the open space for the same design, from the other type's engine figure.
  it('AC-125 switching the building type from condominium to office redraws the open space', () => {
    const app = mountApp();
    app.act(...drawPlot(P1), { type: 'toggleRoadEdge', index: 0 }, { type: 'setRoadWidthText', edgeIndex: 0, text: '12' });
    const condo = drawnOpenSpace(app);
    expect(Math.abs(condo - shownDesign(app).openSpaceM2)).toBeLessThanOrEqual(1);
    app.act({ type: 'setBuildingType', buildingType: 'office' });
    const office = drawnOpenSpace(app);
    const engineOffice = expectOk(evaluate({ plot: P1, roads: [{ edgeIndex: 0, widthM: 12 }], buildingType: 'office' })).regimes.A.design.openSpaceM2;
    expect(Math.abs(office - engineOffice)).toBeLessThanOrEqual(1);
    expect(Math.abs(office - shownDesign(app).openSpaceM2)).toBeLessThanOrEqual(1);
    expect(Math.abs(office - condo)).toBeGreaterThan(1);
  });

  // AC-126, invalid input: a road edge with no width (just confirmed, box empty) draws no open space; typing a width draws it.
  it('AC-126 a road edge with no width draws no open space, and a typed width draws it', () => {
    const app = mountApp();
    app.act(...drawPlot(P1), { type: 'toggleRoadEdge', index: 0 });
    expect(app.scene.openSpace ?? null).toBeNull();
    app.act({ type: 'setRoadWidthText', edgeIndex: 0, text: '12' });
    expect(app.scene.openSpace ?? null).not.toBeNull();
  });

  // AC-113, AC-126, invalid input: an emptied box is a rejected width, so the last valid width and its open space stay on screen.
  it('AC-113 AC-126 emptying a width box keeps the last valid width and its open space', () => {
    const app = mountApp();
    app.act(...drawPlot(P1), { type: 'toggleRoadEdge', index: 0 }, { type: 'setRoadWidthText', edgeIndex: 0, text: '12' });
    const before = drawnOpenSpace(app);
    app.act({ type: 'setRoadWidthText', edgeIndex: 0, text: '' });
    expect(app.latest.state.editor.roads[0]).toMatchObject({ widthM: 12, error: expect.any(String) });
    expect(Math.abs(drawnOpenSpace(app) - before)).toBeLessThanOrEqual(1);
  });

  // AC-126: an open-space shape is not drawn for an incomplete plot, even with a road typed on its first edge.
  it('AC-126 an incomplete plot with a road width draws no open space', () => {
    const app = mountApp();
    const [first, second, third] = P1;
    app.act({ type: 'addVertex', point: first! }, { type: 'addVertex', point: second! }, { type: 'addVertex', point: third! }, { type: 'toggleRoadEdge', index: 0 }, { type: 'setRoadWidthText', edgeIndex: 0, text: '12' });
    expect(app.scene.openSpace ?? null).toBeNull();
  });

  // AC-127: the legend has the open-space entry, and its swatch is the colour the map draws.
  it('AC-127 the legend lists "Open space (ground left uncovered)" with the swatch colour the map draws', () => {
    const html = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
    expect(html).toContain('<li><span class="swatch open-space"></span>Open space (ground left uncovered)</li>');
    const css = readFileSync(new URL('../style.css', import.meta.url), 'utf8');
    expect(css).toMatch(/\.swatch\.open-space\s*\{\s*background:\s*var\(--sw-open-space\)/);
    const hex = /--sw-open-space:\s*#([0-9a-f]{6})\b/i.exec(css)?.[1];
    expect(hex).toBeDefined();
    const rgb = [0, 2, 4].map((i) => parseInt(hex!.slice(i, i + 2), 16));
    expect(rgb).toEqual(OPEN_SPACE.slice(0, 3));
  });
});

describe('a shared link replaces the what-if lines (AC-108, AC-123)', () => {
  // AC-108 (the lines part): a link for another plot in the same tab shows that plot's lines, not the lines of the plot it replaced.
  it('AC-108 AC-123 opening a link for the Regular plot replaces an office on 8 m road\'s lines with the Regular plot\'s own', () => {
    const source = mountApp();
    const example = findExample('regular')!;
    source.act({ type: 'loadPlot', vertices: example.vertices, roads: example.roads });
    const regularLink = source.link();

    const app = mountApp();
    app.act(...drawPlot(P1), { type: 'toggleRoadEdge', index: 0 }, { type: 'setRoadWidthText', edgeIndex: 0, text: '8' }, { type: 'setBuildingType', buildingType: 'office' });
    app.settle();
    expect(app.lines.map(plain)).toContain('On a 12 m road: up to 16,000 m² (now 5,000 m²).');

    openLink(app, regularLink);
    app.settle();
    expect(app.lines.map(plain)).toEqual(['As an office: nearly the same here, because a mid-rise building must stay under 10,000 m².']);
    expect(app.deliveredKey).toBe(JSON.stringify(toEvaluateInput(app.latest.state)));
  });

  // AC-80, invalid input: a damaged link leaves the plot on screen and its lines as they were.
  it('AC-80 a damaged link opened over a plot leaves that plot\'s what-if lines in place', () => {
    const app = mountApp();
    app.act(...drawPlot(P1), { type: 'toggleRoadEdge', index: 0 }, { type: 'setRoadWidthText', edgeIndex: 0, text: '8' }, { type: 'setBuildingType', buildingType: 'office' });
    app.settle();
    const before = app.lines.map(plain);
    openLink(app, '#v=damaged-link-that-does-not-decode');
    app.settle();
    expect(app.lines.map(plain)).toEqual(before);
    expect(app.latest.state.editor.vertices.length).toBe(4);
  });
});
