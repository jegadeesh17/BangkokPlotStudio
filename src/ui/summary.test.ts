import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { evaluate } from '../rules';
import type { BuildingType, CheckLine, EvaluateResult } from '../rules';
import { FIXTURE_INPUT, FIXTURE_RESULT } from '../rules/fixture';
import { createPlane } from '../rules/geo/local-plane';
import { findExample } from '../app/examples';
import { formatArea, formatMetres } from './format';
import { buildSummary, designFacts, summaryModel } from './summary';

type Ok = Extract<EvaluateResult, { status: 'ok' }>;
const ok = FIXTURE_RESULT as Ok;
const N = ' ';

/** A copy of the fixture whose Design B fails with the given reason on its first failing line. */
function withFailingB(reason: string): Ok {
  const failing: CheckLine = { ruleId: 'tower-access', label: 'Tower road access', required: { comparator: '>=', value: 10, unit: 'm' }, achieved: { value: 7, unit: 'm' }, pass: false, reason };
  const design = { ...ok.regimes.B.design, pass: false, checklist: [failing, ...ok.regimes.B.design.checklist] };
  return { ...ok, regimes: { ...ok.regimes, B: { ...ok.regimes.B, design } } };
}

/** A rectangular plot of the given size in metres whose south side is the road edge, evaluated by the engine. */
function engineResult(widthM: number, depthM: number, roadWidthM: number, buildingType: BuildingType): Ok {
  const plane = createPlane([100.5635, 13.7295]);
  const [w, d] = [widthM / 2, depthM / 2];
  const plot = [
    { x: -w, y: -d },
    { x: w, y: -d },
    { x: w, y: d },
    { x: -w, y: d },
  ].map((p) => plane.toLngLat(p));
  const result = evaluate({ plot, roads: [{ edgeIndex: 0, widthM: roadWidthM }], buildingType });
  if (result.status !== 'ok') throw new Error(`expected an ok result, got ${result.status}`);
  return result;
}

