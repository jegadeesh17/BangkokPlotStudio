// The small notice on the map: "Loading map…" until the map first goes idle, and a failure notice with a Retry button.
import type { BasemapStatus } from '../basemap/basemap';
import { h } from './dom';

export interface MapStatusView {
  set(status: BasemapStatus): void;
}

export function createMapStatus(container: HTMLElement, onRetry: () => void): MapStatusView {
  const loading = h('p', { class: 'map-status loading', role: 'status' }, 'Loading map…');
  const retry = h('button', { type: 'button', class: 'btn primary' }, 'Retry');
  retry.addEventListener('click', onRetry);
  const failed = h(
    'div',
    { class: 'map-status failed', role: 'alert' },
    h('p', {}, 'The map could not be loaded. Check your connection, then try again.'),
    retry,
  );
  container.append(loading, failed);

  const view: MapStatusView = {
    set(status) {
      const wasFailed = !failed.hidden;
      loading.hidden = status !== 'loading';
      failed.hidden = status !== 'error';
      // Retry vanishes when pressed, so hand focus to the status text instead of dropping it on the page.
      if (wasFailed && status === 'loading') {
        loading.tabIndex = -1;
        loading.focus();
      }
    },
  };
  view.set('loading');
  return view;
}
