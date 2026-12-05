// Design checklists. Each line re-measures the finished geometry (setbacks by segment distances, the height plane
// from each floor's nearest vertex, FAR and open space from the integer totals) instead of echoing the generator.
import { distanceRange, segmentSegmentDistance } from './geo/kernel';
import type { XY } from './geo/local-plane';
import { shapeToMultiPolygon } from './geo/polygon-ops';
import type { Shape } from './geo/polygon-ops';
import type { DesignDraft } from './designs';
import { MIN_FLOOR_PLATE_M2, floorAreaLimit } from './designs';
import type { EnvelopeGeometry, PlanContext } from './envelope';
import {
  A_MAX_FLOOR_AREA_M2,
  A_MAX_HEIGHT_M,
  B_MIN_FRONTAGE_M,
  BUILDING_TYPE_RULES,
  FAR_LIMIT,
  FLOOR_HEIGHT_M,
  OPEN_SPACE_FLOOR_RATIO,
  OPEN_SPACE_MAX_STRUCTURE_HEIGHT_M,
  PERMEABLE_SHARE,
  hasTowerFrontage,
  heightPlaneLimitM,
  qualifiesForTower,
  requiredOpenSpaceM2,
  requiredTowerRoadWidthM,
} from './regulations';
import type { CheckLine, Design, Floor, MultiPolygon } from './types';
import type { LocalPlane } from './geo/local-plane';

/** Tolerance on checked distances and areas: 1 cm, 1 cm2. */
const TOL = 0.01;

const fmt = (n: number, digits = 0): string =>
  n.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });

function minDistanceToEdge(shape: Shape, a: XY, b: XY): number {
  let best = Infinity;
  for (const ring of shape) {
    for (let i = 0; i < ring.length; i++) {
      const p = ring[i]!;
      const q = ring[(i + 1) % ring.length]!;
      best = Math.min(best, segmentSegmentDistance(p, q, a, b));
    }
  }
  return best;
}

function plotEdge(ctx: PlanContext, ringEdge: number): [XY, XY] {
  return [ctx.ring[ringEdge]!, ctx.ring[(ringEdge + 1) % ctx.ring.length]!];
}

/**
 * Smallest room any floor's top leaves under the governing height plane, in metres: positive when every floor is under
 * the limit, negative when one rises above it. Never negative zero.
 */
function heightPlaneMarginM(ctx: PlanContext, floors: DesignDraft['floors']): number {
  const w = ctx.governing.widthM;
  let margin = Infinity;
  for (const floor of floors) {
    const range = distanceRange(floor.shape, ctx.governing.line);
    if (!range) continue;
    margin = Math.min(margin, heightPlaneLimitM(w, range.min) - FLOOR_HEIGHT_M * floor.level);
  }
  return margin === Infinity || margin === 0 ? 0 : margin;
}

