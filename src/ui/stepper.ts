// The rule stepper's wording. Pure; the panel owns the control itself.
import type { Regime } from '../app/store';
// prototype: the stage type and its labels come from the stand-in adapter until the engine supplies stages.
import type { EnvelopeStage } from '../app/prototype-stages';
import { formatArea, formatMetres, formatVolume } from './format';

/** One line naming the rule a step applies and how much it removed. */
export function stageCaption(stage: EnvelopeStage, regime: Regime): string {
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
      if (noGround) return 'No buildable area';
      const front = stage.frontHeightM === undefined ? '' : `${formatMetres(stage.frontHeightM)} at the front face, `;
      return `Height plane: ${front}${formatVolume(stage.volumeM3 ?? 0)} envelope`;
    }
    case 'far-cap': {
      if (noGround) return 'No buildable area';
      const removed = stage.removed?.value ?? 0;
      return removed > 0 ? `Floor-area cap: removes ${formatArea(removed)} of floor area` : 'Floor-area cap: not binding';
    }
  }
}
