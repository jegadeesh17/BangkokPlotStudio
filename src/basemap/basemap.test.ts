import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BasemapStatus } from './basemap';

// basemap.ts imports MapLibre, which needs a browser. The status logic and the road query are tested here, against a stand-in
// map that records its event handlers and answers querySourceFeatures from a list the test sets.
const tileFeatures = vi.hoisted(() => ({ list: [] as unknown[], calls: [] as unknown[][] }));
// The style's layers the stand-in map reports, and the visibility changes it was asked to make.
const styleLayers = vi.hoisted(() => ({ list: [] as { id: string; 'source-layer'?: string }[], visibility: [] as [string, string, unknown][] }));
vi.mock('maplibre-gl', () => ({
  NavigationControl: class {},
  Map: class {
    handlers = new Map<string, (event?: unknown) => void>();
    on(type: string, handler: (event?: unknown) => void) {
      this.handlers.set(type, handler);
    }
    addControl() {}
    getLayer() {
      return undefined;
    }
    addLayer() {}
    getFilter() {
      return undefined;
    }
    setFilter() {}
    setPaintProperty() {}
    getStyle() {
      return { layers: styleLayers.list, sources: {} };
    }
    setLayoutProperty(...args: [string, string, unknown]) {
      styleLayers.visibility.push(args);
    }
    isStyleLoaded() {
      return true;
    }
    loaded() {
      return true;
    }
    querySourceFeatures(...args: unknown[]) {
      tileFeatures.calls.push(args);
      return tileFeatures.list;
    }
  },
}));

const { TILE_FAILURE_THRESHOLD, TILE_FAILURE_WINDOW_MS, buildingOutlinesFromFeatures, createBasemap, createStatusMachine, createTileFailureCounter, roadLinesFromFeatures } = await import('./basemap');
import type { TileFeature } from './basemap';

type Listener = (event?: { error?: unknown; sourceId?: string }) => void;

// An event emitter shaped like the part of a MapLibre map that the status logic listens to.
function fakeMap() {
  const listeners = new Map<string, Listener[]>();
  return {
    on(type: string, listener: Listener) {
      listeners.set(type, [...(listeners.get(type) ?? []), listener]);
    },
    emit(type: string, event?: { error?: unknown; sourceId?: string }) {
      for (const listener of listeners.get(type) ?? []) listener(event);
    },
  };
}

function setup() {
  const map = fakeMap();
  const machine = createStatusMachine(map as unknown as Parameters<typeof createStatusMachine>[0]);
  const seen: BasemapStatus[] = [];
  machine.onStatus((status) => seen.push(status));
  return { map, machine, seen };
}

const tileError = () => ({ error: new Error('Failed to fetch tile'), sourceId: 'openmaptiles' });

