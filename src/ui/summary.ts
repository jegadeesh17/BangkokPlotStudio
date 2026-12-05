// "What you can build": the floor area the plot allows, and the two designs side by side in one table (AC-94, AC-95).
// The numbers and sentences come from `summaryModel`, which is plain data; `buildSummary` only turns that into elements.
import type { BuildingType, Design, EvaluateResult } from '../rules';
import { h } from './dom';
import { formatArea, formatMetres, superscriptUnits } from './format';
import { designVerdict } from './verdict';

type OkResult = Extract<EvaluateResult, { status: 'ok' }>;

export interface SummaryColumn {
  id: Design['id'];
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
  /** The allowed floor area from the floor area ratio rule; null when the rule has no value for this plot. */
  allowedFloorAreaM2: number | null;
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

export function summaryModel(result: OkResult, buildingType: BuildingType): SummaryModel {
  const allowed = result.rules.find((rule) => rule.id === 'far')?.valueForPlot ?? null;
  const { A, B } = result.regimes;
  return {
    allowedFloorAreaM2: allowed,
    columns: [column(A.design, A.envelope.buildable, buildingType, allowed), column(B.design, B.envelope.buildable, buildingType, allowed)],
  };
}

function badge(pass: boolean): HTMLElement {
  return h('span', { class: `badge ${pass ? 'pass' : 'fail'}` }, pass ? 'Pass' : 'Fail');
}

export function buildSummary(result: OkResult, buildingType: BuildingType): HTMLElement {
  const model = summaryModel(result, buildingType);
  const [a, b] = model.columns;
  const cells = (render: (c: SummaryColumn) => HTMLElement): HTMLElement[] => model.columns.map(render);
  const row = (name: string, render: (c: SummaryColumn) => HTMLElement): HTMLElement => h('tr', {}, h('th', { scope: 'row' }, name), ...cells(render));
  const plain = (text: (c: SummaryColumn) => string) => (c: SummaryColumn) => h('td', { class: 'num' }, text(c));

  return h(
    'section',
    { class: 'block summary', 'aria-labelledby': 'summary-heading' },
    h('h2', { id: 'summary-heading' }, 'What you can build'),
    model.allowedFloorAreaM2 !== null && h('p', { class: 'summary-headline' }, 'Up to ', h('strong', { class: 'num' }, formatArea(model.allowedFloorAreaM2)), ' of floor area on this plot'),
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
          h('td', { class: 'num' }, h('span', { class: 'summary-value' }, formatArea(c.floorAreaM2)), c.percentOfLimit !== null && h('span', { class: 'summary-share' }, `${c.percentOfLimit}% of the limit`)),
        ),
        row('Floors', plain((c) => String(c.floors))),
        row('Height', plain((c) => formatMetres(c.heightM))),
        row('Footprint', plain((c) => formatArea(c.footprintM2))),
        row('Result', (c) => h('td', {}, badge(c.pass), !c.pass && c.reason !== '' && h('span', { class: 'summary-reason' }, c.reason))),
      ),
    ),
  );
}