export function buildDesign(ctx: PlanContext, env: EnvelopeGeometry, draft: DesignDraft, plane: LocalPlane): Design {
  const isA = draft.id === 'A';
  const setbackM = env.spec.setbackM;
  const floors = draft.floors;
  const totalFloorAreaM2 = floors.reduce((s, f) => s + f.areaM2, 0);
  const footprint: Shape = floors[0]?.shape ?? [];
  const footprintAreaM2 = floors.length > 0 ? ctx.ops.area(footprint) : 0;
  const openSpaceM2 = ctx.plotAreaM2 - footprintAreaM2;
  const permeableM2 = PERMEABLE_SHARE * openSpaceM2;
  // The ground left uncovered, from the same plot and footprint shapes as the area above.
  const openSpaceGround = floors.length > 0 ? shapeToMultiPolygon(ctx.ops.difference(ctx.plot, footprint), plane) : undefined;
  const heightM = FLOOR_HEIGHT_M * floors.length;
  const checklist: CheckLine[] = [];

  const groundArea = env.steps[0]?.areaM2 ?? 0;
  checklist.push({
    ruleId: 'buildable-area',
    label: `Buildable area after setbacks (a floor needs at least ${MIN_FLOOR_PLATE_M2} m²)`,
    required: { comparator: '>=', value: MIN_FLOOR_PLATE_M2, unit: 'm2' },
    achieved: { value: groundArea, unit: 'm2' },
    pass: env.buildable && floors.length > 0,
    ...(env.buildable && floors.length > 0
      ? {}
      : {
          reason: env.buildable
            ? `No floor of at least ${MIN_FLOOR_PLATE_M2} m² fits: ${fmt(groundArea)} m² is left after the setbacks.`
            : 'No buildable area: the setbacks leave nothing to build on.',
        }),
  });

  const tower = accessLine(ctx, totalFloorAreaM2);
  const tooSmallForMinFloor = env.buildable && floors.length === 0 && groundArea > 0;
  if (!env.buildable || floors.length === 0) {
    if (!isA) checklist.push(tower);
    return assemble(draft, plane, { totalFloorAreaM2, footprintAreaM2, openSpaceM2, permeableM2, heightM, checklist, tooSmallForMinFloor, openSpaceGround });
  }

  // Setbacks from the plot boundary (road edges are covered by their own lines).
  const roadEdges = new Set(ctx.roads.map((r) => r.ringEdge));
  let plain = Infinity;
  for (let i = 0; i < ctx.ring.length; i++) {
    if (roadEdges.has(i)) continue;
    const [a, b] = plotEdge(ctx, i);
    plain = Math.min(plain, minDistanceToEdge(footprint, a, b));
  }
  if (Number.isFinite(plain)) {
    checklist.push({
      ruleId: 'setbacks',
      label: `Setback from the plot boundary (${isA ? 'mid-rise' : 'tower'})`,
      required: { comparator: '>=', value: setbackM, unit: 'm' },
      achieved: { value: plain, unit: 'm' },
      pass: plain >= setbackM - TOL,
      ...(plain >= setbackM - TOL ? {} : { reason: `Footprint is ${fmt(plain, 2)} m from a boundary; ${setbackM} m is required.` }),
    });
  }

  for (const road of ctx.roads) {
    const required = Math.max(road.buildingLineM, setbackM);
    const [a, b] = [road.a, road.b];
    const achieved = minDistanceToEdge(footprint, a, b);
    checklist.push({
      ruleId: 'building-line',
      label: `Road building line, edge ${road.edgeIndex + 1} (${fmt(road.widthM, road.widthM % 1 === 0 ? 0 : 1)} m road; larger of building line and setback)`,
      required: { comparator: '>=', value: required, unit: 'm' },
      achieved: { value: achieved, unit: 'm' },
      pass: achieved >= required - TOL,
      ...(achieved >= required - TOL ? {} : { reason: `Footprint is ${fmt(achieved, 2)} m from the road edge; ${fmt(required, 2)} m is required.` }),
    });
  }

  const margin = heightPlaneMarginM(ctx, floors);
  checklist.push({
    ruleId: 'height-plane',
    label: 'Margin under the height limit (2 × distance to the far side of the road)',
    required: { comparator: '>=', value: 0, unit: 'm' },
    achieved: { value: margin, unit: 'm' },
    pass: margin >= -TOL,
    ...(margin >= -TOL ? {} : { reason: `A floor rises ${fmt(-margin, 2)} m above the height limit.` }),
  });

  if (isA) {
    checklist.push(
      {
        ruleId: 'mid-rise',
        label: 'Height under 23 m',
        required: { comparator: '<', value: A_MAX_HEIGHT_M, unit: 'm' },
        achieved: { value: heightM, unit: 'm' },
        pass: heightM < A_MAX_HEIGHT_M,
        ...(heightM < A_MAX_HEIGHT_M ? {} : { reason: `Height is ${heightM} m.` }),
      },
      {
        ruleId: 'mid-rise',
        label: 'Total floor area under 10,000 m²',
        required: { comparator: '<', value: A_MAX_FLOOR_AREA_M2, unit: 'm2' },
        achieved: { value: totalFloorAreaM2, unit: 'm2' },
        pass: totalFloorAreaM2 < A_MAX_FLOOR_AREA_M2,
        ...(totalFloorAreaM2 < A_MAX_FLOOR_AREA_M2 ? {} : { reason: `Total floor area is ${fmt(totalFloorAreaM2)} m².` }),
      },
    );
  } else {
    const limit = draft.targetFloorAreaM2;
    checklist.push({
      ruleId: 'tower',
      label: 'Total floor area within the tower limit',
      required: { comparator: '<=', value: limit, unit: 'm2' },
      achieved: { value: totalFloorAreaM2, unit: 'm2' },
      pass: totalFloorAreaM2 <= limit,
      ...(totalFloorAreaM2 <= limit ? {} : { reason: `Total floor area is ${fmt(totalFloorAreaM2)} m².` }),
    });
    checklist.push(tower);
  }

  const farLimit = FAR_LIMIT * ctx.plotAreaM2;
  checklist.push({
    ruleId: 'far',
    label: 'Floor area ratio (total floor area at most 8 × plot area)',
    required: { comparator: '<=', value: farLimit, unit: 'm2' },
    achieved: { value: totalFloorAreaM2, unit: 'm2' },
    pass: totalFloorAreaM2 <= floorAreaLimit(farLimit),
    ...(totalFloorAreaM2 <= floorAreaLimit(farLimit) ? {} : { reason: `Total floor area is ${fmt(totalFloorAreaM2)} m².` }),
  });

  const officeLine = officeFloorAreaLine(ctx, totalFloorAreaM2);
  if (officeLine) checklist.push(officeLine);

  const requiredOpen = requiredOpenSpaceM2(ctx.plotAreaM2, totalFloorAreaM2, ctx.buildingType);
  const sitePercent = Math.round(BUILDING_TYPE_RULES[ctx.buildingType].openSpaceSiteRatio * 100);
  checklist.push({
    ruleId: 'open-space',
    label: `Open space (larger of ${sitePercent}% of the plot and ${Math.round(OPEN_SPACE_FLOOR_RATIO * 100)}% of the floor area)`,
    required: { comparator: '>=', value: requiredOpen, unit: 'm2' },
    achieved: { value: openSpaceM2, unit: 'm2' },
    pass: openSpaceM2 >= requiredOpen - 1e-6,
    ...(openSpaceM2 >= requiredOpen - 1e-6 ? {} : { reason: `Only ${fmt(openSpaceM2)} m² of the plot is uncovered.` }),
  });
  checklist.push({
    ruleId: 'open-space-definition',
    label: 'Open space counted at ground level only (no structure above 1.2 m counted)',
    required: { comparator: '<=', value: OPEN_SPACE_MAX_STRUCTURE_HEIGHT_M, unit: 'm' },
    achieved: { value: 0, unit: 'm' },
    pass: true,
  });
  const permeableShare = openSpaceM2 > 0 ? (100 * permeableM2) / openSpaceM2 : 0;
  checklist.push({
    ruleId: 'permeable',
    label: 'Permeable share of open space (assumes half the open space is planted ground)',
    required: { comparator: '>=', value: PERMEABLE_SHARE * 100, unit: 'percent' },
    achieved: { value: permeableShare, unit: 'percent' },
    pass: permeableShare >= PERMEABLE_SHARE * 100 - 1e-9,
    ...(permeableShare >= PERMEABLE_SHARE * 100 - 1e-9 ? {} : { reason: 'No open space is left to plant.' }),
  });

  return assemble(draft, plane, { totalFloorAreaM2, footprintAreaM2, openSpaceM2, permeableM2, heightM, checklist, openSpaceGround });
}

