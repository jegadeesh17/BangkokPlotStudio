import { describe, expect, it } from 'vitest';
import { evaluate, parseRoadWidth } from './index';
import { areaOfM2, expectOk, p1, rectangle, run } from './test-helpers';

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

describe('index exports', () => {
  it('exposes evaluate and parseRoadWidth', () => {
    expect(typeof evaluate).toBe('function');
    expect(parseRoadWidth('12')).toEqual({ ok: true, widthM: 12 });
  });

  it('AC-12: the engine only knows the condominium building type', () => {
    const input = { plot: rectangle(40, 50), roads: [{ edgeIndex: 0, widthM: 12 }], buildingType: 'condominium' as const };
    expect(evaluate(input).status).toBe('ok');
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
