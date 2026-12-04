// prototype: stand-in for the engine's envelope stages. Everything in this file is throwaway.
// The engine does not compute stages yet, so the five stages are derived here from the final envelope it does return:
// the plot, the plot minus a road building-line strip, the setback outline, the stepped envelope, and the same envelope
// with the design inside it. Areas and heights are measured on the metric plane with a flat approximation, which is
// good enough to show the stepper; the figures in the captions are placeholders until the engine supplies them.
// When the engine fills `Envelope.stages`, delete this file, import the stage types from '../rules' and read the
// stages from the result instead (see buildScene and the panel's stepper).
import type { EnvelopeBlock, EvaluateResult, LngLat, MultiPolygon, RegimeResult, Ring, RoadInput, Unit } from '../rules';
import type { Regime } from './store';

export type EnvelopeStageId = 'plot' | 'building-line' | 'setbacks' | 'height-plane' | 'far-cap';

export interface EnvelopeStage {
  id: EnvelopeStageId;
  label: string;
  /** Buildable ground after the rules so far; the plot itself at 'plot'; empty when none is left. */
  outline: MultiPolygon;
  groundAreaM2: number;
  /** The 3D volume after the rules so far; none at 'plot'. */
  blocks: EnvelopeBlock[];
  removed?: { value: number; unit: Unit };
  volumeM3?: number;
  frontHeightM?: number;
  capacityM2?: number;
  limitM2?: number;
}

export const STAGE_IDS: readonly EnvelopeStageId[] = ['plot', 'building-line', 'setbacks', 'height-plane', 'far-cap'];

export const STAGE_LABELS: Record<EnvelopeStageId, string> = {
  plot: 'Plot',
  'building-line': 'Road building line',
  setbacks: 'Setbacks',
  'height-plane': 'Height plane',
  'far-cap': 'Floor-area cap',
};

type OkResult = Extract<EvaluateResult, { status: 'ok' }>;

const FLOOR_HEIGHT_M = 3;
const METRES_PER_DEGREE_LAT = 110_574;
const METRES_PER_DEGREE_LNG_AT_EQUATOR = 111_320;

interface Plane {
  toMetres(p: LngLat): [number, number];
  toLngLat(x: number, y: number): LngLat;
}

/** A flat approximation around one point. Plot-sized, so the error is far below a metre. */
function planeAt(origin: LngLat): Plane {
  const kx = METRES_PER_DEGREE_LNG_AT_EQUATOR * Math.cos((origin[1] * Math.PI) / 180);
  return {
    toMetres: (p) => [(p[0] - origin[0]) * kx, (p[1] - origin[1]) * METRES_PER_DEGREE_LAT],
    toLngLat: (x, y) => [origin[0] + x / kx, origin[1] + y / METRES_PER_DEGREE_LAT],
  };
}

function signedArea(points: readonly (readonly [number, number])[]): number {
  let sum = 0;
  for (let i = 0; i < points.length; i++) {
    const [x0, y0] = points[i];
    const [x1, y1] = points[(i + 1) % points.length];
    sum += x0 * y1 - x1 * y0;
  }
  return sum / 2;
}

function ringAreaM2(ring: Ring, plane: Plane): number {
  return Math.abs(signedArea(ring.map(plane.toMetres)));
}

function multiPolygonAreaM2(shape: MultiPolygon, plane: Plane): number {
  let total = 0;
  for (const polygon of shape) {
    polygon.forEach((ring, i) => {
      total += i === 0 ? ringAreaM2(ring, plane) : -ringAreaM2(ring, plane);
    });
  }
  return total;
}

/** The depth of the building line from the road boundary, in metres, for a road of the given width. */
function buildingLineDepthM(widthM: number): number {
  if (widthM < 10) return 6 - widthM / 2;
  return widthM <= 20 ? widthM / 10 : 2;
}

/**
 * Keeps the part of a polygon at least `depth` metres inside edge `edgeIndex` (Sutherland-Hodgman against one half-plane).
 * It cuts along the whole line of the edge, which matches the engine for the convex plots the examples use and is only
 * an approximation for a concave plot.
 */
function cutStrip(points: [number, number][], edgeIndex: number, depth: number): [number, number][] {
  const n = points.length;
  const [ax, ay] = points[edgeIndex];
  const [bx, by] = points[(edgeIndex + 1) % n];
  const length = Math.hypot(bx - ax, by - ay);
  if (length === 0) return points;
  // Unit normal pointing into the plot: the left of the edge for a counter-clockwise ring, the right for a clockwise one.
  const side = signedArea(points) >= 0 ? 1 : -1;
  const nx = (-(by - ay) / length) * side;
  const ny = ((bx - ax) / length) * side;
  const distance = (p: readonly [number, number]): number => (p[0] - ax) * nx + (p[1] - ay) * ny - depth;
  const kept: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    const current = points[i];
    const next = points[(i + 1) % n];
    const dc = distance(current);
    const dn = distance(next);
    if (dc >= 0) kept.push(current);
    if ((dc >= 0) !== (dn >= 0)) {
      const t = dc / (dc - dn);
      kept.push([current[0] + (next[0] - current[0]) * t, current[1] + (next[1] - current[1]) * t]);
    }
  }
  return kept;
}

