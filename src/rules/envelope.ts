// Stepped building envelope for one legal regime: the plot inset by the regime setback (deeper along narrow roads'
// building lines), cut into 3 m steps under the height plane of the governing road.
import { distanceRange } from './geo/kernel';
import type { XY } from './geo/local-plane';
import type { Line } from './geo/kernel';
import type { PolygonOps, Shape } from './geo/polygon-ops';
import { A_MAX_FLOORS, A_SETBACK_M, B_SETBACK_M, FLOOR_HEIGHT_M, HEIGHT_PLANE_SLOPE } from './regulations';
import type { BuildingType } from './types';
import type { ValidRoad } from './validate';

/** A footprint smaller than this is treated as empty (nothing a developer could build). */
export const MIN_BUILDABLE_AREA_M2 = 1;
/** Guard against a runaway loop; no regime reaches this many 3 m steps. */
const MAX_STEPS = 200;

export interface RegimeSpec {
  id: 'A' | 'B';
  setbackM: number;
  maxSteps: number;
}

export const REGIME_A: RegimeSpec = { id: 'A', setbackM: A_SETBACK_M, maxSteps: A_MAX_FLOORS };
export const REGIME_B: RegimeSpec = { id: 'B', setbackM: B_SETBACK_M, maxSteps: MAX_STEPS };

/** Everything the envelope and designs need, in the metric plane. */
export interface PlanContext {
  ops: PolygonOps;
  /** The cleaned plot ring in the caller's winding; `ValidRoad.ringEdge` indexes its edges. */
  ring: XY[];
  /** The plot as a counter-clockwise shape. */
  plot: Shape;
  plotAreaM2: number;
  buildingType: BuildingType;
  roads: ValidRoad[];
  /** The widest road; its height plane governs. */
  governing: ValidRoad;
}

export interface EnvelopeStep {
  /** 1-based step number: the step spans 3(k-1) to 3k metres. */
  k: number;
  footprint: Shape;
  areaM2: number;
}

export interface EnvelopeGeometry {
  spec: RegimeSpec;
  /** The ground outline after setbacks and building lines. */
  inset: Shape;
  /** Footprint of each step; steps[0] is the ground step. Empty when nothing is buildable. */
  steps: EnvelopeStep[];
  buildable: boolean;
}

/** Offset from the governing road edge at which step k starts: its top, 3k, sits under the plane 2 (w + d). */
export function stepStartDistanceM(k: number, roadWidthM: number): number {
  return (FLOOR_HEIGHT_M * k) / HEIGHT_PLANE_SLOPE - roadWidthM;
}

export function governingRoad(roads: readonly ValidRoad[]): ValidRoad {
  let best = roads[0]!;
  for (const road of roads) if (road.widthM > best.widthM) best = road;
  return best;
}

/** Plot inset by the regime setback; road bands deeper than that setback are cut out along their edges. */
export function insetFor(ctx: PlanContext, setbackM: number): Shape {
  let shape = ctx.ops.erode(ctx.plot, setbackM);
  for (const road of ctx.roads) {
    if (road.buildingLineM > setbackM && shape.length > 0) {
      shape = ctx.ops.difference(shape, ctx.ops.band(road.a, road.b, road.buildingLineM));
    }
  }
  return shape;
}

/** The plot less the building-line band of every road, with no regime setback: ground shared by both regimes. */
export function buildingLineGround(ctx: PlanContext): Shape {
  let shape = ctx.plot;
  for (const road of ctx.roads) {
    if (shape.length > 0) shape = ctx.ops.difference(shape, ctx.ops.band(road.a, road.b, road.buildingLineM));
  }
  return shape;
}

export function computeEnvelope(ctx: PlanContext, spec: RegimeSpec): EnvelopeGeometry {
  const inset = insetFor(ctx, spec.setbackM);
  const w = ctx.governing.widthM;
  const line: Line = ctx.governing.line;
  const steps: EnvelopeStep[] = [];
  const insetArea = ctx.ops.area(inset);
  const insetMin = distanceRange(inset, line)?.min ?? 0;
  for (let k = 1; k <= spec.maxSteps; k++) {
    const c = stepStartDistanceM(k, w);
    let footprint: Shape;
    let area: number;
    if (c <= insetMin) {
      footprint = inset;
      area = insetArea;
    } else {
      // Always cut the inset itself, never the previous step: the half-planes nest, so the steps nest anyway, and each
      // cut then rounds its new corners to the millimetre grid once instead of compounding on a long sliver (AC-85).
      footprint = ctx.ops.intersection(inset, ctx.ops.halfPlane(line.origin, line.normal, c));
      area = ctx.ops.area(footprint);
    }
    if (area < MIN_BUILDABLE_AREA_M2) break;
    steps.push({ k, footprint, areaM2: area });
  }
  return { spec, inset, steps, buildable: steps.length > 0 };
}

/** Consecutive steps with the same footprint merged into one block (nested steps are equal exactly when their areas are). */
export function mergeSteps(steps: readonly EnvelopeStep[]): { baseM: number; topM: number; footprint: Shape }[] {
  const blocks: { baseM: number; topM: number; footprint: Shape; areaM2: number }[] = [];
  for (const step of steps) {
    const last = blocks[blocks.length - 1];
    if (last && Math.abs(last.areaM2 - step.areaM2) < 1e-6) {
      last.topM = FLOOR_HEIGHT_M * step.k;
    } else {
      blocks.push({
        baseM: FLOOR_HEIGHT_M * (step.k - 1),
        topM: FLOOR_HEIGHT_M * step.k,
        footprint: step.footprint,
        areaM2: step.areaM2,
      });
    }
  }
  return blocks.map(({ baseM, topM, footprint }) => ({ baseM, topM, footprint }));
}