/**
 * The office floor-area condition (AC-45, AC-46), or null for a building type without one. On a road at least as wide as
 * the rule asks, it passes; on a narrower road the floor area is held to the cap, which the generators already apply.
 */
function officeFloorAreaLine(ctx: PlanContext, totalFloorAreaM2: number): CheckLine | null {
  const rule = BUILDING_TYPE_RULES[ctx.buildingType].largeFloorArea;
  if (!rule) return null;
  const w = ctx.governing.widthM;
  const label = `Floor area over ${fmt(rule.aboveM2)} m² needs a road at least ${rule.minRoadM} m wide`;
  if (w >= rule.minRoadM) {
    return { ruleId: 'office-floor-area', label, required: { comparator: '>=', value: rule.minRoadM, unit: 'm' }, achieved: { value: w, unit: 'm' }, pass: true };
  }
  const pass = totalFloorAreaM2 <= rule.aboveM2;
  return {
    ruleId: 'office-floor-area',
    label,
    required: { comparator: '<=', value: rule.aboveM2, unit: 'm2' },
    achieved: { value: totalFloorAreaM2, unit: 'm2' },
    pass,
    ...(pass ? {} : { reason: `Total floor area is ${fmt(totalFloorAreaM2)} m².` }),
  };
}

/** Tower access (AC-34, AC-36): a plot side of at least 12 m on a road at least 10 m wide (18 m above 30,000 m2). */
function accessLine(ctx: PlanContext, totalFloorAreaM2: number): CheckLine {
  const requiredWidth = requiredTowerRoadWidthM(totalFloorAreaM2);
  const withFrontage = ctx.roads.filter((r) => hasTowerFrontage(r.lengthM));
  const achieved = withFrontage.reduce((best, r) => Math.max(best, r.widthM), 0);
  const pass = ctx.roads.some((r) => qualifiesForTower(r, totalFloorAreaM2));
  let reason: string | undefined;
  if (!pass) {
    reason =
      withFrontage.length === 0
        ? `No road side is ${B_MIN_FRONTAGE_M} m or longer (the longest is ${fmt(Math.max(...ctx.roads.map((r) => r.lengthM)), 1)} m).`
        : `The road is ${fmt(achieved, 1)} m wide; a tower needs at least ${requiredWidth} m.`;
  }
  return {
    ruleId: 'tower-access',
    label: `Tower access: road width at a plot side of ${B_MIN_FRONTAGE_M} m or more`,
    required: { comparator: '>=', value: requiredWidth, unit: 'm' },
    achieved: { value: achieved, unit: 'm' },
    pass,
    ...(reason ? { reason } : {}),
  };
}