describe('basemap status', () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  afterEach(() => warn.mockClear());

  it('starts loading and becomes ready on the first idle', () => {
    const { map, machine, seen } = setup();
    expect(machine.status()).toBe('loading');
    map.emit('idle');
    expect(machine.status()).toBe('ready');
    expect(seen).toEqual(['ready']);
  });

  // AC-87
  it('AC-87 keeps ready, and logs a warning, when a tile fails after the first idle', () => {
    const { map, machine, seen } = setup();
    map.emit('idle');
    map.emit('error', tileError());
    expect(machine.status()).toBe('ready');
    expect(seen).toEqual(['ready']);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('AC-87 keeps ready through repeated tile failures and later idles', () => {
    const { map, machine } = setup();
    map.emit('idle');
    map.emit('error', tileError());
    map.emit('error', tileError());
    map.emit('idle');
    expect(machine.status()).toBe('ready');
  });

  // AC-87: the full-screen error is for a style failure or a failed first load.
  it('AC-87 gives error for a style failure after the first idle', () => {
    const { map, machine } = setup();
    map.emit('idle');
    map.emit('error', { error: new Error('Style could not be loaded') });
    expect(machine.status()).toBe('error');
  });

  it('AC-87 gives error for a failure before the first idle, including a tile failure', () => {
    const early = setup();
    early.map.emit('error', tileError());
    expect(early.machine.status()).toBe('error');

    const style = setup();
    style.map.emit('error', { error: new Error('Style could not be loaded') });
    expect(style.machine.status()).toBe('error');
  });

  it('ignores a request that was cancelled because the camera moved on', () => {
    const { map, machine } = setup();
    const abort = new Error('cancelled');
    abort.name = 'AbortError';
    map.emit('error', { error: abort, sourceId: 'openmaptiles' });
    expect(machine.status()).toBe('loading');
    expect(warn).not.toHaveBeenCalled();
  });

  it('goes back to loading for Retry and to ready on the next idle', () => {
    const { map, machine, seen } = setup();
    map.emit('error', { error: new Error('offline') });
    machine.markLoading();
    expect(machine.status()).toBe('loading');
    map.emit('idle');
    expect(seen).toEqual(['error', 'loading', 'ready']);
  });

  it('stops calling a listener after it unsubscribes', () => {
    const { map, machine } = setup();
    const extra: BasemapStatus[] = [];
    const off = machine.onStatus((status) => extra.push(status));
    off();
    map.emit('idle');
    expect(extra).toEqual([]);
  });
});

// AC-106: 5 or more tile failures within 10 s after the first load raise a notice; the next idle with no new failure clears it.
describe('tile failure notice', () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    warn.mockClear();
  });

  function noticeSetup() {
    const base = setup();
    const notices: boolean[] = [];
    base.machine.onTileNotice((visible) => notices.push(visible));
    base.map.emit('idle');
    return { ...base, notices };
  }
  const fail = (map: ReturnType<typeof fakeMap>, count: number, gapMs = 0) => {
    for (let i = 0; i < count; i++) {
      map.emit('error', tileError());
      vi.advanceTimersByTime(gapMs);
    }
  };

  it('AC-106 shows nothing for a single failure, or for four', () => {
    const { map, machine, notices } = noticeSetup();
    fail(map, 1);
    expect(machine.tileNotice()).toBe(false);
    fail(map, TILE_FAILURE_THRESHOLD - 2);
    expect(machine.tileNotice()).toBe(false);
    expect(notices).toEqual([]);
    expect(machine.status()).toBe('ready');
  });

  it('AC-106 shows the notice at the fifth failure within 10 s and keeps the map ready', () => {
    const { map, machine, notices } = noticeSetup();
    fail(map, TILE_FAILURE_THRESHOLD, 1000);
    expect(machine.tileNotice()).toBe(true);
    expect(notices).toEqual([true]);
    expect(machine.status()).toBe('ready');
  });

  it('AC-106 does not count failures that are more than 10 s apart', () => {
    const { map, machine } = noticeSetup();
    fail(map, TILE_FAILURE_THRESHOLD, TILE_FAILURE_WINDOW_MS / 2 + 1);
    expect(machine.tileNotice()).toBe(false);
  });

  it('AC-106 keeps the notice through the idle that follows the failures and hides it at the next idle with no new failure', () => {
    const { map, machine, notices } = noticeSetup();
    fail(map, TILE_FAILURE_THRESHOLD);
    map.emit('idle');
    expect(machine.tileNotice()).toBe(true);
    map.emit('idle');
    expect(machine.tileNotice()).toBe(false);
    expect(notices).toEqual([true, false]);
  });

  it('AC-106 keeps the notice while failures keep coming between idles, and needs 5 fresh failures after it is hidden', () => {
    const { map, machine } = noticeSetup();
    fail(map, TILE_FAILURE_THRESHOLD);
    map.emit('idle');
    fail(map, 1);
    map.emit('idle');
    expect(machine.tileNotice()).toBe(true);
    map.emit('idle');
    expect(machine.tileNotice()).toBe(false);
    fail(map, TILE_FAILURE_THRESHOLD - 1);
    expect(machine.tileNotice()).toBe(false);
  });

  it('AC-106 never counts failures before the first idle, which stay the full-screen error', () => {
    const { map, machine } = setup();
    map.emit('error', tileError());
    expect(machine.status()).toBe('error');
    expect(machine.tileNotice()).toBe(false);
  });

  it('AC-106 ignores cancelled requests', () => {
    const { map, machine } = noticeSetup();
    const abort = new Error('cancelled');
    abort.name = 'AbortError';
    for (let i = 0; i < TILE_FAILURE_THRESHOLD * 2; i++) map.emit('error', { error: abort, sourceId: 'openmaptiles' });
    expect(machine.tileNotice()).toBe(false);
  });

  it('AC-106 counter counts failures in a sliding 10 s window', () => {
    let t = 0;
    const within = createTileFailureCounter(() => t);
    for (const at of [0, 3000, 6000, 9000]) {
      t = at;
      expect(within.failure()).toBe(false);
    }
    t = 9999;
    expect(within.failure()).toBe(true);

    const outside = createTileFailureCounter(() => t);
    for (const at of [0, 3000, 6000, 9000]) {
      t = at;
      outside.failure();
    }
    t = 10_000; // the first failure has just left the window
    expect(outside.failure()).toBe(false);
  });
});

