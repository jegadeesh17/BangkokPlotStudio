// MapLibre map over OpenFreeMap. Hides the style's layer ids and the building restyle.
import { Map as MaplibreMap, NavigationControl } from 'maplibre-gl';
import type { FilterSpecification } from 'maplibre-gl';
import { ATTRIBUTION, MAP_SETTINGS, startZoomFor } from '../config';
import type { LngLat, Ring } from '../rules';

// 3D building layer that ships in the OpenFreeMap "liberty" style, and the id of our fallback if it ever goes away.
const STYLE_BUILDING_LAYER_ID = 'building-3d';
const FALLBACK_BUILDING_LAYER_ID = 'buildings-3d';

const BUILDING_COLOUR = '#b8b8b8';
const BUILDING_COLOUR_FADED = '#d4d6d9';
const BUILDING_OPACITY = 0.85;
const BUILDING_OPACITY_FADED = 0.35;

// The part of a vector or raster tile source that Retry uses.
interface TileSource {
  url?: string;
  tiles?: string[];
  setUrl?(url: string): unknown;
  setTiles?(tiles: string[]): unknown;
}

/** loading until the map first goes idle; error after a style or tile failure, until Retry; ready otherwise. */
export type BasemapStatus = 'loading' | 'ready' | 'error';

export interface Basemap {
  map: MaplibreMap;
  /** True once the style has loaded, which is when drawing may start. */
  isStyleReady(): boolean;
  status(): BasemapStatus;
  /** Calls the listener on every status change; returns an unsubscribe function. */
  onStatus(listener: (status: BasemapStatus) => void): () => void;
  /** True while tile requests keep failing after the first load (AC-106). */
  tileNotice(): boolean;
  /** Calls the listener whenever the tile-failure notice turns on or off; returns an unsubscribe function. */
  onTileNotice(listener: (visible: boolean) => void): () => void;
  /** Asks for the style (if it never loaded) or the tiles again. Only ever runs when the user asks. */
  retry(): void;
  /** Light grey, mostly transparent buildings so the plot's volumes read first. */
  setBuildingsFaded(faded: boolean): void;
  /**
   * Hides every real building that touches the plot, so the design is not drawn through an existing tower.
   * Pass the plot ring while it is closed and null otherwise; safe to call on every frame of a drag.
   */
  setPlotMask(ring: readonly LngLat[] | null): void;
  /**
   * The mapped road centrelines (cars can use them, not tunnels) that meet the bounds, given as [southwest, northeast].
   * Reads only tiles that are already loaded, so it is [] before the style has loaded or while the area's tiles are missing.
   * Segments cut at tile borders may come back twice; that does no harm to the matching.
   */
  roadLines(bounds: readonly [LngLat, LngLat]): LngLat[][];
  /**
   * The outer outlines of the mapped buildings that meet the bounds, given as [southwest, northeast], without the closing point.
   * Reads the tile source, not the drawn layer, so buildings the plot mask hides are still returned. [] before the style has
   * loaded or while the area's tiles are missing.
   */
  buildingOutlines(bounds: readonly [LngLat, LngLat]): Ring[];
}

