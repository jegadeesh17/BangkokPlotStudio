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
    expect(marked.roads).toEqual([{ edgeIndex: 0, widthM: null, text: '', error: null }]);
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
