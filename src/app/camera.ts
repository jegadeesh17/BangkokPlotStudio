// Where the camera goes when a plot closes or gets its road. Pure maths, no map or DOM, so it can be unit tested.
import type { LngLat, Ring } from '../rules';

export interface CameraTarget {
  center: LngLat;
  zoom: number;
  pitch: number;
  /**
   * Pixels to push the plot down from the middle of the map, so the building that rises above it stays in view.
   * It is half of the building's height on screen, never more than a quarter of the map's height.
   */
  offsetY: number;
}

export interface Viewport {
  width: number;
  height: number;
}

/** Pitch used when framing a plot: steep enough to read the tower's height, flat enough to see the plot. */
export const FRAME_PITCH = 55;
export const FRAME_MIN_ZOOM = 16.5;
export const FRAME_MAX_ZOOM = 18.5;
/** Space left around the plot and its tallest design, as a multiple of their size on screen. */
const FRAME_MARGIN = 2;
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
 * The centre, zoom and pitch that show the whole plot and a building of `heightM` standing on it.
 * On screen the plot's depth is foreshortened by cos(pitch) and the building's height shows up by sin(pitch).
 * The bearing is not part of the target: the camera keeps whatever direction the user chose.
 */
export function frameTarget(ring: Ring, heightM: number, viewport: Viewport): CameraTarget {
  const center = polygonCentroid(ring);
  const metresPerDegreeLng = METRES_PER_DEGREE_LAT * Math.cos((center[1] * Math.PI) / 180);
  const lngs = ring.map((p) => p[0]);
  const lats = ring.map((p) => p[1]);
  const widthM = (Math.max(...lngs) - Math.min(...lngs)) * metresPerDegreeLng;
  const depthM = (Math.max(...lats) - Math.min(...lats)) * METRES_PER_DEGREE_LAT;
  const pitchRad = (FRAME_PITCH * Math.PI) / 180;
  // The plot may be turned by the bearing, so its longer side counts both ways.
  const ground = Math.max(widthM, depthM);
  const up = ground * Math.cos(pitchRad) + Math.max(0, heightM) * Math.sin(pitchRad);
  const metresPerPixel = Math.max((ground * FRAME_MARGIN) / Math.max(1, viewport.width), (up * FRAME_MARGIN) / Math.max(1, viewport.height));
  const zoom = Math.log2((METRES_PER_PIXEL_Z0 * Math.cos((center[1] * Math.PI) / 180)) / Math.max(metresPerPixel, 1e-6));
  const clamped = Math.min(FRAME_MAX_ZOOM, Math.max(FRAME_MIN_ZOOM, zoom));
  const metresPerPixelNow = (METRES_PER_PIXEL_Z0 * Math.cos((center[1] * Math.PI) / 180)) / 2 ** clamped;
  const buildingOnScreenPx = (Math.max(0, heightM) * Math.sin(pitchRad)) / metresPerPixelNow;
  const offsetY = Math.min(buildingOnScreenPx / 2, viewport.height / 4);
  return { center, zoom: clamped, pitch: FRAME_PITCH, offsetY: Math.round(offsetY) };
}
