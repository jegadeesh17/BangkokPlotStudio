import { describe, expect, it, vi } from 'vitest';
import { appReducer, createStore, INITIAL_APP_STATE } from './store';

describe('appReducer', () => {
  it('switches the shown design and returns the same state when nothing changes', () => {
    const b = appReducer(INITIAL_APP_STATE, { type: 'showDesign', regime: 'B' });
    expect(b.shown).toBe('B');
    expect(appReducer(b, { type: 'showDesign', regime: 'B' })).toBe(b);
  });

  it('tracks hover and ignores repeats of the same target', () => {
    const hovered = appReducer(INITIAL_APP_STATE, { type: 'hover', target: { kind: 'edge', index: 1 } });
    expect(hovered.hover).toEqual({ kind: 'edge', index: 1 });
    expect(appReducer(hovered, { type: 'hover', target: { kind: 'edge', index: 1 } })).toBe(hovered);
    expect(appReducer(hovered, { type: 'hover', target: null }).hover).toBeNull();
  });

  it('forwards editor events and clears hover when the plot is cleared', () => {
    let state = appReducer(INITIAL_APP_STATE, { type: 'addVertex', point: [100.5, 13.7] });
    expect(state.editor.vertices).toHaveLength(1);
    state = appReducer(state, { type: 'hover', target: { kind: 'vertex', index: 0 } });
    state = appReducer(state, { type: 'clearPlot' });
    expect(state.editor.vertices).toHaveLength(0);
    expect(state.hover).toBeNull();
  });
});

describe('createStore', () => {
  it('notifies subscribers only when the state changes, and stops after unsubscribe', () => {
    const store = createStore();
    const listener = vi.fn();
    const unsubscribe = store.subscribe(listener);
    store.dispatch({ type: 'showDesign', regime: 'B' });
    store.dispatch({ type: 'showDesign', regime: 'B' });
    expect(listener).toHaveBeenCalledTimes(1);
    unsubscribe();
    store.dispatch({ type: 'showDesign', regime: 'A' });
    expect(listener).toHaveBeenCalledTimes(1);
    expect(store.getState().shown).toBe('A');
  });
});
