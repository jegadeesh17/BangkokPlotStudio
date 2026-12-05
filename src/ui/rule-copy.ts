// Plain-language wording for the rules list (AC-98, AC-99): a short title and one sentence per rule, written for a property
// developer rather than an architect. The engine's own limit text and source stay in the panel, behind a "Details" disclosure.
// Pure: no document access, so it is tested in Node.
import type { EvaluateResult, RuleId, RuleLine } from '../rules';
import { formatArea, formatValue, superscriptUnits } from './format';

type OkResult = Extract<EvaluateResult, { status: 'ok' }>;

export interface RuleCopy {
  title: string;
  /** One sentence; it names the plot's value where the rule has one. */
  sentence: string;
}

/** The open space each design must provide, in m², read from that design's own checklist (AC-99). */
export interface OpenSpaceNeeds {
  A: number;
  B: number;
}

/** Stands in for the distance in the building-line sentence until a road width has been entered. */
const NO_VALUE = 'a distance that depends on the road width';

/** The open-space rule in the engine's words, "max(30% of plot, 4% of floor area)": the two shares are read from it. */
const OPEN_SPACE_LIMIT = /max\((\d+(?:\.\d+)?)% of plot, (\d+(?:\.\d+)?)% of floor area\)/;

/** Each design's required open space from the 'open-space' checklist line; null when either design has no such line. */
export function openSpaceNeeds(result: OkResult): OpenSpaceNeeds | null {
  const need = (regime: 'A' | 'B'): number | null => result.regimes[regime].design.checklist.find((line) => line.ruleId === 'open-space')?.required.value ?? null;
  const a = need('A');
  const b = need('B');
  return a === null || b === null ? null : { A: a, B: b };
}

function openSpaceSentence(rule: RuleLine, needs: OpenSpaceNeeds | null): string {
  const shares = OPEN_SPACE_LIMIT.exec(rule.limit);
  // Without a design's figures, or without shares to quote, the engine's own wording is the honest answer.
  if (!needs || !shares) return `${superscriptUnits(rule.limit)}.`;
  return `Design A needs ${formatArea(needs.A)}, Design B needs ${formatArea(needs.B)} (the larger of ${shares[1]}% of the plot and ${shares[2]}% of the floor area).`;
}

/** "twice" for the slope the rule has today, otherwise "n times", so the sentence stays true if the slope changes. */
function times(ratio: number | null): string {
  if (ratio === 2) return 'twice';
  return ratio === null ? 'a set multiple' : `${ratio} times`;
}

/**
 * The title and sentence for one rule line. `needs` carries each design's open-space requirement when a result exists; the
 * open-space row falls back to the engine's limit text without it. A rule id this file does not know falls back to the
 * engine's own label and limit, so a new engine rule is shown rather than lost.
 */
export function ruleCopy(rule: RuleLine, needs: OpenSpaceNeeds | null = null): RuleCopy {
  const value = (): string => formatValue(rule.valueForPlot, rule.unit);
  const id: RuleId = rule.id;
  switch (id) {
    case 'far':
      return { title: 'Floor area limit', sentence: `All floors together can add up to at most ${value()} on this plot.` };
    case 'open-space':
      return { title: 'Open space (at full floor area)', sentence: openSpaceSentence(rule, needs) };
    case 'open-space-definition':
      return { title: 'What counts as open space', sentence: `Ground counts as open space if it is uncovered, or covered only by something no higher than ${value()}.` };
    case 'permeable':
      return { title: 'Ground that lets water through', sentence: `At least ${value()} of the open space must let rainwater soak into the ground.` };
    case 'building-line':
      return {
        title: 'Distance from the road',
        sentence: rule.valueForPlot === null ? `Keep the building back from the road boundary by ${NO_VALUE}.` : `Keep the building ${value()} back from the road boundary.`,
      };
    case 'height-plane':
      return { title: 'Height near the road', sentence: `Each point can be at most ${times(rule.valueForPlot)} as high as its distance to the far side of the road.` };
    case 'mid-rise':
      return { title: 'Design A: mid-rise building', sentence: `Design A stays under ${value()} tall and keeps clear of every plot boundary.` };
    case 'tower':
      return { title: 'Design B: tower', sentence: `Design B stands ${value()} in from every plot boundary and can rise as high as the floor area limit allows.` };
    case 'tower-access':
      return { title: 'Design B: road access', sentence: `Design B needs at least ${value()} of plot side facing a road that is wide enough.` };
    case 'office-floor-area':
      return { title: 'Large offices and road width', sentence: `An office with more than ${value()} of floor area needs a wider road.` };
    default:
      return { title: rule.label, sentence: `${superscriptUnits(rule.limit)}.` };
  }
}
