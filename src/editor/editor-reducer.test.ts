import { describe, expect, it } from 'vitest';
import type { LngLat } from '../rules';
import { editorReducer, INITIAL_EDITOR_STATE, MAX_ROADS, MAX_VERTICES } from './editor-reducer';
import type { EditorEvent, EditorState } from './editor-reducer';

const SQUARE: LngLat[] = [
  [100.5, 13.7],
  [100.501, 13.7],
  [100.501, 13.701],
  [100.5, 13.701],
];

function run(events: EditorEvent[], from: EditorState = INITIAL_EDITOR_STATE): EditorState {
  return events.reduce(editorReducer, from);
}

const drawSquare: EditorEvent[] = [...SQUARE.map((point): EditorEvent => ({ type: 'addVertex', point })), { type: 'closePlot' }];

describe('drawing', () => {
  it('adds a vertex for each click', () => {
    const state = run(SQUARE.slice(0, 3).map((point): EditorEvent => ({ type: 'addVertex', point })));
    expect(state.vertices).toEqual(SQUARE.slice(0, 3));
    expect(state.closed).toBe(false);
  });

  it('refuses to close with fewer than 3 points and says why', () => {
    const state = run([
      { type: 'addVertex', point: SQUARE[0] },
      { type: 'addVertex', point: SQUARE[1] },
      { type: 'closePlot' },
    ]);
    expect(state.closed).toBe(false);
    expect(state.notice).toMatch(/at least 3 points/);
  });

  it('closes with 3 or more points and clears the notice', () => {
    const state = run(drawSquare);
    expect(state.closed).toBe(true);
    expect(state.notice).toBeNull();
  });

  it('ignores an exact repeat of the last point', () => {
    const state = run([
      { type: 'addVertex', point: SQUARE[0] },
      { type: 'addVertex', point: SQUARE[0] },
    ]);
    expect(state.vertices).toHaveLength(1);
  });

  it('rejects non-finite or out-of-range points', () => {
    const state = run([
      { type: 'addVertex', point: [Number.NaN, 13.7] },
      { type: 'addVertex', point: [100.5, 95] },
      { type: 'addVertex', point: [200, 13.7] },
    ]);
    expect(state.vertices).toHaveLength(0);
  });

  it('stops at the vertex cap with a message', () => {
    const many = Array.from({ length: MAX_VERTICES + 1 }, (_, i): EditorEvent => ({ type: 'addVertex', point: [100.5 + i * 1e-5, 13.7 + (i % 2) * 1e-5] }));
    const state = run(many);
    expect(state.vertices).toHaveLength(MAX_VERTICES);
    expect(state.notice).toMatch(String(MAX_VERTICES));
  });

  it('cancels a plot being drawn, but not a closed one', () => {
    expect(run([{ type: 'addVertex', point: SQUARE[0] }, { type: 'cancelDrawing' }])).toEqual(INITIAL_EDITOR_STATE);
    const closed = run(drawSquare);
    expect(editorReducer(closed, { type: 'cancelDrawing' })).toBe(closed);
  });

  it('does not add vertices after the plot is closed', () => {
    const closed = run(drawSquare);
    expect(editorReducer(closed, { type: 'addVertex', point: [100.6, 13.8] })).toBe(closed);
  });
});