describe('summaryModel', () => {
  // AC-94: the allowed floor area is the floor area ratio rule's value for the plot (8 x the 2,000 m² of P1).
  it('AC-94 takes the allowed floor area from the floor area ratio rule', () => {
    expect(summaryModel(ok, 'condominium').allowedFloorAreaM2).toBe(16000);
  });

  // AC-94: the headline is the binding limit of the chosen type, with a reason line only when a cap binds.
  it('AC-94 gives a condominium on P1 the floor area ratio limit and no reason line', () => {
    const model = summaryModel(engineResult(40, 50, 12, 'condominium'), 'condominium');
    expect(model.allowedFloorAreaM2).toBe(16000);
    expect(model.limitReason).toBeNull();
  });

  it('AC-94 AC-95 gives an office on a road under 12 m the 5,000 m² cap, its reason, and shares against it', () => {
    const result = engineResult(40, 50, 8, 'office');
    const model = summaryModel(result, 'office');
    expect(model.allowedFloorAreaM2).toBe(5000);
    expect(model.limitReason).toBe(`Office on a road under 12${N}m: capped at 5,000${N}m²`);
    const [a, b] = model.columns;
    // Both designs sit at the cap, so each is at 100% of the limit and not at 31% of 16,000 m².
    expect(a.floorAreaM2).toBeLessThanOrEqual(5000);
    expect(a.percentOfLimit).toBe(Math.round((a.floorAreaM2 / 5000) * 100));
    expect(b.percentOfLimit).toBe(100);
    expect(b.floorAreaM2).toBeGreaterThan(4900);
  });

  it('AC-94 gives an office on a 12 m road the floor area ratio limit and no reason line', () => {
    const model = summaryModel(engineResult(40, 50, 12, 'office'), 'office');
    expect(model.allowedFloorAreaM2).toBe(16000);
    expect(model.limitReason).toBeNull();
  });

  it('AC-94 keeps the floor area ratio as the limit when it is already below the office cap', () => {
    // 20 m x 30 m is 600 m²: 8 x 600 = 4,800 m², under 5,000 m², although the road is narrow.
    const model = summaryModel(engineResult(20, 30, 8, 'office'), 'office');
    expect(model.allowedFloorAreaM2).toBe(4800);
    expect(model.limitReason).toBeNull();
  });

  it('AC-94 names the cap from the designs notes when the result has no stages', () => {
    const result = engineResult(40, 50, 8, 'office');
    const noStages = {
      ...result,
      regimes: { A: { ...result.regimes.A, envelope: { ...result.regimes.A.envelope, stages: undefined } }, B: { ...result.regimes.B, envelope: { ...result.regimes.B.envelope, stages: undefined } } },
    } as Ok;
    expect(summaryModel(noStages, 'office').allowedFloorAreaM2).toBe(5000);
    const wide = engineResult(40, 50, 12, 'office');
    const wideNoStages = { ...wide, regimes: { A: { ...wide.regimes.A, envelope: { ...wide.regimes.A.envelope, stages: undefined } }, B: wide.regimes.B } } as Ok;
    expect(summaryModel(wideNoStages, 'office').allowedFloorAreaM2).toBe(16000);
  });

  // AC-95: each design's share of the allowed floor area, as a rounded whole percent.
  it('AC-95 gives each design its rounded share of the allowed floor area', () => {
    const [a, b] = summaryModel(ok, 'condominium').columns;
    expect(a.floorAreaM2).toBe(9793);
    expect(a.percentOfLimit).toBe(61); // 9,793 / 16,000 = 61.2 %
    expect(b.floorAreaM2).toBe(15993);
    expect(b.percentOfLimit).toBe(100); // 99.96 % rounds up
  });

  // AC-95
  it('AC-95 reports floors, height and footprint from each design', () => {
    const [a, b] = summaryModel(ok, 'condominium').columns;
    expect(a).toMatchObject({ id: 'A', label: 'Design A', floors: 7, heightM: 21 });
    expect(b).toMatchObject({ id: 'B', label: 'Design B', floors: ok.regimes.B.design.floors.length, heightM: ok.regimes.B.design.heightM });
    expect(a.footprintM2).toBeCloseTo(1399.3, 1);
  });

  // AC-95: a passing design has no reason; a failing one names it without the "Design B fails:" lead-in.
  it('AC-95 gives a failing design its reason with a capital letter and no design label', () => {
    const [a, b] = summaryModel(withFailingB('The road is 7.0 m wide; a tower needs at least 10 m.'), 'condominium').columns;
    expect(a).toMatchObject({ pass: true, reason: '' });
    expect(b.pass).toBe(false);
    expect(b.reason).toBe('The road is 7 m wide; a tower needs at least 10 m');
  });

  // AC-95: the reasons that are not a checklist line also lose their label.
  it('AC-95 states why a design with no buildable area or no room for a floor fails', () => {
    const noArea = { ...ok, regimes: { ...ok.regimes, B: { ...ok.regimes.B, envelope: { ...ok.regimes.B.envelope, buildable: false } } } } as Ok;
    expect(summaryModel(noArea, 'condominium').columns[1].reason).toBe('No buildable area after the setbacks');
    const tooSmall = { ...ok, regimes: { ...ok.regimes, A: { ...ok.regimes.A, design: { ...ok.regimes.A.design, tooSmallForMinFloor: true } } } } as Ok;
    expect(summaryModel(tooSmall, 'office').columns[0].reason).toMatch(/^Too small for an office floor/);
  });

  // Invalid input: a rule list without a floor area ratio value must not produce a percentage or a headline figure.
  it('shows no percentage when the plot has no allowed floor area', () => {
    const noFar = { ...ok, rules: ok.rules.map((rule) => (rule.id === 'far' ? { ...rule, valueForPlot: null } : rule)) } as Ok;
    const model = summaryModel(noFar, 'condominium');
    expect(model.allowedFloorAreaM2).toBeNull();
    expect(model.columns.map((c) => c.percentOfLimit)).toEqual([null, null]);
    const zero = { ...ok, rules: ok.rules.map((rule) => (rule.id === 'far' ? { ...rule, valueForPlot: 0 } : rule)) } as Ok;
    expect(summaryModel(zero, 'condominium').columns.map((c) => c.percentOfLimit)).toEqual([null, null]);
  });

  // AC-94 and AC-95 against the real engine, so the model cannot drift from what evaluate returns.
  it('AC-94 reads "16,000 m²" and AC-95 two designs for plot P1 from the engine', () => {
    const result = evaluate(FIXTURE_INPUT);
    expect(result.status).toBe('ok');
    if (result.status !== 'ok') return;
    const model = summaryModel(result, 'condominium');
    expect(model.allowedFloorAreaM2).toBe(16000);
    expect(model.columns.map((c) => c.label)).toEqual(['Design A', 'Design B']);
    for (const c of model.columns) expect(c.floorAreaM2 / 16000).toBeLessThanOrEqual(1);
  });
});

// The builder needs `document`; Node has none, so a minimal stand-in is installed for these tests.
class FakeNode {
  readonly children: FakeNode[] = [];
  readonly attributes = new Map<string, string>();
  constructor(
    readonly tag: string,
    private text = '',
  ) {}
  setAttribute(name: string, value: string): void {
    this.attributes.set(name, value);
  }
  append(...nodes: FakeNode[]): void {
    this.children.push(...nodes);
  }
  get textContent(): string {
    return this.tag === '#text' ? this.text : this.children.map((c) => c.textContent).join('');
  }
  all(tag: string): FakeNode[] {
    return this.children.flatMap((c) => [...(c.tag === tag ? [c] : []), ...c.all(tag)]);
  }
}

