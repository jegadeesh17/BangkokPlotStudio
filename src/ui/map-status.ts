// The small notices on the map: "Loading map…" until the map first goes idle, a failure notice with a Retry button, and a
// non-blocking warning when tiles keep failing after the map has loaded (AC-106).
import type { BasemapStatus } from '../basemap/basemap';
import { h } from './dom';

export interface MapStatusView {
  set(status: BasemapStatus): void;
  /** Shows or hides the "tiles keep failing" warning; it shows only while the map is ready, and never blocks it. */
  setTileNotice(visible: boolean): void;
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
  const warning = h('p', { class: 'map-status warning', role: 'status' }, 'Some map tiles failed to load. Check your connection.');
  container.append(loading, failed, warning);
  let current: BasemapStatus = 'loading';
  let tileNotice = false;
  const showWarning = (): void => {
    warning.hidden = !(tileNotice && current === 'ready');
  };

  const view: MapStatusView = {
    set(status) {
      current = status;
      showWarning();
      const wasFailed = !failed.hidden;
      loading.hidden = status !== 'loading';
      failed.hidden = status !== 'error';
      // Retry vanishes when pressed, so hand focus to the status text instead of dropping it on the page.
      if (wasFailed && status === 'loading') {
        loading.tabIndex = -1;
        loading.focus();
      }
    },
    setTileNotice(visible) {
      tileNotice = visible;
      showWarning();
    },
  };
  view.set('loading');
  return view;
}
