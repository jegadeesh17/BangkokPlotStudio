// Pure state machine for drawing and editing the plot. It knows nothing about the map or the DOM.
import { parseRoadWidth } from '../rules';
import type { LngLat } from '../rules';

export const MAX_VERTICES = 50;
export const MAX_ROADS = 2;
const MIN_VERTICES = 3;

export interface RoadState {
  /** Edge i runs vertex i to vertex (i + 1) % n. */
  edgeIndex: number;
  /** Last valid width in metres, or null while none has been entered. */
  widthM: number | null;
  /** What the user typed, kept so the box shows their input after an error. */
  text: string;
  error: string | null;
  /** True while the edge was picked for the user and they have not yet typed a valid width on it. */
  suggested: boolean;
}

export interface EditorState {
  vertices: readonly LngLat[];
  closed: boolean;
  /** In the order they were chosen; the first is listed first in the panel. */
  roads: readonly RoadState[];
  /** A short message for something the editor refused to do (for example a third road edge). */
  notice: string | null;
  /** Where the pointer is while the ring is still open, for the rubber-band preview line. Null once closed or when it leaves the map. */
  cursor: LngLat | null;
}

export type EditorEvent =
  | { type: 'addVertex'; point: LngLat }
  | { type: 'pointerMove'; point: LngLat | null }
  | { type: 'closePlot' }
  | { type: 'cancelDrawing' }
  | { type: 'moveVertex'; index: number; point: LngLat }
  /** A click on a plot edge: marks it as a road, confirms a suggested road (AC-104), or removes a confirmed road. */
  | { type: 'toggleRoadEdge'; index: number }
  /** The road row's Remove control: removes the road on that edge, suggested or not. */
  | { type: 'removeRoadEdge'; index: number }
  | { type: 'setRoadWidthText'; edgeIndex: number; text: string }
  | { type: 'clearPlot' }
  /** Replaces the whole plot with a closed one, for example an example plot. Ignored when the plot or roads are not valid. */
  | { type: 'loadPlot'; vertices: readonly LngLat[]; roads: readonly { edgeIndex: number; widthM: number | null }[] }
  /** Pre-selects an edge as the road. Ignored unless the plot is closed and has no road yet. */
  | { type: 'suggestRoadEdge'; edgeIndex: number }
  /** Shows a short message in the panel, for example when a shared link could not be opened. The next drawing action clears it. */
  | { type: 'showNotice'; text: string };

export const INITIAL_EDITOR_STATE: EditorState = { vertices: [], closed: false, roads: [], notice: null, cursor: null };

function sameLngLat(a: LngLat, b: LngLat): boolean {
  return a[0] === b[0] && a[1] === b[1];
}

function validPoint(p: LngLat): boolean {
  return Number.isFinite(p[0]) && Number.isFinite(p[1]) && Math.abs(p[0]) <= 180 && Math.abs(p[1]) <= 90;
}