// AC-60, AC-63: the tile query that feeds the road-edge suggestion.
describe('road lines from the map tiles', () => {
  const BOUNDS: [[number, number], [number, number]] = [[100.5, 13.7], [100.51, 13.71]];
  const inside = [[100.502, 13.702], [100.503, 13.702]];
  const feature = (properties: Record<string, unknown> | null, geometry: TileFeature['geometry']): TileFeature => ({ properties, geometry });
  const lineString = (coordinates: number[][]): TileFeature['geometry'] => ({ type: 'LineString', coordinates });

  it('AC-60 keeps the seven drivable classes, drops tunnels, and keeps bridges and ground-level roads', () => {
    for (const roadClass of ['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'minor', 'service']) {
      expect(roadLinesFromFeatures([feature({ class: roadClass }, lineString(inside))], BOUNDS), roadClass).toEqual([inside]);
    }
    expect(roadLinesFromFeatures([feature({ class: 'minor', brunnel: 'bridge' }, lineString(inside))], BOUNDS)).toEqual([inside]);
    expect(roadLinesFromFeatures([feature({ class: 'minor', brunnel: 'tunnel' }, lineString(inside))], BOUNDS)).toEqual([]);
    for (const roadClass of ['path', 'rail', 'track', 'pier', 'transit', 'bus_guideway']) {
      expect(roadLinesFromFeatures([feature({ class: roadClass }, lineString(inside))], BOUNDS), roadClass).toEqual([]);
    }
    expect(roadLinesFromFeatures([feature(null, lineString(inside)), feature({}, lineString(inside))], BOUNDS)).toEqual([]);
  });

  it('AC-60 flattens a MultiLineString into one line per part and ignores other geometry types', () => {
    const multi = feature({ class: 'minor' }, { type: 'MultiLineString', coordinates: [inside, [[100.504, 13.704], [100.505, 13.704]]] });
    expect(roadLinesFromFeatures([multi], BOUNDS)).toEqual([inside, [[100.504, 13.704], [100.505, 13.704]]]);
    const polygon = feature({ class: 'minor' }, { type: 'Polygon', coordinates: [[[100.5, 13.7], [100.51, 13.7], [100.51, 13.71], [100.5, 13.7]]] });
    expect(roadLinesFromFeatures([polygon, feature({ class: 'minor' }, { type: 'Point', coordinates: [100.502, 13.702] })], BOUNDS)).toEqual([]);
  });

  it('AC-60 keeps only features whose bounding box meets the bounds, and drops the height of 3D points', () => {
    const far = feature({ class: 'minor' }, lineString([[100.6, 13.7], [100.61, 13.7]]));
    const crossing = feature({ class: 'minor' }, lineString([[100.49, 13.705], [100.52, 13.705]]));
    const withZ = feature({ class: 'minor' }, lineString([[100.502, 13.702, 5], [100.503, 13.702, 5]]));
    expect(roadLinesFromFeatures([far], BOUNDS)).toEqual([]);
    expect(roadLinesFromFeatures([crossing], BOUNDS)).toEqual([[[100.49, 13.705], [100.52, 13.705]]]);
    expect(roadLinesFromFeatures([withZ], BOUNDS)).toEqual([inside]);
  });

  it('AC-63 gives nothing for an empty tile list, a malformed geometry or a single point', () => {
    expect(roadLinesFromFeatures([], BOUNDS)).toEqual([]);
    expect(roadLinesFromFeatures([feature({ class: 'minor' }, { type: 'LineString' })], BOUNDS)).toEqual([]);
    expect(roadLinesFromFeatures([feature({ class: 'minor' }, lineString([[100.502, 13.702]]))], BOUNDS)).toEqual([]);
  });

  it('AC-63 returns [] before the style has loaded, without asking the map, and queries the transportation layer after', () => {
    tileFeatures.calls.length = 0;
    tileFeatures.list = [feature({ class: 'minor' }, lineString(inside)), feature({ class: 'rail' }, lineString(inside))];
    const basemap = createBasemap({ clientWidth: 0 } as unknown as HTMLElement);
    expect(basemap.roadLines(BOUNDS)).toEqual([]);
    expect(tileFeatures.calls).toEqual([]);
    (basemap.map as unknown as { handlers: Map<string, () => void> }).handlers.get('load')?.();
    // Called without its object, as main.ts hands it to the suggestion watcher.
    const { roadLines } = basemap;
    expect(roadLines(BOUNDS)).toEqual([inside]);
    expect(tileFeatures.calls).toEqual([['openmaptiles', { sourceLayer: 'transportation' }]]);
  });
});

// AC-103: point-of-interest layers are hidden once the style has loaded.
describe('point-of-interest layers', () => {
  const load = () => {
    styleLayers.visibility.length = 0;
    const basemap = createBasemap({ clientWidth: 0 } as unknown as HTMLElement);
    (basemap.map as unknown as { handlers: Map<string, () => void> }).handlers.get('load')?.();
  };

  it('AC-103 hides every layer whose source layer is poi and leaves street names, transit lines and the zone outline', () => {
    styleLayers.list = [
      { id: 'background' },
      { id: 'poi_r20', 'source-layer': 'poi' },
      { id: 'poi_r7', 'source-layer': 'poi' },
      { id: 'poi_transit', 'source-layer': 'poi' },
      { id: 'highway-name-major', 'source-layer': 'transportation_name' },
      { id: 'railway-transit', 'source-layer': 'transportation' },
      { id: 'zone-outline' },
    ];
    load();
    expect(styleLayers.visibility).toEqual([
      ['poi_r20', 'visibility', 'none'],
      ['poi_r7', 'visibility', 'none'],
      ['poi_transit', 'visibility', 'none'],
    ]);
  });

  it('AC-103 changes nothing when the style has no poi layer, and waits for the style to load', () => {
    styleLayers.list = [{ id: 'highway-name-major', 'source-layer': 'transportation_name' }];
    load();
    expect(styleLayers.visibility).toEqual([]);
    styleLayers.list = [{ id: 'poi_r1', 'source-layer': 'poi' }];
    styleLayers.visibility.length = 0;
    createBasemap({ clientWidth: 0 } as unknown as HTMLElement);
    expect(styleLayers.visibility).toEqual([]);
  });
});

// AC-93: the building outlines the example-site check reads from the tiles.
describe('building outlines from the map tiles', () => {
  const BOUNDS: [[number, number], [number, number]] = [[100.5, 13.7], [100.51, 13.71]];
  const square = [[100.502, 13.702], [100.503, 13.702], [100.503, 13.703], [100.502, 13.703], [100.502, 13.702]];
  const feature = (geometry: TileFeature['geometry']): TileFeature => ({ properties: {}, geometry });

  it('AC-93 returns the outer ring without its closing point and ignores holes', () => {
    const hole = [[100.5022, 13.7022], [100.5023, 13.7022], [100.5023, 13.7023], [100.5022, 13.7022]];
    expect(buildingOutlinesFromFeatures([feature({ type: 'Polygon', coordinates: [square, hole] })], BOUNDS)).toEqual([square.slice(0, 4)]);
  });

  it('AC-93 returns every polygon of a MultiPolygon and drops lines, points and rings with fewer than three points', () => {
    const other = [[100.505, 13.705], [100.506, 13.705], [100.506, 13.706], [100.505, 13.705]];
    const multi = feature({ type: 'MultiPolygon', coordinates: [[square], [other]] });
    expect(buildingOutlinesFromFeatures([multi], BOUNDS)).toEqual([square.slice(0, 4), other.slice(0, 3)]);
    expect(buildingOutlinesFromFeatures([feature({ type: 'LineString', coordinates: square }), feature({ type: 'Point', coordinates: [100.502, 13.702] })], BOUNDS)).toEqual([]);
    expect(buildingOutlinesFromFeatures([feature({ type: 'Polygon', coordinates: [[[100.502, 13.702], [100.503, 13.702]]] })], BOUNDS)).toEqual([]);
  });

  it('AC-93 keeps only outlines whose bounding box meets the bounds', () => {
    const far = square.map(([lng, lat]) => [lng + 0.1, lat]);
    expect(buildingOutlinesFromFeatures([feature({ type: 'Polygon', coordinates: [far] })], BOUNDS)).toEqual([]);
    expect(buildingOutlinesFromFeatures([], BOUNDS)).toEqual([]);
  });

  it('AC-93 asks the tile source for the building layer and returns [] before the style has loaded', () => {
    tileFeatures.calls.length = 0;
    tileFeatures.list = [feature({ type: 'Polygon', coordinates: [square] })];
    const basemap = createBasemap({ clientWidth: 0 } as unknown as HTMLElement);
    expect(basemap.buildingOutlines(BOUNDS)).toEqual([]);
    expect(tileFeatures.calls).toEqual([]);
    (basemap.map as unknown as { handlers: Map<string, () => void> }).handlers.get('load')?.();
    const { buildingOutlines } = basemap;
    expect(buildingOutlines(BOUNDS)).toEqual([square.slice(0, 4)]);
    expect(tileFeatures.calls).toEqual([['openmaptiles', { sourceLayer: 'building' }]]);
  });
});
