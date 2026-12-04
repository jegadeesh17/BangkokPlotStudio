// The five envelope stages the rule stepper steps through (ADR-0023): the plot, then the ground and volume left after
// the road building line, the setbacks, the height plane and the floor-area cap. Built from geometry `evaluate`
// already holds; nothing here reads the map or the page.
import { distanceRange } from './geo/kernel';
import type { EnvelopeGeometry, PlanContext } from './envelope';
import { floorAreaLimit, largeFloorAreaCapM2, towerTarget } from './designs';
import { A_MAX_FLOOR_AREA_M2, FAR_LIMIT, FLOOR_HEIGHT_M, heightPlaneLimitM } from './regulations';
import type { EnvelopeBlock, EnvelopeStage, EnvelopeStageId, MultiPolygon } from './types';

const STAGE_LABELS: Record<EnvelopeStageId, string> = {
  plot: 'Plot',
  'building-line': 'Road building line',
  setbacks: 'Setbacks',
  'height-plane': 'Height plane',
  'far-cap': 'Floor-area cap',
};

/** A display height for stages drawn before any height limit applies: the final envelope's top, at least one floor. */
const MIN_DISPLAY_HEIGHT_M = FLOOR_HEIGHT_M;

/** Ground the two regimes share: the plot less the road building-line bands, as an area and a longitude/latitude outline. */
export interface BuildingLineGround {
  areaM2: number;
  outline: MultiPolygon;
}

export interface StageInputs {
  ctx: PlanContext;
  env: EnvelopeGeometry;
  /** The plot as a longitude/latitude outline. */
  plotOutline: MultiPolygon;
  buildingLine: BuildingLineGround;
  /** The regime inset and the merged envelope blocks, in longitude/latitude (the envelope's own values). */
  setbackOutline: MultiPolygon;
  blocks: EnvelopeBlock[];
}

/** The most floor area the regime's design may have: FAR, the mid-rise limit or the tower target, and the office cap. */
export function floorAreaLimitM2(ctx: PlanContext, regime: 'A' | 'B'): number {
  const far = FAR_LIMIT * ctx.plotAreaM2;
  const base = regime === 'A' ? Math.min(far, A_MAX_FLOOR_AREA_M2) : towerTarget(ctx.plotAreaM2, ctx.roads).targetM2;
  const cap = largeFloorAreaCapM2(ctx);
  return floorAreaLimit(cap === null ? base : Math.min(base, cap));
}

/** Drops the millimetre-grid noise of the geometry kernel (36.00000000008 reads as 36). */
function toMillimetres(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function prism(outline: MultiPolygon, topM: number): EnvelopeBlock[] {
  return outline.length === 0 ? [] : [{ baseM: 0, topM, footprint: outline }];
}

function stage(id: EnvelopeStageId, rest: Omit<EnvelopeStage, 'id' | 'label'>): EnvelopeStage {
  return { id, label: STAGE_LABELS[id], ...rest };
}

/** The five stages of one regime, in order. The last stage's blocks are the envelope's own. */
export function buildStages(input: StageInputs): EnvelopeStage[] {
  const { ctx, env, plotOutline, buildingLine, blocks } = input;
  const buildable = env.buildable;
  const topM = Math.max(MIN_DISPLAY_HEIGHT_M, ...blocks.map((b) => b.topM));

  const insetOutline: MultiPolygon = buildable ? input.setbackOutline : [];
  const insetAreaM2 = buildable ? ctx.ops.area(env.inset) : 0;

  const volumeM3 = env.steps.reduce((sum, s) => sum + s.areaM2 * FLOOR_HEIGHT_M, 0);
  const capacityM2 = floorAreaLimit(env.steps.reduce((sum, s) => sum + s.areaM2, 0));
  const limitM2 = floorAreaLimitM2(ctx, env.spec.id);
  const capRemovedM2 = capacityM2 - limitM2;
  const nearestM = buildable ? distanceRange(env.inset, ctx.governing.line)?.min : undefined;

  return [
    stage('plot', { outline: plotOutline, groundAreaM2: ctx.plotAreaM2, blocks: [] }),
    stage('building-line', {
      outline: buildingLine.outline,
      groundAreaM2: buildingLine.areaM2,
      blocks: prism(buildingLine.outline, topM),
      removed: { value: Math.max(0, ctx.plotAreaM2 - buildingLine.areaM2), unit: 'm2' },
    }),
    stage('setbacks', {
      outline: insetOutline,
      groundAreaM2: insetAreaM2,
      blocks: prism(insetOutline, topM),
      removed: { value: Math.max(0, buildingLine.areaM2 - insetAreaM2), unit: 'm2' },
    }),
    stage('height-plane', {
      outline: insetOutline,
      groundAreaM2: insetAreaM2,
      blocks,
      volumeM3,
      ...(nearestM === undefined ? {} : { frontHeightM: toMillimetres(heightPlaneLimitM(ctx.governing.widthM, nearestM)) }),
    }),
    stage('far-cap', {
      outline: insetOutline,
      groundAreaM2: insetAreaM2,
      blocks,
      capacityM2,
      limitM2,
      ...(capRemovedM2 > 0 ? { removed: { value: capRemovedM2, unit: 'm2' as const } } : {}),
    }),
  ];
}