export function editorReducer(state: EditorState, event: EditorEvent): EditorState {
  switch (event.type) {
    case 'addVertex': {
      if (state.closed || !validPoint(event.point)) return state;
      if (state.vertices.length >= MAX_VERTICES) {
        return { ...state, notice: `A plot can have at most ${MAX_VERTICES} points. Close the plot to continue.` };
      }
      const last = state.vertices[state.vertices.length - 1];
      if (last && sameLngLat(last, event.point)) return state;
      return { ...state, vertices: [...state.vertices, event.point], notice: null };
    }

    case 'pointerMove': {
      // Only an open ring with at least one corner has a line to follow the pointer.
      const point = state.closed || state.vertices.length === 0 || (event.point && !validPoint(event.point)) ? null : event.point;
      const same = point === state.cursor || (point !== null && state.cursor !== null && sameLngLat(point, state.cursor));
      return same ? state : { ...state, cursor: point };
    }

    case 'closePlot': {
      if (state.closed) return state;
      if (state.vertices.length < MIN_VERTICES) {
        return { ...state, notice: `A plot needs at least ${MIN_VERTICES} points before it can be closed.` };
      }
      return { ...state, closed: true, notice: null, cursor: null };
    }

    case 'cancelDrawing':
      return state.closed || state.vertices.length === 0 ? state : INITIAL_EDITOR_STATE;

    case 'moveVertex': {
      if (!state.closed || !validPoint(event.point)) return state;
      if (event.index < 0 || event.index >= state.vertices.length) return state;
      const current = state.vertices[event.index];
      if (sameLngLat(current, event.point)) return state;
      const vertices = state.vertices.slice();
      vertices[event.index] = event.point;
      return { ...state, vertices };
    }

    case 'toggleRoadEdge': {
      if (!state.closed || event.index < 0 || event.index >= state.vertices.length) return state;
      const existing = state.roads.find((r) => r.edgeIndex === event.index);
      if (existing) {
        // Clicking the suggested edge says "yes, this one": it stays a road and only loses its label (AC-104).
        // The road row's Remove control is how a wrong suggestion is rejected.
        if (existing.suggested) {
          return { ...state, roads: state.roads.map((r) => (r === existing ? { ...r, suggested: false } : r)), notice: null };
        }
        return { ...state, roads: state.roads.filter((r) => r.edgeIndex !== event.index), notice: null };
      }
      // Clicking another edge while a suggestion is unconfirmed swaps the suggestion for the clicked edge.
      const unconfirmed = state.roads.filter((r) => r.suggested);
      if (unconfirmed.length > 0) {
        const road: RoadState = { edgeIndex: event.index, widthM: null, text: '', error: null, suggested: false };
        return { ...state, roads: [...state.roads.filter((r) => !r.suggested), road], notice: null };
      }
      if (state.roads.length >= MAX_ROADS) {
        return { ...state, notice: `At most ${MAX_ROADS} road edges. Click a highlighted edge to remove it first.` };
      }
      const road: RoadState = { edgeIndex: event.index, widthM: null, text: '', error: null, suggested: false };
      return { ...state, roads: [...state.roads, road], notice: null };
    }

    case 'removeRoadEdge': {
      if (!state.roads.some((r) => r.edgeIndex === event.index)) return state;
      return { ...state, roads: state.roads.filter((r) => r.edgeIndex !== event.index), notice: null };
    }

    case 'setRoadWidthText': {
      const target = state.roads.find((r) => r.edgeIndex === event.edgeIndex);
      if (!target) return state;
      const parsed = parseRoadWidth(event.text);
      // An invalid entry keeps the previous width, so the results on screen stay put until the box holds a valid number.
      const next: RoadState = parsed.ok
        ? { ...target, text: event.text, widthM: parsed.widthM, error: null, suggested: false }
        : { ...target, text: event.text, error: event.text.trim() === '' ? 'Enter the road width in metres.' : parsed.message };
      return { ...state, roads: state.roads.map((r) => (r === target ? next : r)) };
    }

    case 'clearPlot':
      return state === INITIAL_EDITOR_STATE ? state : INITIAL_EDITOR_STATE;

    case 'loadPlot': {
      const { vertices, roads } = event;
      if (vertices.length < MIN_VERTICES || vertices.length > MAX_VERTICES || !vertices.every(validPoint)) return state;
      if (roads.length > MAX_ROADS) return state;
      const edges = roads.map((r) => r.edgeIndex);
      if (edges.some((e) => !Number.isInteger(e) || e < 0 || e >= vertices.length) || new Set(edges).size !== edges.length) return state;
      const loaded: RoadState[] = roads.map((r) => ({
        edgeIndex: r.edgeIndex,
        widthM: r.widthM,
        text: r.widthM === null ? '' : String(r.widthM),
        error: null,
        suggested: false,
      }));
      return { vertices: [...vertices], closed: true, roads: loaded, notice: null, cursor: null };
    }

    case 'suggestRoadEdge': {
      if (!state.closed || state.roads.length > 0 || event.edgeIndex < 0 || event.edgeIndex >= state.vertices.length) return state;
      const road: RoadState = { edgeIndex: event.edgeIndex, widthM: null, text: '', error: null, suggested: true };
      return { ...state, roads: [road] };
    }

    case 'showNotice':
      return state.notice === event.text ? state : { ...state, notice: event.text };
  }
}
