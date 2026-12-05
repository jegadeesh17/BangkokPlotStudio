// Plain-language wording for the rules list (AC-98, AC-99): a short title and one sentence per rule, written for a property
// developer rather than an architect. The engine's own limit text and source stay in the panel, behind a "Details" disclosure.
// Pure: no document access, so it is tested in Node.
import type { BuildingType, EvaluateResult, RuleId, RuleLine } from '../rules';
import { formatArea, formatMetres, formatValue, superscriptUnits } from './format';

export type OkResult = Extract<EvaluateResult, { status: 'ok' }>;

/** The building types' names as the panel shows them. */
export const TYPE_LABELS: Record<BuildingType, string> = { condominium: 'Condominium', office: 'Office' };

/** The building types' names inside a sentence, with their article. */
export const TYPE_WITH_ARTICLE: Record<BuildingType, string> = { condominium: 'a condominium', office: 'an office' };

/** The road a width cap applies below: "a narrow road" until the cap's road width is known. */
export function roadPhrase(minRoadM: number | null | undefined): string {
  return minRoadM == null ? 'a narrow road' : `a road under ${formatMetres(minRoadM)}`;
}

export interface RuleCopy {
  title: string;
  /** One sentence; it names the plot's value where the rule has one. */
  sentence: string;
}

/**
 * The open space each design must provide, in m², read from that design's own checklist (AC-99). A design with no floors has
 * no open-space line, so it needs none: null.
 */
export interface OpenSpaceNeeds {
  A: number | null;
  B: number | null;
}

/** Stands in for the distance in the building-line sentence until a road width has been entered. */
const NO_VALUE = 'a distance that depends on the road width';

/** The open-space rule in the engine's words, "max(30% of plot, 4% of floor area)": the two shares are read from it. */
const OPEN_SPACE_LIMIT = /max\((\d+(?:\.\d+)?)% of plot, (\d+(?:\.\d+)?)% of floor area\)/;

/** A number from the engine's own limit text: "10,000" and "12" read as 10000 and 12. */
function numberIn(text: string): number {
  return Number(text.replace(/,/g, ''));
}

/** Design A's floor-area ceiling in the mid-rise rule's text, "... floor area under 10,000 m2; ...". */
const MID_RISE_AREA_LIMIT = /floor area under ([\d,]+(?:\.\d+)?) m2/;
/** The road widths in the tower-access rule's text: "a road at least 10 m wide (18 m when floor area exceeds 30,000 m2)". */
const TOWER_ROAD_LIMIT = /road at least (\d+(?:\.\d+)?) m wide(?: \((\d+(?:\.\d+)?) m when floor area exceeds ([\d,]+(?:\.\d+)?) m2\))?/;
/** The road width in the office floor-area rule's text: "... only on a road at least 12 m wide ...". */
const OFFICE_ROAD_LIMIT = /road at least (\d+(?:\.\d+)?) m wide/;

/**
 * The floor-area limits the engine states for a plot, read from the rule lines (their values and limit text) so the UI holds
 * no legal numbers of its own. A figure the text does not yield is null, and the wording then avoids it.
 */
export interface FloorAreaLimits {
  /** The floor area ratio rule's value for the plot (8 x plot area); null without a value. */
  farM2: number | null;
  /** The floor area Design A must stay under, from the mid-rise rule's limit text. */
  midRiseM2: number | null;
  /** The office floor-area rule: its floor-area condition, and the road width below which the condition caps the floor area. */
  roadCap: { m2: number; minRoadM: number | null } | null;
}

export function floorAreaLimits(rules: readonly RuleLine[]): FloorAreaLimits {
  const find = (id: RuleId): RuleLine | undefined => rules.find((rule) => rule.id === id);
  const midRise = MID_RISE_AREA_LIMIT.exec(find('mid-rise')?.limit ?? '');
  const office = find('office-floor-area');
  const minRoad = OFFICE_ROAD_LIMIT.exec(office?.limit ?? '');
  return {
    farM2: find('far')?.valueForPlot ?? null,
    midRiseM2: midRise ? numberIn(midRise[1]) : null,
    roadCap: office && office.valueForPlot !== null ? { m2: office.valueForPlot, minRoadM: minRoad ? numberIn(minRoad[1]) : null } : null,
  };
}

