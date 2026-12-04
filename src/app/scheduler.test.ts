import { describe, expect, it, vi } from 'vitest';
import type { EvaluateInput } from '../rules';
import { FIXTURE_INPUT, FIXTURE_RESULT } from '../rules/fixture';
import { createScheduler } from './scheduler';
import type { Frame } from './scheduler';
import { createStore } from './store';

// A manual frame clock: callbacks run only when the test says a frame has arrived.
function manualFrames() {
  let next = 1;
  const queue = new Map<number, () => void>();
  return {
    request: (cb: () => void) => {
      queue.set(next, cb);
      return next++;
    },
    cancel: (h: number) => void queue.delete(h),
    tick: () => {
      const callbacks = [...queue.values()];
      queue.clear();
      callbacks.forEach((cb) => cb());
    },
    pending: () => queue.size,
  };
}

function setup() {
  const clock = manualFrames();
  const store = createStore();
  const frames: Frame[] = [];
  const evaluate = vi.fn((_input: EvaluateInput) => FIXTURE_RESULT);
  const scheduler = createScheduler({
    store,
    evaluate,
    onFrame: (f) => frames.push(f),
    requestFrame: clock.request,
    cancelFrame: clock.cancel,
  });
  return { clock, store, frames, evaluate, scheduler };
}

function closeFixturePlot(store: ReturnType<typeof createStore>): void {
  for (const point of FIXTURE_INPUT.plot) store.dispatch({ type: 'addVertex', point });
  store.dispatch({ type: 'closePlot' });
}

