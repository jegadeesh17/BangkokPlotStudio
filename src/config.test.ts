import { describe, expect, it } from 'vitest';
import { ATTRIBUTION, MAP_SETTINGS } from './config';

describe('map settings', () => {
  // The map opens centred on Sukhumvit Soi 16-24 at zoom 16, tilted 60 degrees.
  it('centres on Sukhumvit Soi 16-24 at zoom 16 with pitch 60 and bearing -20', () => {
    expect(MAP_SETTINGS.center).toEqual([100.5635, 13.7295]);
    expect(MAP_SETTINGS.zoom).toBe(16);
    expect(MAP_SETTINGS.pitch).toBe(60);
    expect(MAP_SETTINGS.bearing).toBe(-20);
    expect(MAP_SETTINGS.style).toBe('https://tiles.openfreemap.org/styles/liberty');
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
