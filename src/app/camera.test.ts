import { describe, expect, it } from 'vitest';
import type { Ring } from '../rules';
import { FRAME_MAX_ZOOM, FRAME_MIN_ZOOM, FRAME_PITCH, frameTarget, polygonCentroid } from './camera';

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

  it('pushes the plot down on screen by half the building height, so the tower stays in view', () => {
    expect(frameTarget(PLOT, 0, DESKTOP).offsetY).toBe(0);
    const tall = frameTarget(PLOT, 100, DESKTOP);
    expect(tall.offsetY).toBeGreaterThan(50);
    expect(tall.offsetY).toBeLessThanOrEqual(DESKTOP.height / 4);
    expect(frameTarget(PLOT, 5000, DESKTOP).offsetY).toBe(DESKTOP.height / 4);
  });

  // Invalid input: absurd heights and zero-size viewports stay inside the zoom limits instead of producing NaN.
  it('keeps the zoom between the limits for extreme inputs', () => {
    for (const [height, viewport] of [[-50, DESKTOP], [5000, DESKTOP], [0, { width: 0, height: 0 }]] as const) {
      const { zoom } = frameTarget(PLOT, height, viewport);
      expect(Number.isFinite(zoom)).toBe(true);
      expect(zoom).toBeGreaterThanOrEqual(FRAME_MIN_ZOOM);
      expect(zoom).toBeLessThanOrEqual(FRAME_MAX_ZOOM);
    }
  });
});
