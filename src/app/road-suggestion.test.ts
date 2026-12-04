import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Ring } from '../rules';
import { plotFromMetres, TEST_ORIGIN } from '../rules/test-helpers';
import { qualifyingEdges, suggestRoadEdge, SUGGEST_MAX_ANGLE_DEG, SUGGEST_MAX_DISTANCE_M, watchPlotClose } from './road-suggestion';
import type { RoadLine, RoadLineSource } from './road-suggestion';
import { createStore } from './store';

// A 40 m by 50 m plot. Edge 0 (south) and edge 2 (north) run east-west; edges 1 and 3 run north-south.
const PLOT: Ring = plotFromMetres(TEST_ORIGIN, [
  [-20, -25],
  [20, -25],
  [20, 25],
  [-20, 25],
]);
const line = (...points: [number, number][]): RoadLine => plotFromMetres(TEST_ORIGIN, points);
/** A 100 m long road centreline through (0, y) tilted by the given angle from east. */
const road = (y: number, angleDeg = 0): RoadLine => {
  const dx = 50 * Math.cos((angleDeg * Math.PI) / 180);
  const dy = 50 * Math.sin((angleDeg * Math.PI) / 180);
  return line([-dx, y - dy], [dx, y + dy]);
};

describe('suggested road edge', () => {
  it('uses the thresholds in the specification', () => {
    expect(SUGGEST_MAX_DISTANCE_M).toBe(25);
    expect(SUGGEST_MAX_ANGLE_DEG).toBe(20);
  });

  // AC-60: an edge midpoint within 25 m of a road and within 20 degrees of its direction is suggested.
  it('AC-60 suggests the edge that runs along a road within 25 m', () => {
    expect(suggestRoadEdge(PLOT, [road(-40)])).toBe(0);
    expect(suggestRoadEdge(PLOT, [road(40)])).toBe(2);
    // The same road drawn in the other direction, and a road meeting the edge only partly along its length.
    expect(suggestRoadEdge(PLOT, [line([50, -40], [-50, -40])])).toBe(0);
    expect(suggestRoadEdge(PLOT, [line([-90, -40], [-10, -40])])).toBe(0);
  });

  it('AC-60 accepts a road at 15 degrees and refuses one at 25 degrees', () => {
    expect(suggestRoadEdge(PLOT, [road(-25, 15)])).toBe(0);
    expect(suggestRoadEdge(PLOT, [road(-25, -15)])).toBe(0);
    expect(suggestRoadEdge(PLOT, [road(-25, 25)])).toBeNull();
    expect(suggestRoadEdge(PLOT, [road(-25, -25)])).toBeNull();
  });

  it('AC-60 refuses a road 30 m from every edge, and a road that crosses the edge at right angles', () => {
    expect(suggestRoadEdge(PLOT, [road(-55)])).toBeNull();
    expect(suggestRoadEdge(PLOT, [line([0, -90], [0, -30])])).toBeNull();
  });

  it('AC-60 picks the nearest of several qualifying edges', () => {
    // 15 m from the south edge and 10 m from the north edge.
    const roads = [road(-40), road(35)];
    expect(suggestRoadEdge(PLOT, roads)).toBe(2);
    const ranked = qualifyingEdges(PLOT, roads);
    expect(ranked.map((e) => e.edgeIndex)).toEqual([2, 0]);
    expect(ranked[0].distanceM).toBeCloseTo(10, 0);
    expect(ranked[1].distanceM).toBeCloseTo(15, 0);
  });

  it('AC-60 breaks a tie in distance by the lower edge index', () => {
    // Dyadic coordinates keep both distances exactly equal: a 105 m by 13.5 m plot with a road midway between its long edges.
    const lat = 13.5;
    const lng = 100.5;
    const w = 2 ** -10;
    const h = 2 ** -13;
    const plot: Ring = [[lng, lat], [lng + w, lat], [lng + w, lat + h], [lng, lat + h]];
    const midway: RoadLine = [[lng - w, lat + h / 2], [lng + 2 * w, lat + h / 2]];
    const ranked = qualifyingEdges(plot, [midway]);
    expect(ranked.map((e) => e.edgeIndex)).toEqual([0, 2]);
    expect(ranked[0].distanceM).toBe(ranked[1].distanceM);
    expect(suggestRoadEdge([...plot].reverse(), [midway])).toBe(0);
  });

  // AC-63: nothing qualifies, or the road lines are not loaded.
  it('AC-63 gives null with no road lines, empty lines, one-point lines or a plot without an area', () => {
    expect(suggestRoadEdge(PLOT, [])).toBeNull();
    expect(suggestRoadEdge(PLOT, [[]])).toBeNull();
    expect(suggestRoadEdge(PLOT, [line([0, -30])])).toBeNull();
    expect(suggestRoadEdge(PLOT.slice(0, 2), [road(-40)])).toBeNull();
    expect(qualifyingEdges(PLOT, [])).toEqual([]);
  });

  it('skips a road segment of zero length and still uses the others', () => {
    expect(suggestRoadEdge(PLOT, [line([0, -40], [0, -40], [30, -40])])).toBe(0);
  });

  it('measures against the nearest segment of a bent road', () => {
    // Bends away from the south edge: the second segment runs north-south and is ignored, the first still qualifies.
    expect(suggestRoadEdge(PLOT, [line([-60, -40], [0, -40], [0, -200])])).toBe(0);
  });
});

