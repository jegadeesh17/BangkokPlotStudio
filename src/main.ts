import { setWorkerUrl } from 'maplibre-gl';
import type { Map as MaplibreMap } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import './style.css';
import { createReframeDebounce, frameTarget } from './app/camera';
import { exampleSiteProblems, findExample } from './app/examples';
import { toEvaluateInput } from './app/input';
import { paddedBounds, watchPlotClose } from './app/road-suggestion';
import { createScheduler } from './app/scheduler';
import type { Frame } from './app/scheduler';
import { buildScene } from './app/scene';
import { bindShareLink, decodeShareHash, linkFailedMessage } from './app/share-link';
import type { AddressBar } from './app/share-link';
import { createStore } from './app/store';
import type { AppAction } from './app/store';
import { createWhatIfRunner } from './app/what-if';
import { createBasemap } from './basemap/basemap';
import { bindPointer } from './editor/bind-pointer';
import type { EditorState } from './editor/editor-reducer';
import { evaluate } from './rules';
import type { EvaluateInput, EvaluateResult } from './rules';
import { DeckSceneRenderer } from './render/deck-renderer';
import { initLegend } from './ui/legend';
import { createMapStatus } from './ui/map-status';
import { createPanel } from './ui/panel';

// Bundled MapLibre cannot locate its worker by itself, so point it at the worker file Vite emits.
setWorkerUrl(maplibreWorkerUrl);

declare global {
  interface Window {
    /** Only present when the URL contains ?test; the browser check drives the app through it. */
    __plotStudio?: {
      map: MaplibreMap;
      dispatch: (action: AppAction) => void;
      /** The road edges now in the editor, so the browser check can tell a suggested edge from a chosen one. */
      roads: () => EditorState['roads'];
      /** The plot's corners now in the editor, so the browser check can project them onto the map view. */
      vertices: () => EditorState['vertices'];
      /** Makes the next rules-engine call throw once, so the browser check can see the error state (AC-88). */
      failNextEvaluate: () => void;
      /** What is wrong with an example's site against the map tiles now loaded, as sentences; [] when it is good. */
      exampleSiteProblems: (id: string) => string[];
    };
  }
}

const panelRoot = document.getElementById('panel');
if (!panelRoot) throw new Error('index.html is missing the #panel element');

const basemap = createBasemap('map');
const renderer = new DeckSceneRenderer(basemap.map);
const store = createStore();

// Ease the camera to the plot, tilted to 55 degrees and far enough out to show its tallest design. The bearing stays as the user left it.
const CAMERA_EASE_MS = 900;
let latestFrame: Frame | null = null;
/** Height of the tallest design in a frame, or null while there is no result to show. */
function tallestOf(frame: Frame): number | null {
  const result = frame.result;
  return result?.status === 'ok' ? Math.max(result.regimes.A.design.heightM, result.regimes.B.design.heightM) : null;
}
function frameCameraOnPlot(frame: Frame): void {
  const { vertices } = frame.state.editor;
  if (vertices.length < 3) return;
  const tallestM = tallestOf(frame) ?? 0;
  reframeDebounce.framed(tallestM);
  const container = basemap.map.getContainer();
  const target = frameTarget(vertices, tallestM, { width: container.clientWidth, height: container.clientHeight });
  basemap.map.easeTo({ center: [target.center[0], target.center[1]], zoom: target.zoom, pitch: target.pitch, offset: [0, target.offsetY], duration: CAMERA_EASE_MS });
}

// A road-width change that moves the tallest design by 3 m or more reframes the plot once the width has settled (AC-105).
const reframeDebounce = createReframeDebounce({
  tallestNow: () => (latestFrame ? tallestOf(latestFrame) : null),
  reframe: () => {
    if (latestFrame) frameCameraOnPlot(latestFrame);
  },
});
// The road widths of the closed plot as one string, so a frame can tell a width change from a corner drag or a hover.
function roadWidthKey(roads: EditorState['roads']): string {
  return roads.map((r) => `${r.edgeIndex}:${r.widthM ?? ''}`).join('|');
}

// Set when an example or a shared link is loaded: the next frame has its result, so the camera can be framed on the plot then.
let frameOnNextFrame = false;

// The page address carries the plot, roads and building type (a shareable link). Only the fragment is written, with
// replaceState, so no history entries are added and the ?test query stays.
let lastWrittenHash: string | null = null;
const address: AddressBar = {
  read: () => window.location.href,
  replace: (hash) => {
    window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search + hash);
    lastWrittenHash = hash;
  },
};
const shareLink = bindShareLink({ store, address });

const panel = createPanel(panelRoot, store.dispatch, {
  onRecentre: () => {
    if (latestFrame) frameCameraOnPlot(latestFrame);
  },
  onLoadExample: (example) => {
    frameOnNextFrame = true;
    store.dispatch({ type: 'loadPlot', vertices: example.vertices, roads: example.roads });
  },
  // The link is written to the address first, so what is copied is exactly what the address bar shows.
  onCopyLink: () => navigator.clipboard.writeText(shareLink.flush()),
});

