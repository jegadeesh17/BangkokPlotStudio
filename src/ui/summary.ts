// "What you can build": the floor area the plot allows (its binding limit), and the two designs side by side in one table (AC-94, AC-95).
// The numbers and sentences come from `summaryModel`, which is plain data; `buildSummary` only turns that into elements.
import type { BuildingType, Design, EvaluateResult } from '../rules';
import { h } from './dom';
import { formatArea, formatMetres, superscriptUnits } from './format';
import { bindingLimit, floorAreaLimits } from './rule-copy';
import type { FloorAreaLimits } from './rule-copy';
import { designVerdict } from './verdict';

type OkResult = Extract<EvaluateResult, { status: 'ok' }>;

export interface SummaryColumn {
  id: Design['id'];
  /** False when the design has no floors (AC-25, AC-84): the table then shows a dash instead of its figures. */
  hasFloors: boolean;
  /** "Design A" or "Design B": the short label used in the table header. */
  label: string;
  floorAreaM2: number;
  /** The design's share of the allowed floor area as a whole percent, or null when there is no allowed floor area to compare with. */
  percentOfLimit: number | null;
  floors: number;
  heightM: number;
  footprintM2: number;
  pass: boolean;
  /** Why the design fails, as a sentence that starts with a capital letter and has no label; empty when it passes. */
  reason: string;
}

export interface SummaryModel {
  /** The binding floor-area limit for the building type (see `plotFloorAreaLimit`); null when the engine gives no floor area ratio value for this plot. */
  allowedFloorAreaM2: number | null;
  /** Why a cap rather than the floor area ratio sets the limit, for example "Office on a road under 12 m: capped at 5,000 m²"; null when the ratio binds. */
  limitReason: string | null;
  columns: [SummaryColumn, SummaryColumn];
}

/** The verdict sentence starts with the design label ("Design B fails: ..." or "Design B: ..."); the table already names the column. */
const VERDICT_PREFIX = /^Design [AB](?: fails)?: /;

function capitalise(text: string): string {
  return text.length > 0 ? text[0].toUpperCase() + text.slice(1) : text;
}

function column(design: Design, buildable: boolean, buildingType: BuildingType, allowedM2: number | null): SummaryColumn {
  const verdict = designVerdict(design, buildable, buildingType);
  const reason = verdict.pass ? '' : capitalise(superscriptUnits(verdict.text.replace(VERDICT_PREFIX, '')));
  return {
    id: design.id,
    hasFloors: design.floors.length > 0,
    label: `Design ${design.id}`,
    floorAreaM2: design.totalFloorAreaM2,
    percentOfLimit: allowedM2 !== null && allowedM2 > 0 ? Math.round((design.totalFloorAreaM2 / allowedM2) * 100) : null,
    floors: design.floors.length,
    heightM: design.heightM,
    footprintM2: design.footprintAreaM2,
    pass: verdict.pass,
    reason,
  };
}

/** What the table shows in place of a figure that a design with no floors does not have (an en dash). */
const NO_FIGURE = '–';

/**
 * The figures on a design card, in order. A design with no floors has no floor area, height or footprint to report, so those
 * read as an en dash, as in the summary table (AC-107). Its open space is real ground, so it stays a figure.
 */
export function designFacts(design: Design): [string, string][] {
  const has = design.floors.length > 0;
  return [
    ['Floor area', has ? formatArea(design.totalFloorAreaM2) : NO_FIGURE],
    ['Height', has ? formatMetres(design.heightM) : NO_FIGURE],
    ['Footprint', has ? formatArea(design.footprintAreaM2) : NO_FIGURE],
    ['Open space', formatArea(design.openSpaceM2)],
  ];
}

const TYPE_LABELS: Record<BuildingType, string> = { condominium: 'Condominium', office: 'Office' };

/** Whether the building type's road cap is what limits the floor area, read from the engine's own result. */
function roadCapBinds(result: OkResult, limits: FloorAreaLimits): boolean {
  if (!limits.roadCap) return false;
  // Design A's "Floor-area cap" stage carries the smallest limit that applies to it, the road cap included when the road is too narrow.
  const limitM2 = result.regimes.A.envelope.stages?.find((stage) => stage.id === 'far-cap')?.limitM2;
  if (limitM2 !== undefined) return bindingLimit(limits, limitM2) === 'road-cap';
  // Without stages, the designs' notes say when the road lowered their floor area to the cap ("Road width capped floor area at 5,000 m².").
  const capped = `capped floor area at ${limits.roadCap.m2.toLocaleString('en-US')}`;
  return [result.regimes.A.design, result.regimes.B.design].some((design) => design.notes.some((note) => note.includes(capped)));
}

/**
 * The floor area the plot allows for the chosen building type (AC-94): the floor area ratio's 8 x plot area or, when
 * stricter, the building type's cap (an office on a road under 12 m is capped at 5,000 m2). Both figures come from the
 * engine's rule lines; whether the cap applies to this plot's roads comes from Design A's floor-area cap stage, since the
 * result does not carry road widths. Design A's mid-rise ceiling is not part of it: it limits one design, not the plot.
 */
