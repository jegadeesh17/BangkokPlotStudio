// MapLibre map over OpenFreeMap. Hides the style's layer ids and the building restyle.
import { Map as MaplibreMap, NavigationControl } from 'maplibre-gl';
import { ATTRIBUTION, MAP_SETTINGS } from '../config';

// 3D building layer that ships in the OpenFreeMap "liberty" style, and the id of our fallback if it ever goes away.
const STYLE_BUILDING_LAYER_ID = 'building-3d';
const FALLBACK_BUILDING_LAYER_ID = 'buildings-3d';

const BUILDING_COLOUR = '#b8b8b8';
const BUILDING_COLOUR_FADED = '#d4d6d9';
const BUILDING_OPACITY = 0.85;
const BUILDING_OPACITY_FADED = 0.35;

export interface Basemap {
  map: MaplibreMap;
  /** Light grey, mostly transparent buildings so the plot's volumes read first. */
  setBuildingsFaded(faded: boolean): void;
}

export function createBasemap(container: string | HTMLElement): Basemap {
  const map = new MaplibreMap({
    container,
    style: MAP_SETTINGS.style,
    center: MAP_SETTINGS.center,
    zoom: MAP_SETTINGS.zoom,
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

  const applyFade = (): void => {
    const id = buildingLayerId();
    if (!id) return;
    map.setPaintProperty(id, 'fill-extrusion-color', faded ? BUILDING_COLOUR_FADED : BUILDING_COLOUR);
    map.setPaintProperty(id, 'fill-extrusion-opacity', faded ? BUILDING_OPACITY_FADED : BUILDING_OPACITY);
  };

  map.on('load', () => {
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
    applyFade();
  });

  return {
    map,
    setBuildingsFaded(next: boolean) {
      faded = next;
      if (map.isStyleLoaded() || map.loaded()) applyFade();
    },
  };
}