function prism(outline: MultiPolygon, topM: number): EnvelopeBlock[] {
  return outline.length === 0 ? [] : [{ baseM: 0, topM, footprint: outline }];
}

/** Builds the five stages for one regime. `roads` are the roads that have a width, as given to the engine. */
function buildStages(plot: Ring, roads: readonly RoadInput[], result: OkResult, regime: Regime): EnvelopeStage[] {
  const { envelope, design } = result.regimes[regime];
  const plane = planeAt(plot[0]);
  const plotAreaM2 = result.plot.areaM2;
  const finalTopM = Math.max(FLOOR_HEIGHT_M, ...envelope.blocks.map((b) => b.topM));

  // Road building line: the plot without a strip along each road edge.
  let metres: [number, number][] = plot.map(plane.toMetres);
  for (const road of roads) metres = metres.length < 3 ? metres : cutStrip(metres, road.edgeIndex, buildingLineDepthM(road.widthM));
  const lineOutline: MultiPolygon = metres.length < 3 || Math.abs(signedArea(metres)) < 1 ? [] : [[metres.map(([x, y]) => plane.toLngLat(x, y))]];
  const lineGround = multiPolygonAreaM2(lineOutline, plane);

  const setbackOutline: MultiPolygon = envelope.buildable ? envelope.setbackOutline : [];
  const setbackGround = multiPolygonAreaM2(setbackOutline, plane);
  const blocks = envelope.buildable ? envelope.blocks : [];

  const volumeM3 = blocks.reduce((sum, b) => sum + multiPolygonAreaM2(b.footprint, plane) * (b.topM - b.baseM), 0);
  const capacityM2 = Math.floor(volumeM3 / FLOOR_HEIGHT_M);
  // The design's own total stands in for the maximum allowed floor area, which the engine does not expose yet.
  const limitM2 = design.totalFloorAreaM2;
  const capRemoved = capacityM2 - limitM2;

  const stage = (id: EnvelopeStageId, rest: Omit<EnvelopeStage, 'id' | 'label'>): EnvelopeStage => ({ id, label: STAGE_LABELS[id], ...rest });
  return [
    stage('plot', { outline: [[plot]], groundAreaM2: plotAreaM2, blocks: [] }),
    stage('building-line', {
      outline: lineOutline,
      groundAreaM2: lineGround,
      blocks: prism(lineOutline, finalTopM),
      removed: { value: Math.max(0, plotAreaM2 - lineGround), unit: 'm2' },
    }),
    stage('setbacks', {
      outline: setbackOutline,
      groundAreaM2: setbackGround,
      blocks: prism(setbackOutline, finalTopM),
      removed: { value: Math.max(0, lineGround - setbackGround), unit: 'm2' },
    }),
    stage('height-plane', {
      outline: setbackOutline,
      groundAreaM2: setbackGround,
      blocks,
      volumeM3,
      // The first block is the widest step, so its top is the height the plane allows at the face nearest the road.
      ...(blocks.length > 0 ? { frontHeightM: blocks[0].topM } : {}),
    }),
    stage('far-cap', {
      outline: setbackOutline,
      groundAreaM2: setbackGround,
      blocks,
      capacityM2,
      limitM2,
      ...(capRemoved > 0 ? { removed: { value: capRemoved, unit: 'm2' as const } } : {}),
    }),
  ];
}

const cache = new WeakMap<RegimeResult, { key: string; stages: EnvelopeStage[] }>();

/**
 * The five stages for the shown regime, in order. Memoised per engine result so a hover or a step change does not redo
 * the geometry. Returns an empty list unless the result has designs.
 */
export function prototypeStages(plot: Ring, roads: readonly RoadInput[], result: EvaluateResult | null, regime: Regime): EnvelopeStage[] {
  if (result?.status !== 'ok') return [];
  const regimeResult = result.regimes[regime];
  const key = JSON.stringify([plot, roads]);
  const hit = cache.get(regimeResult);
  if (hit && hit.key === key) return hit.stages;
  const stages = buildStages(plot, roads, result, regime);
  cache.set(regimeResult, { key, stages });
  return stages;
}
