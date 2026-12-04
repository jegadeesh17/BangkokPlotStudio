// Input validation and preparation: turns the caller's longitude/latitude ring and road list into a clean metric
// plot, or into the issues that explain why it cannot be used.
import { createPlane } from './geo/local-plane';
import type { LocalPlane, XY } from './geo/local-plane';
import { dedupeRing, hasSelfIntersection, signedArea } from './geo/kernel';
import type { Line } from './geo/kernel';
import { buildingLineM, MAX_PLOT_AREA_M2, MAX_PLOT_VERTICES, MAX_ROAD_WIDTH_M, MIN_PLOT_AREA_M2 } from './regulations';
import type { EvaluateInput, Issue, LngLat, RoadInput } from './types';

export interface PreparedPlot {
  plane: LocalPlane;
  /** Cleaned ring in metres, in the caller's winding. */
  ring: XY[];
  /** True when the caller's ring runs counter-clockwise. */
  ccw: boolean;
  areaM2: number;
  perimeterM: number;
  /** One length per caller edge (0 for an edge collapsed by duplicate vertices). */
  edgeLengthsM: number[];
  /** Caller edge index -> index of the same edge in `ring`, or null when the edge has collapsed. */
  edgeMap: (number | null)[];
}

export interface ValidRoad {
  /** The caller's edge index. */
  edgeIndex: number;
  /** The edge's index in the cleaned ring. */
  ringEdge: number;
  widthM: number;
  a: XY;
  b: XY;
  lengthM: number;
  /** Road boundary line; `distance` is measured into the plot. */
  line: Line;
  buildingLineM: number;
}

export type PlotCheck = { ok: true; plot: PreparedPlot } | { ok: false; issues: Issue[]; plotAreaM2: number | null };

const isLngLat = (p: unknown): p is LngLat =>
  Array.isArray(p) &&
  p.length >= 2 &&
  Number.isFinite(p[0]) &&
  Number.isFinite(p[1]) &&
  Math.abs(p[0] as number) <= 180 &&
  Math.abs(p[1] as number) <= 85;

const fmt = (n: number): string => Math.round(n).toLocaleString('en-US');
/** Rounds to a micrometre (or square micrometre-scale area), removing floating-point noise from the projection round trip. */
const clean = (n: number): number => Math.round(n * 1e6) / 1e6;

export function preparePlot(input: Pick<EvaluateInput, 'plot'>): PlotCheck {
  const raw: unknown = input?.plot;
  if (!Array.isArray(raw)) {
    return fail('too-few-vertices', 'Draw at least 3 distinct corners.', null);
  }
  if (raw.length > MAX_PLOT_VERTICES) {
    return fail('too-many-vertices', `A plot can have at most ${MAX_PLOT_VERTICES} corners.`, null);
  }
  if (!raw.every(isLngLat)) {
    return fail('too-few-vertices', 'The plot has a corner with an invalid longitude or latitude.', null);
  }
  const lngLat = raw as LngLat[];
  if (lngLat.length < 3) return fail('too-few-vertices', 'Draw at least 3 distinct corners.', null);

  const lngs = lngLat.map((p) => p[0]);
  const lats = lngLat.map((p) => p[1]);
  const origin: LngLat = [(Math.min(...lngs) + Math.max(...lngs)) / 2, (Math.min(...lats) + Math.max(...lats)) / 2];
  const plane = createPlane(origin);
  const projected = lngLat.map((p) => plane.toLocal(p));

  // Collapse vertices within 1 cm of their neighbour, remembering which original vertex became which kept one.
  const kept: XY[] = [];
  const keptIndexOf: number[] = [];
  for (const p of projected) {
    const prev = kept[kept.length - 1];
    if (prev && Math.hypot(p.x - prev.x, p.y - prev.y) < 0.01) {
      keptIndexOf.push(kept.length - 1);
    } else {
      kept.push(p);
      keptIndexOf.push(kept.length - 1);
    }
  }
  while (kept.length > 1 && Math.hypot(kept[0]!.x - kept[kept.length - 1]!.x, kept[0]!.y - kept[kept.length - 1]!.y) < 0.01) {
    const lastIndex = kept.length - 1;
    kept.pop();
    for (let i = 0; i < keptIndexOf.length; i++) if (keptIndexOf[i] === lastIndex) keptIndexOf[i] = 0;
  }
  const ring = dedupeRing(kept);
  if (ring.length < 3) return fail('too-few-vertices', 'Draw at least 3 distinct corners.', null);
  if (hasSelfIntersection(ring)) return fail('edges-cross', 'Plot edges must not cross.', null);

  const signed = signedArea(ring);
  const areaM2 = clean(Math.abs(signed));
  // Half a hundredth of a square metre of slack, so a plot drawn as exactly 100 m² is not rejected by rounding noise.
  if (areaM2 < MIN_PLOT_AREA_M2 - 0.005) {
    return fail('too-small', `Plot must be at least ${MIN_PLOT_AREA_M2} m² (this one is ${fmt(areaM2)} m²).`, areaM2);
  }
  if (areaM2 > MAX_PLOT_AREA_M2) {
    return fail('too-large', `Too large for one plot (this one is ${fmt(areaM2)} m²).`, areaM2);
  }

  const n = projected.length;
  const edgeLengthsM: number[] = [];
  const edgeMap: (number | null)[] = [];
  for (let i = 0; i < n; i++) {
    const a = projected[i]!;
    const b = projected[(i + 1) % n]!;
    const from = keptIndexOf[i]!;
    const to = keptIndexOf[(i + 1) % n]!;
    edgeLengthsM.push(clean(Math.hypot(b.x - a.x, b.y - a.y)));
    edgeMap.push(from !== to ? from : null);
  }
  return {
    ok: true,
    plot: {
      plane,
      ring,
      ccw: signed > 0,
      areaM2,
      perimeterM: clean(edgeLengthsM.reduce((s, v) => s + v, 0)),
      edgeLengthsM,
      edgeMap,
    },
  };
}

