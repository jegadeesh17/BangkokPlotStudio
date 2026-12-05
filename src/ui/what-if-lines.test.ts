import { describe, expect, it } from 'vitest';
import { whatIfVariants } from '../app/what-if';
import type { WhatIfSet } from '../app/what-if';
import { findExample } from '../app/examples';
import { evaluate } from '../rules';
import type { BuildingType, EvaluateInput, EvaluateResult, RoadInput } from '../rules';
import { createPlane } from '../rules/geo/local-plane';
import { formatArea } from './format';
import { plotFloorAreaLimit } from './summary';
import { designVerdict } from './verdict';
import { linesAfterResultChange, whatIfLines } from './what-if-lines';

type Ok = Extract<EvaluateResult, { status: 'ok' }>;
const N = ' ';
const M = '−';

function ok(input: EvaluateInput): Ok {
  const result = evaluate(input);
  if (result.status !== 'ok') throw new Error(`expected an ok result, got ${result.status}`);
  return result;
}

/** Plot P1 (40 m x 50 m): edge 0, a 40 m side, and optionally the opposite side (edge 2), carry the given road widths. */
function p1(widths: number[], buildingType: BuildingType, sizeM: [number, number] = [40, 50]): EvaluateInput {
  const plane = createPlane([100.5635, 13.7295]);
  const [w, d] = [sizeM[0] / 2, sizeM[1] / 2];
  const plot = [
    { x: -w, y: -d },
    { x: w, y: -d },
    { x: w, y: d },
    { x: -w, y: d },
  ].map((p) => plane.toLngLat(p));
  return { plot, roads: widths.map((widthM, i) => ({ edgeIndex: i === 0 ? 0 : 2, widthM })), buildingType };
}

function example(id: string, buildingType: BuildingType): EvaluateInput {
  const found = findExample(id);
  if (!found) throw new Error(`no example ${id}`);
  return { plot: found.vertices, roads: found.roads, buildingType };
}

/** What the runner would deliver, computed directly: the same variants through the real engine. */
function setFor(input: EvaluateInput): { current: Ok; set: WhatIfSet } {
  return {
    current: ok(input),
    set: { key: JSON.stringify(input), results: whatIfVariants(input).map((variant) => ({ variant, result: evaluate(variant.input) })) },
  };
}

/** The title the panel gives a road row: its place in the list of roads, counted from 1. */
function titles(input: EvaluateInput): (edgeIndex: number) => string | undefined {
  return (edgeIndex) => {
    const place = input.roads.findIndex((road) => road.edgeIndex === edgeIndex);
    return place === -1 ? undefined : `Road ${place + 1}`;
  };
}

function linesFor(input: EvaluateInput): string[] {
  const { current, set } = setFor(input);
  return whatIfLines(current, set, input.buildingType, titles(input));
}

/** Plot P1 with two roads of the given widths on edges 0 (40 m long) and 1 (50 m long), so widening one road gives other figures than widening the other. */
function twoRoads(widths: [number, number], buildingType: BuildingType): EvaluateInput {
  const input = p1([], buildingType);
  return { ...input, roads: [{ edgeIndex: 0, widthM: widths[0] }, { edgeIndex: 1, widthM: widths[1] }] };
}

/** A copy of a result with its design's figures changed, to reach a case that no real plot here gives. */
function altered(result: Ok, change: (copy: Ok) => void): Ok {
  const copy = structuredClone(result);
  change(copy);
  return copy;
}

