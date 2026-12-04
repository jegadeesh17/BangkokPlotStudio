import { describe, expect, it } from 'vitest';
import type { Ring } from '../rules';
import { longestEdge, watchPlotCloseForPrototype } from './prototype-suggestion';
import { createStore } from './store';

const WIDE: Ring = [
  [100.5, 13.7],
  [100.502, 13.7],
  [100.502, 13.7005],
  [100.5, 13.7005],
];

describe('placeholder road suggestion', () => {
  it('picks the longest edge', () => {
    expect(longestEdge(WIDE)).toBe(0);
    expect(longestEdge([WIDE[1], WIDE[2], WIDE[3], WIDE[0]])).toBe(1);
    expect(longestEdge(WIDE.slice(0, 2))).toBeNull();
  });

  // AC-61: the suggestion is a pre-selected road edge with an empty width, marked as suggested.
  it('AC-61 suggests the longest edge when a plot closes, with an empty width', () => {
    const store = createStore();
    watchPlotCloseForPrototype(store);
    for (const point of WIDE) store.dispatch({ type: 'addVertex', point });
    expect(store.getState().editor.roads).toEqual([]);
    store.dispatch({ type: 'closePlot' });
    expect(store.getState().editor.roads).toEqual([{ edgeIndex: 0, widthM: null, text: '', error: null, suggested: true }]);
  });

  // AC-65: only the close triggers it, never a later drag or a removed suggestion.
  it('AC-65 does not suggest again after the road is removed or a corner is dragged', () => {
    const store = createStore();
    watchPlotCloseForPrototype(store);
    for (const point of WIDE) store.dispatch({ type: 'addVertex', point });
    store.dispatch({ type: 'closePlot' });
    store.dispatch({ type: 'toggleRoadEdge', index: 0 });
    store.dispatch({ type: 'moveVertex', index: 0, point: [100.4999, 13.7] });
    expect(store.getState().editor.roads).toEqual([]);
  });

  it('does not suggest for a loaded plot that already has its roads', () => {
    const store = createStore();
    watchPlotCloseForPrototype(store);
    store.dispatch({ type: 'loadPlot', vertices: WIDE, roads: [{ edgeIndex: 1, widthM: 12 }] });
    expect(store.getState().editor.roads.map((r) => r.edgeIndex)).toEqual([1]);
  });
});
