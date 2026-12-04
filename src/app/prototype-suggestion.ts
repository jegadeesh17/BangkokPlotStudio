// prototype: stand-in for the road-edge suggestion. The real version looks for a mapped road that runs close to and
// roughly parallel to one of the plot's edges. This one just marks the longest edge as suggested when a plot closes.
// Delete this file, and the call in main.ts, when the real detection lands.
import type { Ring } from '../rules';
import type { Store } from './store';

/** The index of the longest edge, or null for a ring with fewer than three corners. Edge i runs ring[i] to ring[(i + 1) % n]. */
export function longestEdge(plot: Ring): number | null {
  if (plot.length < 3) return null;
  const kx = Math.cos((plot[0][1] * Math.PI) / 180);
  let best = 0;
  let bestLength = -1;
  plot.forEach((a, i) => {
    const b = plot[(i + 1) % plot.length];
    const length = Math.hypot((b[0] - a[0]) * kx, b[1] - a[1]);
    if (length > bestLength) {
      best = i;
      bestLength = length;
    }
  });
  return best;
}

/** Suggests the longest edge when a drawn plot closes with no road chosen. Returns the unsubscribe function. */
export function watchPlotCloseForPrototype(store: Store): () => void {
  let wasClosed = store.getState().editor.closed;
  return store.subscribe(() => {
    const { closed, vertices, roads } = store.getState().editor;
    const justClosed = closed && !wasClosed;
    wasClosed = closed;
    if (!justClosed || roads.length > 0) return;
    const edgeIndex = longestEdge(vertices);
    if (edgeIndex !== null) store.dispatch({ type: 'suggestRoadEdge', edgeIndex });
  });
}