describe('road lines (AC-116, AC-117, AC-118)', () => {
  it('AC-116 shows what a 12 m road would allow for an office on plot P1 on an 8 m road, and no 10 m floor-area line', () => {
    const lines = linesFor(p1([8], 'office'));
    expect(lines).toContain(`On a 12${N}m road: up to 16,000${N}m² (now 5,000${N}m²).`);
    expect(lines.some((line) => /^On a 10.m road: up to/.test(line))).toBe(false);
  });

  it('AC-117 shows the "would pass" line for Design B of the "Narrow road" condominium, and no 12 m line', () => {
    const input = example('narrow', 'condominium');
    const lines = linesFor(input);
    const at10 = ok({ ...input, roads: [{ ...input.roads[0]!, widthM: 10 }] });
    expect(at10.regimes.B.design.pass).toBe(true);
    expect(ok(input).regimes.B.design.pass).toBe(false);
    expect(lines[0]).toBe(`On a 10${N}m road: Design B would pass, with ${formatArea(at10.regimes.B.design.totalFloorAreaM2)}.`);
    expect(lines.some((line) => line.startsWith(`On a 12${N}m road`))).toBe(false);
  });

  it('AC-117 shows the "would pass" line when widening the road turns a failing design into a pass for an office as well', () => {
    const lines = linesFor(p1([8], 'office'));
    expect(lines[0]).toMatch(new RegExp(`^On a 10${N}m road: Design B would pass, with [\\d,]+${N}m²\\.$`));
    expect(lines[1]).toBe(`On a 12${N}m road: up to 16,000${N}m² (now 5,000${N}m²).`);
  });

  it('AC-118 shows no road line when the widest road is 12 m or wider', () => {
    expect(linesFor(example('regular', 'office')).filter((line) => line.startsWith('On a '))).toEqual([]);
    expect(linesFor(p1([15], 'office')).filter((line) => line.startsWith('On a '))).toEqual([]);
  });

  it('AC-118 shows at most one line per width, the 10 m line first', () => {
    const lines = linesFor(p1([8], 'office')).filter((line) => line.startsWith('On a '));
    expect(lines).toHaveLength(2);
    expect(lines[0]).toContain(`On a 10${N}m road`);
    expect(lines[1]).toContain(`On a 12${N}m road`);
  });

  it('AC-118 shows no road line when widening changes nothing and the design already passes', () => {
    // A condominium on a 10 m road: 12 m changes neither the allowed floor area nor a result.
    expect(linesFor(p1([10], 'condominium')).filter((line) => line.startsWith('On a '))).toEqual([]);
  });

  it('AC-116 compares the 12 m candidate with the 10 m figure when both are considered', () => {
    // A road under 10 m: the office cap lifts only at 12 m, so no 10 m floor-area line and one 12 m line.
    const lines = linesFor(p1([6], 'office'));
    expect(lines.filter((line) => /^On a 12.m road: up to/.test(line))).toHaveLength(1);
    expect(lines.filter((line) => /^On a 10.m road: up to/.test(line))).toHaveLength(0);
  });

  it('AC-116 keeps the "On a 12 m road" wording when the plot has one road, whichever edge it is on', () => {
    const input = { ...p1([8], 'office'), roads: [{ edgeIndex: 1, widthM: 8 }] };
    expect(linesFor(input)).toContain(`On a 12${N}m road: up to 16,000${N}m² (now 5,000${N}m²).`);
  });

  it('AC-116 starts the line with the title of the widest road when the plot has two roads', () => {
    expect(linesFor(twoRoads([6, 8], 'office'))).toContain(`Road 2 at 12${N}m: up to 16,000${N}m² (now 5,000${N}m²).`);
    expect(linesFor(twoRoads([8, 6], 'office'))).toContain(`Road 1 at 12${N}m: up to 16,000${N}m² (now 5,000${N}m²).`);
  });

  it('AC-117 starts the "would pass" line with the title of the widest road when the plot has two roads', () => {
    const lines = linesFor(twoRoads([7, 9], 'condominium'));
    expect(lines[0]).toMatch(new RegExp(`^Road 2 at 10${N}m: Design B would pass, with [\\d,]+${N}m²\\.$`));
    expect(lines.some((line) => line.startsWith('On a '))).toBe(false);
  });

  it('AC-116 widens the first road when two roads are equally wide, which the figures on a plot with unequal sides show', () => {
    // Widening the 40 m side and widening the 50 m side give different floor areas for Design B, so choosing the other road would change this line.
    const input = twoRoads([8, 8], 'condominium');
    const first = ok({ ...input, roads: [{ ...input.roads[0]!, widthM: 10 }, input.roads[1]!] }).regimes.B.design.totalFloorAreaM2;
    const second = ok({ ...input, roads: [input.roads[0]!, { ...input.roads[1]!, widthM: 10 }] }).regimes.B.design.totalFloorAreaM2;
    expect(formatArea(first)).not.toBe(formatArea(second));
    expect(linesFor(input)[0]).toBe(`Road 1 at 10${N}m: Design B would pass, with ${formatArea(first)}.`);
  });

  it('AC-116 falls back to the plot edge when the panel has no title for the road', () => {
    const input = twoRoads([6, 8], 'office');
    const { current, set } = setFor(input);
    expect(whatIfLines(current, set, 'office')).toContain(`Plot edge 2 at 12${N}m: up to 16,000${N}m² (now 5,000${N}m²).`);
  });

  it('AC-116 leaves a road line out when its variant had an engine error', () => {
    const input = p1([8], 'office');
    const { current, set } = setFor(input);
    const withoutRoads: WhatIfSet = { ...set, results: set.results.filter((r) => r.variant.kind === 'type') };
    expect(whatIfLines(current, withoutRoads, 'office').filter((line) => line.startsWith('On a '))).toEqual([]);
  });
});

