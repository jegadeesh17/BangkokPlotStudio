// The "what if" lines under the summary: what a wider road or the other building type would allow. Pure. Every figure comes
// from a result the rules engine computed for that change (see `src/app/what-if.ts`), so a line states what the summary shows
// after the user makes the change; this file only chooses which lines are worth showing and words them.
import type { WhatIfSet } from '../app/what-if';
import type { BuildingType, EvaluateResult } from '../rules';
import { formatArea, formatMetres } from './format';
import { floorAreaLimits } from './rule-copy';
import { stageCaption } from './stepper';
import { plotFloorAreaLimit } from './summary';
import { designVerdict } from './verdict';

type OkResult = Extract<EvaluateResult, { status: 'ok' }>;
type Regime = 'A' | 'B';

const REGIMES: readonly Regime[] = ['A', 'B'];
const WITH_ARTICLE: Record<BuildingType, string> = { condominium: 'a condominium', office: 'an office' };
const OTHER_TYPE: Record<BuildingType, BuildingType> = { condominium: 'office', office: 'condominium' };
/** A difference under this share of the allowed floor area is reported as "nearly the same". */
const NOTICEABLE_SHARE = 0.01;
const MINUS = '−';

function isOk(result: EvaluateResult): result is OkResult {
  return result.status === 'ok';
}

function passes(result: OkResult, regime: Regime, type: BuildingType): boolean {
  const { design, envelope } = result.regimes[regime];
  return designVerdict(design, envelope.buildable, type).pass;
}

/** "+203 m²" or "−203 m²", from the whole-m² figures the lines show, so the sign and the figures agree. */
function signedArea(after: number, before: number): string {
  const difference = Math.round(after) - Math.round(before);
  return `${difference < 0 ? MINUS : '+'}${formatArea(Math.abs(difference))}`;
}

/** The title the panel shows for the road row on a plot edge, for example "Road 1"; undefined when it shows none. */
export type RoadTitle = (edgeIndex: number) => string | undefined;

/** The lines about a wider road, the 10 m line before the 12 m line, at most one per width. With more than one road, each line starts with the widest road's title. */
function roadLines(current: OkResult, set: WhatIfSet, type: BuildingType, roadTitle: RoadTitle): string[] {
  const now = plotFloorAreaLimit(current, type).m2;
  const lines: string[] = [];
  // Each width is compared with the next narrower one considered, so a 12 m line appears only when 12 m allows more than 10 m did.
  let narrower = now;
  for (const widthM of [10, 12] as const) {
    const found = set.results.find((entry) => entry.variant.kind === 'road' && entry.variant.widthM === widthM);
    const wider = found?.result;
    if (!found || found.variant.kind !== 'road' || !wider || !isOk(wider)) continue;
    const allowed = plotFloorAreaLimit(wider, type).m2;
    const { edgeIndex, roadCount } = found.variant;
    const road = formatMetres(widthM);
    const where = roadCount > 1 ? `${roadTitle(edgeIndex) ?? `Plot edge ${edgeIndex + 1}`} at ${road}` : `On a ${road} road`;
    if (allowed !== null && now !== null && narrower !== null && Math.round(allowed) > Math.round(narrower)) {
      lines.push(`${where}: up to ${formatArea(allowed)} (now ${formatArea(now)}).`);
    } else if (widthM === 10) {
      // No floor-area gain at 10 m: say so when the road is what stops a design from being built.
      const design = REGIMES.find((regime) => !passes(current, regime, type) && passes(wider, regime, type));
      if (design) lines.push(`${where}: Design ${design} would pass, with ${formatArea(totalFloorArea(wider, design))}.`);
    }
    if (allowed !== null) narrower = allowed;
  }
  return lines;
}

