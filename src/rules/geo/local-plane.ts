// Local tangent plane on the WGS84 ellipsoid, centred on a plot (ADR-0017). Coordinates are metres: x east, y north.
import type { LngLat } from '../types';

export interface XY {
  x: number;
  y: number;
}

export interface LocalPlane {
  readonly origin: LngLat;
  toLocal(p: LngLat): XY;
  toLngLat(p: XY): LngLat;
}

const WGS84_A = 6_378_137;
const WGS84_E2 = 0.006_694_379_990_141_316;
const DEG = Math.PI / 180;

export function createPlane(origin: LngLat): LocalPlane {
  const [lng0, lat0] = origin;
  const sin = Math.sin(lat0 * DEG);
  const w = 1 - WGS84_E2 * sin * sin;
  const meridional = (WGS84_A * (1 - WGS84_E2)) / Math.pow(w, 1.5); // M
  const primeVertical = WGS84_A / Math.sqrt(w); // N
  const mPerDegLng = primeVertical * Math.cos(lat0 * DEG) * DEG;
  const mPerDegLat = meridional * DEG;
  return {
    origin,
    toLocal: ([lng, lat]) => ({ x: (lng - lng0) * mPerDegLng, y: (lat - lat0) * mPerDegLat }),
    toLngLat: ({ x, y }) => [lng0 + x / mPerDegLng, lat0 + y / mPerDegLat],
  };
}