describe('pointer preview while drawing', () => {
  const twoCorners: EditorEvent[] = SQUARE.slice(0, 2).map((point): EditorEvent => ({ type: 'addVertex', point }));
  const cursor: LngLat = [100.5005, 13.7005];

  it('keeps the pointer position once there is a corner to draw from', () => {
    expect(run([...twoCorners, { type: 'pointerMove', point: cursor }]).cursor).toEqual(cursor);
  });

  it('ignores the pointer before the first corner exists', () => {
    expect(run([{ type: 'pointerMove', point: cursor }])).toBe(INITIAL_EDITOR_STATE);
  });

  it('returns the same state when the pointer has not moved', () => {
    const moved = run([...twoCorners, { type: 'pointerMove', point: cursor }]);
    expect(editorReducer(moved, { type: 'pointerMove', point: [cursor[0], cursor[1]] })).toBe(moved);
  });

  it('forgets the pointer when it leaves the map and rejects an invalid position', () => {
    const moved = run([...twoCorners, { type: 'pointerMove', point: cursor }]);
    expect(editorReducer(moved, { type: 'pointerMove', point: null }).cursor).toBeNull();
    expect(editorReducer(moved, { type: 'pointerMove', point: [Number.NaN, 13.7] }).cursor).toBeNull();
  });

  it('clears the pointer when the plot closes, on Escape and on Clear plot', () => {
    const moved = run([...twoCorners, { type: 'addVertex', point: SQUARE[2] }, { type: 'pointerMove', point: cursor }]);
    expect(editorReducer(moved, { type: 'closePlot' }).cursor).toBeNull();
    expect(editorReducer(moved, { type: 'cancelDrawing' }).cursor).toBeNull();
    expect(editorReducer(moved, { type: 'clearPlot' }).cursor).toBeNull();
  });

  it('does not track the pointer once the plot is closed', () => {
    const closed = run(drawSquare);
    expect(editorReducer(closed, { type: 'pointerMove', point: cursor })).toBe(closed);
  });
});

describe('editing a closed plot', () => {
  it('moves one vertex and leaves the others alone', () => {
    const state = run([...drawSquare, { type: 'moveVertex', index: 2, point: [100.502, 13.702] }]);
    expect(state.vertices[2]).toEqual([100.502, 13.702]);
    expect(state.vertices[0]).toEqual(SQUARE[0]);
  });

  it('ignores moves before closing and moves of a vertex that does not exist', () => {
    const open = run([{ type: 'addVertex', point: SQUARE[0] }]);
    expect(editorReducer(open, { type: 'moveVertex', index: 0, point: [100.6, 13.8] })).toBe(open);
    const closed = run(drawSquare);
    expect(editorReducer(closed, { type: 'moveVertex', index: 9, point: [100.6, 13.8] })).toBe(closed);
    expect(editorReducer(closed, { type: 'moveVertex', index: -1, point: [100.6, 13.8] })).toBe(closed);
  });

  // AC-09: clicking an edge marks it as the road frontage and a width input appears for it.
  it('AC-09 marks a clicked edge as a road with no width yet, and a second click removes it', () => {
    const marked = run([...drawSquare, { type: 'toggleRoadEdge', index: 0 }]);
    expect(marked.roads).toEqual([{ edgeIndex: 0, widthM: null, text: '', error: null, suggested: false }]);
    expect(editorReducer(marked, { type: 'toggleRoadEdge', index: 0 }).roads).toEqual([]);
  });

  it('cannot mark an edge before closing or one that does not exist', () => {
    const open = run([{ type: 'addVertex', point: SQUARE[0] }]);
    expect(editorReducer(open, { type: 'toggleRoadEdge', index: 0 })).toBe(open);
    const closed = run(drawSquare);
    expect(editorReducer(closed, { type: 'toggleRoadEdge', index: 4 })).toBe(closed);
  });

  it('allows at most two road edges and asks the user to remove one first', () => {
    const state = run([...drawSquare, ...[0, 1, 2].map((index): EditorEvent => ({ type: 'toggleRoadEdge', index }))]);
    expect(state.roads.map((r) => r.edgeIndex)).toEqual([0, 1]);
    expect(state.roads).toHaveLength(MAX_ROADS);
    expect(state.notice).toMatch(/remove it first/);
  });

  // AC-10: a bad width is rejected with a message and the previous results are kept.
  it('AC-10 accepts a valid width', () => {
    const state = run([...drawSquare, { type: 'toggleRoadEdge', index: 0 }, { type: 'setRoadWidthText', edgeIndex: 0, text: '12' }]);
    expect(state.roads[0]).toMatchObject({ widthM: 12, text: '12', error: null });
  });

  it.each(['abc', '0', '-3', '101', ''])('AC-10 rejects the width %j, keeps the typed text and the previous valid width', (bad) => {
    const state = run([
      ...drawSquare,
      { type: 'toggleRoadEdge', index: 0 },
      { type: 'setRoadWidthText', edgeIndex: 0, text: '12' },
      { type: 'setRoadWidthText', edgeIndex: 0, text: bad },
    ]);
    expect(state.roads[0].widthM).toBe(12);
    expect(state.roads[0].text).toBe(bad);
    expect(state.roads[0].error).toEqual(expect.any(String));
  });

  it('ignores a width for an edge that is not a road', () => {
    const closed = run(drawSquare);
    expect(editorReducer(closed, { type: 'setRoadWidthText', edgeIndex: 0, text: '12' })).toBe(closed);
  });

  it('clearing the plot starts over', () => {
    const state = run([...drawSquare, { type: 'toggleRoadEdge', index: 0 }, { type: 'clearPlot' }]);
    expect(state).toEqual(INITIAL_EDITOR_STATE);
  });
});

