import { describe, expect, it } from 'vitest';
import { editorReducer, INITIAL_EDITOR_STATE } from '../editor/editor-reducer';
import type { EditorEvent, EditorState } from '../editor/editor-reducer';
import type { LngLat } from '../rules';
import { ROAD_SLIDER, roadSliderValue } from './panel';

const SQUARE: LngLat[] = [
  [100.5, 13.7],
  [100.501, 13.7],
  [100.501, 13.701],
  [100.5, 13.701],
];

/** A closed square plot whose first edge is a road, after the given width texts have been typed or slid into its box. */
function withRoadTyped(...texts: string[]): EditorState {
  const events: EditorEvent[] = [
    ...SQUARE.map((point): EditorEvent => ({ type: 'addVertex', point })),
    { type: 'closePlot' },
    { type: 'toggleRoadEdge', index: 0 },
    ...texts.map((text): EditorEvent => ({ type: 'setRoadWidthText', edgeIndex: 0, text })),
  ];
  return events.reduce(editorReducer, INITIAL_EDITOR_STATE);
}

/** Where the slider sits for the road on edge 0 of this editor state. */
const positionFor = (state: EditorState): number => roadSliderValue(state.roads[0].widthM);

describe('road-width slider range', () => {
  it('runs from 3 m to 30 m in steps of 0.5 m (AC-110)', () => {
    expect(ROAD_SLIDER).toEqual({ min: 3, max: 30, step: 0.5 });
  });
});

describe('slider position from a width', () => {
  it('sits on the width itself when that is a multiple of the step (AC-112)', () => {
    expect(roadSliderValue(10)).toBe(10);
    expect(roadSliderValue(12.5)).toBe(12.5);
    expect(roadSliderValue(3)).toBe(3);
    expect(roadSliderValue(30)).toBe(30);
  });

  it('moves to the nearest 0.5 m for a width between steps (AC-112)', () => {
    expect(roadSliderValue(10.2)).toBe(10);
    expect(roadSliderValue(10.3)).toBe(10.5);
    expect(roadSliderValue(11.74)).toBe(11.5);
    expect(roadSliderValue(11.76)).toBe(12);
  });

  it('stops at the ends for a width outside the range (AC-113)', () => {
    expect(roadSliderValue(2)).toBe(3);
    expect(roadSliderValue(0.1)).toBe(3);
    expect(roadSliderValue(40)).toBe(30);
    expect(roadSliderValue(100)).toBe(30);
  });

  it('rests at the low end while no width has been entered', () => {
    expect(roadSliderValue(null)).toBe(3);
  });
});

describe('slider position follows the typed road width', () => {
  it('follows a valid width typed in the box, to the nearest step (AC-112)', () => {
    expect(positionFor(withRoadTyped('12'))).toBe(12);
    expect(positionFor(withRoadTyped('1', '12', '12.', '12.3'))).toBe(12.5);
  });

  it('follows the text a slider move puts in the box, with the same effect as typing it (AC-111)', () => {
    const state = withRoadTyped('10.5');
    expect(state.roads[0].text).toBe('10.5');
    expect(state.roads[0].widthM).toBe(10.5);
    expect(positionFor(state)).toBe(10.5);
  });

  it('keeps a width of 2 or 40 as typed and puts the slider at the nearest end (AC-113)', () => {
    const narrow = withRoadTyped('2');
    expect(narrow.roads[0]).toMatchObject({ text: '2', widthM: 2, error: null });
    expect(positionFor(narrow)).toBe(3);
    const wide = withRoadTyped('40');
    expect(wide.roads[0]).toMatchObject({ text: '40', widthM: 40, error: null });
    expect(positionFor(wide)).toBe(30);
  });

  it('keeps the slider at the previous valid width when the typed width is rejected (AC-113)', () => {
    const rejected = withRoadTyped('12', '12x');
    expect(rejected.roads[0].error).not.toBeNull();
    expect(rejected.roads[0].text).toBe('12x');
    expect(positionFor(rejected)).toBe(12);
    // A width above 100 m is rejected by the width rule even though the slider ends at 30 m.
    expect(positionFor(withRoadTyped('16', '101'))).toBe(16);
    expect(positionFor(withRoadTyped('16', '0'))).toBe(16);
    expect(positionFor(withRoadTyped('16', ''))).toBe(16);
  });
});
