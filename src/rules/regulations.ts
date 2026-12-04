// Every number from the specification's rules table lives here, with its source. Nothing else in the engine
// writes these numbers as literals.
import type { RuleLine, SourceRef } from './types';

export const SRC_PLAN: SourceRef = { document: 'Bangkok Comprehensive Plan B.E. 2556 (2013)', clause: 'Clause 17 (ย.10)' };
export const SRC_PLAN_ORDINANCE: SourceRef = {
  document: 'Bangkok Comprehensive Plan B.E. 2556 (2013); Building Control Ordinance',
  clause: 'Clause 17',
};
export const SRC_OPEN_SPACE_DEFINITION: SourceRef = { document: 'Open-space definition', clause: 'Open space' };
export const SRC_MR55: SourceRef = { document: 'Ministerial Regulation 55', clause: 'Road building line and height plane' };
export const SRC_BMA_2001: SourceRef = { document: 'Building Control Ordinance (BMA, 2001)', clause: 'Mid-rise buildings' };
export const SRC_MR33: SourceRef = { document: 'Ministerial Regulation 33', clause: 'High-rise and extra-large buildings' };

// Plot validation
export const MIN_PLOT_AREA_M2 = 100;
export const MAX_PLOT_AREA_M2 = 1_000_000;
export const MAX_PLOT_VERTICES = 50;
export const MAX_ROAD_WIDTH_M = 100;

// Floor area and open space
export const FAR_LIMIT = 8;
export const OPEN_SPACE_SITE_RATIO = 0.3;
export const OPEN_SPACE_FLOOR_RATIO = 0.04;
export const OPEN_SPACE_MAX_STRUCTURE_HEIGHT_M = 1.2;
export const PERMEABLE_SHARE = 0.5;

// Heights
export const FLOOR_HEIGHT_M = 3;
export const HEIGHT_PLANE_SLOPE = 2;

// Regime A: mid-rise
export const A_SETBACK_M = 3;
export const A_MAX_HEIGHT_M = 23; // height must be below this
export const A_MAX_FLOOR_AREA_M2 = 10_000; // total floor area must be below this
export const A_MAX_FLOORS = 7; // 7 x 3 m = 21 m, under 23 m

// Regime B: tower
export const B_SETBACK_M = 6;
export const B_MIN_FRONTAGE_M = 12;
export const B_MIN_ROAD_M = 10;
export const B_WIDE_ROAD_M = 18;
export const B_NARROW_ROAD_FAR_CAP_M2 = 30_000;

// Building-line bands (Ministerial Regulation 55)
export const BUILDING_LINE_CENTRELINE_M = 6;
export const BUILDING_LINE_NARROW_ROAD_M = 10;
export const BUILDING_LINE_WIDE_ROAD_M = 20;
export const BUILDING_LINE_WIDE_ROAD_SETBACK_M = 2;

/** Distance the building must stand back from the road boundary, in metres. */
export function buildingLineM(roadWidthM: number): number {
  if (roadWidthM < BUILDING_LINE_NARROW_ROAD_M) return BUILDING_LINE_CENTRELINE_M - roadWidthM / 2;
  if (roadWidthM <= BUILDING_LINE_WIDE_ROAD_M) return roadWidthM / 10;
  return BUILDING_LINE_WIDE_ROAD_SETBACK_M;
}

/** Highest point allowed at perpendicular distance d inside the plot from the road edge, for a road of width w. */
export function heightPlaneLimitM(roadWidthM: number, distanceFromRoadEdgeM: number): number {
  return HEIGHT_PLANE_SLOPE * (roadWidthM + distanceFromRoadEdgeM);
}

/** Open space a design must provide: max(30% of the plot, 4% of its floor area). */
export function requiredOpenSpaceM2(plotAreaM2: number, floorAreaM2: number): number {
  return Math.max(OPEN_SPACE_SITE_RATIO * plotAreaM2, OPEN_SPACE_FLOOR_RATIO * floorAreaM2);
}

/** The rules panel lines. `roads` holds only valid roads; with none, the road-dependent value is null. */
export function buildRuleLines(plotAreaM2: number, roadWidthsM: readonly number[]): RuleLine[] {
  const maxFloorArea = FAR_LIMIT * plotAreaM2;
  const largestLine = roadWidthsM.length > 0 ? Math.max(...roadWidthsM.map(buildingLineM)) : null;
  return [
    {
      id: 'far',
      label: 'Floor area ratio',
      limit: `Total floor area at most ${FAR_LIMIT} x plot area`,
      valueForPlot: maxFloorArea,
      unit: 'm2',
      source: SRC_PLAN,
    },
    {
      id: 'open-space',
      label: 'Open space',
      limit: `At least the larger of ${OPEN_SPACE_SITE_RATIO * 100}% of the plot and ${OPEN_SPACE_FLOOR_RATIO * 100}% of the floor area (value shown at full floor area)`,
      valueForPlot: requiredOpenSpaceM2(plotAreaM2, maxFloorArea),
      unit: 'm2',
      source: SRC_PLAN_ORDINANCE,
    },
    {
      id: 'open-space-definition',
      label: 'What counts as open space',
      limit: `Uncovered ground, or structures up to ${OPEN_SPACE_MAX_STRUCTURE_HEIGHT_M} m high`,
      valueForPlot: OPEN_SPACE_MAX_STRUCTURE_HEIGHT_M,
      unit: 'm',
      source: SRC_OPEN_SPACE_DEFINITION,
    },
    {
      id: 'permeable',
      label: 'Permeable share of open space',
      limit: `At least ${PERMEABLE_SHARE * 100}% of the open space provided`,
      valueForPlot: PERMEABLE_SHARE * 100,
      unit: 'percent',
      source: SRC_PLAN,
    },
    {
      id: 'building-line',
      label: 'Road building line',
      limit:
        'Road under 10 m: 6 m from the road centreline; 10 to 20 m: width / 10 from the road boundary; over 20 m: 2 m from the road boundary (value shown is the largest for the chosen roads, from the road boundary)',
      valueForPlot: largestLine,
      unit: 'm',
      source: SRC_MR55,
    },
    {
      id: 'height-plane',
      label: 'Height plane',
      limit: 'Height at most 2 x the horizontal distance to the far side of the road',
      valueForPlot: HEIGHT_PLANE_SLOPE,
      unit: 'ratio',
      source: SRC_MR55,
    },
    {
      id: 'mid-rise',
      label: 'Mid-rise building (Design A)',
      limit: `Height under ${A_MAX_HEIGHT_M} m and floor area under ${A_MAX_FLOOR_AREA_M2.toLocaleString('en-US')} m2; ${A_SETBACK_M} m from every plot boundary`,
      valueForPlot: A_MAX_HEIGHT_M,
      unit: 'm',
      source: SRC_BMA_2001,
    },
    {
      id: 'tower',
      label: 'Tower (Design B)',
      limit: `Up to the floor-area limit; ${B_SETBACK_M} m from every plot boundary`,
      valueForPlot: B_SETBACK_M,
      unit: 'm',
      source: SRC_MR33,
    },
    {
      id: 'tower-access',
      label: 'Tower road access (Design B)',
      limit: `A plot side of at least ${B_MIN_FRONTAGE_M} m on a road at least ${B_MIN_ROAD_M} m wide (${B_WIDE_ROAD_M} m when floor area exceeds ${B_NARROW_ROAD_FAR_CAP_M2.toLocaleString('en-US')} m2)`,
      valueForPlot: B_MIN_FRONTAGE_M,
      unit: 'm',
      source: SRC_MR33,
    },
  ];
}