function fail(code: Issue['code'], message: string, plotAreaM2: number | null): PlotCheck {
  return { ok: false, issues: [{ code, message }], plotAreaM2 };
}

/** Keeps the roads that name a real edge and carry a usable width; the rest become warnings and are ignored. */
export function prepareRoads(
  roads: readonly RoadInput[] | undefined,
  plot: PreparedPlot,
): { roads: ValidRoad[]; warnings: Issue[] } {
  const valid: ValidRoad[] = [];
  const warnings: Issue[] = [];
  const seen = new Set<number>();
  const list: readonly RoadInput[] = Array.isArray(roads) ? roads : [];
  const n = plot.edgeLengthsM.length;
  for (const road of list) {
    const edgeIndex = road?.edgeIndex;
    const widthM = road?.widthM;
    if (!Number.isInteger(edgeIndex) || edgeIndex < 0 || edgeIndex >= n) {
      warnings.push({ code: 'bad-road-edge', message: `Road edge ${String(edgeIndex)} is not an edge of the plot.` });
      continue;
    }
    if (seen.has(edgeIndex)) {
      warnings.push({ code: 'bad-road-edge', message: `Edge ${edgeIndex + 1} is listed as a road more than once.` });
      continue;
    }
    if (typeof widthM !== 'number' || !Number.isFinite(widthM) || widthM <= 0 || widthM > MAX_ROAD_WIDTH_M) {
      warnings.push({
        code: 'bad-road-width',
        message: `Road width for edge ${edgeIndex + 1} must be more than 0 m and at most ${MAX_ROAD_WIDTH_M} m.`,
      });
      continue;
    }
    const ringEdge = plot.edgeMap[edgeIndex];
    if (ringEdge === null || ringEdge === undefined) {
      warnings.push({ code: 'bad-road-edge', message: `Edge ${edgeIndex + 1} is too short to be a road frontage.` });
      continue;
    }
    seen.add(edgeIndex);
    const a = plot.ring[ringEdge]!;
    const b = plot.ring[(ringEdge + 1) % plot.ring.length]!;
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    const ux = (b.x - a.x) / len;
    const uy = (b.y - a.y) / len;
    const normal: XY = plot.ccw ? { x: -uy, y: ux } : { x: uy, y: -ux };
    valid.push({
      edgeIndex,
      ringEdge,
      widthM,
      a,
      b,
      lengthM: plot.edgeLengthsM[edgeIndex]!,
      line: { origin: a, normal },
      buildingLineM: buildingLineM(widthM),
    });
  }
  return { roads: valid, warnings };
}

