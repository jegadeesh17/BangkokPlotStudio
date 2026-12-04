// Concept designs: both stack 3 m floors on one plate, the regime's ground step shrunk evenly (ADR-0015, ADR-0016).
import { distanceRange, pathsAreaAbove } from './geo/kernel';
import { shapePerimeter } from './geo/polygon-ops';
import type { Shape } from './geo/polygon-ops';
import { stepStartDistanceM } from './envelope';
import type { EnvelopeGeometry, PlanContext } from './envelope';
import {
  A_MAX_FLOOR_AREA_M2,
  B_MIN_FRONTAGE_M,
  B_MIN_ROAD_M,
  B_NARROW_ROAD_FAR_CAP_M2,
  B_WIDE_ROAD_M,
  FAR_LIMIT,
  OPEN_SPACE_FLOOR_RATIO,
  OPEN_SPACE_SITE_RATIO,
} from './regulations';
import type { ValidRoad } from './validate';

/** No floor of either design is smaller than this (ADR-0021): about the smallest floor a lift and stair core can serve. */
export const MIN_FLOOR_PLATE_M2 = 400;

// Design B slim-plate constants (ADR-0016).
export const SLIM_PLATE_SHARE = 0.5;
export const SLIM_PLATE_MIN_M2 = MIN_FLOOR_PLATE_M2;
export const SLIM_PLATE_MAX_M2 = 1500;

/** Search slack: millimetre rounding in the final geometry can cost up to 1 m2 in total. */
const SEARCH_SLACK_M2 = 1;
/** A road side counts as 12 m long within 1 cm, so a side drawn at 12 m is not lost to rounding in the projection. */
export const FRONTAGE_TOLERANCE_M = 0.01;
const PLATE_SEARCH_ITERATIONS = 8;
const TOWER_SEARCH_ITERATIONS = 10;
/** Floor-area target for Design A when sizing its footprint cap: just under its 10,000 m2 limit. */
const A_TARGET_FLOOR_AREA_M2 = A_MAX_FLOOR_AREA_M2 - 1;

export interface FloorDraft {
  level: number;
  shape: Shape;
  /** Whole square metres. */
  areaM2: number;
}

export interface DesignDraft {
  id: 'A' | 'B';
  floors: FloorDraft[];
  /** Floor area the generator aimed for (the FAR limit, or the road-capped limit for B). */
  targetFloorAreaM2: number;
  notes: string[];
}

/** Footprint cap: the plot less the open space the target floor area requires. */
export function footprintCapM2(plotAreaM2: number, targetFloorAreaM2: number): number {
  return plotAreaM2 - Math.max(OPEN_SPACE_SITE_RATIO * plotAreaM2, OPEN_SPACE_FLOOR_RATIO * targetFloorAreaM2);
}

/** The whole-m2 floor area a limit allows, with 1 cm2 of tolerance for the longitude/latitude round trip of a plot. */
export function floorAreaLimit(limitM2: number): number {
  return Math.floor(limitM2 + 0.01);
}

/** Slim plate of ADR-0016: half the allowed footprint, between 400 and 1,500 m2, never above the allowed footprint. */
export function slimPlateAreaM2(allowedM2: number): number {
  return Math.min(allowedM2, Math.max(SLIM_PLATE_MIN_M2, Math.min(SLIM_PLATE_MAX_M2, SLIM_PLATE_SHARE * allowedM2)));
}

/** Road that lets a tower stand: at least 12 m of plot side on a road at least 10 m wide. The widest such road. */
export function bestQualifyingRoad(roads: readonly ValidRoad[]): ValidRoad | null {
  let best: ValidRoad | null = null;
  for (const road of roads) {
    if (road.lengthM >= B_MIN_FRONTAGE_M - FRONTAGE_TOLERANCE_M && road.widthM >= B_MIN_ROAD_M && (!best || road.widthM > best.widthM)) best = road;
  }
  return best;
}

/** Floor-area target for Design B (AC-30, AC-35). `capped` is true when road width lowered it below the FAR limit. */
export function towerTarget(plotAreaM2: number, roads: readonly ValidRoad[]): { targetM2: number; capped: boolean } {
  const far = FAR_LIMIT * plotAreaM2;
  const best = bestQualifyingRoad(roads);
  if (best && best.widthM < B_WIDE_ROAD_M && far > B_NARROW_ROAD_FAR_CAP_M2) {
    return { targetM2: B_NARROW_ROAD_FAR_CAP_M2, capped: true };
  }
  return { targetM2: far, capped: false };
}

/** A plate and the erosion distance that produced it from its base. */
export interface Plate {
  shape: Shape;
  t: number;
}

