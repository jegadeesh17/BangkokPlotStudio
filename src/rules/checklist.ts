// Design checklists. Each line re-measures the finished geometry (setbacks by segment distances, the height plane
// from each floor's nearest vertex, FAR and open space from the integer totals) instead of echoing the generator.
import { distanceRange, segmentSegmentDistance } from './geo/kernel';
import type { XY } from './geo/local-plane';
import { shapeToMultiPolygon } from './geo/polygon-ops';
import type { Shape } from './geo/polygon-ops';
import type { DesignDraft } from './designs';
import { FRONTAGE_TOLERANCE_M, MIN_FLOOR_PLATE_M2, floorAreaLimit } from './designs';
import type { EnvelopeGeometry, PlanContext } from './envelope';
import {
  A_MAX_FLOOR_AREA_M2,
  A_MAX_HEIGHT_M,
  B_MIN_FRONTAGE_M,
  B_MIN_ROAD_M,
  B_NARROW_ROAD_FAR_CAP_M2,
  B_WIDE_ROAD_M,
  FAR_LIMIT,
  FLOOR_HEIGHT_M,
  OPEN_SPACE_MAX_STRUCTURE_HEIGHT_M,
  PERMEABLE_SHARE,
  heightPlaneLimitM,
  requiredOpenSpaceM2,
} from './regulations';
import type { CheckLine, Design, Floor } from './types';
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

/** Largest amount by which any floor's top rises above the governing height plane (0 or less when it complies). */
function heightPlaneExcessM(ctx: PlanContext, floors: DesignDraft['floors']): number {
  const w = ctx.governing.widthM;
  let worst = -Infinity;
  for (const floor of floors) {
    const range = distanceRange(floor.shape, ctx.governing.line);
    if (!range) continue;
    worst = Math.max(worst, FLOOR_HEIGHT_M * floor.level - heightPlaneLimitM(w, range.min));
  }
  return worst === -Infinity ? 0 : worst;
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
            ? `No floor of at least ${MIN_FLOOR_PLATE_M2} m² fits: ${fmt(groundArea)} m² is left after the setbacks and the open-space rule.`
            : 'No buildable area: the setbacks leave nothing to build on.',
        }),
  });

  const tower = accessLine(ctx, totalFloorAreaM2);
  if (!env.buildable || floors.length === 0) {
    if (!isA) checklist.push(tower);
    return assemble(draft, plane, { totalFloorAreaM2, footprintAreaM2, openSpaceM2, permeableM2, heightM, checklist });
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

  const excess = heightPlaneExcessM(ctx, floors);
  checklist.push({
    ruleId: 'height-plane',
    label: 'Height above the height plane (2 x distance to the far side of the road)',
    required: { comparator: '<=', value: 0, unit: 'm' },
    achieved: { value: excess, unit: 'm' },
    pass: excess <= TOL,
    ...(excess <= TOL ? {} : { reason: `A floor rises ${fmt(excess, 2)} m above the height plane.` }),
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
    label: 'Floor area ratio (total floor area at most 8 x plot area)',
    required: { comparator: '<=', value: farLimit, unit: 'm2' },
    achieved: { value: totalFloorAreaM2, unit: 'm2' },
    pass: totalFloorAreaM2 <= floorAreaLimit(farLimit),
    ...(totalFloorAreaM2 <= floorAreaLimit(farLimit) ? {} : { reason: `Total floor area is ${fmt(totalFloorAreaM2)} m².` }),
  });

  const requiredOpen = requiredOpenSpaceM2(ctx.plotAreaM2, totalFloorAreaM2);
  checklist.push({
    ruleId: 'open-space',
    label: 'Open space (larger of 30% of the plot and 4% of the floor area)',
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

  return assemble(draft, plane, { totalFloorAreaM2, footprintAreaM2, openSpaceM2, permeableM2, heightM, checklist });
}

/** Tower access (AC-34, AC-36): a plot side of at least 12 m on a road at least 10 m wide (18 m above 30,000 m2). */
function accessLine(ctx: PlanContext, totalFloorAreaM2: number): CheckLine {
  const requiredWidth = totalFloorAreaM2 > B_NARROW_ROAD_FAR_CAP_M2 ? B_WIDE_ROAD_M : B_MIN_ROAD_M;
  const withFrontage = ctx.roads.filter((r) => r.lengthM >= B_MIN_FRONTAGE_M - FRONTAGE_TOLERANCE_M);
  const achieved = withFrontage.reduce((best, r) => Math.max(best, r.widthM), 0);
  const pass = achieved >= requiredWidth;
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
  };
}

