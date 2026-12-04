// One plain sentence per design: does it pass, and if not, the first reason why. Built from the design's own checklist.
import type { BuildingType, Design } from '../rules';
import { formatRequirement, formatValue, superscriptUnits } from './format';

export interface Verdict {
  pass: boolean;
  /** Starts with the design's short label, for example "Design B fails: the road is under 10 m wide". */
  text: string;
}

/** The smallest floor plate the engine accepts, read from the design's own buildable-area line. */
export function minFloorPlateM2(design: Design): number {
  return design.checklist.find((line) => line.ruleId === 'buildable-area')?.required.value ?? 400;
}

/** The panel names the building type from app state; the engine's own texts do not (AC-48). */
const FLOOR_NAME: Record<BuildingType, string> = { condominium: 'a condo floor', office: 'an office floor' };

export const tooSmallMessage = (design: Design, buildingType: BuildingType): string =>
  `Too small for ${FLOOR_NAME[buildingType]} (${minFloorPlateM2(design).toLocaleString('en-US')} m² minimum)`;

/** The engine's reasons start with a capital because they stand alone; after "fails:" they read better in lower case. */
function lowerFirst(text: string): string {
  return /^[A-Z](?![A-Z])/.test(text) ? text[0].toLowerCase() + text.slice(1) : text;
}

/** The short name used in the verdict: the full design name adds a description that makes the sentence clumsy. */
export const designLabel = (design: Design): string => `Design ${design.id}`;

export function designVerdict(design: Design, buildable: boolean, buildingType: BuildingType): Verdict {
  const name = designLabel(design);
  if (design.tooSmallForMinFloor) return { pass: false, text: `${name}: ${tooSmallMessage(design, buildingType)}` };
  if (!buildable) return { pass: false, text: `${name}: No buildable area after the setbacks` };
  const failing = design.checklist.filter((line) => !line.pass);
  if (design.pass && failing.length === 0) return { pass: true, text: `${name} passes every check` };
  const first = failing[0];
  const detail = first
    ? first.reason
      ? lowerFirst(superscriptUnits(first.reason).replace(/\.$/, '').replace(/(\d)\.0(?!\d)/g, '$1'))
      : `${first.label}: needs ${formatRequirement(first.required.comparator, first.required.value, first.required.unit)}, has ${formatValue(first.achieved.value, first.achieved.unit)}`
    : 'it does not meet every rule';
  const more = failing.length - 1;
  const rest = more > 0 ? ` (and ${more} more ${more === 1 ? 'check fails' : 'checks fail'})` : '';
  return { pass: false, text: `${name} fails: ${detail}${rest}` };
}
