// App state: the editor's state plus which regime to show and what the pointer is over.
import { editorReducer, INITIAL_EDITOR_STATE } from '../editor/editor-reducer';
import type { EditorEvent, EditorState } from '../editor/editor-reducer';
import type { PickTarget } from '../render/scene-types';

export type Regime = 'A' | 'B';

export interface AppState {
  editor: EditorState;
  shown: Regime;
  hover: PickTarget | null;
}

export type AppAction = EditorEvent | { type: 'showDesign'; regime: Regime } | { type: 'hover'; target: PickTarget | null };

export const INITIAL_APP_STATE: AppState = { editor: INITIAL_EDITOR_STATE, shown: 'A', hover: null };

function samePick(a: PickTarget | null, b: PickTarget | null): boolean {
  return a === b || (a !== null && b !== null && a.kind === b.kind && a.index === b.index);
}

export function appReducer(state: AppState, action: AppAction): AppState {
  switch (action.type) {
    case 'showDesign':
      return state.shown === action.regime ? state : { ...state, shown: action.regime };
    case 'hover':
      return samePick(state.hover, action.target) ? state : { ...state, hover: action.target };
    default: {
      const editor = editorReducer(state.editor, action);
      if (editor === state.editor) return state;
      // Edges and vertices move or vanish with the plot, so a stale hover would point at the wrong thing.
      const hover = action.type === 'clearPlot' || action.type === 'cancelDrawing' ? null : state.hover;
      return { ...state, editor, hover };
    }
  }
}

export interface Store {
  getState(): AppState;
  dispatch(action: AppAction): void;
  /** Returns an unsubscribe function. */
  subscribe(listener: () => void): () => void;
}

export function createStore(initial: AppState = INITIAL_APP_STATE): Store {
  let state = initial;
  const listeners = new Set<() => void>();
  return {
    getState: () => state,
    dispatch(action) {
      const next = appReducer(state, action);
      if (next === state) return;
      state = next;
      for (const listener of [...listeners]) listener();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
