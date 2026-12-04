// Concept designs: both stack 3 m floors on one plate, the regime's ground step shrunk evenly (ADR-0015, ADR-0016).
import { distanceRange, pathsAreaAbove } from './geo/kernel';
import { shapePerimeter } from './geo/polygon-ops';
import type { Shape } from './geo/polygon-ops';
import { stepStartDistanceM } from './envelope';
import type { EnvelopeGeometry, PlanContext } from './envelope';
import {
  A_MAX_FLOOR_AREA_M2,
  A_MAX_FLOORS,
  B_NARROW_ROAD_FAR_CAP_M2,
  BUILDING_TYPE_RULES,
  FAR_LIMIT,
  qualifiesForTower,
  requiredOpenSpaceM2,
} from './regulations';
import type { BuildingType } from './types';
import type { ValidRoad } from './validate';

/** No floor of either design is smaller than this (ADR-0021): about the smallest floor a lift and stair core can serve. */
export const MIN_FLOOR_PLATE_M2 = 400;

// Design B slim-plate constants (ADR-0016).
export const SLIM_PLATE_SHARE = 0.5;
export const SLIM_PLATE_MIN_M2 = MIN_FLOOR_PLATE_M2;
export const SLIM_PLATE_MAX_M2 = 1500;

/** Search slack: millimetre rounding in the final geometry can cost up to 1 m2 in total. */
const SEARCH_SLACK_M2 = 1;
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
export function footprintCapM2(plotAreaM2: number, targetFloorAreaM2: number, type: BuildingType): number {
  return plotAreaM2 - requiredOpenSpaceM2(plotAreaM2, targetFloorAreaM2, type);
}

/** The largest footprint a design may have: the footprint cap or the ground step's area, whichever is smaller (AC-44). */
export function largestAllowedFootprintM2(
  plotAreaM2: number,
  targetFloorAreaM2: number,
  type: BuildingType,
  groundStepAreaM2: number,
): number {
  return Math.min(footprintCapM2(plotAreaM2, targetFloorAreaM2, type), groundStepAreaM2);
}

/**
 * The floor-area cap a building type puts on the plot's widest road, or null when none applies: an office on a road
 * narrower than its minimum may not exceed 5,000 m2 (ADR-0022). It lowers a target and explains itself; it never fails a design.
 */
export function largeFloorAreaCapM2(ctx: PlanContext): number | null {
  const rule = BUILDING_TYPE_RULES[ctx.buildingType].largeFloorArea;
  return rule && ctx.governing.widthM < rule.minRoadM ? rule.aboveM2 : null;
}

const roadCapNote = (capM2: number): string => `Road width capped floor area at ${capM2.toLocaleString('en-US')} m².`;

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
    if (qualifiesForTower(road) && (!best || road.widthM > best.widthM)) best = road;
  }
  return best;
}

