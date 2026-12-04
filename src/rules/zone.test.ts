import { describe, expect, it } from 'vitest';
import { ZONE_OUTLINE } from './zone';
import { expectOk, rectangle, run } from './test-helpers';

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