const fakeDocument = {
  createElement: (tag: string) => new FakeNode(tag),
  createTextNode: (text: string) => new FakeNode('#text', text),
};

describe('buildSummary', () => {
  const globals = globalThis as { document?: unknown };
  let saved: unknown;
  beforeAll(() => {
    saved = globals.document;
    globals.document = fakeDocument;
  });
  afterAll(() => {
    globals.document = saved;
  });

  const build = (result: Ok) => buildSummary(result, 'condominium') as unknown as FakeNode;
  const rows = (root: FakeNode) => root.all('tbody')[0].children;
  const rowByName = (root: FakeNode, name: string) => rows(root).find((tr) => tr.children[0].textContent === name);

  // AC-94
  it('AC-94 starts with the "What you can build" heading and the allowed floor area', () => {
    const root = build(ok);
    expect(root.tag).toBe('section');
    expect(root.all('h2')[0].textContent).toBe('What you can build');
    expect(root.all('p')[0].textContent).toBe(`Up to 16,000${N}m² of floor area on this plot`);
  });

  // AC-95
  it('AC-95 has Design A and Design B columns and rows for floor area, floors, height, footprint and result', () => {
    const root = build(ok);
    expect(root.all('thead')[0].all('th').map((th) => th.textContent)).toEqual(['Measure', 'Design A', 'Design B']);
    expect(rows(root).map((tr) => tr.children[0].textContent)).toEqual(['Floor area', 'Floors', 'Height', 'Footprint', 'Result']);
  });

  // AC-95: the table is readable by assistive technology: a caption, and row and column headers with scope.
  it('AC-95 gives the table a caption and scoped row and column headers', () => {
    const root = build(ok);
    expect(root.all('caption')[0].textContent).toContain('Design A and Design B');
    expect(root.all('thead')[0].all('th').every((th) => th.attributes.get('scope') === 'col')).toBe(true);
    expect(rows(root).every((tr) => tr.children[0].tag === 'th' && tr.children[0].attributes.get('scope') === 'row')).toBe(true);
  });

  // AC-95
  it('AC-95 shows each design\'s floor area with its share of the limit, and the other figures', () => {
    const root = build(ok);
    const floorArea = rowByName(root, 'Floor area');
    expect(floorArea?.children[1].textContent).toBe(`9,793${N}m²61% of the limit`);
    expect(floorArea?.children[2].textContent).toBe(`15,993${N}m²100% of the limit`);
    expect(rowByName(root, 'Floors')?.children[1].textContent).toBe('7');
    expect(rowByName(root, 'Height')?.children[1].textContent).toBe(`21${N}m`);
    expect(rowByName(root, 'Footprint')?.children[1].textContent).toBe(`1,399${N}m²`);
  });

  // AC-95
  it('AC-95 reads Pass for a passing design and Fail with the reason for a failing one', () => {
    const result = rowByName(build(withFailingB('The road is 7.0 m wide; a tower needs at least 10 m.')), 'Result');
    expect(result?.children[1].textContent).toBe('Pass');
    expect(result?.children[2].textContent).toBe('FailThe road is 7 m wide; a tower needs at least 10 m');
    expect(rowByName(build(ok), 'Result')?.children[2].textContent).toBe('Pass');
  });

  // AC-94: the muted reason line is part of the section only when a cap binds.
  it('AC-94 shows the reason line under the headline only when a cap binds', () => {
    const capped = buildSummary(engineResult(40, 50, 8, 'office'), 'office') as unknown as FakeNode;
    const lines = capped.all('p').map((p) => p.textContent);
    expect(lines[0]).toBe(`Up to 5,000${N}m² of floor area on this plot`);
    expect(lines[1]).toBe(`Office on a road under 12${N}m: capped at 5,000${N}m²`);
    const regular = buildSummary(engineResult(40, 50, 12, 'condominium'), 'condominium') as unknown as FakeNode;
    expect(regular.all('p').map((p) => p.textContent)).toEqual([`Up to 16,000${N}m² of floor area on this plot`]);
  });

  // Invalid input: with no floor area ratio value there is no headline and no percentage, and the table still shows.
  it('leaves out the headline and the percentages when the plot has no allowed floor area', () => {
    const noFar = { ...ok, rules: ok.rules.map((rule) => (rule.id === 'far' ? { ...rule, valueForPlot: null } : rule)) } as Ok;
    const root = build(noFar);
    expect(root.all('p')).toHaveLength(0);
    expect(rowByName(root, 'Floor area')?.children[1].textContent).toBe(`9,793${N}m²`);
  });
});