describe('type line (AC-119, AC-120, AC-121)', () => {
  it('AC-119 names the office cap for the "Narrow road" condominium', () => {
    const input = example('narrow', 'condominium');
    const current = plotFloorAreaLimit(ok(input), 'condominium').m2!;
    const difference = Math.round(current) - 5000;
    const lines = linesFor(input);
    expect(lines.at(-1)).toBe(`As an office: up to 5,000${N}m² (${M}${formatArea(difference)}): an office on a road under 12${N}m is capped at 5,000${N}m².`);
  });

  it('AC-119 names the missing cap for an office on plot P1 on an 8 m road', () => {
    const lines = linesFor(p1([8], 'office'));
    expect(lines.at(-1)).toBe(`As a condominium: up to 16,000${N}m² (+11,000${N}m²): a condominium has no 5,000${N}m² cap on a road under 12${N}m.`);
  });

  it('AC-120 gives the open-space percentage line when the allowed areas are equal and a design differs by 1% or more', () => {
    const condo = linesFor(p1([12], 'condominium')).at(-1);
    expect(condo).toBe(`As an office: Design A up to 9,996${N}m² (+203${N}m²): the open-space minimum is 10% of the plot instead of 30%.`);
    const office = linesFor(p1([12], 'office')).at(-1);
    expect(office).toBe(`As a condominium: Design A up to 9,793${N}m² (${M}203${N}m²): the open-space minimum is 30% of the plot instead of 10%.`);
  });

  it('AC-120 says "no floors" in place of "up to 0 m²" when the design has no floors under the other type', () => {
    const input = p1([12], 'condominium');
    const { current, set } = setFor(input);
    const withoutFloors: WhatIfSet = {
      ...set,
      results: set.results.map((entry) =>
        entry.variant.kind === 'type' && entry.result.status === 'ok'
          ? {
              ...entry,
              result: altered(entry.result, (copy) => {
                copy.regimes.A.design.floors = [];
                copy.regimes.A.design.totalFloorAreaM2 = 0;
              }),
            }
          : entry,
      ),
    };
    const line = whatIfLines(current, withoutFloors, 'condominium', titles(input)).at(-1)!;
    expect(line).toMatch(new RegExp(`^As an office: Design A: no floors \\(${M}[\\d,]+${N}m²\\): the open-space minimum is 10% of the plot instead of 30%\\.$`));
    expect(line).not.toContain('up to 0');
  });

  it('AC-121 gives no "because" clause when the reason cannot be worked out', () => {
    // Without the plot's ground area and the cap step, there is nothing to explain the match with.
    const stripped = (input: EvaluateInput): string => {
      const { current, set } = setFor(input);
      const results = set.results.map((entry) =>
        entry.variant.kind === 'type' && entry.result.status === 'ok'
          ? {
              ...entry,
              result: altered(entry.result, (copy) => {
                for (const regime of ['A', 'B'] as const) {
                  const envelope = copy.regimes[regime].envelope;
                  envelope.stages = envelope.stages?.filter((stage) => stage.id !== 'plot' && stage.id !== 'far-cap');
                }
              }),
            }
          : entry,
      );
      return whatIfLines(current, { ...set, results }, input.buildingType).at(-1)!;
    };
    expect(stripped(example('corner', 'condominium'))).toBe('As an office: the same here.');
    expect(stripped(example('regular', 'condominium'))).toBe('As an office: nearly the same here.');
  });

  it('AC-121 says "nearly the same" and names the mid-rise limit for the "Regular plot" condominium', () => {
    expect(linesFor(example('regular', 'condominium')).at(-1)).toBe(
      `As an office: nearly the same here, because a mid-rise building must stay under 10,000${N}m².`,
    );
  });

  it('AC-121 says "the same here" for the "Corner plot" and gives the reason it reads from the design', () => {
    const line = linesFor(example('corner', 'condominium')).at(-1)!;
    expect(line).toMatch(/^As an office: the same here, because the 3.m setbacks already leave about \d+% of the plot open\.$/);
  });

  it('AC-121 says Design A already leaves open space when neither a cap nor the setbacks explain the match', () => {
    const line = linesFor(p1([12], 'condominium', [35, 35])).at(-1)!;
    expect(line).toMatch(/^As an office: the same here, because Design A already leaves about \d+% of the plot open\.$/);
  });

  it('AC-121 says no design can be built when neither type gives any design floors', () => {
    const input = p1([12], 'condominium', [22, 22]);
    expect(ok(input).regimes.A.design.floors).toHaveLength(0);
    expect(linesFor(input).at(-1)).toBe('As an office: the same here, because no design can be built on this plot.');
  });

  it('AC-119 leaves out the type line when the other type has no result', () => {
    const input = p1([8], 'office');
    const { current, set } = setFor(input);
    const roadOnly: WhatIfSet = { ...set, results: set.results.filter((r) => r.variant.kind === 'road') };
    expect(whatIfLines(current, roadOnly, 'office').filter((line) => line.startsWith('As '))).toEqual([]);
  });

  it('AC-119 never produces a line for a variant that is not a valid result', () => {
    const input = p1([8], 'office');
    const { current, set } = setFor(input);
    const invalid: WhatIfSet = { ...set, results: set.results.map((r) => ({ ...r, result: { status: 'invalid', issues: [] } as unknown as EvaluateResult })) };
    expect(whatIfLines(current, invalid, 'office')).toEqual([]);
  });
});

