// The rule stepper's wording. Pure; the panel owns the control itself.
import type { Regime } from '../app/store';
import type { BuildingType, EnvelopeStage, EnvelopeStageId } from '../rules';
import { formatArea, formatMetres, formatVolume } from './format';
import { bindingLimit } from './rule-copy';
import type { FloorAreaLimits } from './rule-copy';

export const STAGE_IDS: readonly EnvelopeStageId[] = ['plot', 'building-line', 'setbacks', 'height-plane', 'far-cap'];

export const STAGE_LABELS: Record<EnvelopeStageId, string> = {
  plot: 'Plot',
  'building-line': 'Road building line',
  setbacks: 'Setbacks',
  'height-plane': 'Height plane',
  'far-cap': 'Floor-area cap',
};

/** What the height plane is, in one plain line; the "Height plane" caption starts with it. */
export const HEIGHT_PLANE_EXPLANATION = 'Each point of the building can be at most twice as high as its distance to the far side of the road.';

/** The mid-rise height limit of Design A, as the rules list states it. The caption names it when the plane would allow more. */
const MID_RISE_CAP_M = 23;

const TYPE_NAMES: Record<BuildingType, string> = { condominium: 'a condominium', office: 'an office' };

/**
 * The caption for one step: the rule it applies and what it removed, for the shown design and the chosen building type.
 * `limits` are the floor-area limits the engine states (see `floorAreaLimits`); with them the "Floor-area cap" caption of
 * Design A names the limit that actually binds, and without them it says only how much the type may have.
 */
export function stageCaption(stage: EnvelopeStage, regime: Regime, type: BuildingType, limits: FloorAreaLimits | null = null): string {
  const design = `Design ${regime}`;
  const noGround = stage.outline.length === 0 || stage.groundAreaM2 <= 0;
  switch (stage.id) {
    case 'plot':
      return `Plot: ${formatArea(stage.groundAreaM2)}`;
    case 'building-line': {
      const removed = stage.removed?.value ?? 0;
      return removed > 0 ? `Road building line: removes ${formatArea(removed)} of buildable ground` : 'Road building line: removes no buildable ground';
    }
    case 'setbacks': {
      if (noGround) return `Setbacks (${design}): leave no buildable ground`;
      const removed = stage.removed?.value ?? 0;
      return `Setbacks (${design}): removes ${formatArea(removed)} of buildable ground, from ${formatArea(stage.groundAreaM2 + removed)} to ${formatArea(stage.groundAreaM2)}`;
    }
    case 'height-plane': {
      if (noGround) return `${HEIGHT_PLANE_EXPLANATION} No buildable area`;
      const front = stage.frontHeightM;
      const capped = regime === 'A' && front !== undefined && front > MID_RISE_CAP_M;
      const face = front === undefined ? '' : `${formatMetres(front)} at the front face, ${capped ? `capped at ${formatMetres(MID_RISE_CAP_M)} (mid-rise), ` : ''}`;
      return `${HEIGHT_PLANE_EXPLANATION} Height plane: ${face}${formatVolume(stage.volumeM3 ?? 0)} envelope`;
    }
    case 'far-cap': {
      if (noGround) return 'No buildable area';
      const removed = stage.removed?.value ?? 0;
      if (removed <= 0) return 'Floor-area cap: not binding';
      const limit = stage.limitM2 === undefined ? '' : ` (${limitReason(stage.limitM2, regime, type, limits)})`;
      return `Floor-area cap: removes ${formatArea(removed)} of floor area${limit}`;
    }
  }
}

/**
 * Why the design may not have more than `limitM2`. Design A has three possible limits (the floor area ratio, the mid-rise
 * ceiling and an office's road cap), so it names the one that binds; claiming the mid-rise ceiling for the others would be
 * false. Design B's limit reads as the most the type may have.
 */
function limitReason(limitM2: number, regime: Regime, type: BuildingType, limits: FloorAreaLimits | null): string {
  const most = formatArea(limitM2);
  if (regime === 'B' || limits === null) return `the most ${TYPE_NAMES[type]} may have here is ${most}`;
  switch (bindingLimit(limits, limitM2)) {
    case 'mid-rise':
      return `a mid-rise building must stay under ${most}`;
    case 'road-cap': {
      const road = limits.roadCap?.minRoadM == null ? 'a narrow road' : `a road under ${formatMetres(limits.roadCap.minRoadM)}`;
      return `${TYPE_NAMES[type]} on ${road} may have at most ${most}`;
    }
    case 'far':
      return `the floor area ratio allows at most ${most} on this plot`;
    case null:
      return `the most ${TYPE_NAMES[type]} may have here is ${most}`;
  }
}
