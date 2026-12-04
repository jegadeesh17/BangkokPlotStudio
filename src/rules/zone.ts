// The ย.10-7 zone outline (hand-traced and approximate; see the properties in the data file).
import zoneFeature from './data/zone-y10-7.geo.json';
import type { Ring } from './types';

/** Outline of zone ย.10-7 as an open ring in longitude/latitude (no repeated closing vertex). */
export const ZONE_OUTLINE: Ring = (() => {
  const coordinates = zoneFeature.geometry.coordinates[0];
  const ring = coordinates.map(([lng, lat]) => [lng, lat] as const);
  const first = ring[0];
  const last = ring[ring.length - 1];
  return first && last && first[0] === last[0] && first[1] === last[1] ? ring.slice(0, -1) : ring;
})();
