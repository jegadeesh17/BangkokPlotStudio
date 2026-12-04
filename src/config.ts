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
  // Sukhumvit Soi 16-24, Khlong Toei, Bangkok
  center: [100.5635, 13.7295],
  zoom: 16,
  pitch: 60,
  bearing: -20,
};

// Same text the OpenFreeMap TileJSON publishes, so MapLibre's attribution control shows it without waiting for the tile request.
export const ATTRIBUTION =
  '<a href="https://openfreemap.org" target="_blank">OpenFreeMap</a> <a href="https://www.openmaptiles.org/" target="_blank">&copy; OpenMapTiles</a> Data from <a href="https://www.openstreetmap.org/copyright" target="_blank">OpenStreetMap</a>';