export function plotFloorAreaLimit(result: OkResult, buildingType: BuildingType): { m2: number | null; reason: string | null } {
  const limits = floorAreaLimits(result.rules);
  if (limits.roadCap && roadCapBinds(result, limits)) {
    const road = limits.roadCap.minRoadM === null ? 'a narrow road' : `a road under ${formatMetres(limits.roadCap.minRoadM)}`;
    return { m2: limits.roadCap.m2, reason: `${TYPE_LABELS[buildingType]} on ${road}: capped at ${formatArea(limits.roadCap.m2)}` };
  }
  return { m2: limits.farM2, reason: null };
}

export function summaryModel(result: OkResult, buildingType: BuildingType): SummaryModel {
  const { m2: allowed, reason } = plotFloorAreaLimit(result, buildingType);
  const { A, B } = result.regimes;
  return {
    allowedFloorAreaM2: allowed,
    limitReason: reason,
    columns: [column(A.design, A.envelope.buildable, buildingType, allowed), column(B.design, B.envelope.buildable, buildingType, allowed)],
  };
}

function badge(pass: boolean): HTMLElement {
  return h('span', { class: `badge ${pass ? 'pass' : 'fail'}` }, pass ? 'Pass' : 'Fail');
}

/** The what-if list. `pending` marks lines that belong to an earlier input while new ones are worked out. */
function whatIfList(lines: readonly string[], pending: boolean): HTMLElement {
  return h(
    'ul',
    {
      class: 'what-if',
      'aria-label': 'What a wider road or the other building type would change',
      hidden: lines.length === 0,
      'aria-busy': pending && lines.length > 0 ? 'true' : undefined,
      'data-lines': lines.join('\n'),
    },
    ...lines.map((line) => h('li', {}, line)),
  );
}

/**
 * Puts the what-if lines into the list `buildSummary` made, and nothing else, so the rest of the panel (the road-width boxes
 * above all) is left alone. The same lines again leave the elements as they are, so a screen reader is not read them twice.
 */
export function fillWhatIf(list: HTMLElement, lines: readonly string[], pending: boolean): void {
  const fresh = whatIfList(lines, pending);
  list.hidden = fresh.hidden;
  if (fresh.hasAttribute('aria-busy')) list.setAttribute('aria-busy', 'true');
  else list.removeAttribute('aria-busy');
  if (list.getAttribute('data-lines') === fresh.getAttribute('data-lines')) return;
  list.setAttribute('data-lines', fresh.getAttribute('data-lines') ?? '');
  list.replaceChildren(...fresh.children);
}

export function buildSummary(result: OkResult, buildingType: BuildingType, whatIf: { lines: readonly string[]; pending: boolean } = { lines: [], pending: false }): HTMLElement {
  const model = summaryModel(result, buildingType);
  const [a, b] = model.columns;
  const cells = (render: (c: SummaryColumn) => HTMLElement): HTMLElement[] => model.columns.map(render);
  const row = (name: string, render: (c: SummaryColumn) => HTMLElement): HTMLElement => h('tr', {}, h('th', { scope: 'row' }, name), ...cells(render));
  const plain = (text: (c: SummaryColumn) => string) => (c: SummaryColumn) => h('td', { class: 'num' }, c.hasFloors ? text(c) : NO_FIGURE);

  return h(
    'section',
    { class: 'block summary', 'aria-labelledby': 'summary-heading' },
    h('h2', { id: 'summary-heading' }, 'What you can build'),
    model.allowedFloorAreaM2 !== null && h('p', { class: 'summary-headline' }, 'Up to ', h('strong', { class: 'num' }, formatArea(model.allowedFloorAreaM2)), ' of floor area on this plot'),
    model.limitReason !== null && h('p', { class: 'summary-limit-reason' }, model.limitReason),
    h(
      'table',
      { class: 'summary-table' },
      h('caption', { class: 'sr-only' }, `${a.label} and ${b.label} compared on floor area, floors, height, footprint and result`),
      h('colgroup', {}, h('col', { class: 'measure' }), h('col', {}), h('col', {})),
      h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, h('span', { class: 'sr-only' }, 'Measure')), ...model.columns.map((c) => h('th', { scope: 'col' }, c.label)))),
      h(
        'tbody',
        {},
        row('Floor area', (c) =>
          c.hasFloors
            ? h('td', { class: 'num' }, h('span', { class: 'summary-value' }, formatArea(c.floorAreaM2)), c.percentOfLimit !== null && h('span', { class: 'summary-share' }, `${c.percentOfLimit}% of the limit`))
            : h('td', { class: 'num' }, NO_FIGURE),
        ),
        row('Floors', plain((c) => String(c.floors))),
        row('Height', plain((c) => formatMetres(c.heightM))),
        row('Footprint', plain((c) => formatArea(c.footprintM2))),
        row('Result', (c) => h('td', {}, badge(c.pass), !c.pass && c.reason !== '' && h('span', { class: 'summary-reason' }, c.reason))),
      ),
    ),
    // Below the table, not between the headline and the table, so the figures stay in view without scrolling (AC-96).
    whatIfList(whatIf.lines, whatIf.pending),
  );
}
