import { describe, expect, it } from 'vitest';
import { evaluate } from '../rules';
import type { BuildingType, EvaluateResult, RuleId, RuleLine } from '../rules';
import { FIXTURE_INPUT } from '../rules/fixture';
import { openSpaceNeeds, ruleCopy } from './rule-copy';

type Ok = Extract<EvaluateResult, { status: 'ok' }>;
const N = ' ';

function okResult(buildingType: BuildingType): Ok {
  const result = evaluate({ ...FIXTURE_INPUT, buildingType });
  if (result.status !== 'ok') throw new Error(`expected an ok result, got ${result.status}`);
  return result;
}

const CONDO = okResult('condominium');
const OFFICE = okResult('office');
const line = (result: Ok, id: RuleId): RuleLine => {
  const found = result.rules.find((rule) => rule.id === id);
  if (!found) throw new Error(`no rule line ${id}`);
  return found;
};

describe('ruleCopy', () => {
  // AC-98: every rule the engine produces, for both building types, gets a short title and one plain sentence.
  it.each([
    ['condominium', CONDO],
    ['office', OFFICE],
  ] as const)('AC-98 gives every %s rule a title and one plain sentence', (_type, result) => {
    expect(result.rules.length).toBeGreaterThanOrEqual(9);
    const needs = openSpaceNeeds(result);
    for (const rule of result.rules) {
      const copy = ruleCopy(rule, needs);
      expect(copy.title.length, rule.id).toBeGreaterThan(0);
      expect(copy.title.length, rule.id).toBeLessThanOrEqual(40);
      expect(copy.sentence, rule.id).toMatch(/^[A-Z].*\.$/);
      // One sentence, and no formula notation: those stay in the Details.
      expect(copy.sentence.slice(0, -1), rule.id).not.toMatch(/\.\s|[=×*]|max\(|\bm2\b/);
    }
  });

  // AC-98: the office-only line is covered too, and the plain sentence is not the engine's own limit text.
  it('AC-98 covers the office-only floor-area rule and never repeats the engine limit text', () => {
    expect(OFFICE.rules.map((r) => r.id)).toContain('office-floor-area');
    expect(CONDO.rules.map((r) => r.id)).not.toContain('office-floor-area');
    for (const result of [CONDO, OFFICE]) {
      for (const rule of result.rules) expect(ruleCopy(rule, openSpaceNeeds(result)).sentence, rule.id).not.toContain(rule.limit);
    }
  });

  // AC-98: the sentences the task spells out, with the plot's own value.
  it('AC-98 states the building line with the road-boundary distance for this plot', () => {
    const rule = line(CONDO, 'building-line');
    expect(rule.valueForPlot).toBeCloseTo(1.2, 5); // a 12 m road: width / 10 from the road boundary
    expect(ruleCopy(rule).sentence).toBe(`Keep the building 1.2${N}m back from the road boundary.`);
  });

  it('AC-98 states the height plane in words', () => {
    expect(ruleCopy(line(CONDO, 'height-plane')).sentence).toBe('Each point can be at most twice as high as its distance to the far side of the road.');
  });

  it('AC-98 carries the plot value of the floor area limit', () => {
    expect(ruleCopy(line(CONDO, 'far')).sentence).toContain(`16,000${N}m²`);
  });

  // Invalid input: a road-dependent rule with no width yet must not print a dash or "null".
  it('AC-98 words the building line without a figure while no road width is entered', () => {
    const pending: RuleLine = { ...line(CONDO, 'building-line'), valueForPlot: null };
    const { sentence } = ruleCopy(pending);
    expect(sentence).toMatch(/^Keep the building back from the road boundary/);
    expect(sentence).not.toMatch(/null|–|NaN/);
  });

  // An id this file does not know is shown with the engine's own wording, not dropped.
  it('falls back to the engine label and limit for a rule it has no wording for', () => {
    const unknown = { ...line(CONDO, 'far'), id: 'something-new', label: 'Something new', limit: 'At most 3 m2 of it' } as unknown as RuleLine;
    expect(ruleCopy(unknown)).toEqual({ title: 'Something new', sentence: 'At most 3 m² of it.' });
  });
});

describe('open-space row', () => {
  // AC-99: each design's own requirement, from its own checklist line, and the rule in words.
  it('AC-99 reads each design requirement from its open-space checklist line', () => {
    const needs = openSpaceNeeds(CONDO);
    const checklistValue = (regime: 'A' | 'B') => CONDO.regimes[regime].design.checklist.find((l) => l.ruleId === 'open-space')?.required.value;
    expect(needs).toEqual({ A: checklistValue('A'), B: checklistValue('B') });
    // Design A is smaller, so it is held to the 30% of the plot; Design B's 4% of its floor area is larger.
    expect(needs!.A).toBeLessThan(needs!.B);
  });

  it('AC-99 names both designs and the Condominium rule with p = 30', () => {
    const needs = openSpaceNeeds(CONDO)!;
    const { sentence } = ruleCopy(line(CONDO, 'open-space'), needs);
    expect(sentence).toContain(`Design A needs ${Math.round(needs.A).toLocaleString('en-US')}${N}m²`);
    expect(sentence).toContain(`Design B needs ${Math.round(needs.B).toLocaleString('en-US')}${N}m²`);
    expect(sentence).toMatch(/\(the larger of 30% of the plot and 4% of the floor area\)\.$/);
  });

  it('AC-99 uses p = 10 for Office', () => {
    const { sentence } = ruleCopy(line(OFFICE, 'open-space'), openSpaceNeeds(OFFICE));
    expect(sentence).toMatch(/Design A needs .*, Design B needs .* \(the larger of 10% of the plot and 4% of the floor area\)\.$/);
  });

  // AC-99: exact wording for known numbers.
  it('AC-99 writes the sentence exactly for given requirements', () => {
    const rule = line(CONDO, 'open-space');
    expect(ruleCopy(rule, { A: 600, B: 640 }).sentence).toBe(`Design A needs 600${N}m², Design B needs 640${N}m² (the larger of 30% of the plot and 4% of the floor area).`);
  });

  // AC-99: with no ok result there are no per-design figures, so the engine's limit text is the row's sentence.
  it('AC-99 falls back to the engine limit text when there is no result to read', () => {
    const { sentence } = ruleCopy(line(CONDO, 'open-space'), null);
    expect(sentence).toBe('max(30% of plot, 4% of floor area).');
    expect(sentence).not.toContain('Design A');
  });

  // Invalid input: a design with no open-space line gives no figures rather than a half-filled sentence.
  it('AC-99 gives no figures when a design has no open-space checklist line', () => {
    const noLine = {
      ...CONDO,
      regimes: { ...CONDO.regimes, B: { ...CONDO.regimes.B, design: { ...CONDO.regimes.B.design, checklist: CONDO.regimes.B.design.checklist.filter((l) => l.ruleId !== 'open-space') } } },
    } as Ok;
    expect(openSpaceNeeds(noLine)).toBeNull();
  });
});
