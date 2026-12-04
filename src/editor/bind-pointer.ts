// Thin binding from map pointer events to editor actions. Hides click-versus-drag, closing the ring and drag-pan toggling.
import type { Map as MaplibreMap, MapMouseEvent, MapTouchEvent } from 'maplibre-gl';
import type { AppAction, Store } from '../app/store';
import type { SceneRenderer } from '../render/scene-types';

type PointerEvent = MapMouseEvent | MapTouchEvent;

/** A click this close (in pixels) to the previous point is the second click of a double-click, not a new corner. */
const SAME_SPOT_PX = 5;

/** The click that follows a drag release arrives within this long; a click later than that is a new one. */
const DRAG_CLICK_WINDOW_MS = 250;

/**
 * After a vertex drag the map still sends a click for the release; it must not add a corner or toggle a road.
 * But a drag can also end with the mouse released outside the map, which sends no click, so the flag must not
 * outlive the release: only a click right after the drag ended is swallowed.
 */
export function swallowsClickAfterDrag(dragMoved: boolean, dragEndedAt: number | null, now: number): boolean {
  return dragMoved && dragEndedAt !== null && now - dragEndedAt >= 0 && now - dragEndedAt < DRAG_CLICK_WINDOW_MS;
}

function isTypingTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable);
}

/**
 * `canDraw` lets the caller hold drawing back (for example until the map style has loaded); clicks, double-clicks and
 * Enter do nothing while it returns false. Dragging existing corners and the camera are not affected.
 */
export function bindPointer(map: MaplibreMap, renderer: SceneRenderer, store: Store, canDraw: () => boolean = () => true): () => void {
  const dispatch = (action: AppAction): void => store.dispatch(action);
  const canvas = map.getCanvas();
  let dragging: number | null = null;
  let dragMoved = false;
  let dragEndedAt: number | null = null;

  const lngLatOf = (e: PointerEvent): [number, number] => [e.lngLat.lng, e.lngLat.lat];

  const updateCursor = (): void => {
    const { editor, hover } = store.getState();
    if (dragging !== null) canvas.style.cursor = 'grabbing';
    else if (!editor.closed) canvas.style.cursor = canDraw() ? 'crosshair' : 'progress';
    else if (hover?.kind === 'vertex') canvas.style.cursor = 'grab';
    else if (hover?.kind === 'edge') canvas.style.cursor = 'pointer';
    else canvas.style.cursor = '';
  };

  const syncDoubleClickZoom = (): void => {
    // Drawing closes the ring on double-click, so the map must not also zoom.
    if (store.getState().editor.closed) map.doubleClickZoom.enable();
    else map.doubleClickZoom.disable();
  };

  const unsubscribe = store.subscribe(() => {
    syncDoubleClickZoom();
    updateCursor();
  });
  syncDoubleClickZoom();
  updateCursor();

  const onDown = (e: PointerEvent): void => {
    const { editor } = store.getState();
    if (!editor.closed) return;
    const target = renderer.pick(e.point.x, e.point.y);
    if (target?.kind !== 'vertex') return;
    dragging = target.index;
    dragMoved = false;
    dragEndedAt = null;
    e.preventDefault();
    map.dragPan.disable();
    updateCursor();
  };

  const onMove = (e: PointerEvent): void => {
    if (dragging !== null) {
      dragMoved = true;
      dispatch({ type: 'moveVertex', index: dragging, point: lngLatOf(e) });
      return;
    }
    if (e.type === 'touchmove') return;
    updateCursor(); // picks up the map becoming ready, which changes no store state
    dispatch({ type: 'hover', target: renderer.pick(e.point.x, e.point.y) });
    // While the ring is open the pointer also drives the rubber-band line; a closed plot ignores it.
    if (!store.getState().editor.closed) dispatch({ type: 'pointerMove', point: lngLatOf(e) });
  };

  const onLeave = (): void => {
    if (dragging !== null) return;
    dispatch({ type: 'hover', target: null });
    dispatch({ type: 'pointerMove', point: null });
  };

  const endDrag = (): void => {
    if (dragging === null) return;
    dragging = null;
    dragEndedAt = performance.now();
    map.dragPan.enable();
    updateCursor();
  };

  const onClick = (e: MapMouseEvent): void => {
    if (dragMoved) {
      const swallow = swallowsClickAfterDrag(dragMoved, dragEndedAt, performance.now());
      dragMoved = false;
      dragEndedAt = null;
      if (swallow) return;
    }
    const { editor } = store.getState();
    const target = renderer.pick(e.point.x, e.point.y);
    if (editor.closed) {
      if (target?.kind === 'edge') dispatch({ type: 'toggleRoadEdge', index: target.index });
      return;
    }
    if (!canDraw()) return;
    if (target?.kind === 'vertex' && target.index === 0 && editor.vertices.length >= 3) {
      dispatch({ type: 'closePlot' });
      return;
    }
    const last = editor.vertices[editor.vertices.length - 1];
    if (last) {
      const p = map.project([last[0], last[1]]);
      if (Math.hypot(p.x - e.point.x, p.y - e.point.y) < SAME_SPOT_PX) return;
    }
    dispatch({ type: 'addVertex', point: lngLatOf(e) });
  };

  const onDoubleClick = (e: MapMouseEvent): void => {
    const { editor } = store.getState();
    if (editor.closed || !canDraw()) return;
    e.preventDefault();
    dispatch({ type: 'closePlot' });
  };

  const onKey = (e: KeyboardEvent): void => {
    if (isTypingTarget(e.target)) return;
    if (e.key === 'Enter') {
      if (canDraw()) dispatch({ type: 'closePlot' });
    }
    else if (e.key === 'Escape') dispatch({ type: 'cancelDrawing' });
  };

  map.on('mousedown', onDown);
  map.on('touchstart', onDown);
  map.on('mousemove', onMove);
  map.on('touchmove', onMove);
  map.on('mouseup', endDrag);
  map.on('touchend', endDrag);
  map.on('touchcancel', endDrag);
  map.on('click', onClick);
  map.on('dblclick', onDoubleClick);
  canvas.addEventListener('mouseleave', onLeave);
  window.addEventListener('keydown', onKey);
  // A release outside the map still has to end the drag, or panning stays disabled.
  window.addEventListener('mouseup', endDrag);

  return () => {
    unsubscribe();
    map.off('mousedown', onDown);
    map.off('touchstart', onDown);
    map.off('mousemove', onMove);
    map.off('touchmove', onMove);
    map.off('mouseup', endDrag);
    map.off('touchend', endDrag);
    map.off('touchcancel', endDrag);
    map.off('click', onClick);
    map.off('dblclick', onDoubleClick);
    canvas.removeEventListener('mouseleave', onLeave);
    window.removeEventListener('keydown', onKey);
    window.removeEventListener('mouseup', endDrag);
  };
}