describe('watching for the plot to close', () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  afterEach(() => warn.mockClear());

  const draw = (store: ReturnType<typeof createStore>, ring: Ring = PLOT): void => {
    for (const point of ring) store.dispatch({ type: 'addVertex', point });
  };
  const southRoad: RoadLineSource = () => [road(-40)];

  // AC-60, AC-61: the suggestion appears when the plot closes, with an empty width.
  it('AC-61 suggests an edge when the plot closes, and leaves the width box empty', () => {
    const store = createStore();
    watchPlotClose(store, southRoad);
    draw(store);
    expect(store.getState().editor.roads).toEqual([]);
    store.dispatch({ type: 'closePlot' });
    expect(store.getState().editor.roads).toEqual([{ edgeIndex: 0, widthM: null, text: '', error: null, suggested: true }]);
  });

  it('AC-64 never dispatches a width, whatever the road line says', () => {
    const store = createStore();
    const seen: string[] = [];
    const dispatch = store.dispatch;
    store.dispatch = (action) => {
      seen.push(action.type);
      dispatch(action);
    };
    watchPlotClose(store, southRoad);
    draw(store);
    store.dispatch({ type: 'closePlot' });
    expect(seen).not.toContain('setRoadWidthText');
    expect(seen.filter((t) => t === 'suggestRoadEdge')).toHaveLength(1);
    expect(store.getState().editor.roads[0]).toMatchObject({ widthM: null, text: '' });
  });

  it('asks for road lines over the plot box grown by 30 m', () => {
    const store = createStore();
    const source = vi.fn<RoadLineSource>(() => []);
    watchPlotClose(store, source);
    draw(store);
    store.dispatch({ type: 'closePlot' });
    expect(source).toHaveBeenCalledTimes(1);
    const [[west, south], [east, north]] = source.mock.calls[0][0];
    const lngs = PLOT.map((p) => p[0]);
    const lats = PLOT.map((p) => p[1]);
    const metresPerDegLat = 110_574;
    const metresPerDegLng = 111_320 * Math.cos((TEST_ORIGIN[1] * Math.PI) / 180);
    expect((Math.min(...lats) - south) * metresPerDegLat).toBeCloseTo(30, 3);
    expect((north - Math.max(...lats)) * metresPerDegLat).toBeCloseTo(30, 3);
    expect((Math.min(...lngs) - west) * metresPerDegLng).toBeCloseTo(30, 3);
    expect((east - Math.max(...lngs)) * metresPerDegLng).toBeCloseTo(30, 3);
  });

  // AC-63: road lines not loaded, or nothing near enough.
  it('AC-63 suggests nothing when no road line is returned or none qualifies', () => {
    for (const source of [(): RoadLine[] => [], (): RoadLine[] => [road(-80)]]) {
      const store = createStore();
      watchPlotClose(store, source);
      draw(store);
      store.dispatch({ type: 'closePlot' });
      expect(store.getState().editor.roads).toEqual([]);
      expect(store.getState().editor.closed).toBe(true);
    }
  });

  it('keeps the plot closed and suggests nothing when reading the road lines throws', () => {
    const store = createStore();
    watchPlotClose(store, () => {
      throw new Error('tile query failed');
    });
    draw(store);
    store.dispatch({ type: 'closePlot' });
    expect(store.getState().editor.closed).toBe(true);
    expect(store.getState().editor.roads).toEqual([]);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  // AC-65: only the close triggers it.
  it('AC-65 does not look again after the road is removed, a corner is dragged or a width is typed', () => {
    const store = createStore();
    const source = vi.fn<RoadLineSource>(southRoad);
    watchPlotClose(store, source);
    draw(store);
    store.dispatch({ type: 'closePlot' });
    expect(source).toHaveBeenCalledTimes(1);
    store.dispatch({ type: 'toggleRoadEdge', index: 0 });
    expect(store.getState().editor.roads).toEqual([]);
    store.dispatch({ type: 'moveVertex', index: 0, point: [PLOT[0][0] - 1e-5, PLOT[0][1]] });
    store.dispatch({ type: 'showDesign', regime: 'B' });
    expect(store.getState().editor.roads).toEqual([]);
    expect(source).toHaveBeenCalledTimes(1);
  });

  it('AC-65 never replaces a road the user chose, even after a drag', () => {
    const store = createStore();
    const source = vi.fn<RoadLineSource>(() => [road(40)]); // would suggest edge 2
    watchPlotClose(store, source);
    draw(store);
    store.dispatch({ type: 'closePlot' });
    store.dispatch({ type: 'toggleRoadEdge', index: 1 });
    store.dispatch({ type: 'setRoadWidthText', edgeIndex: 1, text: '12' });
    store.dispatch({ type: 'moveVertex', index: 3, point: [PLOT[3][0], PLOT[3][1] + 1e-5] });
    expect(store.getState().editor.roads).toEqual([{ edgeIndex: 1, widthM: 12, text: '12', error: null, suggested: false }]);
  });

  it('does not look for a loaded plot that already has its roads', () => {
    const store = createStore();
    const source = vi.fn<RoadLineSource>(southRoad);
    watchPlotClose(store, source);
    store.dispatch({ type: 'loadPlot', vertices: PLOT, roads: [{ edgeIndex: 1, widthM: 12 }] });
    expect(source).not.toHaveBeenCalled();
    expect(store.getState().editor.roads.map((r) => r.edgeIndex)).toEqual([1]);
  });

  // AC-63, AC-77: a plot loaded with no road edge (a shared link made before one was chosen) is left without one.
  it('AC-63 AC-77 does not suggest an edge for a plot loaded with no roads, on an empty page or over a plot being drawn', () => {
    for (const drawFirst of [false, true]) {
      const store = createStore();
      const source = vi.fn<RoadLineSource>(southRoad);
      watchPlotClose(store, source);
      if (drawFirst) draw(store, PLOT.slice(0, 3));
      store.dispatch({ type: 'loadPlot', vertices: PLOT, roads: [] });
      expect(store.getState().editor.closed).toBe(true);
      expect(store.getState().editor.roads).toEqual([]);
      expect(source).not.toHaveBeenCalled();
    }
  });

  it('looks again for the next plot after the editor is cleared', () => {
    const store = createStore();
    const source = vi.fn<RoadLineSource>(southRoad);
    watchPlotClose(store, source);
    draw(store);
    store.dispatch({ type: 'closePlot' });
    store.dispatch({ type: 'clearPlot' });
    draw(store);
    store.dispatch({ type: 'closePlot' });
    expect(source).toHaveBeenCalledTimes(2);
    expect(store.getState().editor.roads).toHaveLength(1);
  });

  it('stops when unsubscribed', () => {
    const store = createStore();
    const source = vi.fn<RoadLineSource>(southRoad);
    const stop = watchPlotClose(store, source);
    stop();
    draw(store);
    store.dispatch({ type: 'closePlot' });
    expect(source).not.toHaveBeenCalled();
    expect(store.getState().editor.roads).toEqual([]);
  });
});