// AC-107: the Corner plot example has no room for a Design B floor, so its column shows dashes and the other column is unchanged.
describe('a design with no floors', () => {
  const DASH = '–';
  const globals = globalThis as { document?: unknown };
  let saved: unknown;
  beforeAll(() => {
    saved = globals.document;
    globals.document = fakeDocument;
  });
  afterAll(() => {
    globals.document = saved;
  });

  function cornerPlot(buildingType: BuildingType): Ok {
    const example = findExample('corner')!;
    const result = evaluate({ plot: example.vertices, roads: example.roads, buildingType });
    if (result.status !== 'ok') throw new Error(`expected an ok result, got ${result.status}`);
    return result;
  }

  const rowByName = (root: FakeNode, name: string) => root.all('tbody')[0].children.find((tr) => tr.children[0].textContent === name)!;

  it.each(['condominium', 'office'] as const)('AC-107 shows an en dash for every figure of Design B in the Corner plot example (%s)', (buildingType) => {
    const result = cornerPlot(buildingType);
    expect(result.regimes.B.design.floors).toHaveLength(0);
    const root = buildSummary(result, buildingType) as unknown as FakeNode;
    for (const name of ['Floor area', 'Floors', 'Height', 'Footprint']) {
      // The whole cell is the dash: no "0 m²", no "0% of the limit".
      expect(rowByName(root, name).children[2].textContent, name).toBe(DASH);
    }
  });

  it.each(['condominium', 'office'] as const)('AC-107 keeps Design B Result as Fail with its reason, and leaves Design A and the headline unchanged (%s)', (buildingType) => {
    const result = cornerPlot(buildingType);
    const root = buildSummary(result, buildingType) as unknown as FakeNode;
    const model = summaryModel(result, buildingType);
    const [a, b] = model.columns;
    expect(b.pass).toBe(false);
    expect(b.reason.length).toBeGreaterThan(0);
    expect(rowByName(root, 'Result').children[2].textContent).toBe(`Fail${b.reason}`);
    // Design A still has floors, so its column shows numbers.
    expect(a.floors).toBeGreaterThan(0);
    expect(rowByName(root, 'Floor area').children[1].textContent).toBe(`${formatArea(a.floorAreaM2)}${a.percentOfLimit}% of the limit`);
    expect(rowByName(root, 'Floors').children[1].textContent).toBe(String(a.floors));
    expect(rowByName(root, 'Height').children[1].textContent).toBe(formatMetres(a.heightM));
    expect(rowByName(root, 'Footprint').children[1].textContent).toBe(formatArea(a.footprintM2));
    expect(root.all('p')[0].textContent).toBe(`Up to ${formatArea(model.allowedFloorAreaM2!)} of floor area on this plot`);
  });

  // AC-107: the design card agrees with the table. A design with no floors shows a dash for floor area, height and footprint.
  it.each(['condominium', 'office'] as const)('AC-107 the design card for Design B in the Corner plot example shows an en dash, not 0, for floor area, height and footprint (%s)', (buildingType) => {
    const design = cornerPlot(buildingType).regimes.B.design;
    expect(design.floors).toHaveLength(0);
    const facts = new Map(designFacts(design));
    expect(facts.get('Floor area')).toBe(DASH);
    expect(facts.get('Height')).toBe(DASH);
    expect(facts.get('Footprint')).toBe(DASH);
    expect([...facts.values()].some((value) => /^0[  ]m/.test(value))).toBe(false);
    // The open space is real ground and stays a figure.
    expect(facts.get('Open space')).toBe(formatArea(design.openSpaceM2));
  });

  it('AC-107 the design card for a design with floors shows its figures, not dashes', () => {
    const design = cornerPlot('condominium').regimes.A.design;
    expect(design.floors.length).toBeGreaterThan(0);
    expect(designFacts(design)).toEqual([
      ['Floor area', formatArea(design.totalFloorAreaM2)],
      ['Height', formatMetres(design.heightM)],
      ['Footprint', formatArea(design.footprintAreaM2)],
      ['Open space', formatArea(design.openSpaceM2)],
    ]);
  });

  // Invalid input: a design that has floors never shows a dash, even with a zero-sized figure in the fixture.
  it('AC-107 shows numbers, not dashes, for a design that has floors', () => {
    const root = buildSummary(ok, 'condominium') as unknown as FakeNode;
    expect(root.textContent).not.toContain(DASH);
  });
});
