// Example plots inside zone ย.10-7: one tap loads a plot, its road edges and their widths.
// The coordinates are literal (longitude, latitude) so an example never depends on the engine or the map.
import type { Ring } from '../rules';
import { qualifyingEdges } from './road-suggestion';
import type { RoadLine } from './road-suggestion';

export interface ExamplePlot {
  id: 'regular' | 'corner' | 'narrow';
  label: string;
  vertices: Ring;
  /** Edge i runs vertices[i] to vertices[(i + 1) % n]. */
  roads: { edgeIndex: number; widthM: number }[];
}

// Each example sits on land that no mapped road or building covers, beside a real street, with its road edge(s) facing
// that street (AC-93; exampleSiteProblems below, and the browser check against the live map tiles). The corners are traced
// from the OpenStreetMap data the base map shows, so the way ids can be looked up on openstreetmap.org/way/<id>. The widths
// are our assumption for each street: the map carries no legal road width.
export const EXAMPLES: readonly ExamplePlot[] = [
  {
    // A 45 m by 45 m lot (about 2,030 m²) on the east side of Phlaphongphanich Road, across the road from the Marriott
    // Executive Apartments. Edge 0, 45 m long, faces Phlaphongphanich Road, OpenStreetMap way 973299120 (tertiary, two
    // lanes); we assume a 12 m road.
    id: 'regular',
    label: 'Regular plot',
    vertices: [
      [100.5672358, 13.7247034],
      [100.5670892, 13.7243225],
      [100.5674787, 13.7241791],
      [100.5676253, 13.72456],
    ],
    roads: [{ edgeIndex: 0, widthM: 12 }],
  },
  {
    // A corner lot of about 830 m² where Soi Sukhumvit 16 meets a short unnamed residential street, just west of Khlong Toei
    // Fire Station. The street corner is cut off, so the plot has five corners and none of them is square. Edge 0, 29 m long,
    // faces Soi Sukhumvit 16, OpenStreetMap way 294808467 (residential, two lanes); we assume a 12 m road. Edge 3, 24 m long,
    // faces the unnamed street, OpenStreetMap way 1580119536 (residential); we assume an 8 m road.
    id: 'corner',
    label: 'Corner plot',
    vertices: [
      [100.5641759, 13.7240664],
      [100.564375, 13.7238907],
      [100.5644, 13.7241609],
      [100.5641597, 13.7243729],
      [100.5641397, 13.7241568],
    ],
    roads: [
      { edgeIndex: 0, widthM: 12 },
      { edgeIndex: 3, widthM: 8 },
    ],
  },
  {
    // A 45 m by 45 m lot (about 2,030 m²) on the west side of Soi Sukhumvit 22, south of the Soi Sukhumvit 16 junction. Edge 0,
    // 45 m long, faces Soi Sukhumvit 22, OpenStreetMap way 156261422 (unclassified); we assume a 7 m road, too narrow for a
    // tower.
    id: 'narrow',
    label: 'Narrow road',
    vertices: [
      [100.564568, 13.7220399],
      [100.5646074, 13.722445],
      [100.5641932, 13.7224836],
      [100.5641537, 13.7220785],
    ],
    roads: [{ edgeIndex: 0, widthM: 7 }],
  },
];

export function findExample(id: string): ExamplePlot | undefined {
  return EXAMPLES.find((example) => example.id === id);
}

/** The one problem reported when the map has no road lines for the area; the browser check treats it as "tiles not loaded". */
export const NO_ROAD_LINES_PROBLEM = 'No road lines were available for this site, so it could not be checked against the map.';

/** A building may overlap an example plot by this much before it counts, as a tolerance for tracing the corners by hand. */
const BUILDING_OVERLAP_TOLERANCE_M2 = 1;

// Same flat approximation as road-suggestion.ts, around the plot's first corner.
const M_PER_DEG_LNG = 111_320;
const M_PER_DEG_LAT = 110_574;

type Metres = readonly [x: number, y: number];

const cross = (o: Metres, a: Metres, b: Metres): number => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);

function signedArea(polygon: readonly Metres[]): number {
  let twice = 0;
  polygon.forEach((p, i) => {
    const q = polygon[(i + 1) % polygon.length];
    twice += p[0] * q[1] - q[0] * p[1];
  });
  return twice / 2;
}

function pointInPolygon(p: Metres, polygon: readonly Metres[]): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [xi, yi] = polygon[i];
    const [xj, yj] = polygon[j];
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** True when the two segments cross each other at a point that is inside both (touching at an end does not count). */
function segmentsCross(a: Metres, b: Metres, c: Metres, d: Metres): boolean {
  const d1 = cross(a, b, c);
  const d2 = cross(a, b, d);
  const d3 = cross(c, d, a);
  const d4 = cross(c, d, b);
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
}