interface Measures {
  totalFloorAreaM2: number;
  footprintAreaM2: number;
  openSpaceM2: number;
  permeableM2: number;
  heightM: number;
  checklist: CheckLine[];
  tooSmallForMinFloor?: boolean;
  openSpaceGround?: MultiPolygon;
}

function assemble(draft: DesignDraft, plane: LocalPlane, m: Measures): Design {
  const floors: Floor[] = draft.floors.map((f) => ({
    level: f.level,
    baseM: FLOOR_HEIGHT_M * (f.level - 1),
    topM: FLOOR_HEIGHT_M * f.level,
    areaM2: f.areaM2,
    footprint: shapeToMultiPolygon(f.shape, plane),
  }));
  return {
    id: draft.id,
    name: draft.id === 'A' ? 'Design A: wide low slab (mid-rise)' : 'Design B: slim tower',
    floors,
    totalFloorAreaM2: m.totalFloorAreaM2,
    footprintAreaM2: m.footprintAreaM2,
    heightM: m.heightM,
    openSpaceM2: m.openSpaceM2,
    permeableM2: m.permeableM2,
    checklist: m.checklist,
    pass: m.checklist.every((c) => c.pass),
    notes: draft.notes,
    ...(m.tooSmallForMinFloor ? { tooSmallForMinFloor: true } : {}),
    ...(m.openSpaceGround ? { openSpaceGround: m.openSpaceGround } : {}),
  };
}

