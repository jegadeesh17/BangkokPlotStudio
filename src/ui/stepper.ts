// The rule stepper's wording. Pure; the panel owns the control itself.
import type { Regime } from '../app/store';
import type { BuildingType, EnvelopeStage, EnvelopeStageId } from '../rules';
import { formatArea, formatMetres, formatVolume } from './format';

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

/** The caption for one step: the rule it applies and what it removed, for the shown design and the chosen building type. */
export function stageCaption(stage: EnvelopeStage, regime: Regime, type: BuildingType): string {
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
      // Design A is the mid-rise design, so its limit is stated as a building that must stay under it; Design B's reads as the most the type may have.
      const limit =
        stage.limitM2 === undefined
          ? ''
          : regime === 'A'
            ? ` (a mid-rise building must stay under ${formatArea(stage.limitM2)})`
            : ` (the most ${TYPE_NAMES[type]} may have here is ${formatArea(stage.limitM2)})`;
      return `Floor-area cap: removes ${formatArea(removed)} of floor area${limit}`;
    }
  }
}
