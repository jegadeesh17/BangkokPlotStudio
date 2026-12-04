// Suggests which plot edge faces the road, from the road lines in the map tiles. Pure geometry: it never touches the map,
// and the rules engine is not involved. The result is a convenience the user confirms by typing the width (SPEC S13).
import type { LngLat, Ring } from '../rules';
import type { Store } from './store';

/** A mapped road centreline as a chain of points. */
export type RoadLine = readonly LngLat[];

/** Asks for the road lines that meet a bounding box, given as [southwest, northeast]. Basemap.roadLines is one. */
export type RoadLineSource = (bounds: readonly [LngLat, LngLat]) => readonly RoadLine[];

/** An edge counts as facing a road when its midpoint is at most this far from the road line. */
export const SUGGEST_MAX_DISTANCE_M = 25;
/** ... and its direction is at most this many degrees off the road's (modulo 180). */
export const SUGGEST_MAX_ANGLE_DEG = 20;
/** Road lines are asked for over the plot's bounding box grown by this much, so a road just outside it still counts. */
const QUERY_PADDING_M = 30;

// Flat approximation around one latitude: metres per degree of longitude (times cos latitude) and of latitude.
const M_PER_DEG_LNG = 111_320;
const M_PER_DEG_LAT = 110_574;

type Metres = readonly [x: number, y: number];

function projector(originLat: number, origin: LngLat): (p: LngLat) => Metres {
  const kx = M_PER_DEG_LNG * Math.cos((originLat * Math.PI) / 180);
  return (p) => [(p[0] - origin[0]) * kx, (p[1] - origin[1]) * M_PER_DEG_LAT];
}

function distanceToSegment(p: Metres, a: Metres, b: Metres): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const lengthSq = dx * dx + dy * dy;
  const t = lengthSq === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / lengthSq));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

/** The angle between two directions as lines, in degrees from 0 to 90 (a line has no forward or backward). */
function lineAngleDeg(ux: number, uy: number, vx: number, vy: number): number {
  const cos = Math.abs(ux * vx + uy * vy) / (Math.hypot(ux, uy) * Math.hypot(vx, vy));
  return (Math.acos(Math.min(1, cos)) * 180) / Math.PI;
}

/**
 * Every plot edge that meets both thresholds against some road segment, nearest first and then by lower edge index.
 * Edge i runs from plot[i] to plot[(i + 1) % n]; its distance is the midpoint's distance to the nearest road segment that
 * is also close enough in direction. A plot with fewer than three corners, or no road lines, gives [].
 */
export function qualifyingEdges(plot: Ring, roads: readonly RoadLine[]): { edgeIndex: number; distanceM: number }[] {
  if (plot.length < 3 || roads.length === 0) return [];
  const toMetres = projector(plot[0][1], plot[0]);
  const found: { edgeIndex: number; distanceM: number }[] = [];
  plot.forEach((from, edgeIndex) => {
    const a = toMetres(from);
    const b = toMetres(plot[(edgeIndex + 1) % plot.length]);
    const ex = b[0] - a[0];
    const ey = b[1] - a[1];
    if (ex === 0 && ey === 0) return;
    const mid: Metres = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    let nearest = Infinity;
    for (const line of roads) {
      for (let i = 0; i + 1 < line.length; i++) {
        const c = toMetres(line[i]);
        const d = toMetres(line[i + 1]);
        const rx = d[0] - c[0];
        const ry = d[1] - c[1];
        if (rx === 0 && ry === 0) continue;
        if (lineAngleDeg(ex, ey, rx, ry) > SUGGEST_MAX_ANGLE_DEG) continue;
        const distance = distanceToSegment(mid, c, d);
        if (distance <= SUGGEST_MAX_DISTANCE_M && distance < nearest) nearest = distance;
      }
    }
    if (nearest !== Infinity) found.push({ edgeIndex, distanceM: nearest });
  });
  return found.sort((x, y) => x.distanceM - y.distanceM || x.edgeIndex - y.edgeIndex);
}

/** The index of the edge to suggest as the road edge, or null when none qualifies or there are no road lines. */
export function suggestRoadEdge(plot: Ring, roads: readonly RoadLine[]): number | null {
  return qualifyingEdges(plot, roads)[0]?.edgeIndex ?? null;
}

/** The plot's bounding box grown by the query padding, as [southwest, northeast]. */
export function paddedBounds(plot: Ring): [LngLat, LngLat] {
  const lngs = plot.map((p) => p[0]);
  const lats = plot.map((p) => p[1]);
  const south = Math.min(...lats);
  const north = Math.max(...lats);
  const padLat = QUERY_PADDING_M / M_PER_DEG_LAT;
  const padLng = QUERY_PADDING_M / (M_PER_DEG_LNG * Math.cos((((south + north) / 2) * Math.PI) / 180));
  return [
    [Math.min(...lngs) - padLng, south - padLat],
    [Math.max(...lngs) + padLng, north + padLat],
  ];
}

/**
 * Suggests a road edge once, on the store change where the user closes a drawn plot with no road chosen. It never runs again
 * for that plot, so a later drag cannot replace the user's edges (AC-65), and it never sets a width (AC-61, AC-64).
 * A plot that is loaded whole (an example, or a shared link) arrives closed with its own roads, or with none by design, and
 * is left as it came (AC-71, AC-77). Closing a drawn plot keeps the vertex list the user drew, while loading a plot replaces
 * it, so an unchanged list tells the two apart. Returns the unsubscribe function.
 */
export function watchPlotClose(store: Store, roadLines: RoadLineSource): () => void {
  let { closed: wasClosed, vertices: wasVertices } = store.getState().editor;
  return store.subscribe(() => {
    const { closed, vertices, roads } = store.getState().editor;
    const justClosed = closed && !wasClosed && vertices === wasVertices;
    wasClosed = closed;
    wasVertices = vertices;
    if (!justClosed || roads.length > 0) return;
    let lines: readonly RoadLine[];
    try {
      lines = roadLines(paddedBounds(vertices));
    } catch (error) {
      // A failed tile query only loses the suggestion; it must not break closing the plot.
      console.warn('Road lines could not be read from the map; no road edge suggested', error);
      return;
    }
    const edgeIndex = suggestRoadEdge(vertices, lines);
    if (edgeIndex !== null) store.dispatch({ type: 'suggestRoadEdge', edgeIndex });
  });
}
