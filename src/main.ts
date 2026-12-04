import { setWorkerUrl } from 'maplibre-gl';
import type { Map as MaplibreMap } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import './style.css';
import { createScheduler } from './app/scheduler';
import { buildScene } from './app/scene';
import { createStore } from './app/store';
import type { AppAction } from './app/store';
import { createBasemap } from './basemap/basemap';
import { bindPointer } from './editor/bind-pointer';
import { DeckSceneRenderer } from './render/deck-renderer';
import { createPanel } from './ui/panel';

// Bundled MapLibre cannot locate its worker by itself, so point it at the worker file Vite emits.
setWorkerUrl(maplibreWorkerUrl);

declare global {
  interface Window {
    /** Only present when the URL contains ?test; the browser check drives the app through it. */
    __plotStudio?: { map: MaplibreMap; dispatch: (action: AppAction) => void };
  }
}

const panelRoot = document.getElementById('panel');
if (!panelRoot) throw new Error('index.html is missing the #panel element');

const basemap = createBasemap('map');
const renderer = new DeckSceneRenderer(basemap.map);
const store = createStore();
const panel = createPanel(panelRoot, store.dispatch);

let buildingsFaded = false;
let maskedRing: unknown = null;
const scheduler = createScheduler({
  store,
  onFrame: (frame) => {
    renderer.render(buildScene(frame.state, frame.result));
    panel.render(frame);
    const { closed, vertices } = frame.state.editor;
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

bindPointer(basemap.map, renderer, store);
scheduler.flush();

if (new URLSearchParams(window.location.search).has('test')) {
  window.__plotStudio = { map: basemap.map, dispatch: store.dispatch };
}