// What a wider road or the other building type would allow: the rules engine runs again on the settled input, never inside a frame.
const whatIf = createWhatIfRunner({ evaluate, onResult: (set) => panel.renderWhatIf(set) });

// When a plot closes with no road chosen, suggest the edge that runs along a mapped road. Runs under ?test too, so the browser
// check sees the real behaviour. The width is never filled in: the user types it.
watchPlotClose(store, basemap.roadLines);

const mapArea = document.querySelector<HTMLElement>('.map-area');
const legend = document.querySelector<HTMLElement>('.legend');
if (!mapArea || !legend) throw new Error('index.html is missing the map area or the legend');
initLegend(legend);
const mapStatus = createMapStatus(mapArea, () => basemap.retry());
basemap.onStatus((status) => mapStatus.set(status));
mapStatus.set(basemap.status());
basemap.onTileNotice((visible) => mapStatus.setTileNotice(visible));

// Only under ?test: a switch that makes the engine throw once. Without ?test the scheduler gets the real engine.
const testMode = new URLSearchParams(window.location.search).has('test');
let failNext = false;
const evaluateForScheduler = testMode
  ? (input: EvaluateInput): EvaluateResult => {
      if (failNext) {
        failNext = false;
        throw new Error('Forced engine failure (test hook)');
      }
      return evaluate(input);
    }
  : undefined;

let buildingsFaded = false;
let wasClosed = false;
let hadWidth = false;
let lastWidthKey = '';
let maskedRing: unknown = null;
const scheduler = createScheduler({
  store,
  evaluate: evaluateForScheduler,
  onFrame: (frame) => {
    latestFrame = frame;
    renderer.render(buildScene(frame.state, frame.result));
    panel.render(frame);
    whatIf.update(frame.result?.status === 'ok' ? toEvaluateInput(frame.state) : null);
    const { closed, vertices, roads } = frame.state.editor;
    // Frame the plot when it closes, and again when its road width is first accepted, because the tallest design only exists then.
    const hasWidth = closed && roads.some((r) => r.widthM !== null);
    if ((closed && !wasClosed) || (hasWidth && !hadWidth && frame.result?.status === 'ok') || (frameOnNextFrame && closed)) frameCameraOnPlot(frame);
    frameOnNextFrame = false;
    const widthKey = closed ? roadWidthKey(roads) : '';
    if (!closed) reframeDebounce.cancel();
    else if (wasClosed && widthKey !== lastWidthKey) reframeDebounce.widthChanged();
    lastWidthKey = widthKey;
    wasClosed = closed;
    hadWidth = hasWidth;
    // The ring's identity changes on every vertex move, so a drag re-cuts the buildings; hover and design switches do not.
    const ring = closed ? vertices : null;
    if (ring !== maskedRing) {
      maskedRing = ring;
      basemap.setPlotMask(ring);
    }
    if (closed !== buildingsFaded) {
      buildingsFaded = closed;
      basemap.setBuildingsFaded(closed);
    }
  },
});

// Drawing waits for the style: a click before it loads would draw a corner the user cannot see against the map.
bindPointer(basemap.map, renderer, store, () => basemap.isStyleReady());

// Opens the link in the address. A good link loads its plot; a damaged one shows the fallback message, over the start state on
// a fresh page and over the plot that stays on screen otherwise.
// Writing the address again drops a damaged fragment, or puts back the link of the plot that is still on screen.
function openLink(hash: string): void {
  const decoded = decodeShareHash(hash, evaluate);
  if (decoded.ok) {
    frameOnNextFrame = true;
    // The new plot's results start with every rule Details closed, as after clearing the plot or loading an example (AC-108).
    panel.closeRuleDetails();
    const { vertices, roads, buildingType } = decoded.state;
    store.dispatch({ type: 'loadPlot', vertices, roads, buildingType });
    return;
  }
  store.dispatch({ type: 'showNotice', text: linkFailedMessage(store.getState().editor.vertices.length > 0) });
  shareLink.flush();
}

// Before the first frame, so a link opens straight onto its plot.
if (window.location.hash !== '') openLink(window.location.hash);
// A link pasted into the address bar of this tab. The fragment this page wrote itself is not a new link.
window.addEventListener('hashchange', () => {
  const hash = window.location.hash;
  if (hash !== '' && hash !== lastWrittenHash) openLink(hash);
});
scheduler.flush();

if (testMode) {
  window.__plotStudio = {
    map: basemap.map,
    dispatch: store.dispatch,
    roads: () => store.getState().editor.roads,
    vertices: () => store.getState().editor.vertices,
    failNextEvaluate: () => {
      failNext = true;
    },
    exampleSiteProblems: (id) => {
      const example = findExample(id);
      if (!example) throw new Error(`no example ${id}`);
      return exampleSiteProblems(example, basemap.roadLines(paddedBounds(example.vertices)), basemap.buildingOutlines(paddedBounds(example.vertices)));
    },
  };
}
