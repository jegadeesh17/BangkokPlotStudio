import { describe, expect, it, vi } from 'vitest';
import { toEvaluateInput } from './input';
import { appReducer, createStore, INITIAL_APP_STATE } from './store';
import type { AppAction } from './store';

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

describe('building type and rule step', () => {
  const square = [[100.5, 13.7], [100.501, 13.7], [100.501, 13.701], [100.5, 13.701]] as const;

  // AC-40: Condominium is selected when the tool opens; AC-49: the last step is selected by default.
  it('AC-40 AC-49 opens on Condominium and on the last step', () => {
    expect(INITIAL_APP_STATE.buildingType).toBe('condominium');
    expect(INITIAL_APP_STATE.step).toBe('far-cap');
  });

  it('switches the building type and the step, and returns the same state when nothing changes', () => {
    const office = appReducer(INITIAL_APP_STATE, { type: 'setBuildingType', buildingType: 'office' });
    expect(office.buildingType).toBe('office');
    expect(appReducer(office, { type: 'setBuildingType', buildingType: 'office' })).toBe(office);
    const stepped = appReducer(office, { type: 'showStage', stage: 'setbacks' });
    expect(stepped.step).toBe('setbacks');
    expect(appReducer(stepped, { type: 'showStage', stage: 'setbacks' })).toBe(stepped);
  });

  // AC-41, AC-56, AC-57: the plot, the chosen step and the shown design survive a type switch.
  it('AC-41 AC-57 keeps the plot, roads, step and shown design when the building type changes', () => {
    let state = appReducer(INITIAL_APP_STATE, { type: 'loadPlot', vertices: square, roads: [{ edgeIndex: 0, widthM: 12 }] });
    state = appReducer(state, { type: 'showStage', stage: 'height-plane' });
    state = appReducer(state, { type: 'showDesign', regime: 'B' });
    const after = appReducer(state, { type: 'setBuildingType', buildingType: 'office' });
    expect(after.editor).toBe(state.editor);
    expect(after.step).toBe('height-plane');
    expect(after.shown).toBe('B');
  });

  // AC-56, AC-57: the chosen step survives every change the stepper's figures depend on.
  it('AC-56 AC-57 keeps the selected step when the design, a road edge, a road width, a vertex or the type changes', () => {
    let state = appReducer(INITIAL_APP_STATE, { type: 'loadPlot', vertices: square, roads: [{ edgeIndex: 0, widthM: 12 }] });
    state = appReducer(state, { type: 'showStage', stage: 'setbacks' });
    const actions: AppAction[] = [
      { type: 'showDesign', regime: 'B' },
      { type: 'showDesign', regime: 'A' },
      { type: 'toggleRoadEdge', index: 1 },
      { type: 'setRoadWidthText', edgeIndex: 1, text: '8' },
      { type: 'setRoadWidthText', edgeIndex: 1, text: 'not a width' },
      { type: 'moveVertex', index: 2, point: [100.5012, 13.7012] },
      { type: 'setBuildingType', buildingType: 'office' },
      { type: 'setBuildingType', buildingType: 'condominium' },
    ];
    for (const action of actions) {
      state = appReducer(state, action);
      expect(state.step, action.type).toBe('setbacks');
    }
  });

  // AC-71: an example replaces the plot and roads and keeps the selected building type.
  it('AC-71 loading a plot without a building type keeps the selected one, and a link can set it', () => {
    const office = appReducer(INITIAL_APP_STATE, { type: 'setBuildingType', buildingType: 'office' });
    const loaded = appReducer(office, { type: 'loadPlot', vertices: square, roads: [{ edgeIndex: 0, widthM: 12 }] });
    expect(loaded.buildingType).toBe('office');
    expect(loaded.editor.closed).toBe(true);
    const fromLink = appReducer(loaded, { type: 'loadPlot', vertices: square, roads: [], buildingType: 'condominium' });
    expect(fromLink.buildingType).toBe('condominium');
  });

  // AC-77: a link restores its own building type; a plot the editor refuses changes nothing, building type included.
  it('AC-77 a refused plot from a link leaves the state, and its building type, as it was', () => {
    const before = appReducer(INITIAL_APP_STATE, { type: 'setBuildingType', buildingType: 'condominium' });
    const after = appReducer(before, { type: 'loadPlot', vertices: square.slice(0, 2), roads: [], buildingType: 'office' });
    expect(after).toBe(before);
    expect(after.buildingType).toBe('condominium');
  });

  // AC-41: the engine is asked for the selected type, so a switch recomputes; the plot and roads it is asked about stay the same.
  it('AC-41 sends the selected building type to the engine and nothing else changes', () => {
    const plot = appReducer(INITIAL_APP_STATE, { type: 'loadPlot', vertices: square, roads: [{ edgeIndex: 0, widthM: 12 }] });
    const asCondo = toEvaluateInput(plot);
    expect(asCondo?.buildingType).toBe('condominium');
    const office = appReducer(plot, { type: 'setBuildingType', buildingType: 'office' });
    const asOffice = toEvaluateInput(office);
    expect(asOffice?.buildingType).toBe('office');
    expect(asOffice?.plot).toEqual(asCondo?.plot);
    expect(asOffice?.roads).toEqual(asCondo?.roads);
    expect(JSON.stringify(asOffice)).not.toBe(JSON.stringify(asCondo));
    // Switching back restores the first input exactly, so the scheduler's cache key matches again.
    const back = appReducer(office, { type: 'setBuildingType', buildingType: 'condominium' });
    expect(JSON.stringify(toEvaluateInput(back))).toBe(JSON.stringify(asCondo));
  });

  // AC-41 invalid input: an open plot gives the engine nothing, whichever type is selected.
  it('AC-41 asks the engine for nothing while the plot is open, whichever type is selected', () => {
    const office = appReducer(INITIAL_APP_STATE, { type: 'setBuildingType', buildingType: 'office' });
    expect(toEvaluateInput(office)).toBeNull();
  });

  it('ignores a plot that cannot be loaded and keeps the building type', () => {
    const state = appReducer(INITIAL_APP_STATE, { type: 'setBuildingType', buildingType: 'office' });
    expect(appReducer(state, { type: 'loadPlot', vertices: square.slice(0, 2), roads: [], buildingType: 'condominium' })).toBe(state);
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
