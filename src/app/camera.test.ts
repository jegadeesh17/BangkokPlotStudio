import { describe, expect, it } from 'vitest';
import type { Ring } from '../rules';
import { FRAME_MAX_ZOOM, FRAME_MIN_ZOOM, FRAME_PITCH, frameTarget, polygonCentroid } from './camera';
import type { CameraTarget, Viewport } from './camera';

// About 40 m by 50 m (2,000 m²) near Sukhumvit Soi 16 to 24.
const LAT = 13.7295;
const LNG = 100.5635;
const dLng = (m: number): number => m / (111_320 * Math.cos((LAT * Math.PI) / 180));
const dLat = (m: number): number => m / 110_574;
const PLOT: Ring = [
  [LNG - dLng(20), LAT - dLat(25)],
  [LNG + dLng(20), LAT - dLat(25)],
  [LNG + dLng(20), LAT + dLat(25)],
  [LNG - dLng(20), LAT + dLat(25)],
];
const DESKTOP = { width: 1000, height: 900 };
const PHONE = { width: 390, height: 400 };

describe('polygonCentroid', () => {
  it('is the middle of a rectangle, whichever way round the corners run', () => {
    const [x, y] = polygonCentroid(PLOT);
    expect(x).toBeCloseTo(LNG, 9);
    expect(y).toBeCloseTo(LAT, 9);
    const [rx, ry] = polygonCentroid([...PLOT].reverse());
    expect(rx).toBeCloseTo(LNG, 9);
    expect(ry).toBeCloseTo(LAT, 9);
  });

  it('weights by area for an L-shape instead of averaging the corners', () => {
    const l: Ring = [[0, 0], [4, 0], [4, 1], [1, 1], [1, 4], [0, 4]];
    const [x, y] = polygonCentroid(l);
    expect(x).toBeCloseTo(19 / 14, 9);
    expect(y).toBeCloseTo(19 / 14, 9);
  });

  it('falls back to the mean of the corners for corners on one line', () => {
    expect(polygonCentroid([[0, 0], [2, 2], [4, 4]])).toEqual([2, 2]);
  });

  // Invalid input: there is nothing to take the centroid of.
  it('refuses an empty ring', () => {
    expect(() => polygonCentroid([])).toThrow(/empty/);
  });
});

/**
 * A pinhole model of MapLibre's camera, written as a ray cast rather than with the closed form that frameTarget uses.
 * The vertical field of view is 0.6435 rad (tan(fov / 2) = 1/3), so the camera is 1.5 map heights from the point it looks at.
 * It is tilted `pitch` degrees from straight down. MapLibre applies `offsetY` by sliding the camera until the ray through the
 * pixel `offsetY` below the middle of the map meets the ground at the plot's centre. `y` runs away from the camera along the
 * ground and `z` up, in metres from the plot's centre. Returns the point's distance below the top of the map in pixels,
 * negative above the map.
 */
function screenY(target: CameraTarget, viewport: Viewport, point: { y: number; z: number }): number {
  const pitch = (target.pitch * Math.PI) / 180;
  const metresPerPixel = (78_271.517 * Math.cos((target.center[1] * Math.PI) / 180)) / 2 ** target.zoom;
  const focal = viewport.height / 2 / (1 / 3);
  const forward = { y: Math.sin(pitch), z: -Math.cos(pitch) };
  const up = { y: Math.cos(pitch), z: Math.sin(pitch) };
  // The ray through the pixel `offsetY` below the middle, from a camera at height focal * cos(pitch).
  const ray = { y: focal * forward.y - target.offsetY * up.y, z: focal * forward.z - target.offsetY * up.z };
  const height = focal * Math.cos(pitch);
  const reach = height / -ray.z;
  const camera = { y: -reach * ray.y, z: height };
  const rel = { y: point.y / metresPerPixel - camera.y, z: point.z / metresPerPixel - camera.z };
  const depth = rel.y * forward.y + rel.z * forward.z;
  const above = rel.y * up.y + rel.z * up.z;
  return viewport.height / 2 - (focal * above) / depth;
}

