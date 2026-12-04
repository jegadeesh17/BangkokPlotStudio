import { Map as MaplibreMap, NavigationControl } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import './style.css';
import { ATTRIBUTION, MAP_SETTINGS } from './config';

// 3D building layer that ships in the OpenFreeMap "liberty" style.
const BUILDING_LAYER_ID = 'building-3d';

const map = new MaplibreMap({
  container: 'map',
  style: MAP_SETTINGS.style,
  center: MAP_SETTINGS.center,
  zoom: MAP_SETTINGS.zoom,
  pitch: MAP_SETTINGS.pitch,
  bearing: MAP_SETTINGS.bearing,
  attributionControl: { customAttribution: ATTRIBUTION },
});

map.addControl(new NavigationControl(), 'top-right');

map.on('load', () => {
  if (map.getLayer(BUILDING_LAYER_ID)) {
    // Restyle the style's own extrusion layer rather than stacking a second one over the same buildings.
    map.setPaintProperty(BUILDING_LAYER_ID, 'fill-extrusion-height', ['coalesce', ['get', 'render_height'], 10]);
    map.setPaintProperty(BUILDING_LAYER_ID, 'fill-extrusion-base', ['coalesce', ['get', 'render_min_height'], 0]);
    map.setPaintProperty(BUILDING_LAYER_ID, 'fill-extrusion-color', '#b8b8b8');
    map.setPaintProperty(BUILDING_LAYER_ID, 'fill-extrusion-opacity', 0.85);
    return;
  }

  // Fallback if the style no longer ships a 3D building layer.
  map.addLayer({
    id: 'buildings-3d',
    type: 'fill-extrusion',
    source: 'openmaptiles',
    'source-layer': 'building',
    minzoom: 14,
    paint: {
      'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 10],
      'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
      'fill-extrusion-color': '#b8b8b8',
      'fill-extrusion-opacity': 0.85,
    },
  });
});
