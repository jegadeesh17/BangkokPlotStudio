import { describe, expect, it } from 'vitest';
import {
  A_MAX_FLOORS,
  A_SETBACK_M,
  B_SETBACK_M,
  buildRuleLines,
  buildingLineM,
  heightPlaneLimitM,
  qualifiesForTower,
  requiredOpenSpaceM2,
  requiredTowerRoadWidthM,
} from './regulations';
import { footprintCapM2, slimPlateAreaM2 } from './designs';

describe('road building line (AC-16 to AC-19)', () => {
  it('AC-16: an 8 m road puts the line 6 m from the centreline, 2 m inside the road edge', () => {
    expect(buildingLineM(8)).toBe(2);
  });
  it('AC-17: a 12 m road puts the line 1.2 m from the road boundary', () => {
    expect(buildingLineM(12)).toBeCloseTo(1.2, 12);
  });
  it('AC-18: a 24 m road puts the line 2 m from the road boundary', () => {
    expect(buildingLineM(24)).toBe(2);
  });
  it('AC-19: 10 m and 20 m roads sit inside the inclusive 10 to 20 m band', () => {
    expect(buildingLineM(10)).toBe(1);
    expect(buildingLineM(20)).toBe(2);
  });
  it('is continuous with the 6 m-from-centreline rule just under 10 m, and 20 m just above', () => {
    expect(buildingLineM(9.99)).toBeCloseTo(6 - 9.99 / 2, 12);
    expect(buildingLineM(20.01)).toBe(2);
    expect(buildingLineM(2)).toBe(5);
  });
});

describe('height plane (AC-20)', () => {
  it('w = 12, d = 6 gives 36 m', () => {
    expect(heightPlaneLimitM(12, 6)).toBe(36);
  });
  it('is 2 x (w + d) elsewhere, and drops behind the road line', () => {
    expect(heightPlaneLimitM(6, 3)).toBe(18);
    expect(heightPlaneLimitM(12, -4)).toBe(16);
  });
});

describe('floor area, open space and footprint (AC-13 to AC-15)', () => {
  it('AC-14: F = 16,000 on 2,000 m2 needs 640 m2 open space, allows a 1,360 m2 footprint, 320 m2 permeable', () => {
    expect(requiredOpenSpaceM2(2000, 16000)).toBe(640);
    expect(footprintCapM2(2000, 16000)).toBe(1360);
    expect(0.5 * requiredOpenSpaceM2(2000, 16000)).toBe(320);
  });
  it('AC-15: F = 9,800 on 2,000 m2 needs 600 m2 open space and allows a 1,400 m2 footprint', () => {
    expect(requiredOpenSpaceM2(2000, 9800)).toBe(600);
    expect(footprintCapM2(2000, 9800)).toBe(1400);
  });
});

describe('Design B slim plate constants (ADR-0016)', () => {
  it('is half the allowed footprint, clamped to 400 to 1,500 m2, never above the allowed footprint', () => {
    expect(slimPlateAreaM2(1064)).toBe(532);
    expect(slimPlateAreaM2(600)).toBe(400);
    expect(slimPlateAreaM2(5000)).toBe(1500);
    expect(slimPlateAreaM2(300)).toBe(300);
  });
});

describe('regime constants', () => {
  it('S7: Design A has at most 7 floors of 3 m, under 23 m, with a 3 m setback; B has 6 m', () => {
    expect(A_MAX_FLOORS * 3).toBeLessThan(23);
    expect(A_SETBACK_M).toBe(3);
    expect(B_SETBACK_M).toBe(6);
  });
});

describe('rule lines (AC-13, AC-21)', () => {
  it('lists all nine rules with a limit and a source, and the P1 values', () => {
    const lines = buildRuleLines(2000, [12]);
    expect(lines.map((l) => l.id)).toEqual([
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
    for (const line of lines) {
      expect(line.limit.length).toBeGreaterThan(0);
      expect(line.source.document.length).toBeGreaterThan(0);
      expect(line.source.clause.length).toBeGreaterThan(0);
    }
    const byId = Object.fromEntries(lines.map((l) => [l.id, l]));
    expect(byId.far!.valueForPlot).toBe(16000);
    expect(byId['open-space']!.valueForPlot).toBe(640);
    expect(byId['building-line']!.valueForPlot).toBeCloseTo(1.2, 12);
  });
  it('leaves the road-dependent value empty until a road is chosen, and uses the largest line for several roads', () => {
    expect(buildRuleLines(2000, []).find((l) => l.id === 'building-line')!.valueForPlot).toBeNull();
    expect(buildRuleLines(2000, [8, 16]).find((l) => l.id === 'building-line')!.valueForPlot).toBe(2);
  });
});

describe('tower access rule (AC-34, AC-35, AC-36)', () => {
  it('needs a 10 m road up to 30,000 m2 and an 18 m road above it', () => {
    expect(requiredTowerRoadWidthM(30000)).toBe(10);
    expect(requiredTowerRoadWidthM(30001)).toBe(18);
  });
  it('needs a 12 m side (within 1 cm) on a wide enough road', () => {
    expect(qualifiesForTower({ widthM: 10, lengthM: 12 })).toBe(true);
    expect(qualifiesForTower({ widthM: 10, lengthM: 11.995 })).toBe(true);
    expect(qualifiesForTower({ widthM: 10, lengthM: 11.9 })).toBe(false);
    expect(qualifiesForTower({ widthM: 9.9, lengthM: 40 })).toBe(false);
    expect(qualifiesForTower({ widthM: 12, lengthM: 40 }, 40000)).toBe(false);
    expect(qualifiesForTower({ widthM: 18, lengthM: 40 }, 40000)).toBe(true);
  });
  it('the footprint cap uses the same open-space rule as the checklist', () => {
    expect(footprintCapM2(2000, 16000)).toBe(2000 - requiredOpenSpaceM2(2000, 16000));
  });
});