/** Splits a simple polygon into triangles by ear clipping, so each piece is convex. */
function triangulate(polygon: readonly Metres[]): Metres[][] {
  const ring = signedArea(polygon) >= 0 ? [...polygon] : [...polygon].reverse();
  const triangles: Metres[][] = [];
  while (ring.length > 3) {
    let clipped = false;
    for (let i = 0; i < ring.length; i++) {
      const a = ring[(i + ring.length - 1) % ring.length];
      const b = ring[i];
      const c = ring[(i + 1) % ring.length];
      if (cross(a, b, c) <= 0) continue;
      const blocked = ring.some((p) => p !== a && p !== b && p !== c && cross(a, b, p) >= 0 && cross(b, c, p) >= 0 && cross(c, a, p) >= 0);
      if (blocked) continue;
      triangles.push([a, b, c]);
      ring.splice(i, 1);
      clipped = true;
      break;
    }
    // A polygon with no ear is not simple; drop the rest rather than loop.
    if (!clipped) break;
  }
  if (ring.length === 3) triangles.push([ring[0], ring[1], ring[2]]);
  return triangles;
}

/** Sutherland-Hodgman: the part of `subject` inside the convex, counter-clockwise `clip`. */
function clipToConvex(subject: readonly Metres[], clip: readonly Metres[]): Metres[] {
  let output = [...subject];
  for (let i = 0; i < clip.length && output.length > 0; i++) {
    const a = clip[i];
    const b = clip[(i + 1) % clip.length];
    const input = output;
    output = [];
    input.forEach((p, k) => {
      const q = input[(k + input.length - 1) % input.length];
      const pSide = cross(a, b, p);
      const qSide = cross(a, b, q);
      if (pSide >= 0 !== qSide >= 0) {
        const t = qSide / (qSide - pSide);
        output.push([q[0] + (p[0] - q[0]) * t, q[1] + (p[1] - q[1]) * t]);
      }
      if (pSide >= 0) output.push(p);
    });
  }
  return output;
}

/** The area, in square metres, that two simple polygons share. */
function overlapAreaM2(plot: readonly Metres[], building: readonly Metres[]): number {
  return triangulate(plot).reduce((sum, triangle) => sum + Math.abs(signedArea(clipToConvex(building, triangle))), 0);
}

/**
 * What is wrong with an example's site, as plain sentences; [] when it sits on open land beside a mapped street.
 * It reports a road line with a point inside the plot or crossing an edge, a building overlapping the plot by more than
 * 1 m², and a road edge that faces no mapped road (within 25 m and 20 degrees, as the road-edge suggestion decides). An
 * empty list of road lines reports only NO_ROAD_LINES_PROBLEM, so an area whose tiles never loaded cannot pass.
 */
export function exampleSiteProblems(example: ExamplePlot, roadLines: readonly RoadLine[], buildings: readonly Ring[]): string[] {
  if (roadLines.length === 0) return [NO_ROAD_LINES_PROBLEM];
  const problems: string[] = [];
  const origin = example.vertices[0];
  const kx = M_PER_DEG_LNG * Math.cos((origin[1] * Math.PI) / 180);
  const toMetres = (p: readonly number[]): Metres => [(p[0] - origin[0]) * kx, (p[1] - origin[1]) * M_PER_DEG_LAT];
  const plot = example.vertices.map(toMetres);

  const roadOnPlot = roadLines.some((line) => {
    if (line.length < 2) return false;
    const points = line.map(toMetres);
    if (points.some((p) => pointInPolygon(p, plot))) return true;
    return points.some((p, i) => i + 1 < points.length && plot.some((a, k) => segmentsCross(p, points[i + 1], a, plot[(k + 1) % plot.length])));
  });
  if (roadOnPlot) problems.push(`${example.label}: a mapped road crosses or lies inside the plot.`);

  const biggest = Math.max(0, ...buildings.map((building) => overlapAreaM2(plot, building.map(toMetres))));
  if (biggest > BUILDING_OVERLAP_TOLERANCE_M2) {
    problems.push(`${example.label}: a mapped building overlaps the plot by ${biggest.toFixed(1)} m².`);
  }

  const facing = new Set(qualifyingEdges(example.vertices, roadLines).map((edge) => edge.edgeIndex));
  for (const road of example.roads) {
    if (!facing.has(road.edgeIndex)) problems.push(`${example.label}: road edge ${road.edgeIndex + 1} does not face a mapped street.`);
  }
  return problems;
}
