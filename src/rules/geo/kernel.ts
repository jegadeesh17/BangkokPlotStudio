// Small hand-written geometry kernel on metre coordinates (ADR-0018). Rings are open (no repeated closing vertex).
import type { XY } from './local-plane';

export type Path = readonly XY[];

/** Geometric tolerance: 1 cm. */
export const GEOM_TOL_M = 0.01;

export function signedArea(ring: Path): number {
  let sum = 0;
  for (let i = 0, n = ring.length; i < n; i++) {
    const a = ring[i]!;
    const b = ring[(i + 1) % n]!;
    sum += a.x * b.y - b.x * a.y;
  }
  return sum / 2;
}

export function ringPerimeter(ring: Path): number {
  let sum = 0;
  for (let i = 0, n = ring.length; i < n; i++) {
    const a = ring[i]!;
    const b = ring[(i + 1) % n]!;
    sum += Math.hypot(b.x - a.x, b.y - a.y);
  }
  return sum;
}

/** Returns the ring counter-clockwise (reversed when it is clockwise). */
export function orientCcw(ring: Path): XY[] {
  return signedArea(ring) < 0 ? [...ring].reverse() : [...ring];
}

function cross(o: XY, a: XY, b: XY): number {
  return (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
}

function sign(v: number): number {
  return v > 0 ? 1 : v < 0 ? -1 : 0;
}

function onSegment(a: XY, b: XY, p: XY): boolean {
  return (
    Math.min(a.x, b.x) <= p.x && p.x <= Math.max(a.x, b.x) && Math.min(a.y, b.y) <= p.y && p.y <= Math.max(a.y, b.y)
  );
}

/** True when the closed segments ab and cd touch or cross. */
export function segmentsIntersect(a: XY, b: XY, c: XY, d: XY): boolean {
  const d1 = sign(cross(a, b, c));
  const d2 = sign(cross(a, b, d));
  const d3 = sign(cross(c, d, a));
  const d4 = sign(cross(c, d, b));
  if (d1 !== d2 && d3 !== d4) return true;
  if (d1 === 0 && onSegment(a, b, c)) return true;
  if (d2 === 0 && onSegment(a, b, d)) return true;
  if (d3 === 0 && onSegment(c, d, a)) return true;
  if (d4 === 0 && onSegment(c, d, b)) return true;
  return false;
}

/**
 * True when any two non-adjacent edges touch or cross, or adjacent edges overlap along a line (a spike).
 * O(n^2): 1,225 pairs at 50 vertices.
 */
export function hasSelfIntersection(ring: Path): boolean {
  const n = ring.length;
  for (let i = 0; i < n; i++) {
    const a = ring[i]!;
    const b = ring[(i + 1) % n]!;
    for (let j = i + 1; j < n; j++) {
      const adjacent = j === i + 1 || (i === 0 && j === n - 1);
      const c = ring[j]!;
      const d = ring[(j + 1) % n]!;
      if (adjacent) {
        // Neighbouring edges share one vertex; they only conflict when they fold back on each other.
        const shared = j === i + 1 ? b : a;
        const farI = j === i + 1 ? a : b;
        const farJ = j === i + 1 ? d : c;
        if (cross(shared, farI, farJ) === 0) {
          const dot = (farI.x - shared.x) * (farJ.x - shared.x) + (farI.y - shared.y) * (farJ.y - shared.y);
          if (dot > 0) return true;
        }
      } else if (segmentsIntersect(a, b, c, d)) {
        return true;
      }
    }
  }
  return false;
}

/** Ray-casting point-in-polygon for one ring (boundary points may fall either way). */
export function pointInRing(p: XY, ring: Path): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i]!;
    const b = ring[j]!;
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

export function pointSegmentDistance(p: XY, a: XY, b: XY): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/** Shortest distance between segments ab and cd (0 when they touch). */
export function segmentSegmentDistance(a: XY, b: XY, c: XY, d: XY): number {
  if (segmentsIntersect(a, b, c, d)) return 0;
  return Math.min(
    pointSegmentDistance(a, c, d),
    pointSegmentDistance(b, c, d),
    pointSegmentDistance(c, a, b),
    pointSegmentDistance(d, a, b),
  );
}

/** A directed line with its inward unit normal: `distance(p)` is how far p lies on the interior side. */
export interface Line {
  origin: XY;
  normal: XY;
}

export function signedDistance(line: Line, p: XY): number {
  return (p.x - line.origin.x) * line.normal.x + (p.y - line.origin.y) * line.normal.y;
}

/** Area of a ring clipped to the half-plane {p : distance(p) >= c} (Sutherland-Hodgman; area only). Signed. */
export function ringAreaAbove(ring: Path, line: Line, c: number): number {
  const out: XY[] = [];
  const n = ring.length;
  for (let i = 0; i < n; i++) {
    const a = ring[i]!;
    const b = ring[(i + 1) % n]!;
    const da = signedDistance(line, a) - c;
    const db = signedDistance(line, b) - c;
    if (da >= 0) out.push(a);
    if ((da >= 0) !== (db >= 0)) {
      const t = da / (da - db);
      out.push({ x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) });
    }
  }
  return out.length < 3 ? 0 : signedArea(out);
}

/** Area of a set of paths (outers positive, holes negative) above the half-plane. */
export function pathsAreaAbove(paths: readonly Path[], line: Line, c: number): number {
  let sum = 0;
  for (const ring of paths) sum += ringAreaAbove(ring, line, c);
  return sum;
}

/** Smallest and largest `distance` over all vertices, or null for no vertices. */
export function distanceRange(paths: readonly Path[], line: Line): { min: number; max: number } | null {
  let min = Infinity;
  let max = -Infinity;
  for (const ring of paths) {
    for (const p of ring) {
      const d = signedDistance(line, p);
      if (d < min) min = d;
      if (d > max) max = d;
    }
  }
  return min <= max ? { min, max } : null;
}

/** Removes consecutive vertices closer than `tol` (and a last vertex too close to the first). */
export function dedupeRing(ring: Path, tol = GEOM_TOL_M): XY[] {
  const out: XY[] = [];
  for (const p of ring) {
    const prev = out[out.length - 1];
    if (!prev || Math.hypot(p.x - prev.x, p.y - prev.y) >= tol) out.push(p);
  }
  while (out.length > 1 && Math.hypot(out[0]!.x - out[out.length - 1]!.x, out[0]!.y - out[out.length - 1]!.y) < tol) {
    out.pop();
  }
  return out;
}
