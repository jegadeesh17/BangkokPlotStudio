// Helpers for tests: plots are written in metres and converted to longitude/latitude with the inverse projection.
import { createPlane } from './geo/local-plane';
import type { BuildingType, EvaluateInput, EvaluateResult, LngLat, MultiPolygon, RoadInput, Ring } from './types';
import { evaluate } from './evaluate';

/** Centre of the placeholder zone, used as the origin of test plots. */
export const TEST_ORIGIN: LngLat = [100.5635, 13.7295];

/** Builds a plot ring from [x, y] points in metres east and north of `origin`. */
export function plotFromMetres(origin: LngLat, points: readonly (readonly [number, number])[]): Ring {
  const plane = createPlane(origin);
  return points.map(([x, y]) => plane.toLngLat({ x, y }));
}

/** An axis-aligned rectangle centred on the origin; edge 0 is the south side (width), edge 1 the east side. */
export function rectangle(widthM: number, depthM: number, origin: LngLat = TEST_ORIGIN): Ring {
  const hx = widthM / 2;
  const hy = depthM / 2;
  return plotFromMetres(origin, [
    [-hx, -hy],
    [hx, -hy],
    [hx, hy],
    [-hx, hy],
  ]);
}

export function run(plot: Ring, roads: readonly RoadInput[], buildingType: BuildingType = 'condominium'): EvaluateResult {
  const input: EvaluateInput = { plot, roads, buildingType };
  return evaluate(input);
}

/** P1 of the specification: 40 m x 50 m, with the 40 m south side on the road. */
export function p1(roadWidthM = 12, buildingType: BuildingType = 'condominium'): EvaluateResult {
  return run(rectangle(40, 50), [{ edgeIndex: 0, widthM: roadWidthM }], buildingType);
}

export interface PointM {
  x: number;
  y: number;
}

/** Rings of a result polygon set in metres from `origin` (outer rings and holes alike). */
export function ringsM(mp: MultiPolygon, origin: LngLat = TEST_ORIGIN): PointM[][] {
  const plane = createPlane(origin);
  return mp.flatMap((polygon) => polygon.map((ring) => ring.map((p) => plane.toLocal(p))));
}

/** Area in m2 of a result polygon set (holes subtract). */
export function areaOfM2(mp: MultiPolygon, origin: LngLat = TEST_ORIGIN): number {
  const plane = createPlane(origin);
  let total = 0;
  for (const polygon of mp) {
    polygon.forEach((ring, index) => {
      const pts = ring.map((p) => plane.toLocal(p));
      let s = 0;
      for (let i = 0; i < pts.length; i++) {
        const a = pts[i]!;
        const b = pts[(i + 1) % pts.length]!;
        s += a.x * b.y - b.x * a.y;
      }
      total += (index === 0 ? 1 : -1) * Math.abs(s / 2);
    });
  }
  return total;
}

/** Smallest and largest x and y of a result polygon set, in metres from `origin`. */
export function boundsM(mp: MultiPolygon, origin: LngLat = TEST_ORIGIN) {
  const pts = ringsM(mp, origin).flat();
  return {
    minX: Math.min(...pts.map((p) => p.x)),
    maxX: Math.max(...pts.map((p) => p.x)),
    minY: Math.min(...pts.map((p) => p.y)),
    maxY: Math.max(...pts.map((p) => p.y)),
  };
}

/** The `ok` result, or a thrown failure that names the actual status. */
export function expectOk(result: EvaluateResult): Extract<EvaluateResult, { status: 'ok' }> {
  if (result.status !== 'ok') throw new Error(`expected status ok, got ${result.status}: ${JSON.stringify(result)}`);
  return result;
}
