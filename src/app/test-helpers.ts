// Setup shared by the app wiring tests: a hand-run animation frame queue, and the actions and checks they all use to drive an app.
import { evaluate } from '../rules';
import type { Ring } from '../rules';
import { decodeShareHash, linkFailedMessage } from './share-link';
import type { AppAction, Store } from './store';

/** What the shared helpers need of a mounted app: its store and a way to dispatch actions and run the pending frame. */
export interface ActingApp {
  store: Store;
  act(...actions: AppAction[]): void;
}

/** An animation frame the test runs by hand: pass `requestFrame` and `cancelFrame` to the scheduler, call `flush` to run what is queued. */
export interface FrameQueue {
  requestFrame(run: () => void): number;
  cancelFrame(id: number): void;
  flush(): void;
}

export function createFrameQueue(): FrameQueue {
  const queued: { id: number; run: () => void }[] = [];
  let nextId = 1;
  return {
    requestFrame(run) {
      const id = nextId++;
      queued.push({ id, run });
      return id;
    },
    cancelFrame(id) {
      const at = queued.findIndex((q) => q.id === id);
      if (at >= 0) queued.splice(at, 1);
    },
    flush() {
      while (queued.length > 0) queued.shift()!.run();
    },
  };
}

/** Opens a link the way main.ts does: a good one loads its plot, a damaged one shows the fallback message. */
export function openLink(app: ActingApp, hash: string): void {
  const decoded = decodeShareHash(hash, evaluate);
  if (decoded.ok) {
    const { vertices, roads, buildingType } = decoded.state;
    app.act({ type: 'loadPlot', vertices, roads, buildingType });
    return;
  }
  app.act({ type: 'showNotice', text: linkFailedMessage(app.store.getState().editor.vertices.length > 0) });
}

/** The actions that draw a plot: one vertex per corner, then close it. */
export function plotActions(ring: Ring): AppAction[] {
  return [...ring.map((point): AppAction => ({ type: 'addVertex', point })), { type: 'closePlot' }];
}

export function drawPlot(app: ActingApp, ring: Ring): void {
  app.act(...plotActions(ring));
}

export function chooseRoad(app: ActingApp, edgeIndex: number, widthText: string): void {
  app.act({ type: 'toggleRoadEdge', index: edgeIndex }, { type: 'setRoadWidthText', edgeIndex, text: widthText });
}

/** The formatters put a non-breaking space before the unit; assertions compare plain text. */
export const plain = (text: string): string => text.replace(/ /g, ' ');