/**
 * The base shape eroded evenly until its area is just under `targetAreaM2` (within 0.01%, or 0.1 m2). A secant-style
 * search on the erosion distance, at most 8 erosions, with a fallback that guarantees the area never exceeds the target.
 */
export function plateForArea(ctx: PlanContext, base: Shape, targetAreaM2: number): Plate {
  const baseArea = ctx.ops.area(base);
  if (targetAreaM2 >= baseArea) return { shape: base, t: 0 };
  const tol = Math.max(0.1, 0.0001 * targetAreaM2);
  const aim = targetAreaM2 - tol / 2;
  let t = (baseArea - aim) / shapePerimeter(base);
  let lo = 0;
  let hi = Infinity;
  let hiShape: Shape | null = null;
  for (let i = 0; i < PLATE_SEARCH_ITERATIONS; i++) {
    const shape = ctx.ops.erode(base, t);
    const area = ctx.ops.area(shape);
    if (area <= targetAreaM2) {
      hi = t;
      hiShape = shape;
      if (area >= targetAreaM2 - tol) return { shape, t };
    } else {
      lo = t;
    }
    const perimeter = shapePerimeter(shape);
    let next = perimeter > 0 ? t + (area - aim) / perimeter : (lo + hi) / 2;
    if (Number.isFinite(hi) && (next <= lo || next >= hi)) next = (lo + hi) / 2;
    if (!Number.isFinite(next) || next <= 0) next = t / 2;
    t = next;
  }
  if (hiShape) return { shape: hiShape, t: hi };
  // Never converged from above: keep eroding until the plate is no larger than the target.
  for (let i = 0; i < 20; i++) {
    t = Math.max(t, 0.01) * 1.25;
    const shape = ctx.ops.erode(base, t);
    if (ctx.ops.area(shape) <= targetAreaM2) return { shape, t };
  }
  return { shape: [], t };
}

function maxStepCount(env: EnvelopeGeometry): number {
  return env.steps.length;
}

/** Area-only stack: the plate's area inside each step's height-plane half-plane, floor by floor, stopping at the first floor under the minimum. */
function stackAreas(ctx: PlanContext, plate: Shape, stepCount: number): number[] {
  const line = ctx.governing.line;
  const w = ctx.governing.widthM;
  const areas: number[] = [];
  for (let k = 1; k <= stepCount; k++) {
    const a = pathsAreaAbove(plate, line, stepStartDistanceM(k, w));
    if (Math.round(a) < MIN_FLOOR_PLATE_M2) break;
    areas.push(a);
  }
  return areas;
}

const sum = (xs: readonly number[]): number => xs.reduce((s, v) => s + v, 0);

/** Floor k of a plate: the plate inside step k's half-plane. */
function floorShape(ctx: PlanContext, plate: Shape, k: number): Shape {
  const line = ctx.governing.line;
  const c = stepStartDistanceM(k, ctx.governing.widthM);
  const min = distanceRange(plate, line)?.min ?? 0;
  if (c <= min) return plate;
  return ctx.ops.intersection(plate, ctx.ops.halfPlane(line.origin, line.normal, c));
}

const EMPTY_DRAFT = (id: 'A' | 'B', targetFloorAreaM2: number, notes: string[]): DesignDraft => ({
  id,
  floors: [],
  targetFloorAreaM2,
  notes,
});

/** Design A: the widest allowed plate, floors 1 to 7, whole floors of at least 400 m2, total floor area under 10,000 m2. */
export function generateDesignA(ctx: PlanContext, env: EnvelopeGeometry): DesignDraft {
  const target = Math.min(FAR_LIMIT * ctx.plotAreaM2, A_TARGET_FLOOR_AREA_M2);
  const ground = env.steps[0];
  if (!ground) return EMPTY_DRAFT('A', target, ['No buildable area after setbacks.']);
  const allowed = Math.min(footprintCapM2(ctx.plotAreaM2, target), ground.areaM2);
  const plate = plateForArea(ctx, ground.footprint, allowed).shape;
  const floors: FloorDraft[] = [];
  let total = 0;
  for (let k = 1; k <= maxStepCount(env); k++) {
    const shape = floorShape(ctx, plate, k);
    const areaM2 = Math.round(ctx.ops.area(shape));
    if (areaM2 < MIN_FLOOR_PLATE_M2 || total + areaM2 >= A_MAX_FLOOR_AREA_M2) break;
    floors.push({ level: k, shape, areaM2 });
    total += areaM2;
  }
  return { id: 'A', floors, targetFloorAreaM2: target, notes: [] };
}