describe('suggested road edge', () => {
  const suggested = (): EditorState => run([...drawSquare, { type: 'suggestRoadEdge', edgeIndex: 2 }]);

  // AC-60, AC-61: the suggested edge is pre-selected with an empty width and flagged as suggested.
  it('AC-61 pre-selects an edge with an empty width and marks it as suggested', () => {
    expect(suggested().roads).toEqual([{ edgeIndex: 2, widthM: null, text: '', error: null, suggested: true }]);
  });

  it('ignores a suggestion before the plot is closed, once a road exists, or for an edge that does not exist', () => {
    const open = run(SQUARE.map((point): EditorEvent => ({ type: 'addVertex', point })));
    expect(editorReducer(open, { type: 'suggestRoadEdge', edgeIndex: 0 })).toBe(open);
    const withRoad = run([...drawSquare, { type: 'toggleRoadEdge', index: 1 }]);
    expect(editorReducer(withRoad, { type: 'suggestRoadEdge', edgeIndex: 0 })).toBe(withRoad);
    const closed = run(drawSquare);
    expect(editorReducer(closed, { type: 'suggestRoadEdge', edgeIndex: 9 })).toBe(closed);
    expect(editorReducer(closed, { type: 'suggestRoadEdge', edgeIndex: -1 })).toBe(closed);
  });

  // AC-62: clicking another edge replaces the suggestion.
  it('AC-62 replaces the suggestion when another edge is clicked', () => {
    const replaced = editorReducer(suggested(), { type: 'toggleRoadEdge', index: 0 });
    expect(replaced.roads).toEqual([{ edgeIndex: 0, widthM: null, text: '', error: null, suggested: false }]);
  });

  // AC-104: clicking the suggested edge confirms it; the width box stays empty.
  it('AC-104 keeps the suggested edge as a road, without its label and with an empty width, when it is clicked', () => {
    const confirmed = editorReducer(suggested(), { type: 'toggleRoadEdge', index: 2 });
    expect(confirmed.roads).toEqual([{ edgeIndex: 2, widthM: null, text: '', error: null, suggested: false }]);
  });

  it('AC-104 removes a confirmed road when it is clicked, including one confirmed by an earlier click', () => {
    const confirmed = editorReducer(suggested(), { type: 'toggleRoadEdge', index: 2 });
    expect(editorReducer(confirmed, { type: 'toggleRoadEdge', index: 2 }).roads).toEqual([]);
    const typed = editorReducer(suggested(), { type: 'setRoadWidthText', edgeIndex: 2, text: '12' });
    expect(editorReducer(typed, { type: 'toggleRoadEdge', index: 2 }).roads).toEqual([]);
  });

  it('AC-104 removes a suggested road with the road row Remove control, and ignores an edge that is not a road', () => {
    expect(editorReducer(suggested(), { type: 'removeRoadEdge', index: 2 }).roads).toEqual([]);
    const state = suggested();
    expect(editorReducer(state, { type: 'removeRoadEdge', index: 0 })).toBe(state);
  });

  it('keeps the suggestion until a valid width is typed on it', () => {
    const invalid = editorReducer(suggested(), { type: 'setRoadWidthText', edgeIndex: 2, text: 'abc' });
    expect(invalid.roads[0].suggested).toBe(true);
    const valid = editorReducer(suggested(), { type: 'setRoadWidthText', edgeIndex: 2, text: '12' });
    expect(valid.roads[0]).toMatchObject({ widthM: 12, suggested: false });
  });

  // AC-65: dragging a corner never adds or replaces a road.
  it('AC-65 does not change the roads when a vertex is dragged', () => {
    const dragged = editorReducer(suggested(), { type: 'moveVertex', index: 0, point: [100.5, 13.6999] });
    expect(dragged.roads).toEqual(suggested().roads);
  });

  // AC-62, AC-65: once the user has typed a width or clicked an edge, a suggestion for another edge is ignored.
  it('AC-62 AC-65 ignores a suggestion for another edge once the suggested edge is confirmed or another edge was chosen', () => {
    const confirmed = editorReducer(suggested(), { type: 'setRoadWidthText', edgeIndex: 2, text: '12' });
    expect(editorReducer(confirmed, { type: 'suggestRoadEdge', edgeIndex: 0 })).toBe(confirmed);
    const replaced = editorReducer(suggested(), { type: 'toggleRoadEdge', index: 0 });
    expect(editorReducer(replaced, { type: 'suggestRoadEdge', edgeIndex: 1 })).toBe(replaced);
    expect(replaced.roads.map((r) => r.suggested)).toEqual([false]);
  });
});