/** The open-space share of the plot the result's rule states, "30" for "max(30% of plot, 4% of floor area)"; null when the text has none. */
function openSpaceShare(result: OkResult): string | null {
  const limit = result.rules.find((rule) => rule.id === 'open-space')?.limit ?? '';
  return /max\((\d+(?:\.\d+)?)% of plot/.exec(limit)?.[1] ?? null;
}

/** Why the allowed floor areas differ, in the words of the rule that causes it. */
function differenceReason(current: OkResult, other: OkResult, otherType: BuildingType): string {
  const officeLimits = floorAreaLimits((otherType === 'office' ? other : current).rules);
  const cap = officeLimits.roadCap;
  const capText = cap === null ? null : formatArea(cap.m2);
  const road = cap?.minRoadM == null ? 'a narrow road' : `a road under ${formatMetres(cap.minRoadM)}`;
  if (capText === null) return 'the two types have different floor-area limits here';
  return otherType === 'office' ? `an office on ${road} is capped at ${capText}` : `a condominium has no ${capText} cap on ${road}`;
}

function totalFloorArea(result: OkResult, regime: Regime): number {
  return result.regimes[regime].design.totalFloorAreaM2;
}

/** The limit that holds design `regime` down in the other type's "Floor-area cap" step, worded as the step's caption words it; null when the step is not binding. */
function capPhrase(other: OkResult, regime: Regime, otherType: BuildingType): string | null {
  const stage = other.regimes[regime].envelope.stages?.find((s) => s.id === 'far-cap');
  if (!stage || (stage.removed?.value ?? 0) <= 0) return null;
  return /\((.+)\)$/.exec(stageCaption(stage, regime, otherType, floorAreaLimits(other.rules)))?.[1] ?? null;
}

/** Why a design gets about the same floor area under both types (AC-121): the cap, else the setbacks, else the open ground left; null when none of them can be worked out. */
function samenessReason(current: OkResult, other: OkResult, regime: Regime, otherType: BuildingType, type: BuildingType): string | null {
  const phrase = capPhrase(other, regime, otherType);
  if (phrase !== null) return phrase;
  const office = type === 'office' ? current : other;
  const { design, envelope } = office.regimes[regime];
  const plotAreaM2 = envelope.stages?.find((s) => s.id === 'plot')?.groundAreaM2;
  const ground = design.floors[0]?.areaM2;
  if (plotAreaM2 === undefined || plotAreaM2 <= 0 || ground === undefined) return null;
  const open = Math.round((1 - ground / plotAreaM2) * 100);
  const inset = envelope.stages?.find((s) => s.id === 'setbacks')?.groundAreaM2;
  const setbackM = design.checklist.find((line) => line.ruleId === 'setbacks')?.required.value;
  if (inset !== undefined && setbackM !== undefined && Math.abs(ground - inset) <= 1) {
    return `the ${formatMetres(setbackM)} setbacks already leave about ${open}% of the plot open`;
  }
  return `Design ${regime} already leaves about ${open}% of the plot open`;
}

/** The one line about the other building type (AC-119 to AC-121). */
function typeLine(current: OkResult, set: WhatIfSet, type: BuildingType): string | null {
  const otherType = OTHER_TYPE[type];
  const found = set.results.find((entry) => entry.variant.kind === 'type');
  if (!found || !isOk(found.result)) return null;
  const other = found.result;
  const as = `As ${WITH_ARTICLE[otherType]}`;
  const nowAllowed = plotFloorAreaLimit(current, type).m2;
  const otherAllowed = plotFloorAreaLimit(other, otherType).m2;
  if (nowAllowed === null || otherAllowed === null) return null;

  if (Math.round(otherAllowed) !== Math.round(nowAllowed)) {
    return `${as}: up to ${formatArea(otherAllowed)} (${signedArea(otherAllowed, nowAllowed)}): ${differenceReason(current, other, otherType)}.`;
  }

  // Equal allowed floor areas: compare each design's own floor area. A design with no floors under either type has nothing to compare.
  const built = REGIMES.filter((regime) => totalFloorArea(current, regime) > 0 || totalFloorArea(other, regime) > 0);
  if (built.length === 0) return `${as}: the same here, because no design can be built on this plot.`;
  // The design that differs most; the first one on a tie.
  const gap = (regime: Regime): number => Math.abs(totalFloorArea(other, regime) - totalFloorArea(current, regime));
  const regime = built.reduce((best, next) => (gap(next) > gap(best) ? next : best));
  const difference = gap(regime);
  if (difference >= NOTICEABLE_SHARE * nowAllowed && difference > 0) {
    const otherShare = openSpaceShare(other);
    const nowShare = openSpaceShare(current);
    const share = otherShare !== null && nowShare !== null ? `the open-space minimum is ${otherShare}% of the plot instead of ${nowShare}%` : 'the open-space minimum differs between the two types';
    const design = other.regimes[regime].design.floors.length === 0 ? `Design ${regime}: no floors` : `Design ${regime} up to ${formatArea(totalFloorArea(other, regime))}`;
    return `${as}: ${design} (${signedArea(totalFloorArea(other, regime), totalFloorArea(current, regime))}): ${share}.`;
  }
  const why = samenessReason(current, other, regime, otherType, type);
  return `${as}: ${difference > 0 ? 'nearly the same' : 'the same'} here${why === null ? '' : `, because ${why}`}.`;
}

/**
 * The lines to show under the headline, in order: the wider-road lines (10 m first), then the other building type.
 * `current` is the result for the input the set was made from; a set for another input must not be passed.
 */
export function whatIfLines(current: OkResult, set: WhatIfSet, type: BuildingType, roadTitle: RoadTitle = () => undefined): string[] {
  const other = typeLine(current, set, type);
  return [...roadLines(current, set, type, roadTitle), ...(other === null ? [] : [other])];
}

/**
 * What the what-if list shows right after the result changes, until lines for the new input arrive (AC-123). After a change to
 * the plot or a road width the earlier lines stay, marked as pending so they can be dimmed; after a change of building type they
 * are cleared at once, because the type line would describe the type the user has just left.
 */
export function linesAfterResultChange(
  earlierLines: readonly string[],
  earlierType: BuildingType | null,
  type: BuildingType,
): { lines: string[]; pending: boolean } {
  if (earlierType !== type || earlierLines.length === 0) return { lines: [], pending: false };
  return { lines: [...earlierLines], pending: true };
}