/** The index of the widest road, the first on a tie, written out here on purpose so a change in the engine's rule fails. */
function governing(roads: readonly RoadInput[]): number {
  return roads.reduce((best, road, i) => (road.widthM > roads[best]!.widthM ? i : best), 0);
}

describe('every line is what the engine then shows (AC-122)', () => {
  const scenarios: [string, EvaluateInput][] = [
    ['P1 office on 8 m', p1([8], 'office')],
    ['P1 office on 6 m', p1([6], 'office')],
    ['P1 condominium on 8 m', p1([8], 'condominium')],
    ['P1 condominium on 12 m', p1([12], 'condominium')],
    ['P1 office on 12 m', p1([12], 'office')],
    ['P1 office, two roads of 8 m', p1([8, 8], 'office')],
    ['P1 condominium, two roads of 8 m on unequal sides', twoRoads([8, 8], 'condominium')],
    ['P1 condominium, two roads of 8 m and 9 m on unequal sides', twoRoads([8, 9], 'condominium')],
    ['P1 condominium, roads of 7 m and 9 m', p1([7, 9], 'condominium')],
    ['Regular plot condominium', example('regular', 'condominium')],
    ['Corner plot condominium', example('corner', 'condominium')],
    ['Corner plot office', example('corner', 'office')],
    ['Narrow road condominium', example('narrow', 'condominium')],
    ['Narrow road office', example('narrow', 'office')],
  ];

  for (const [name, input] of scenarios) {
    it(`AC-122 ${name}: applying each line's change gives the figures it states`, () => {
      const lines = linesFor(input);
      const current = ok(input);
      const nowAllowed = plotFloorAreaLimit(current, input.buildingType).m2!;
      const other: BuildingType = input.buildingType === 'office' ? 'condominium' : 'office';
      for (const line of lines) {
        const road = /^(?:On a|Road (\d+) at) (\d+).m(?: road)?: (.*)$/.exec(line);
        if (road) {
          // With two roads the line names the governing one; with one road it says "On a ... road".
          if (input.roads.length > 1) expect(road[1]).toBe(String(governing(input.roads) + 1));
          else expect(road[1]).toBeUndefined();
          const roads = input.roads.map((r, i) => (i === governing(input.roads) ? { ...r, widthM: Number(road[2]) } : r));
          const after = ok({ ...input, roads });
          const allowed = plotFloorAreaLimit(after, input.buildingType).m2!;
          if (road[3]!.startsWith('up to')) {
            expect(line).toBe(`${road[1] === undefined ? `On a ${road[2]}${N}m road` : `Road ${road[1]} at ${road[2]}${N}m`}: up to ${formatArea(allowed)} (now ${formatArea(nowAllowed)}).`);
          } else {
            const design = /Design ([AB]) would pass, with ([\d,]+).m²/.exec(road[3]!)!;
            const regime = after.regimes[design[1] as 'A' | 'B'];
            expect(designVerdict(regime.design, regime.envelope.buildable, input.buildingType).pass).toBe(true);
            expect(formatArea(regime.design.totalFloorAreaM2)).toBe(`${design[2]}${N}m²`);
            const before = current.regimes[design[1] as 'A' | 'B'];
            expect(designVerdict(before.design, before.envelope.buildable, input.buildingType).pass).toBe(false);
          }
        } else {
          const after = ok({ ...input, buildingType: other });
          const allowed = plotFloorAreaLimit(after, other).m2!;
          const design = /Design ([AB]) up to ([\d,]+).m²/.exec(line);
          if (design) {
            expect(Math.round(allowed)).toBe(Math.round(nowAllowed));
            expect(formatArea(after.regimes[design[1] as 'A' | 'B'].design.totalFloorAreaM2)).toBe(`${design[2]}${N}m²`);
          } else if (/up to/.test(line)) {
            expect(line).toContain(`up to ${formatArea(allowed)}`);
          } else {
            expect(Math.round(allowed)).toBe(Math.round(nowAllowed));
          }
        }
      }
      // A line exists for the other type in every scenario here, so the loop above checked at least one figure.
      expect(lines.some((line) => line.startsWith('As '))).toBe(true);
    });
  }
});

describe('lines after the result changes (AC-123)', () => {
  const earlier = ['Road 1 at 12 m: up to 16,000 m² (now 5,000 m²).', 'As a condominium: up to 16,000 m² (+11,000 m²): a condominium has no 5,000 m² cap on a road under 12 m.'];

  it('AC-123 keeps the earlier lines, marked as pending, after a road width or plot change', () => {
    expect(linesAfterResultChange(earlier, 'office', 'office')).toEqual({ lines: earlier, pending: true });
  });

  it('AC-123 clears the earlier lines at once after the building type changes', () => {
    expect(linesAfterResultChange(earlier, 'office', 'condominium')).toEqual({ lines: [], pending: false });
    expect(linesAfterResultChange(earlier, 'condominium', 'office')).toEqual({ lines: [], pending: false });
  });

  it('AC-123 shows nothing, and nothing pending, when there were no earlier lines or no earlier result', () => {
    expect(linesAfterResultChange([], 'office', 'office')).toEqual({ lines: [], pending: false });
    expect(linesAfterResultChange(earlier, null, 'office')).toEqual({ lines: [], pending: false });
  });
});