// The vector tile source and layer that hold road centrelines in the OpenMapTiles schema OpenFreeMap serves.
const TILE_SOURCE_ID = 'openmaptiles';
const ROAD_LAYER = 'transportation';
const BUILDING_LAYER = 'building';
const POI_LAYER = 'poi';
const ROAD_CLASSES = new Set(['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'minor', 'service']);

/** The part of a tile feature the road filter reads. */
export interface TileFeature {
  properties?: Record<string, unknown> | null;
  geometry: { type: string; coordinates?: unknown };
}

function asLine(coordinates: unknown): LngLat[] {
  if (!Array.isArray(coordinates)) return [];
  return coordinates
    .filter((c): c is number[] => Array.isArray(c) && typeof c[0] === 'number' && typeof c[1] === 'number')
    .map((c): LngLat => [c[0], c[1]]);
}

/**
 * Keeps the drivable road lines of `transportation` features whose bounding box meets `bounds`
 * ([southwest, northeast]) and flattens LineString and MultiLineString geometries into plain lines.
 */
export function roadLinesFromFeatures(features: readonly TileFeature[], bounds: readonly [LngLat, LngLat]): LngLat[][] {
  const [[west, south], [east, north]] = bounds;
  const lines: LngLat[][] = [];
  for (const feature of features) {
    const { class: roadClass, brunnel } = feature.properties ?? {};
    if (typeof roadClass !== 'string' || !ROAD_CLASSES.has(roadClass) || brunnel === 'tunnel') continue;
    const { type, coordinates } = feature.geometry;
    const parts: LngLat[][] =
      type === 'LineString' ? [asLine(coordinates)] : type === 'MultiLineString' && Array.isArray(coordinates) ? coordinates.map(asLine) : [];
    const kept = parts.filter((line) => line.length >= 2);
    const points = kept.flat();
    if (points.length === 0) continue;
    const lngs = points.map((p) => p[0]);
    const lats = points.map((p) => p[1]);
    if (Math.max(...lngs) < west || Math.min(...lngs) > east || Math.max(...lats) < south || Math.min(...lats) > north) continue;
    lines.push(...kept);
  }
  return lines;
}

/** The outer ring of a Polygon, or of each polygon of a MultiPolygon, as plain points without the closing duplicate. */
function outerRings(geometry: TileFeature['geometry']): Ring[] {
  const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.type === 'MultiPolygon' && Array.isArray(geometry.coordinates) ? geometry.coordinates : [];
  const rings: Ring[] = [];
  for (const polygon of polygons) {
    if (!Array.isArray(polygon)) continue;
    const ring = asLine(polygon[0]);
    const closed = ring.length > 1 && ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1];
    const points = closed ? ring.slice(0, -1) : ring;
    if (points.length >= 3) rings.push(points);
  }
  return rings;
}

/** The outer outlines of the building features whose bounding box meets `bounds` ([southwest, northeast]); holes are ignored. */
export function buildingOutlinesFromFeatures(features: readonly TileFeature[], bounds: readonly [LngLat, LngLat]): Ring[] {
  const [[west, south], [east, north]] = bounds;
  return features
    .flatMap((feature) => outerRings(feature.geometry))
    .filter((ring) => {
      const lngs = ring.map((p) => p[0]);
      const lats = ring.map((p) => p[1]);
      return !(Math.max(...lngs) < west || Math.min(...lngs) > east || Math.max(...lats) < south || Math.min(...lats) > north);
    });
}

// MapLibre's `within` only tests points and lines, so it can never match a building polygon. `distance` accepts polygons
// and is 0 when the two shapes touch or overlap, which hides the whole building rather than leaving a stub inside the plot.
function plotMaskFilter(ring: readonly LngLat[]): FilterSpecification {
  const polygon = { type: 'Polygon', coordinates: [[...ring, ring[0]]] };
  // Negated "<= 0" so a feature with no measurable distance stays visible instead of vanishing.
  return ['!', ['<=', ['distance', polygon], 0]] as unknown as FilterSpecification;
}

/** The part of a map that decides the status: it reports idle and error events. */
export interface MapEventSource {
  on(type: 'idle', listener: () => void): unknown;
  on(type: 'error', listener: (event: { error?: unknown; sourceId?: string }) => void): unknown;
}

export interface StatusMachine {
  status(): BasemapStatus;
  onStatus(listener: (status: BasemapStatus) => void): () => void;
  /** True while the non-blocking "tiles keep failing" notice should show (AC-106). */
  tileNotice(): boolean;
  /** Calls the listener whenever the notice turns on or off; returns an unsubscribe function. */
  onTileNotice(listener: (visible: boolean) => void): () => void;
  /** Used by Retry: back to loading until the map next goes idle. */
  markLoading(): void;
}

/** How many tile failures within the window raise the notice (AC-106). */
export const TILE_FAILURE_THRESHOLD = 5;
/** The sliding window, in milliseconds, in which the failures are counted (AC-106). */
export const TILE_FAILURE_WINDOW_MS = 10_000;

export interface TileFailureCounter {
  /** Counts one failed tile request; returns whether the notice should now show. */
  failure(): boolean;
  /**
   * The map went idle. The notice goes away only when no failure came in since the previous idle, so the idle that follows a
   * burst of failures leaves it up. Returns whether the notice should now show.
   */
  idle(): boolean;
  visible(): boolean;
}

/**
 * Counts tile failures in a sliding window and decides when the notice shows (AC-106). Pure apart from the clock: `now` is
 * `Date.now` by default, so tests drive it with fake timers.
 */
export function createTileFailureCounter(now: () => number = Date.now): TileFailureCounter {
  let failedAt: number[] = [];
  let failedSinceIdle = false;
  let visible = false;
  return {
    failure() {
      const t = now();
      failedAt = failedAt.filter((at) => t - at < TILE_FAILURE_WINDOW_MS);
      failedAt.push(t);
      failedSinceIdle = true;
      if (failedAt.length >= TILE_FAILURE_THRESHOLD) visible = true;
      return visible;
    },
    idle() {
      if (!failedSinceIdle) {
        visible = false;
        failedAt = [];
      }
      failedSinceIdle = false;
      return visible;
    },
    visible: () => visible,
  };
}

/**
 * Decides when the full-screen map failure shows. A style failure, or any failure before the map first goes idle, is
 * an error. After that first idle, a failed tile (an error event that carries a source id) is logged and ignored, so one
 * bad tile never takes the working map away from the user (AC-87); only when 5 or more fail within 10 s does a non-blocking
 * notice appear, until the map is next idle with no new failure (AC-106).
 */
export function createStatusMachine(emitter: MapEventSource, now?: () => number): StatusMachine {
  let status: BasemapStatus = 'loading';
  let hasBeenIdle = false;
  const listeners = new Set<(status: BasemapStatus) => void>();
  const noticeListeners = new Set<(visible: boolean) => void>();
  const counter = createTileFailureCounter(now);
  let noticeShown = false;
  const setStatus = (next: BasemapStatus): void => {
    if (next === status) return;
    status = next;
    for (const listener of [...listeners]) listener(next);
  };
  const setNotice = (next: boolean): void => {
    if (next === noticeShown) return;
    noticeShown = next;
    for (const listener of [...noticeListeners]) listener(next);
  };
  emitter.on('idle', () => {
    // The first idle ends the load; only idles after it count towards clearing the notice.
    if (hasBeenIdle) setNotice(counter.idle());
    hasBeenIdle = true;
    if (status === 'loading') setStatus('ready');
  });
  emitter.on('error', (event) => {
    // A request cancelled because the camera moved on is not a failure.
    if ((event.error as Error | undefined)?.name === 'AbortError') return;
    if (hasBeenIdle && event.sourceId !== undefined) {
      console.warn('Map tile failed to load', event.error);
      setNotice(counter.failure());
      return;
    }
    console.warn('Map error', event.error);
    setStatus('error');
  });
  return {
    status: () => status,
    onStatus(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    tileNotice: () => noticeShown,
    onTileNotice(listener) {
      noticeListeners.add(listener);
      return () => noticeListeners.delete(listener);
    },
    markLoading: () => setStatus('loading'),
  };
}

export function createBasemap(container: string | HTMLElement): Basemap {
  const element = typeof container === 'string' ? document.getElementById(container) : container;
  const map = new MaplibreMap({
    container,
    style: MAP_SETTINGS.style,
    center: MAP_SETTINGS.center,
    zoom: startZoomFor(element?.clientWidth ?? 0),
    pitch: MAP_SETTINGS.pitch,
    bearing: MAP_SETTINGS.bearing,
    attributionControl: { customAttribution: ATTRIBUTION },
  });
  map.addControl(new NavigationControl(), 'top-right');

  let faded = false;
  const buildingLayerId = (): string | null => {
    if (map.getLayer(STYLE_BUILDING_LAYER_ID)) return STYLE_BUILDING_LAYER_ID;
    if (map.getLayer(FALLBACK_BUILDING_LAYER_ID)) return FALLBACK_BUILDING_LAYER_ID;
    return null;
  };

  // The style's own filter on the building layer, kept so the plot mask adds to it instead of replacing it.
  let baseFilter: FilterSpecification | null | undefined;
  let plotRing: readonly LngLat[] | null = null;

  const applyMask = (): void => {
    const id = buildingLayerId();
    if (!id || baseFilter === undefined) return;
    if (!plotRing || plotRing.length < 3) {
      map.setFilter(id, baseFilter ?? null);
      return;
    }
    const mask = plotMaskFilter(plotRing);
    map.setFilter(id, baseFilter ? (['all', baseFilter, mask] as unknown as FilterSpecification) : mask);
  };

  const applyFade = (): void => {
    const id = buildingLayerId();
    if (!id) return;
    map.setPaintProperty(id, 'fill-extrusion-color', faded ? BUILDING_COLOUR_FADED : BUILDING_COLOUR);
    map.setPaintProperty(id, 'fill-extrusion-opacity', faded ? BUILDING_OPACITY_FADED : BUILDING_OPACITY);
  };

  let styleLoaded = false;
  const statusMachine = createStatusMachine(map);

  // Shop and point-of-interest icons and labels compete with the plot and its envelope; street names, transit lines and the zone outline stay (AC-103).
  const hidePointsOfInterest = (): void => {
    for (const layer of map.getStyle().layers ?? []) {
      if ((layer as { 'source-layer'?: string })['source-layer'] === POI_LAYER) map.setLayoutProperty(layer.id, 'visibility', 'none');
    }
  };

  map.on('load', () => {
    styleLoaded = true;
    hidePointsOfInterest();
    if (map.getLayer(STYLE_BUILDING_LAYER_ID)) {
      // Restyle the style's own extrusion layer rather than stacking a second one over the same buildings.
      map.setPaintProperty(STYLE_BUILDING_LAYER_ID, 'fill-extrusion-height', ['coalesce', ['get', 'render_height'], 10]);
      map.setPaintProperty(STYLE_BUILDING_LAYER_ID, 'fill-extrusion-base', ['coalesce', ['get', 'render_min_height'], 0]);
    } else {
      // Fallback if the style no longer ships a 3D building layer.
      map.addLayer({
        id: FALLBACK_BUILDING_LAYER_ID,
        type: 'fill-extrusion',
        source: 'openmaptiles',
        'source-layer': 'building',
        minzoom: 14,
        paint: {
          'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 10],
          'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
          'fill-extrusion-color': BUILDING_COLOUR,
          'fill-extrusion-opacity': BUILDING_OPACITY,
        },
      });
    }
    const id = buildingLayerId();
    baseFilter = id ? (map.getFilter(id) ?? null) : undefined;
    applyFade();
    applyMask();
  });

  const retry = (): void => {
    if (statusMachine.status() !== 'error') return;
    statusMachine.markLoading();
    if (!styleLoaded) {
      // The style never arrived; asking again fires the load event, which finishes the setup above.
      map.setStyle(MAP_SETTINGS.style);
      return;
    }
    // Tiles that failed stay failed until their source is told to load again; setting its own URL does that.
    for (const id of Object.keys(map.getStyle().sources)) {
      const source = map.getSource(id) as TileSource | undefined;
      if (source?.url && source.setUrl) source.setUrl(source.url);
      else if (source?.tiles && source.setTiles) source.setTiles(source.tiles);
    }
    map.triggerRepaint();
  };

  return {
    map,
    isStyleReady: () => styleLoaded,
    status: statusMachine.status,
    onStatus: statusMachine.onStatus,
    tileNotice: statusMachine.tileNotice,
    onTileNotice: statusMachine.onTileNotice,
    retry,
    setBuildingsFaded(next: boolean) {
      faded = next;
      if (map.isStyleLoaded() || map.loaded()) applyFade();
    },
    setPlotMask(ring) {
      plotRing = ring;
      applyMask();
    },
    roadLines(bounds) {
      if (!styleLoaded) return [];
      return roadLinesFromFeatures(map.querySourceFeatures(TILE_SOURCE_ID, { sourceLayer: ROAD_LAYER }), bounds);
    },
    buildingOutlines(bounds) {
      if (!styleLoaded) return [];
      return buildingOutlinesFromFeatures(map.querySourceFeatures(TILE_SOURCE_ID, { sourceLayer: BUILDING_LAYER }), bounds);
    },
  };
}
