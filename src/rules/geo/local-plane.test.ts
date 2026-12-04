import { describe, expect, it } from 'vitest';
import { createPlane } from './local-plane';
import { signedArea } from './kernel';

describe('local tangent plane (AC-03)', () => {
  const origin = [100.5635, 13.7295] as const;
  const plane = createPlane(origin);

  it('maps the origin to (0, 0)', () => {
    const p = plane.toLocal(origin);
    expect(p.x).toBeCloseTo(0, 9);
    expect(p.y).toBeCloseTo(0, 9);
  });

  it('round-trips longitude/latitude to well under a millimetre', () => {
    const p = plane.toLngLat({ x: 123.456, y: -78.9 });
    const back = plane.toLocal(p);
    expect(back.x).toBeCloseTo(123.456, 6);
    expect(back.y).toBeCloseTo(-78.9, 6);
  });

  it('uses the ellipsoid radii at 13.73 N: about 110.6 km per degree of latitude, 108.1 km of longitude', () => {
    const north = plane.toLocal([origin[0], origin[1] + 1]);
    const east = plane.toLocal([origin[0] + 1, origin[1]]);
    expect(north.y).toBeGreaterThan(110_600);
    expect(north.y).toBeLessThan(110_700);
    expect(east.x).toBeGreaterThan(108_100);
    expect(east.x).toBeLessThan(108_200);
  });

  it('measures a 40 m x 50 m rectangle as 2,000 m2 within 0.5%', () => {
    const pts = [
      { x: -20, y: -25 },
      { x: 20, y: -25 },
      { x: 20, y: 25 },
      { x: -20, y: 25 },
    ].map((p) => plane.toLocal(plane.toLngLat(p)));
    expect(Math.abs(signedArea(pts))).toBeGreaterThan(1990);
    expect(Math.abs(signedArea(pts))).toBeLessThan(2010);
  });
});
