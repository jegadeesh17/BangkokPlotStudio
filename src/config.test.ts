import { describe, expect, it } from 'vitest';
import { polygonCentroid } from './app/camera';
import { ATTRIBUTION, MAP_SETTINGS, NARROW_START_ZOOM, startZoomFor } from './config';
import { ZONE_OUTLINE } from './rules';

describe('map settings', () => {
  // The map opens on the whole of zone ย.10-7: centred on the outline's centroid, tilted 60 degrees.
  it('centres on the ย.10-7 outline at zoom 15.5 with pitch 60 and bearing -20', () => {
    expect(MAP_SETTINGS.zoom).toBe(15.5);
    expect(MAP_SETTINGS.pitch).toBe(60);
    expect(MAP_SETTINGS.bearing).toBe(-20);
    expect(MAP_SETTINGS.style).toBe('https://tiles.openfreemap.org/styles/liberty');
  });

  it('uses the centroid of the zone outline as the start centre', () => {
    const [lng, lat] = polygonCentroid(ZONE_OUTLINE);
    // The setting is rounded to 6 decimals (about 0.1 m).
    expect(Math.abs(MAP_SETTINGS.center[0] - lng)).toBeLessThan(1e-6);
    expect(Math.abs(MAP_SETTINGS.center[1] - lat)).toBeLessThan(1e-6);
  });

  it('opens further out on a phone-sized map and at the desktop zoom otherwise', () => {
    expect(startZoomFor(390)).toBe(NARROW_START_ZOOM);
    expect(startZoomFor(1008)).toBe(MAP_SETTINGS.zoom);
    expect(NARROW_START_ZOOM).toBeLessThan(MAP_SETTINGS.zoom);
    // Invalid input: an unmeasured container falls back to the desktop zoom.
    expect(startZoomFor(0)).toBe(MAP_SETTINGS.zoom);
  });

  // Invalid-input guard: a centre outside valid lon/lat ranges or outside Thailand must fail.
  it('keeps the centre inside valid lon/lat ranges and inside Thailand', () => {
    const [lng, lat] = MAP_SETTINGS.center;
    expect(lng).toBeGreaterThanOrEqual(-180);
    expect(lng).toBeLessThanOrEqual(180);
    expect(lat).toBeGreaterThanOrEqual(-90);
    expect(lat).toBeLessThanOrEqual(90);
    expect(lng).toBeGreaterThan(97.3);
    expect(lng).toBeLessThan(105.7);
    expect(lat).toBeGreaterThan(5.6);
    expect(lat).toBeLessThan(20.5);
  });

  // The required OpenFreeMap, OpenMapTiles and OpenStreetMap credit is passed to the attribution control.
  it('carries the OpenFreeMap, OpenMapTiles and OpenStreetMap attribution', () => {
    expect(ATTRIBUTION).toContain('OpenFreeMap');
    expect(ATTRIBUTION).toContain('OpenMapTiles');
    expect(ATTRIBUTION).toContain('OpenStreetMap');
  });
});
