// Where the camera goes when a plot closes or gets its road. Pure maths, no map or DOM, so it can be unit tested.
import type { LngLat, Ring } from '../rules';

export interface CameraTarget {
  center: LngLat;
  zoom: number;
  pitch: number;
  /**
   * Pixels to push the plot down from the middle of the map, so the building that rises above it stays in view.
   * It centres the plot and its tallest design together between the top and bottom edges of the map.
   */
  offsetY: number;
}

export interface Viewport {
  width: number;
  height: number;
}

/** Pitch used when framing a plot: steep enough to read the tower's height, flat enough to see the plot. */
export const FRAME_PITCH = 55;
export const FRAME_MIN_ZOOM = 15;
export const FRAME_MAX_ZOOM = 18.5;
/** Space left around the plot, as a multiple of its width on screen. */
const FRAME_MARGIN = 2;
/** Space kept above the tower and below the plot, as a fraction of the map's height. */
const FRAME_VERTICAL_MARGIN = 0.12;
/** tan(fov / 2) for MapLibre's vertical field of view of 0.6435 rad (about 36.9 degrees), which is exactly one third. */
const HALF_FOV_TAN = 1 / 3;
const METRES_PER_DEGREE_LAT = 111_320;
/** Metres per screen pixel at zoom 0 on the equator, for MapLibre's 512 px tiles. */
const METRES_PER_PIXEL_Z0 = 78_271.517;

/** Area-weighted centroid of a ring; falls back to the mean of the corners for a degenerate ring. */
export function polygonCentroid(ring: Ring): LngLat {
  if (ring.length === 0) throw new Error('Cannot take the centroid of an empty ring');
  // Work relative to the first corner: longitude and latitude are large next to a plot's size, which would lose the digits.
  const [ox, oy] = ring[0];
  let twiceArea = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < ring.length; i++) {
    const x0 = ring[i][0] - ox;
    const y0 = ring[i][1] - oy;
    const x1 = ring[(i + 1) % ring.length][0] - ox;
    const y1 = ring[(i + 1) % ring.length][1] - oy;
    const cross = x0 * y1 - x1 * y0;
    twiceArea += cross;
    cx += (x0 + x1) * cross;
    cy += (y0 + y1) * cross;
  }
  if (Math.abs(twiceArea) < 1e-24) {
    const n = ring.length;
    return [ring.reduce((s, p) => s + p[0], 0) / n, ring.reduce((s, p) => s + p[1], 0) / n];
  }
  return [ox + cx / (3 * twiceArea), oy + cy / (3 * twiceArea)];
}

/**
 * Where the tower's top and the plot's near edge land on screen, as pixels below the top of the map, in a pinhole model of
 * MapLibre's camera. The camera is `focal` pixels from the point it looks at, which is also its focal length, and tilted
 * `pitchRad` from straight down. MapLibre applies an offset by moving that look-at point, not by shifting the picture: it
 * puts the plot's centre `offsetY` pixels below the middle of the map, so the camera itself slides forward over the ground and
 * high points move on screen more than the ground does. `pxPerMetre` is the map scale. The plot's longer side is `groundM`;
 * its near edge is on the ground and the tower stands on the far edge, where its top shows highest on screen.
 */
function screenRows(groundM: number, heightM: number, pxPerMetre: number, focal: number, pitchRad: number, mapHeight: number, offsetY: number): { topY: number; bottomY: number } {
  const sin = Math.sin(pitchRad);
  const cos = Math.cos(pitchRad);
  // How far along the ground the look-at point lies beyond the plot's centre so that the centre appears `offsetY` below the middle.
  const lookAhead = (offsetY * focal) / (focal * cos + offsetY * sin);
  const cameraY = lookAhead - focal * sin;
  const cameraZ = focal * cos;
  const rowOf = (y: number, z: number): number => {
    const relY = y - cameraY;
    const relZ = z - cameraZ;
    const depth = relY * sin - relZ * cos;
    // A point at or behind the camera is as far out of view as it gets.
    if (depth <= 1) return -1e9;
    return mapHeight / 2 - (focal * (relY * cos + relZ * sin)) / depth;
  };
  const half = (groundM / 2) * pxPerMetre;
  return { topY: rowOf(half, heightM * pxPerMetre), bottomY: rowOf(-half, 0) };
}

/**
 * The centre, zoom and pitch that show the whole plot and a building of `heightM` standing on it.
 * The zoom is the closest one at which the plot's near edge and the tower's top both stay inside the map with a margin, found
 * with the same perspective that MapLibre draws, so a tall tower is not cut off however high it is. The plot is pushed down
 * just far enough to centre the two between the top and bottom edges.
 * The bearing is not part of the target: the camera keeps whatever direction the user chose.
 */
