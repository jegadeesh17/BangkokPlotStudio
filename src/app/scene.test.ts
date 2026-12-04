import { describe, expect, it } from 'vitest';
import type { EvaluateResult, LngLat } from '../rules';
import { FIXTURE_INPUT, FIXTURE_RESULT } from '../rules/fixture';
import { RecordingRenderer } from '../render/recording-renderer';
import { buildScene } from './scene';
import { appReducer, INITIAL_APP_STATE } from './store';
import type { AppAction, AppState } from './store';

function stateAfter(actions: AppAction[]): AppState {
  return actions.reduce(appReducer, INITIAL_APP_STATE);
}

const drawP1: AppAction[] = [...FIXTURE_INPUT.plot.map((point): AppAction => ({ type: 'addVertex', point })), { type: 'closePlot' }];
const withRoad: AppAction[] = [...drawP1, { type: 'toggleRoadEdge', index: 0 }, { type: 'setRoadWidthText', edgeIndex: 0, text: '12' }];

describe('buildScene', () => {
  it('draws only the zone outline before any plot exists', () => {
    const scene = buildScene(INITIAL_APP_STATE, null);
    expect(scene.zone.length).toBeGreaterThan(2);
    expect(scene.plot).toBeNull();
    expect(scene.edges).toEqual([]);
    expect(scene.envelope).toEqual([]);
    expect(scene.design).toBeNull();
  });

  it('shows the open outline and its vertices while drawing', () => {
    const scene = buildScene(stateAfter(drawP1.slice(0, 3)), null);
    expect(scene.plot).toMatchObject({ closed: false, valid: true });
    expect(scene.handles).toHaveLength(3);
    expect(scene.edges.map((e) => e.index)).toEqual([0, 1]);
  });

  // AC-08: with no road edge chosen there is no envelope and no design.
  it('AC-08 shows the closed plot but no envelope or design while no road is chosen', () => {
    const state = stateAfter(drawP1);
    const result: EvaluateResult = { status: 'needs-road', plot: FIXTURE_RESULT.status === 'ok' ? FIXTURE_RESULT.plot : (undefined as never), rules: [], warnings: [] };
    const scene = buildScene(state, result);
    expect(scene.edges).toHaveLength(4);
    expect(scene.envelope).toEqual([]);
    expect(scene.design).toBeNull();
    expect(scene.setbackOutline).toBeNull();
  });

  // AC-09: the chosen edge is highlighted as the road.
  it('AC-09 marks the chosen edge as the road and the hovered edge as hover', () => {
    const state = appReducer(stateAfter(withRoad), { type: 'hover', target: { kind: 'edge', index: 2 } });
    const roles = buildScene(state, FIXTURE_RESULT).edges.map((e) => e.role);
    expect(roles).toEqual(['road', 'plain', 'hover', 'plain']);
  });

  it('keeps a road edge highlighted as the road even when hovered', () => {
    const state = appReducer(stateAfter(withRoad), { type: 'hover', target: { kind: 'edge', index: 0 } });
    expect(buildScene(state, FIXTURE_RESULT).edges[0].role).toBe('road');
  });

  // AC-28: the shown regime's envelope and design are drawn, and the design toggle switches between them.
  it('AC-28 draws the envelope and design of the shown regime only', () => {
    if (FIXTURE_RESULT.status !== 'ok') throw new Error('fixture must be ok');
    const a = buildScene(stateAfter(withRoad), FIXTURE_RESULT);
    expect(a.envelope).toBe(FIXTURE_RESULT.regimes.A.envelope.blocks);
    expect(a.design?.floors).toBe(FIXTURE_RESULT.regimes.A.design.floors);
    expect(a.design?.pass).toBe(FIXTURE_RESULT.regimes.A.design.pass);

    const b = buildScene(appReducer(stateAfter(withRoad), { type: 'showDesign', regime: 'B' }), FIXTURE_RESULT);
    expect(b.envelope).toBe(FIXTURE_RESULT.regimes.B.envelope.blocks);
    expect(b.design?.floors).toBe(FIXTURE_RESULT.regimes.B.design.floors);
    expect(b.setbackOutline).toBe(FIXTURE_RESULT.regimes.B.envelope.setbackOutline);
  });

  // AC-05: an invalid plot is outlined as invalid and shows no envelope or designs.
  it('AC-05 flags an invalid plot and draws no envelope or design', () => {
    const invalid: EvaluateResult = { status: 'invalid', issues: [{ code: 'edges-cross', message: 'Plot edges must not cross' }], plotAreaM2: null };
    const scene = buildScene(stateAfter(drawP1), invalid);
    expect(scene.plot?.valid).toBe(false);
    expect(scene.envelope).toEqual([]);
    expect(scene.design).toBeNull();
  });

  it('draws no setback outline for a regime with no buildable area', () => {
    if (FIXTURE_RESULT.status !== 'ok') throw new Error('fixture must be ok');
    const unbuildable: EvaluateResult = {
      ...FIXTURE_RESULT,
      regimes: { ...FIXTURE_RESULT.regimes, A: { ...FIXTURE_RESULT.regimes.A, envelope: { ...FIXTURE_RESULT.regimes.A.envelope, buildable: false } } },
    };
    expect(buildScene(stateAfter(withRoad), unbuildable).setbackOutline).toBeNull();
  });
});

