import { describe, expect, it } from 'vitest';
import { evaluate, parseRoadWidth } from './index';
import { areaOfM2, expectOk, p1, rectangle, run } from './test-helpers';
import type { BuildingType } from './types';

describe('evaluate on plot P1 (40 m x 50 m, 40 m side on a 12 m road)', () => {
  const result = expectOk(p1(12));

  it('AC-03: reports the area as 2,000 m2 within 0.5% (P1 within 10 m2), plus perimeter and edge lengths', () => {
    expect(Math.abs(result.plot.areaM2 - 2000)).toBeLessThan(10);
    expect(result.plot.areaM2).toBeCloseTo(2000, 4);
    expect(result.plot.perimeterM).toBeCloseTo(180, 4);
    expect(result.plot.edgeLengthsM.map((v) => Math.round(v * 1000) / 1000)).toEqual([40, 50, 40, 50]);
    expect(result.plot.outsideZone).toBe(false);
  });

  it('AC-13: the maximum total floor area shown is 16,000 m2', () => {
    const far = result.rules.find((r) => r.id === 'far')!;
    expect(far.valueForPlot).toBeCloseTo(16000, 3);
    expect(far.unit).toBe('m2');
  });

  it('AC-14: open space at full floor area is 640 m2', () => {
    expect(result.rules.find((r) => r.id === 'open-space')!.valueForPlot).toBeCloseTo(640, 3);
  });

  it('AC-17: the road building line shown is 1.2 m for a 12 m road', () => {
    expect(result.rules.find((r) => r.id === 'building-line')!.valueForPlot).toBeCloseTo(1.2, 9);
  });

  it('AC-21: every rule appears with a limit, a value or null, a unit and a source document', () => {
    expect(result.rules.map((r) => r.id)).toEqual([
      'far',
      'open-space',
      'open-space-definition',
      'permeable',
      'building-line',
      'height-plane',
      'mid-rise',
      'tower',
      'tower-access',
    ]);
    for (const rule of result.rules) {
      expect(rule.label).not.toBe('');
      expect(rule.limit).not.toBe('');
      expect(rule.source.document).not.toBe('');
      expect(['m', 'm2', 'ratio', 'percent']).toContain(rule.unit);
    }
  });

  it('AC-22 and AC-28: both regimes come back with an envelope and a design', () => {
    expect(areaOfM2(result.regimes.A.envelope.setbackOutline)).toBeCloseTo(1496, 3);
    expect(areaOfM2(result.regimes.B.envelope.setbackOutline)).toBeCloseTo(1064, 3);
    expect(result.regimes.A.design.id).toBe('A');
    expect(result.regimes.B.design.id).toBe('B');
    expect(result.regimes.A.envelope.regime).toBe('A');
    expect(result.regimes.B.envelope.regime).toBe('B');
  });

  it('returns plain, JSON-safe data in longitude/latitude (no metric plane leaks out)', () => {
    const roundTrip = JSON.parse(JSON.stringify(result));
    expect(roundTrip).toEqual(result);
    for (const block of result.regimes.B.envelope.blocks) {
      for (const polygon of block.footprint) {
        for (const ring of polygon) {
          for (const [lng, lat] of ring) {
            expect(lng).toBeGreaterThan(100.56);
            expect(lng).toBeLessThan(100.57);
            expect(lat).toBeGreaterThan(13.72);
            expect(lat).toBeLessThan(13.74);
          }
        }
      }
    }
  });
});

describe('envelope stages in the result (AC-51 to AC-55)', () => {
  it('an ok result always carries the five stages for both regimes, for both building types, buildable or not', () => {
    const plots = [rectangle(40, 50), rectangle(5, 400), rectangle(14, 150)];
    for (const plot of plots) {
      for (const type of ['condominium', 'office'] as BuildingType[]) {
        const result = expectOk(run(plot, [{ edgeIndex: 0, widthM: 12 }], type));
        for (const id of ['A', 'B'] as const) {
          const stages = result.regimes[id].envelope.stages;
          expect(stages?.map((s) => s.id)).toEqual(['plot', 'building-line', 'setbacks', 'height-plane', 'far-cap']);
          expect(stages?.[4]?.blocks).toEqual(result.regimes[id].envelope.blocks);
        }
      }
    }
  });

  it('a result that is not ok has no envelope and so no stages', () => {
    expect(JSON.stringify(run(rectangle(40, 50), []))).not.toContain('stages');
  });
});

describe('index exports', () => {
  it('exposes evaluate and parseRoadWidth', () => {
    expect(typeof evaluate).toBe('function');
    expect(parseRoadWidth('12')).toEqual({ ok: true, widthM: 12 });
  });

  it('AC-40: the engine accepts both building types', () => {
    const input = { plot: rectangle(40, 50), roads: [{ edgeIndex: 0, widthM: 12 }] };
    expect(evaluate({ ...input, buildingType: 'condominium' }).status).toBe('ok');
    expect(evaluate({ ...input, buildingType: 'office' }).status).toBe('ok');
  });

  it('a building type from outside the typed code does not throw and is treated as a condominium', () => {
    const input = { plot: rectangle(40, 50), roads: [{ edgeIndex: 0, widthM: 12 }] };
    const odd = evaluate({ ...input, buildingType: 'hotel' as unknown as 'office' });
    expect(JSON.stringify(odd)).toBe(JSON.stringify(evaluate({ ...input, buildingType: 'condominium' })));
  });
});