export function frameTarget(ring: Ring, heightM: number, viewport: Viewport): CameraTarget {
  const center = polygonCentroid(ring);
  const cosLat = Math.cos((center[1] * Math.PI) / 180);
  const metresPerDegreeLng = METRES_PER_DEGREE_LAT * cosLat;
  const lngs = ring.map((p) => p[0]);
  const lats = ring.map((p) => p[1]);
  const widthM = (Math.max(...lngs) - Math.min(...lngs)) * metresPerDegreeLng;
  const depthM = (Math.max(...lats) - Math.min(...lats)) * METRES_PER_DEGREE_LAT;
  // The plot may be turned by the bearing, so its longer side counts both ways.
  const ground = Math.max(widthM, depthM);
  const tower = Math.max(0, heightM);
  const width = Math.max(1, viewport.width);
  const height = Math.max(1, viewport.height);
  const pitchRad = (FRAME_PITCH * Math.PI) / 180;
  const focal = height / (2 * HALF_FOV_TAN);
  const pxPerMetreAt = (zoom: number): number => 2 ** zoom / (METRES_PER_PIXEL_Z0 * cosLat);
  const zoomForMetresPerPixel = (metresPerPixel: number): number => Math.log2((METRES_PER_PIXEL_Z0 * cosLat) / Math.max(metresPerPixel, 1e-6));
  const rowsAt = (zoom: number, offsetY: number) => screenRows(ground, tower, pxPerMetreAt(zoom), focal, pitchRad, height, offsetY);

  // The push that centres the tower's top and the plot's near edge between the top and bottom of the map. It can only push
  // the plot down, because a flat plot already sits near the middle. A bisection finds it: both rows move down as it grows.
  const centringOffset = (zoom: number): number => {
    const sum = (offsetY: number): number => {
      const rows = rowsAt(zoom, offsetY);
      return rows.topY + rows.bottomY - height;
    };
    const most = height / 2;
    if (sum(0) >= 0) return 0;
    if (sum(most) <= 0) return most;
    let low = 0;
    let high = most;
    for (let i = 0; i < 30; i++) {
      const mid = (low + high) / 2;
      if (sum(mid) < 0) low = mid;
      else high = mid;
    }
    return (low + high) / 2;
  };

  // Wide enough: the plot takes up at most half the width of the map.
  const widthZoom = zoomForMetresPerPixel((ground * FRAME_MARGIN) / width);
  // Tall enough: the closest zoom at which the centred tower top and plot edge both clear the margins. Zooming in only pushes
  // them apart, so a bisection finds it.
  const margin = height * FRAME_VERTICAL_MARGIN;
  const fits = (zoom: number): boolean => {
    const rows = rowsAt(zoom, centringOffset(zoom));
    return rows.topY >= margin && rows.bottomY <= height - margin;
  };
  let heightZoom = FRAME_MAX_ZOOM;
  if (!fits(FRAME_MAX_ZOOM)) {
    let near = FRAME_MIN_ZOOM;
    let far = FRAME_MAX_ZOOM;
    for (let i = 0; i < 30; i++) {
      const mid = (near + far) / 2;
      if (fits(mid)) near = mid;
      else far = mid;
    }
    heightZoom = near;
  }
  const zoom = Math.min(FRAME_MAX_ZOOM, Math.max(FRAME_MIN_ZOOM, Math.min(widthZoom, heightZoom)));
  return { center, zoom, pitch: FRAME_PITCH, offsetY: Math.round(centringOffset(zoom)) };
}

/** How much the tallest design's height must change, in metres, before the camera reframes the plot (AC-105). */
export const REFRAME_MIN_CHANGE_M = 3;
/** How long the road width must stay unchanged before the camera reframes (AC-105). */
export const REFRAME_DELAY_MS = 800;

/** True when the tallest design's height moved by 3 m or more in either direction, so the framed view no longer fits. */
export function shouldReframe(prevTallestM: number, nextTallestM: number): boolean {
  if (!Number.isFinite(prevTallestM) || !Number.isFinite(nextTallestM)) return false;
  // The small allowance keeps a change of exactly 3 m from being lost to floating-point rounding.
  return Math.abs(nextTallestM - prevTallestM) >= REFRAME_MIN_CHANGE_M - 1e-9;
}

/** The part of the timer API the debounce uses; tests pass a fake. */
export interface ReframeTimers {
  setTimeout(callback: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

export interface ReframeDebounce {
  /** A road width changed: restarts the wait. A drag of a plot corner never calls this, so it never reframes. */
  widthChanged(): void;
  /** The camera was framed on a plot whose tallest design was `tallestM`; later changes are measured from here. */
  framed(tallestM: number): void;
  /** Drops a pending reframe, for example when the plot is cleared. */
  cancel(): void;
}

/**
 * Reframes the camera once the road width has stopped changing for `REFRAME_DELAY_MS`, if the tallest design's height then
 * differs by 3 m or more from the height last framed (AC-105). `tallestNow` gives the current height, or null while there
 * is no result to frame; `reframe` does the framing and is expected to report it back through `framed`.
 */
export function createReframeDebounce(options: {
  tallestNow: () => number | null;
  reframe: () => void;
  timers?: ReframeTimers;
  delayMs?: number;
}): ReframeDebounce {
  const timers: ReframeTimers = options.timers ?? { setTimeout: (cb, ms) => setTimeout(cb, ms), clearTimeout: (handle) => clearTimeout(handle as number) };
  const delayMs = options.delayMs ?? REFRAME_DELAY_MS;
  let lastFramedM = 0;
  let pending: unknown = null;
  const cancel = (): void => {
    if (pending !== null) timers.clearTimeout(pending);
    pending = null;
  };
  return {
    widthChanged() {
      cancel();
      pending = timers.setTimeout(() => {
        pending = null;
        const tallestM = options.tallestNow();
        if (tallestM !== null && shouldReframe(lastFramedM, tallestM)) options.reframe();
      }, delayMs);
    },
    framed(tallestM) {
      lastFramedM = tallestM;
    },
    cancel,
  };
}
