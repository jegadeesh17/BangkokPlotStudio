// Helpers for tests: plots are written in metres and converted to longitude/latitude with the inverse projection.
import { createPlane } from './geo/local-plane';
import { pointInRing, segmentSegmentDistance } from './geo/kernel';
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

/** The plane the engine measures a plot in: centred on the plot's bounding box. */
export function planeOfPlot(plot: Ring) {
  const lngs = plot.map((p) => p[0]);
  const lats = plot.map((p) => p[1]);
  return createPlane([(Math.min(...lngs) + Math.max(...lngs)) / 2, (Math.min(...lats) + Math.max(...lats)) / 2]);
}

/**
 * How a result footprint sits in its plot, measured in the engine's plane: the smallest distance between any
 * footprint edge and any plot edge (segment to segment, so a corner that pokes at an edge is caught), and whether every
 * footprint vertex lies inside the plot. `minClearanceM` is Infinity for an empty footprint.
 */
export function footprintClearance(plot: Ring, mp: MultiPolygon): { minClearanceM: number; allInside: boolean } {
  const plane = planeOfPlot(plot);
  const outline = plot.map((p) => plane.toLocal(p));
  let minClearanceM = Infinity;
  let allInside = true;
  for (const polygon of mp) {
    for (const ring of polygon) {
      const pts = ring.map((p) => plane.toLocal(p));
      for (let i = 0; i < pts.length; i++) {
        const a = pts[i]!;
        const b = pts[(i + 1) % pts.length]!;
        if (!pointInRing(a, outline)) allInside = false;
        for (let j = 0; j < outline.length; j++) {
          minClearanceM = Math.min(minClearanceM, segmentSegmentDistance(a, b, outline[j]!, outline[(j + 1) % outline.length]!));
        }
      }
    }
  }
  return { minClearanceM, allInside };
}

/** The setback each regime's footprints must keep from every plot edge, in metres (S3 and S12). */
export const REGIME_SETBACK_M = { A: 3, B: 6 } as const;

/** Throws when a result's envelope footprints (setback outline and every block) leave the plot or crowd an edge (AC-85). */
export function expectSetbacksHold(plot: Ring, result: Extract<EvaluateResult, { status: 'ok' }>): void {
  for (const id of ['A', 'B'] as const) {
    const envelope = result.regimes[id].envelope;
    const footprints = [envelope.setbackOutline, ...envelope.blocks.map((b) => b.footprint)];
    for (const footprint of footprints) {
      const { minClearanceM, allInside } = footprintClearance(plot, footprint);
      if (!allInside) throw new Error(`regime ${id}: a footprint vertex lies outside the plot`);
      if (minClearanceM < REGIME_SETBACK_M[id] - 0.01) {
        throw new Error(`regime ${id}: footprint is ${minClearanceM.toFixed(4)} m from a plot edge, setback is ${REGIME_SETBACK_M[id]} m`);
      }
    }
  }
}

export interface AwkwardPlot {
  name: string;
  plot: Ring;
  roads: RoadInput[];
}

const DEG = Math.PI / 180;
/** Half the base width of a spike that is 100 m long and 1 degree across. */
const SPIKE_HALF_BASE_M = 100 * Math.tan(0.5 * DEG);

/** The awkward plots of AC-83 to AC-85, each with a road on its first edge. */
export const AWKWARD_PLOTS: readonly AwkwardPlot[] = [
  // AC-83: 5 m x 400 m, the 5 m side on a 12 m road.
  { name: '5 m x 400 m strip', plot: rectangle(5, 400), roads: [{ edgeIndex: 0, widthM: 12 }] },
  // AC-84: 14 m x 150 m, the 14 m side on a 12 m road.
  { name: '14 m x 150 m strip', plot: rectangle(14, 150), roads: [{ edgeIndex: 0, widthM: 12 }] },
  // AC-85: a triangle whose interior angle at the origin is 5 degrees.
  {
    name: '5 degree triangle',
    plot: plotFromMetres(TEST_ORIGIN, [[0, 0], [200, 0], [150 * Math.cos(5 * DEG), 150 * Math.sin(5 * DEG)]]),
    roads: [{ edgeIndex: 0, widthM: 12 }],
  },
  // AC-85: a 40 m square with a 100 m spike whose tip angle is 1 degree.
  {
    name: '1 degree spike',
    plot: plotFromMetres(TEST_ORIGIN, [
      [0, 0],
      [40, 0],
      [40, 20 - SPIKE_HALF_BASE_M],
      [140, 20],
      [40, 20 + SPIKE_HALF_BASE_M],
      [40, 40],
      [0, 40],
    ]),
    roads: [{ edgeIndex: 0, widthM: 12 }],
  },
];
