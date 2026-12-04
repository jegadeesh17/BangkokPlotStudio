// Coalesces store changes: at most one recompute and redraw per animation frame, always on the newest state.
import { evaluate } from '../rules';
import type { EvaluateInput, EvaluateResult } from '../rules';
import { toEvaluateInput } from './input';
import type { AppState, Store } from './store';

export interface Frame {
  state: AppState;
  /** Null until the plot is closed. */
  result: EvaluateResult | null;
  /** Set when the rules engine threw; the result is then null so nothing from an earlier plot stays on screen. */
  error: string | null;
}

export interface SchedulerOptions {
  store: Store;
  onFrame: (frame: Frame) => void;
  /** The seam to the rules engine; tests pass the fixture. */
  evaluate?: (input: EvaluateInput) => EvaluateResult;
  requestFrame?: (callback: () => void) => number;
  cancelFrame?: (handle: number) => void;
}

export interface Scheduler {
  /** Run a frame now (cancelling any pending one). Used for the first draw and in tests. */
  flush(): void;
  destroy(): void;
}

export function createScheduler(options: SchedulerOptions): Scheduler {
  const { store, onFrame } = options;
  const run = options.evaluate ?? evaluate;
  const request = options.requestFrame ?? ((cb: () => void) => requestAnimationFrame(cb));
  const cancel = options.cancelFrame ?? ((h: number) => cancelAnimationFrame(h));

  let pending: number | null = null;
  // Hovering or switching the shown design changes the state but not the engine's input, so reuse the last result.
  let lastKey: string | null = null;
  let lastResult: EvaluateResult | null = null;

  const frame = (): void => {
    pending = null;
    const state = store.getState();
    const input = toEvaluateInput(state);
    const key = input === null ? null : JSON.stringify(input);
    let error: string | null = null;
    if (key !== lastKey || (input !== null && lastResult === null)) {
      try {
        lastResult = input === null ? null : run(input);
        lastKey = key;
      } catch (cause) {
        // Never keep an earlier result on screen for a plot the engine could not handle. Forgetting the key makes the
        // next frame try again, so the panel recovers as soon as the input is something the engine accepts.
        console.error('The rules engine failed', cause);
        lastResult = null;
        lastKey = null;
        error = cause instanceof Error && cause.message ? cause.message : String(cause);
      }
    }
    onFrame({ state, result: lastResult, error });
  };

  const schedule = (): void => {
    if (pending === null) pending = request(frame);
  };

  const unsubscribe = store.subscribe(schedule);
  return {
    flush() {
      if (pending !== null) {
        cancel(pending);
        pending = null;
      }
      frame();
    },
    destroy() {
      unsubscribe();
      if (pending !== null) cancel(pending);
      pending = null;
    },
  };
}