describe('loading a plot', () => {
  const load = (roads: { edgeIndex: number; widthM: number | null }[]): EditorEvent => ({ type: 'loadPlot', vertices: SQUARE, roads });

  it('replaces the current plot and roads with a closed plot and its road widths', () => {
    const before = run([...drawSquare, { type: 'toggleRoadEdge', index: 3 }]);
    const after = editorReducer(before, load([{ edgeIndex: 0, widthM: 12.5 }]));
    expect(after.closed).toBe(true);
    expect(after.vertices).toEqual(SQUARE);
    expect(after.roads).toEqual([{ edgeIndex: 0, widthM: 12.5, text: '12.5', error: null, suggested: false }]);
  });

  it('keeps a road without a width as an empty box', () => {
    expect(editorReducer(INITIAL_EDITOR_STATE, load([{ edgeIndex: 1, widthM: null }])).roads[0]).toMatchObject({ widthM: null, text: '' });
  });

  it('ignores a plot with too few vertices, a road edge that is not on the plot, a repeated edge or a third road', () => {
    const start = run(drawSquare);
    expect(editorReducer(start, { type: 'loadPlot', vertices: SQUARE.slice(0, 2), roads: [] })).toBe(start);
    expect(editorReducer(start, load([{ edgeIndex: 4, widthM: 12 }]))).toBe(start);
    expect(editorReducer(start, load([{ edgeIndex: -1, widthM: 12 }]))).toBe(start);
    expect(editorReducer(start, load([{ edgeIndex: 0, widthM: 12 }, { edgeIndex: 0, widthM: 8 }]))).toBe(start);
    expect(editorReducer(start, load([{ edgeIndex: 0, widthM: 12 }, { edgeIndex: 1, widthM: 8 }, { edgeIndex: 2, widthM: 8 }]))).toBe(start);
    expect(editorReducer(start, { type: 'loadPlot', vertices: [[Number.NaN, 13.7], ...SQUARE.slice(1)], roads: [] })).toBe(start);
  });
});

describe('showing a notice', () => {
  const text = 'This link could not be opened. Draw a plot to start.';

  it('puts the message in the state and keeps the same state when it is already shown', () => {
    const shown = editorReducer(INITIAL_EDITOR_STATE, { type: 'showNotice', text });
    expect(shown.notice).toBe(text);
    expect(shown.vertices).toEqual([]);
    expect(editorReducer(shown, { type: 'showNotice', text })).toBe(shown);
  });

  it('is cleared by the next point the user draws, and by clearing the plot', () => {
    const shown = editorReducer(INITIAL_EDITOR_STATE, { type: 'showNotice', text });
    expect(editorReducer(shown, { type: 'addVertex', point: SQUARE[0] }).notice).toBeNull();
    expect(editorReducer(shown, { type: 'clearPlot' }).notice).toBeNull();
  });
});