describe('result statuses', () => {
  it('AC-08: a valid plot without a road is needs-road', () => {
    expect(run(rectangle(40, 50), []).status).toBe('needs-road');
  });
  it('AC-37: the result changes when the road width, road edge or vertices change', () => {
    const a = JSON.stringify(run(rectangle(40, 50), [{ edgeIndex: 0, widthM: 12 }]));
    const b = JSON.stringify(run(rectangle(40, 50), [{ edgeIndex: 0, widthM: 14 }]));
    const c = JSON.stringify(run(rectangle(40, 50), [{ edgeIndex: 1, widthM: 12 }]));
    const d = JSON.stringify(run(rectangle(40, 51), [{ edgeIndex: 0, widthM: 12 }]));
    expect(new Set([a, b, c, d]).size).toBe(4);
  });
});

describe('building type in the result (AC-43, AC-46, AC-47)', () => {
  it('AC-47: a condominium result has no office-floor-area rule line or checklist line and 30% open space', () => {
    const ok = expectOk(p1(12, 'condominium'));
    expect(ok.rules.some((r) => r.id === 'office-floor-area')).toBe(false);
    expect(ok.rules.find((r) => r.id === 'open-space')!.limit).toBe('max(30% of plot, 4% of floor area)');
    for (const r of [ok.regimes.A, ok.regimes.B]) {
      expect(r.design.checklist.some((c) => c.ruleId === 'office-floor-area')).toBe(false);
    }
  });

  it('AC-43: an office result shows the 10% rule with its source and the office-floor-area rule line', () => {
    const ok = expectOk(p1(12, 'office'));
    const open = ok.rules.find((r) => r.id === 'open-space')!;
    expect(open.limit).toBe('max(10% of plot, 4% of floor area)');
    expect(open.source.clause).toContain('Clause 52');
    expect(open.valueForPlot).toBeCloseTo(640, 3);
    expect(ok.rules.find((r) => r.id === 'office-floor-area')!.limit).toContain('(rail-station exception not checked)');
  });

  it('a needs-road office result still lists the office rule line', () => {
    const result = run(rectangle(40, 50), [], 'office');
    expect(result.status).toBe('needs-road');
    if (result.status === 'needs-road') expect(result.rules.some((r) => r.id === 'office-floor-area')).toBe(true);
  });

  it('AC-46: both checklists of an office on a 12 m road carry a passing office-floor-area line', () => {
    const ok = expectOk(p1(12, 'office'));
    for (const r of [ok.regimes.A, ok.regimes.B]) {
      const lines = r.design.checklist.filter((c) => c.ruleId === 'office-floor-area');
      expect(lines).toHaveLength(1);
      expect(lines[0]).toMatchObject({ required: { comparator: '>=', value: 12, unit: 'm' }, achieved: { value: 12, unit: 'm' }, pass: true });
    }
  });
});

describe('awkward plots (AC-83, AC-84)', () => {
  const types: BuildingType[] = ['condominium', 'office'];

  it.each(types)('AC-83: a 5 m x 400 m plot with its 5 m side on the road has no buildable area in either regime (%s)', (type) => {
    const result = expectOk(run(rectangle(5, 400), [{ edgeIndex: 0, widthM: 12 }], type));
    for (const regime of [result.regimes.A, result.regimes.B]) {
      expect(regime.envelope.buildable).toBe(false);
      expect(regime.envelope.blocks).toEqual([]);
      expect(regime.design.floors).toEqual([]);
      expect(regime.design.totalFloorAreaM2).toBe(0);
      expect(regime.design.pass).toBe(false);
    }
  });

  it.each(types)('AC-84: a 14 m x 150 m plot on a 12 m road gets a Design A and a too-small Design B (%s)', (type) => {
    const result = expectOk(run(rectangle(14, 150), [{ edgeIndex: 0, widthM: 12 }], type));
    const { A, B } = result.regimes;
    expect(A.envelope.buildable).toBe(true);
    expect(A.design.floors.length).toBeGreaterThan(0);
    expect(A.design.tooSmallForMinFloor).toBeUndefined();
    // Regime B leaves a 2 m wide strip: buildable ground, but no floor of 400 m2 fits.
    expect(B.envelope.buildable).toBe(true);
    expect(B.design.floors).toEqual([]);
    expect(B.design.tooSmallForMinFloor).toBe(true);
  });

  it('AC-83, AC-84: a plot narrower than the road allows is not an error for any width on the road edge', () => {
    for (const widthM of [2, 6, 12, 40]) {
      for (const type of types) {
        expect(run(rectangle(5, 400), [{ edgeIndex: 0, widthM }], type).status).toBe('ok');
        expect(run(rectangle(14, 150), [{ edgeIndex: 0, widthM }], type).status).toBe('ok');
      }
    }
  });
});