/** Which stated limit a design's floor-area limit is. */
export type BindingLimit = 'far' | 'road-cap' | 'mid-rise';

/**
 * Which of the stated limits `limitM2` (a design's floor-area limit from the engine's "Floor-area cap" stage, which is the
 * smallest limit that applies) equals. The engine rounds a limit down to a whole m2, so a match is within 1 m2. The road
 * cap counts only when it is the strictest figure, so a plot whose floor area ratio is already below it reads as the ratio.
 * Null when no stated limit matches, which the callers treat as "do not say which".
 */
export function bindingLimit(limits: FloorAreaLimits, limitM2: number): BindingLimit | null {
  const near = (value: number | null): value is number => value !== null && Math.abs(limitM2 - value) < 1;
  const { farM2, midRiseM2, roadCap } = limits;
  if (roadCap && near(roadCap.m2) && roadCap.m2 < Math.min(farM2 ?? Infinity, midRiseM2 ?? Infinity)) return 'road-cap';
  if (near(farM2) && (midRiseM2 === null || farM2 < midRiseM2)) return 'far';
  if (near(midRiseM2)) return 'mid-rise';
  return null;
}

/** Each design's required open space from its 'open-space' checklist line; null for a design that has no such line because it has no floors. */
export function openSpaceNeeds(result: OkResult): OpenSpaceNeeds {
  const need = (regime: 'A' | 'B'): number | null => result.regimes[regime].design.checklist.find((line) => line.ruleId === 'open-space')?.required.value ?? null;
  return { A: need('A'), B: need('B') };
}

function openSpaceSentence(rule: RuleLine, needs: OpenSpaceNeeds | null): string {
  const shares = OPEN_SPACE_LIMIT.exec(rule.limit);
  // Without a result, or without shares to quote, the engine's own wording is the honest answer.
  if (!needs || !shares) return `${superscriptUnits(rule.limit)}.`;
  const share = `(the larger of ${shares[1]}% of the plot and ${shares[2]}% of the floor area)`;
  if (needs.A === null && needs.B === null) return `Neither design has floors, so neither needs open space ${share}.`;
  const design = (label: string, m2: number | null): string => (m2 === null ? `${label} has no floors and needs none` : `${label} needs ${formatArea(m2)}`);
  return `${design('Design A', needs.A)}, ${design('Design B', needs.B)} ${share}.`;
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
    case 'mid-rise': {
      const { midRiseM2 } = floorAreaLimits([rule]);
      const area = midRiseM2 === null ? '' : ` and under ${formatArea(midRiseM2)} of floor area,`;
      return { title: 'Design A: mid-rise building', sentence: `Design A stays under ${value()} tall${area} and keeps clear of every plot boundary.` };
    }
    case 'tower':
      return { title: 'Design B: tower', sentence: `Design B stands ${value()} in from every plot boundary and can rise as high as the floor area limit allows.` };
    case 'tower-access': {
      const roads = TOWER_ROAD_LIMIT.exec(rule.limit);
      let road = 'a road that is wide enough';
      if (roads) {
        const wider = roads[2] && roads[3] ? ` (${formatMetres(numberIn(roads[2]))} wide when its floor area is over ${formatArea(numberIn(roads[3]))})` : '';
        road = `a road at least ${formatMetres(numberIn(roads[1]))} wide${wider}`;
      }
      return { title: 'Design B: road access', sentence: `Design B needs at least ${value()} of plot side facing ${road}.` };
    }
    case 'office-floor-area': {
      const { roadCap } = floorAreaLimits([rule]);
      const road = roadCap?.minRoadM == null ? 'a wider road' : `a road at least ${formatMetres(roadCap.minRoadM)} wide`;
      return { title: 'Large offices and road width', sentence: `An office with more than ${value()} of floor area needs ${road}.` };
    }
    default:
      return { title: rule.label, sentence: `${superscriptUnits(rule.limit)}.` };
  }
}
