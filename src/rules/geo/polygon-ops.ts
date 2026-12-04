// The seam between the engine and the polygon library: everything the engine needs from boolean and offset
// operations. The live adapter is clipper2-ops.ts; swapping the library means rewriting only that file.
import type { MultiPolygon, Ring } from '../types';
import type { LocalPlane, XY } from './local-plane';
import { pointInRing, ringPerimeter, signedArea } from './kernel';
import type { Path } from './kernel';

/**
 * A set of polygons as paths: outer boundaries wound counter-clockwise, holes clockwise. Opaque to callers except
 * through `PolygonOps`. An empty array is the empty shape.
 */
export type Shape = readonly (readonly XY[])[];

export interface PolygonOps {
  /** Shape of one simple ring (any winding), in metres. */
  fromRing(ring: Path): Shape;
  union(a: Shape, b: Shape): Shape;
  intersection(a: Shape, b: Shape): Shape;
  difference(a: Shape, b: Shape): Shape;
  /** Area in square metres. */
  area(shape: Shape): number;
  /** Shrinks every boundary inward by `t` metres, with mitred corners. */
  erode(shape: Shape, t: number): Shape;
  /** The band of points within `depth` metres of the segment ab (round ends). */
  band(a: XY, b: XY, depth: number): Shape;
  /** The half-plane {p : (p - origin) . normal >= c} as a large rectangle, for clipping. */
  halfPlane(origin: XY, normal: XY, c: number): Shape;
}

/** Total boundary length of a shape, in metres. */
export function shapePerimeter(shape: Shape): number {
  let sum = 0;
  for (const path of shape) sum += ringPerimeter(path);
  return sum;
}

/**
 * Groups a shape's paths into polygons (each hole goes to the smallest outer path that contains it) and converts
 * them to longitude/latitude with the given plane. Rings are open and keep the shape's winding.
 */
export function shapeToMultiPolygon(shape: Shape, plane: LocalPlane): MultiPolygon {
  const outers: { ring: readonly XY[]; area: number; holes: (readonly XY[])[] }[] = [];
  const holes: (readonly XY[])[] = [];
  for (const path of shape) {
    const area = signedArea(path);
    if (area > 0) outers.push({ ring: path, area, holes: [] });
    else if (area < 0) holes.push(path);
  }
  for (const hole of holes) {
    let best: (typeof outers)[number] | undefined;
    for (const outer of outers) {
      if (pointInRing(hole[0]!, outer.ring) && (!best || outer.area < best.area)) best = outer;
    }
    best?.holes.push(hole);
  }
  const convert = (ring: readonly XY[]): Ring => ring.map((p) => plane.toLngLat(p));
  return outers.map((o) => [convert(o.ring), ...o.holes.map(convert)]);
}