describe('frameTarget keeps a tall tower in view', () => {
  // A 100 m by 100 m plot, big enough for a 150 m tower, and the two screens the product is checked on.
  const BIG: Ring = [
    [LNG - dLng(50), LAT - dLat(50)],
    [LNG + dLng(50), LAT - dLat(50)],
    [LNG + dLng(50), LAT + dLat(50)],
    [LNG - dLng(50), LAT + dLat(50)],
  ];
  const SCREENS: Array<[string, Viewport]> = [
    ['1280 x 800', { width: 1280, height: 800 }],
    ['390 x 844', { width: 390, height: 844 }],
  ];

  // AC-89
  for (const [name, viewport] of SCREENS) {
    for (const [plotName, ring, half] of [['a 40 m x 50 m plot', PLOT, 25], ['a 100 m x 100 m plot', BIG, 50]] as const) {
      it(`shows the top of a 150 m tower on ${plotName} with a margin at ${name} (AC-89)`, () => {
        const target = frameTarget(ring, 150, viewport);
        const top = screenY(target, viewport, { y: half, z: 150 });
        const nearEdge = screenY(target, viewport, { y: -half, z: 0 });
        expect(top).toBeGreaterThanOrEqual(viewport.height * 0.05);
        expect(nearEdge).toBeLessThanOrEqual(viewport.height * 0.95);
        expect(target.zoom).toBeGreaterThanOrEqual(FRAME_MIN_ZOOM);
      });
    }
  }

  // The model puts the plot's centre where the offset says, and a point above it higher on screen.
  it('places the plot centre at the offset below the middle of the map and a tower above it', () => {
    const viewport = { width: 1280, height: 800 };
    const target = frameTarget(PLOT, 100, viewport);
    expect(screenY(target, viewport, { y: 0, z: 0 })).toBeCloseTo(viewport.height / 2 + target.offsetY, 6);
    expect(screenY(target, viewport, { y: 0, z: 100 })).toBeLessThan(screenY(target, viewport, { y: 0, z: 0 }));
  });

  it('keeps the tower top inside the map for towers from 30 m to 200 m and for a plot turned to its widest', () => {
    for (const [, viewport] of SCREENS) {
      for (const height of [30, 75, 120, 150, 200]) {
        const target = frameTarget(BIG, height, viewport);
        expect(screenY(target, viewport, { y: 50, z: height })).toBeGreaterThan(0);
      }
    }
  });
});

describe('frameTarget', () => {
  it('centres on the plot and pitches the camera to 55 degrees', () => {
    const target = frameTarget(PLOT, 0, DESKTOP);
    expect(target.center[0]).toBeCloseTo(LNG, 9);
    expect(target.center[1]).toBeCloseTo(LAT, 9);
    expect(target.pitch).toBe(FRAME_PITCH);
  });

  it('frames a 2,000 m² plot with a tall design at zoom 17.5 to 18.5 on a desktop map', () => {
    const { zoom } = frameTarget(PLOT, 100, DESKTOP);
    expect(zoom).toBeGreaterThanOrEqual(17.5);
    expect(zoom).toBeLessThanOrEqual(18.5);
  });

  it('pulls back for a taller building and for a smaller screen', () => {
    const low = frameTarget(PLOT, 20, DESKTOP).zoom;
    const tall = frameTarget(PLOT, 120, DESKTOP).zoom;
    expect(tall).toBeLessThan(low);
    expect(frameTarget(PLOT, 120, PHONE).zoom).toBeLessThan(tall);
  });

  it('pushes the plot down on screen more for a taller building, so the tower stays in view', () => {
    expect(frameTarget(PLOT, 0, DESKTOP).offsetY).toBe(0);
    const low = frameTarget(PLOT, 30, DESKTOP);
    const tall = frameTarget(PLOT, 100, DESKTOP);
    expect(tall.offsetY).toBeGreaterThan(50);
    expect(tall.offsetY).toBeGreaterThan(low.offsetY);
    expect(tall.offsetY).toBeLessThanOrEqual(DESKTOP.height / 2);
    expect(frameTarget(PLOT, 5000, DESKTOP).offsetY).toBe(DESKTOP.height / 2);
  });

  // Invalid input: absurd heights and zero-size viewports stay inside the zoom limits instead of producing NaN.
  it('keeps the zoom between the limits for extreme inputs', () => {
    for (const [height, viewport] of [[-50, DESKTOP], [5000, DESKTOP], [0, { width: 0, height: 0 }]] as const) {
      const { zoom, offsetY } = frameTarget(PLOT, height, viewport);
      expect(Number.isFinite(zoom)).toBe(true);
      expect(Number.isFinite(offsetY)).toBe(true);
      expect(zoom).toBeGreaterThanOrEqual(FRAME_MIN_ZOOM);
      expect(zoom).toBeLessThanOrEqual(FRAME_MAX_ZOOM);
    }
  });
});