describe('buildScene rubber-band preview', () => {
  const cursor: LngLat = [FIXTURE_INPUT.plot[2][0] + 0.0001, FIXTURE_INPUT.plot[2][1] + 0.0001];
  const drawing = (corners: number): AppAction[] => [
    ...FIXTURE_INPUT.plot.slice(0, corners).map((point): AppAction => ({ type: 'addVertex', point })),
    { type: 'pointerMove', point: cursor },
  ];

  it('draws a line from the last corner to the pointer while drawing', () => {
    const scene = buildScene(stateAfter(drawing(3)), null);
    expect(scene.preview).toEqual({ path: [FIXTURE_INPUT.plot[2], cursor], closeHint: null });
  });

  it('draws no preview before the first corner, once the pointer has left, or on a zero-length line', () => {
    expect(buildScene(stateAfter([{ type: 'pointerMove', point: cursor }]), null).preview).toBeUndefined();
    expect(buildScene(stateAfter([...drawing(2), { type: 'pointerMove', point: null }]), null).preview).toBeUndefined();
    const onLastCorner: AppAction[] = [...drawing(2), { type: 'pointerMove', point: FIXTURE_INPUT.plot[1] }];
    expect(buildScene(stateAfter(onLastCorner), null).preview).toBeUndefined();
  });

  it('shows the closing hint and snaps to the first corner only while the pointer is over it', () => {
    const over = appReducer(stateAfter(drawing(3)), { type: 'hover', target: { kind: 'vertex', index: 0 } });
    expect(buildScene(over, null).preview).toEqual({ path: [FIXTURE_INPUT.plot[2], FIXTURE_INPUT.plot[0]], closeHint: FIXTURE_INPUT.plot[0] });
    const overLast = appReducer(stateAfter(drawing(3)), { type: 'hover', target: { kind: 'vertex', index: 2 } });
    expect(buildScene(overLast, null).preview?.closeHint).toBeNull();
  });

  it('offers no closing hint with fewer than three corners, because a click would not close the plot', () => {
    const over = appReducer(stateAfter(drawing(2)), { type: 'hover', target: { kind: 'vertex', index: 0 } });
    expect(buildScene(over, null).preview?.closeHint).toBeNull();
  });

  it('draws no preview after the plot closes', () => {
    expect(buildScene(stateAfter([...drawing(4), { type: 'closePlot' }]), null).preview).toBeUndefined();
  });
});

describe('RecordingRenderer', () => {
  it('stores rendered scenes and answers scripted picks', () => {
    const renderer = new RecordingRenderer();
    renderer.pickAt = (x, y) => (x === 1 && y === 2 ? { kind: 'vertex', index: 3 } : null);
    const scene = buildScene(INITIAL_APP_STATE, null);
    renderer.render(scene);
    expect(renderer.lastScene).toBe(scene);
    expect(renderer.pick(1, 2)).toEqual({ kind: 'vertex', index: 3 });
    expect(renderer.pick(0, 0)).toBeNull();
    renderer.destroy();
    expect(renderer.destroyed).toBe(true);
  });
});
