// PolygonOps over clipper2-ts. Clipper works on integer coordinates, so metres are scaled to millimetres.
import {
  EndType,
  FillRule,
  JoinType,
  area as pathArea,
  difference,
  inflatePaths,
  intersect,
  union,
} from 'clipper2-ts';
import type { Path64, Paths64 } from 'clipper2-ts';
import type { XY } from './local-plane';
import { orientCcw } from './kernel';
import type { Path } from './kernel';
import type { PolygonOps, Shape } from './polygon-ops';

const MM = 1000;
const HALF_PLANE_REACH_M = 20_000;

function toPath64(path: Path): Path64 {
  return path.map((p) => ({ x: Math.round(p.x * MM), y: Math.round(p.y * MM) }));
}

function toShape(paths: Paths64): Shape {
  const out: XY[][] = [];
  for (const path of paths) {
    if (path.length >= 3) out.push(path.map((p) => ({ x: p.x / MM, y: p.y / MM })));
  }
  return out;
}

function toPaths64(shape: Shape): Paths64 {
  return shape.map(toPath64);
}

export const clipper2Ops: PolygonOps = {
  fromRing(ring) {
    return [orientCcw(ring)];
  },
  union(a, b) {
    return toShape(union(toPaths64(a), toPaths64(b), FillRule.NonZero));
  },
  intersection(a, b) {
    if (a.length === 0 || b.length === 0) return [];
    return toShape(intersect(toPaths64(a), toPaths64(b), FillRule.NonZero));
  },
  difference(a, b) {
    if (a.length === 0) return [];
    if (b.length === 0) return a;
    return toShape(difference(toPaths64(a), toPaths64(b), FillRule.NonZero));
  },
  area(shape) {
    let sum = 0;
    for (const path of toPaths64(shape)) sum += pathArea(path);
    return sum / (MM * MM);
  },
  erode(shape, t) {
    if (shape.length === 0) return [];
    if (t === 0) return shape;
    return toShape(inflatePaths(toPaths64(shape), -t * MM, JoinType.Miter, EndType.Polygon));
  },
  band(a, b, depth) {
    // An open two-point path offset with round ends is a capsule; its overlap with the plot is the road band.
    const out = inflatePaths([toPath64([a, b])], depth * MM, JoinType.Round, EndType.Round);
    return toShape(out);
  },
  halfPlane(origin, normal, c) {
    const L = HALF_PLANE_REACH_M;
    const ux = normal.y;
    const uy = -normal.x;
    const at = (along: number, across: number): XY => ({
      x: origin.x + ux * along + normal.x * across,
      y: origin.y + uy * along + normal.y * across,
    });
    // Counter-clockwise: along the line, then away from it on the interior side.
    return [[at(-L, c), at(L, c), at(L, c + L), at(-L, c + L)]];
  },
};