describe('frame scheduler', () => {
  // AC-37, AC-38: dragging stays smooth because many edits in one frame cost one recompute, on the newest state.
  it('AC-37 coalesces many changes in one frame into one recompute on the latest state', () => {
    const { clock, store, frames, evaluate } = setup();
    closeFixturePlot(store);
    store.dispatch({ type: 'toggleRoadEdge', index: 0 });
    store.dispatch({ type: 'setRoadWidthText', edgeIndex: 0, text: '12' });
    store.dispatch({ type: 'moveVertex', index: 1, point: [100.6, 13.7] });
    store.dispatch({ type: 'moveVertex', index: 1, point: [100.61, 13.7] });
    expect(clock.pending()).toBe(1);
    expect(frames).toHaveLength(0);
    clock.tick();
    expect(frames).toHaveLength(1);
    expect(evaluate).toHaveBeenCalledTimes(1);
    expect(evaluate.mock.calls[0][0].plot[1]).toEqual([100.61, 13.7]);
    expect(evaluate.mock.calls[0][0].roads).toEqual([{ edgeIndex: 0, widthM: 12 }]);
    expect(frames[0].result).toBe(FIXTURE_RESULT);
  });

  it('does not call the engine before the plot is closed', () => {
    const { clock, store, frames, evaluate } = setup();
    store.dispatch({ type: 'addVertex', point: [100.5, 13.7] });
    clock.tick();
    expect(evaluate).not.toHaveBeenCalled();
    expect(frames[0].result).toBeNull();
  });

  it('leaves out a road whose width is not valid yet', () => {
    const { clock, store, evaluate } = setup();
    closeFixturePlot(store);
    store.dispatch({ type: 'toggleRoadEdge', index: 0 });
    clock.tick();
    expect(evaluate.mock.calls[0][0].roads).toEqual([]);
  });

  it('reuses the result when only hover or the shown design changes', () => {
    const { clock, store, frames, evaluate } = setup();
    closeFixturePlot(store);
    clock.tick();
    store.dispatch({ type: 'hover', target: { kind: 'edge', index: 2 } });
    clock.tick();
    store.dispatch({ type: 'showDesign', regime: 'B' });
    clock.tick();
    expect(frames).toHaveLength(3);
    expect(evaluate).toHaveBeenCalledTimes(1);
    expect(frames[2].state.shown).toBe('B');
  });

  it('recomputes when a vertex moves in a later frame', () => {
    const { clock, store, evaluate } = setup();
    closeFixturePlot(store);
    clock.tick();
    store.dispatch({ type: 'moveVertex', index: 0, point: [100.5, 13.71] });
    clock.tick();
    expect(evaluate).toHaveBeenCalledTimes(2);
  });

  it('flush draws immediately and cancels the pending frame', () => {
    const { clock, store, frames, scheduler } = setup();
    store.dispatch({ type: 'addVertex', point: [100.5, 13.7] });
    scheduler.flush();
    expect(frames).toHaveLength(1);
    expect(clock.pending()).toBe(0);
  });

  it('stops reacting after destroy', () => {
    const { clock, store, frames, scheduler } = setup();
    scheduler.destroy();
    store.dispatch({ type: 'addVertex', point: [100.5, 13.7] });
    clock.tick();
    expect(frames).toHaveLength(0);
  });

  // When the engine throws, the frame carries the error and no result, so the panel and the map clear instead of showing a stale plot.
  it('reports an engine error with no result, never the previous one, and recovers on the next good input', () => {
    const { clock, store, frames, evaluate } = setup();
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    closeFixturePlot(store);
    clock.tick();
    expect(frames[0].result).toBe(FIXTURE_RESULT);
    expect(frames[0].error).toBeNull();

    evaluate.mockImplementation(() => {
      throw new Error('clipper blew up');
    });
    store.dispatch({ type: 'moveVertex', index: 0, point: [100.5, 13.71] });
    clock.tick();
    expect(frames[1].result).toBeNull();
    expect(frames[1].error).toBe('clipper blew up');
    expect(log).toHaveBeenCalled();

    // The same failing input is not evaluated or logged again; the frame still carries the error.
    const calls = evaluate.mock.calls.length;
    store.dispatch({ type: 'hover', target: { kind: 'edge', index: 1 } });
    clock.tick();
    expect(frames[2].result).toBeNull();
    expect(frames[2].error).toBe('clipper blew up');
    expect(evaluate).toHaveBeenCalledTimes(calls);

    evaluate.mockImplementation(() => FIXTURE_RESULT);
    store.dispatch({ type: 'moveVertex', index: 0, point: [100.5, 13.72] });
    clock.tick();
    expect(frames[3].result).toBe(FIXTURE_RESULT);
    expect(frames[3].error).toBeNull();
    log.mockRestore();
  });

  it('reports a thrown value that is not an Error as text', () => {
    const { clock, store, frames, evaluate } = setup();
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    evaluate.mockImplementation(() => {
      throw 'plain string';
    });
    closeFixturePlot(store);
    clock.tick();
    expect(frames[0].error).toBe('plain string');
    log.mockRestore();
  });

  // AC-88: the engine is not re-run (and re-logged) on every frame for an input it already failed on.
  it('AC-88 evaluates a failing input once, then retries on a changed input and clears the error on success', () => {
    const { clock, store, frames, evaluate } = setup();
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    closeFixturePlot(store);
    clock.tick();
    evaluate.mockClear();
    evaluate.mockImplementation(() => {
      throw new Error('boom');
    });

    store.dispatch({ type: 'moveVertex', index: 0, point: [100.5, 13.71] });
    clock.tick();
    expect(evaluate).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledTimes(1);
    expect(frames.at(-1)?.error).toBe('boom');

    for (let i = 0; i < 3; i++) {
      store.dispatch({ type: 'hover', target: { kind: 'edge', index: i } });
      clock.tick();
    }
    expect(evaluate).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledTimes(1);
    expect(frames.at(-1)?.error).toBe('boom');
    expect(frames.at(-1)?.result).toBeNull();

    // A changed input is tried again, and fails again with its own error.
    evaluate.mockImplementation(() => {
      throw new Error('boom 2');
    });
    store.dispatch({ type: 'moveVertex', index: 0, point: [100.5, 13.72] });
    clock.tick();
    expect(evaluate).toHaveBeenCalledTimes(2);
    expect(frames.at(-1)?.error).toBe('boom 2');

    // Success clears the error; going back to the first failing input then tries it again.
    evaluate.mockImplementation(() => FIXTURE_RESULT);
    store.dispatch({ type: 'moveVertex', index: 0, point: [100.5, 13.73] });
    clock.tick();
    expect(frames.at(-1)?.error).toBeNull();
    expect(frames.at(-1)?.result).toBe(FIXTURE_RESULT);
    evaluate.mockImplementation(() => {
      throw new Error('boom 3');
    });
    store.dispatch({ type: 'moveVertex', index: 0, point: [100.5, 13.71] });
    clock.tick();
    expect(frames.at(-1)?.error).toBe('boom 3');
    log.mockRestore();
  });

  it('AC-88 does not treat an input that was never evaluated as failed when the plot is not closed', () => {
    const { clock, store, frames, evaluate } = setup();
    store.dispatch({ type: 'addVertex', point: [100.5, 13.7] });
    clock.tick();
    expect(evaluate).not.toHaveBeenCalled();
    expect(frames[0].error).toBeNull();
  });
});