/** Design B: a slim plate stacked to the target floor area, the top floor trimmed to hit it exactly. */
export function generateDesignB(ctx: PlanContext, env: EnvelopeGeometry): DesignDraft {
  const { targetM2, capped } = towerTarget(ctx.plotAreaM2, ctx.roads);
  const target = floorAreaLimit(targetM2);
  const notes: string[] = [];
  if (capped) {
    notes.push(`Road width capped floor area at ${B_NARROW_ROAD_FAR_CAP_M2.toLocaleString('en-US')} m².`);
  }
  const ground = env.steps[0];
  if (!ground) return EMPTY_DRAFT('B', target, ['No buildable area after setbacks.']);

  const stepCount = maxStepCount(env);
  const allowed = Math.min(footprintCapM2(ctx.plotAreaM2, target), ground.areaM2);
  const base = ground.footprint;
  // Floor areas are rounded to whole m2 one by one, which can cost up to half a square metre per floor.
  const reachable = (plate: Shape): number => {
    const areas = stackAreas(ctx, plate, stepCount);
    return sum(areas) - 0.5 * areas.length;
  };

  const slim = plateForArea(ctx, base, slimPlateAreaM2(allowed));
  let plate = slim.shape;
  let limited = false;
  if (reachable(plate) < target) {
    const largest = plateForArea(ctx, base, allowed);
    if (reachable(largest.shape) < target) {
      plate = largest.shape;
      limited = true;
    } else {
      // Bisect the erosion distance between the largest allowed plate (reaches the target) and the slim plate (does not).
      let lo = largest.t;
      let hi = slim.t;
      plate = largest.shape;
      for (let i = 0; i < TOWER_SEARCH_ITERATIONS; i++) {
        const mid = (lo + hi) / 2;
        const candidate = ctx.ops.erode(base, mid);
        if (reachable(candidate) >= target + SEARCH_SLACK_M2) {
          lo = mid;
          plate = candidate;
        } else {
          hi = mid;
        }
      }
    }
  }
  const floors = stackToTarget(ctx, plate, stepCount, target);
  if (limited && floors.reduce((s, f) => s + f.areaM2, 0) < target) {
    const reached = floors.reduce((s, f) => s + f.areaM2, 0);
    notes.push(
      `The height plane, the setbacks and the ${MIN_FLOOR_PLATE_M2} m² minimum floor limit this tower to ${reached.toLocaleString('en-US')} m² of floor area, below the ${target.toLocaleString('en-US')} m² the rules would allow.`,
    );
  }
  return { id: 'B', floors, targetFloorAreaM2: target, notes };
}

/**
 * Stacks whole floors (each at least 400 m2) until the running total reaches the target, then trims the excess from the
 * road side, top floor first and downwards, never taking a floor under 400 m2. A floor never overhangs the one below it:
 * a lower floor is only trimmed once every floor above it is at the minimum.
 */
function stackToTarget(ctx: PlanContext, plate: Shape, stepCount: number, target: number): FloorDraft[] {
  const floors: FloorDraft[] = [];
  let total = 0;
  for (let k = 1; k <= stepCount && total < target; k++) {
    const shape = floorShape(ctx, plate, k);
    const areaM2 = Math.round(ctx.ops.area(shape));
    if (areaM2 < MIN_FLOOR_PLATE_M2) break;
    floors.push({ level: k, shape, areaM2 });
    total += areaM2;
  }
  let excess = total - target;
  for (let i = floors.length - 1; i >= 0 && excess > 0; i--) {
    const floor = floors[i]!;
    const cut = Math.min(excess, floor.areaM2 - MIN_FLOOR_PLATE_M2);
    if (cut <= 0) continue;
    const shape = trimFromRoadSide(ctx, floor.shape, floor.areaM2 - cut);
    const areaM2 = Math.round(ctx.ops.area(shape));
    excess -= floor.areaM2 - areaM2;
    floors[i] = { level: floor.level, shape, areaM2 };
  }
  // Only reachable when every floor is already at the minimum: drop the top floor, which lands below the target.
  if (excess > 0) floors.pop();
  return floors;
}

/** Cuts the part of `shape` nearest the governing road away until `areaM2` square metres remain. */
function trimFromRoadSide(ctx: PlanContext, shape: Shape, areaM2: number): Shape {
  const line = ctx.governing.line;
  const range = distanceRange(shape, line);
  if (!range) return shape;
  let lo = range.min;
  let hi = range.max;
  for (let i = 0; i < 60 && hi - lo > 1e-7; i++) {
    const mid = (lo + hi) / 2;
    if (pathsAreaAbove(shape, line, mid) > areaM2) lo = mid;
    else hi = mid;
  }
  return ctx.ops.intersection(shape, ctx.ops.halfPlane(line.origin, line.normal, (lo + hi) / 2));
}