/** Floor-area target for Design B (AC-30, AC-35). `capped` is true when road width lowered it below the FAR limit. */
export function towerTarget(plotAreaM2: number, roads: readonly ValidRoad[]): { targetM2: number; capped: boolean } {
  const far = FAR_LIMIT * plotAreaM2;
  const best = bestQualifyingRoad(roads);
  if (best && far > B_NARROW_ROAD_FAR_CAP_M2 && !qualifiesForTower(best, far)) {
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
    if (Math.floor(a) < MIN_FLOOR_PLATE_M2) break;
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

/** A fill candidate must reach this share of Design A's target to count as filling it (ADR-0026). */
const A_FILL_SHARE = 0.99;

/** A plate stacked into floors, with the reason stacking stopped. */
interface AStack {
  floors: FloorDraft[];
  total: number;
  /** True when the next floor would have passed the floor-area limit (not the floor-count, height-plane or minimum-plate limit). */
  stoppedByLimit: boolean;
}

/** Stacks whole floors of at least 400 m2 while the measured running total stays under 10,000 m2 (and at most `capM2` when given). */
function stackDesignA(ctx: PlanContext, env: EnvelopeGeometry, plate: Shape, capM2: number | null): AStack {
  const floors: FloorDraft[] = [];
  let measured = 0;
  let stoppedByLimit = false;
  for (let k = 1; k <= maxStepCount(env); k++) {
    const shape = floorShape(ctx, plate, k);
    const area = ctx.ops.area(shape);
    const areaM2 = Math.floor(area);
    if (areaM2 < MIN_FLOOR_PLATE_M2) break;
    if (measured + area >= A_MAX_FLOOR_AREA_M2 || (capM2 !== null && measured + area > capM2)) {
      stoppedByLimit = true;
      break;
    }
    floors.push({ level: k, shape, areaM2 });
    measured += area;
  }
  return { floors, total: floors.reduce((s, f) => s + f.areaM2, 0), stoppedByLimit };
}

/** Design A's floor-area target: the FAR and mid-rise limits, lowered to the road cap when one applies. */
function designATarget(ctx: PlanContext): { uncapped: number; capM2: number | null; target: number } {
  const capM2 = largeFloorAreaCapM2(ctx);
  const uncapped = Math.min(FAR_LIMIT * ctx.plotAreaM2, A_TARGET_FLOOR_AREA_M2);
  return { uncapped, capM2, target: capM2 === null ? uncapped : Math.min(uncapped, capM2) };
}

/** Total floor area of Design A's widest allowed plate stacked alone, the rule before ADR-0026. For tests only: Design A never falls below it. */
export function designABaselineTotalM2(ctx: PlanContext, env: EnvelopeGeometry): number {
  const { capM2, target } = designATarget(ctx);
  const ground = env.steps[0];
  if (!ground) return 0;
  const allowed = largestAllowedFootprintM2(ctx.plotAreaM2, target, ctx.buildingType, ground.areaM2);
  return stackDesignA(ctx, env, plateForArea(ctx, ground.footprint, allowed).shape, capM2).total;
}

/**
 * Design A: whole floors of at least 400 m2 on one plate, at most 7, under 10,000 m2 in total (at most 5,000 m2 when the
 * road caps an office). The baseline plate is the widest allowed. When the next floor would have passed the limit,
 * smaller plates sized to the target are tried and the widest that fills at least 99% of it wins; otherwise the
 * candidate with the largest total does, the baseline on ties (ADR-0026).
 */
export function generateDesignA(ctx: PlanContext, env: EnvelopeGeometry): DesignDraft {
  const { uncapped, capM2, target } = designATarget(ctx);
  const ground = env.steps[0];
  if (!ground) return EMPTY_DRAFT('A', target, ['No buildable area after setbacks.']);
  const allowed = largestAllowedFootprintM2(ctx.plotAreaM2, target, ctx.buildingType, ground.areaM2);

  const baseline = stackDesignA(ctx, env, plateForArea(ctx, ground.footprint, allowed).shape, capM2);
  let best = baseline;
  // A baseline that already fills the target is the widest plate that does, so there is nothing to search for.
  if (baseline.stoppedByLimit && baseline.total < A_FILL_SHARE * target && allowed > 0) {
    for (let n = Math.max(1, Math.ceil(target / allowed)); n <= A_MAX_FLOORS; n++) {
      const plateAreaM2 = target / n;
      if (plateAreaM2 < MIN_FLOOR_PLATE_M2) continue;
      const candidate = stackDesignA(ctx, env, plateForArea(ctx, ground.footprint, plateAreaM2).shape, capM2);
      if (candidate.total >= A_FILL_SHARE * target) {
        best = candidate;
        break;
      }
      if (candidate.total > best.total) best = candidate;
    }
  }

  // A design with no floors has nothing to explain: its checklist and the too-small flag say why.
  const notes = best.floors.length > 0 && capM2 !== null && uncapped > capM2 ? [roadCapNote(capM2)] : [];
  return { id: 'A', floors: best.floors, targetFloorAreaM2: target, notes };
}

/** Design B: a slim plate stacked to the target floor area, the top floor trimmed to hit it (never above it). */
export function generateDesignB(ctx: PlanContext, env: EnvelopeGeometry): DesignDraft {
  const { targetM2: roadTargetM2, capped } = towerTarget(ctx.plotAreaM2, ctx.roads);
  const capM2 = largeFloorAreaCapM2(ctx);
  const officeCapM2 = capM2 !== null && roadTargetM2 > capM2 ? capM2 : null;
  const targetM2 = officeCapM2 ?? roadTargetM2;
  const target = floorAreaLimit(targetM2);
  const ground = env.steps[0];
  if (!ground) return EMPTY_DRAFT('B', target, ['No buildable area after setbacks.']);

  const stepCount = maxStepCount(env);
  const allowed = largestAllowedFootprintM2(ctx.plotAreaM2, target, ctx.buildingType, ground.areaM2);
  const base = ground.footprint;
  // The measured (unrounded) floor area the plate stacks to; the drawn geometry is what the limits apply to.
  const reachable = (plate: Shape): number => sum(stackAreas(ctx, plate, stepCount));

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
  const { floors, droppedTop } = stackToTarget(ctx, plate, stepCount, Math.min(target, targetM2));
  // A design with no floors has nothing to explain: its checklist and the too-small flag say why.
  if (floors.length === 0) return { id: 'B', floors, targetFloorAreaM2: target, notes: [] };

  const notes: string[] = [];
  if (officeCapM2 !== null) notes.push(roadCapNote(officeCapM2));
  else if (capped) notes.push(roadCapNote(B_NARROW_ROAD_FAR_CAP_M2));
  const reached = floors.reduce((s, f) => s + f.areaM2, 0);
  if (limited && reached < target) {
    notes.push(
      `The height plane, the setbacks and the ${MIN_FLOOR_PLATE_M2} m² minimum floor limit this tower to ${reached.toLocaleString('en-US')} m² of floor area, below the ${target.toLocaleString('en-US')} m² the rules would allow.`,
    );
  } else if (droppedTop && reached < target) {
    notes.push(
      `The top floor was dropped because trimming it to fit would leave it under the ${MIN_FLOOR_PLATE_M2} m² minimum, so the tower has ${reached.toLocaleString('en-US')} m² of floor area, below the ${target.toLocaleString('en-US')} m² the rules would allow.`,
    );
  }
  return { id: 'B', floors, targetFloorAreaM2: target, notes };
}

/** Measured area kept clear of the limit when trimming, so millimetre snapping of the cut cannot push the total over it. */
const TRIM_AIM_MARGIN_M2 = 0.05;
/** Excess within this of the aim is left alone: it is the snapping error of the cut, and the aim margin covers it. */
const TRIM_SNAP_M2 = 0.04;
const TRIM_RETRIES = 4;

/**
 * Stacks whole floors (each at least 400 m2) until the measured running total reaches the limit, then trims the excess
 * from the road side, top floor first and downwards, never taking a floor under 400 m2. A floor never overhangs the
 * one below it: a lower floor is only trimmed once every floor above it is at the minimum. The limit applies to the
 * measured areas of the drawn shapes; each floor is displayed rounded down, so the displayed total never exceeds them.
 */
function stackToTarget(
  ctx: PlanContext,
  plate: Shape,
  stepCount: number,
  limitM2: number,
): { floors: FloorDraft[]; droppedTop: boolean } {
  const aim = limitM2 - TRIM_AIM_MARGIN_M2;
  const stack: { level: number; shape: Shape; area: number }[] = [];
  let total = 0;
  for (let k = 1; k <= stepCount && total < aim; k++) {
    const shape = floorShape(ctx, plate, k);
    const area = ctx.ops.area(shape);
    if (Math.floor(area) < MIN_FLOOR_PLATE_M2) break;
    stack.push({ level: k, shape, area });
    total += area;
  }
  let excess = total - aim;
  for (let i = stack.length - 1; i >= 0 && excess > TRIM_SNAP_M2; i--) {
    // Snapping a long cut to the millimetre grid can miss by more than the margin: re-measure and cut again if so.
    for (let attempt = 0; attempt < TRIM_RETRIES && excess > TRIM_SNAP_M2; attempt++) {
      const floor = stack[i]!;
      // Keep a hair over the minimum so snapping cannot take the displayed area under it.
      const cut = Math.min(excess, floor.area - MIN_FLOOR_PLATE_M2 - TRIM_AIM_MARGIN_M2);
      if (cut <= 0) break;
      const shape = trimFromRoadSide(ctx, floor.shape, floor.area - cut);
      const area = ctx.ops.area(shape);
      excess -= floor.area - area;
      total += area - floor.area;
      stack[i] = { level: floor.level, shape, area };
    }
  }
  // Only reachable when every floor is already at the minimum: drop top floors until the total is within the limit.
  let droppedTop = false;
  while (stack.length > 0 && total > limitM2) {
    total -= stack.pop()!.area;
    droppedTop = true;
  }
  const floors = stack.map((f) => ({ level: f.level, shape: f.shape, areaM2: Math.floor(f.area) }));
  return { floors, droppedTop };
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

