// Map settings for the skeleton. This module has no DOM or MapLibre imports so it can be unit tested in Node.

export interface MapSettings {
  style: string;
  // [longitude, latitude]
  center: [number, number];
  zoom: number;
  pitch: number;
  bearing: number;
}

export const MAP_SETTINGS: MapSettings = {
  style: 'https://tiles.openfreemap.org/styles/liberty',
  // Centroid of the ย.10-7 outline (src/rules/data/zone-y10-7.geo.json), to 6 decimals. config.test.ts recomputes it
  // from ZONE_OUTLINE, so it cannot drift if the outline is refined.
  center: [100.565394, 13.726966],
  // The zone is about 0.9 km by 1.5 km, so this shows all of it on a desktop map at the opening pitch and bearing.
  zoom: 15.5,
  pitch: 60,
  bearing: -20,
};

/** A phone-sized map is narrower than the zone is wide at the desktop zoom, so it opens a little further out. */
export const NARROW_START_ZOOM = 14.3;
const NARROW_MAP_PX = 600;

export function startZoomFor(mapWidthPx: number): number {
  return mapWidthPx > 0 && mapWidthPx <= NARROW_MAP_PX ? NARROW_START_ZOOM : MAP_SETTINGS.zoom;
}

// Same text the OpenFreeMap TileJSON publishes, so MapLibre's attribution control shows it without waiting for the tile request.
export const ATTRIBUTION =
  '<a href="https://openfreemap.org" target="_blank">OpenFreeMap</a> <a href="https://www.openmaptiles.org/" target="_blank">&copy; OpenMapTiles</a> Data from <a href="https://www.openstreetmap.org/copyright" target="_blank">OpenStreetMap</a>';
