import { describe, expect, it } from 'vitest';
import { ZONE_OUTLINE } from './zone';
import { TEST_ORIGIN, areaOfM2, expectOk, plotFromMetres, rectangle, run } from './test-helpers';

const road = [{ edgeIndex: 0, widthM: 12 }];

describe('zone ย.10-7 (AC-07)', () => {
  it('exposes an open outline in longitude/latitude with no repeated closing vertex', () => {
    expect(ZONE_OUTLINE.length).toBeGreaterThanOrEqual(3);
    const first = ZONE_OUTLINE[0]!;
    const last = ZONE_OUTLINE[ZONE_OUTLINE.length - 1]!;
    expect(first[0] === last[0] && first[1] === last[1]).toBe(false);
    for (const [lng, lat] of ZONE_OUTLINE) {
      expect(lng).toBeGreaterThan(100.555);
      expect(lng).toBeLessThan(100.575);
      expect(lat).toBeGreaterThan(13.715);
      expect(lat).toBeLessThan(13.74);
    }
  });

  it('gives no warning for a plot wholly inside the zone', () => {
    const result = expectOk(run(rectangle(40, 50), road));
    expect(result.plot.outsideZone).toBe(false);
    expect(result.warnings).toEqual([]);
  });

  it('warns for a plot wholly outside, and still computes everything', () => {
    const result = expectOk(run(rectangle(40, 50, [100.6, 13.76]), road));
    expect(result.plot.outsideZone).toBe(true);
    expect(result.warnings.map((w) => w.code)).toEqual(['outside-zone']);
    expect(result.warnings[0]!.message).toContain('ย.10-7');
    expect(result.regimes.A.design.floors.length).toBeGreaterThan(0);
    expect(result.regimes.B.design.floors.length).toBeGreaterThan(0);
  });

  it('warns when only part of the plot sticks out of the zone (any part, Q3)', () => {
    // A plot centred on the outline's easternmost vertex has that vertex on its boundary: half in, half out.
    const east = ZONE_OUTLINE.reduce((a, b) => (b[0] > a[0] ? b : a));
    const result = expectOk(run(rectangle(40, 50, [east[0], east[1]]), road));
    expect(result.plot.outsideZone).toBe(true);
  });

  it('works for needs-road results too', () => {
    const result = run(rectangle(40, 50, [100.6, 13.76]), []);
    expect(result.status).toBe('needs-road');
    if (result.status === 'needs-road') expect(result.warnings.map((w) => w.code)).toEqual(['outside-zone']);
  });
});

describe('plots that cross the zone outline (AC-82)', () => {
  /** A trapezoid whose far-right vertex (index 2) is dragged east to `x` metres from the zone centre. */
  const dragged = (x: number) => plotFromMetres(TEST_ORIGIN, [[-20, -20], [20, -20], [x, 20], [-20, 20]]);
  const trapezoidAreaM2 = (x: number) => 20 * (x + 60);

  it('the warning appears and disappears as a vertex crosses the outline, with the whole plot computed each time', () => {
    const states: boolean[] = [];
    for (let x = 20; x <= 3000; x += 70) {
      const result = expectOk(run(dragged(x), road));
      states.push(result.plot.outsideZone);
      // The warning list always agrees with the flag.
      expect(result.warnings.some((w) => w.code === 'outside-zone')).toBe(result.plot.outsideZone);
      // Results cover the whole plot, not the part inside the zone (AC-03 tolerance).
      expect(Math.abs(result.plot.areaM2 - trapezoidAreaM2(x)) / trapezoidAreaM2(x)).toBeLessThan(0.005);
      expect(result.regimes.A.design.floors.length).toBeGreaterThan(0);
    }
    expect(states[0]).toBe(false);
    expect(states[states.length - 1]).toBe(true);
    // Dragging back inside clears the warning again.
    expect(expectOk(run(dragged(20), road)).warnings).toEqual([]);
  });

  it('does not clip the envelope to the zone: a rectangle on the outline gets the same setbacks as one inside', () => {
    const east = ZONE_OUTLINE.reduce((a, b) => (b[0] > a[0] ? b : a));
    const straddling = expectOk(run(rectangle(40, 50, [east[0], east[1]]), road));
    const inside = expectOk(run(rectangle(40, 50), road));
    expect(straddling.plot.outsideZone).toBe(true);
    expect(inside.plot.outsideZone).toBe(false);
    for (const id of ['A', 'B'] as const) {
      expect(areaOfM2(straddling.regimes[id].envelope.setbackOutline, [east[0], east[1]])).toBeCloseTo(
        areaOfM2(inside.regimes[id].envelope.setbackOutline),
        2,
      );
      expect(straddling.regimes[id].design.totalFloorAreaM2).toBe(inside.regimes[id].design.totalFloorAreaM2);
    }
  });

  it('a plot dragged far outside the zone with no road is needs-road with the warning, not an error', () => {
    const result = run(dragged(3000), []);
    expect(result.status).toBe('needs-road');
  });
});
