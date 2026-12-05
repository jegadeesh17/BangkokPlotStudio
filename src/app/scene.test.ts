import { describe, expect, it } from 'vitest';
import { evaluate } from '../rules';
import type { EnvelopeStage, EnvelopeStageId, EvaluateResult, LngLat } from '../rules';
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

describe('buildScene rule steps', () => {
  const ok = evaluate(FIXTURE_INPUT);
  if (ok.status !== 'ok') throw new Error('the fixture plot must evaluate to designs');
  const stagesOf = (regime: 'A' | 'B'): EnvelopeStage[] => {
    const stages = ok.regimes[regime].envelope.stages;
    if (!stages) throw new Error('evaluate left the stages out');
    return stages;
  };
  const stageOf = (regime: 'A' | 'B', id: EnvelopeStageId): EnvelopeStage => {
    const found = stagesOf(regime).find((s) => s.id === id);
    if (!found) throw new Error(`no ${id} stage`);
    return found;
  };
  const at = (step: AppState['step'], shown: 'A' | 'B' = 'B', result: EvaluateResult = ok): ReturnType<typeof buildScene> =>
    buildScene(stateAfter([...withRoad, { type: 'showStage', stage: step }, { type: 'showDesign', regime: shown }]), result);

  // AC-50: the default step draws the final envelope and the design, as the first release did.
  it('AC-50 draws the final envelope and the design on the last step', () => {
    const scene = at('far-cap');
    expect(scene.envelope).toBe(ok.regimes.B.envelope.blocks);
    expect(scene.setbackOutline).toBe(ok.regimes.B.envelope.setbackOutline);
    expect(scene.design).not.toBeNull();
  });

  // AC-50: a result without stages behaves as the last step on every step.
  it('AC-50 draws the final envelope and the design on any step when the result carries no stages', () => {
    const fixture = FIXTURE_RESULT;
    if (fixture.status !== 'ok') throw new Error('fixture must be ok');
    expect(fixture.regimes.B.envelope.stages).toBeUndefined();
    for (const step of ['plot', 'building-line', 'setbacks', 'height-plane', 'far-cap'] as const) {
      const scene = at(step, 'B', fixture);
      expect(scene.envelope, step).toBe(fixture.regimes.B.envelope.blocks);
      expect(scene.setbackOutline, step).toBe(fixture.regimes.B.envelope.setbackOutline);
      expect(scene.design, step).not.toBeNull();
    }
  });

  // AC-51: the plot step shows only the plot edges.
  it('AC-51 draws no envelope, outline or design on the plot step', () => {
    const scene = at('plot');
    expect(scene.envelope).toEqual([]);
    expect(scene.setbackOutline).toBeNull();
    expect(scene.design).toBeNull();
    expect(scene.edges).toHaveLength(4);
  });

  // AC-52: the building-line step draws the plot without the road strip as one block from the ground.
  it('AC-52 draws the engine stage as one block from the ground for the road building line step, without the design', () => {
    const stage = stageOf('B', 'building-line');
    const scene = at('building-line');
    expect(scene.envelope).toBe(stage.blocks);
    expect(scene.envelope).toHaveLength(1);
    expect(scene.envelope[0].baseM).toBe(0);
    expect(scene.envelope[0].topM).toBeGreaterThan(0);
    expect(scene.setbackOutline).toBe(stage.outline);
    expect(scene.design).toBeNull();
  });

  // AC-53: the setback step uses the regime's own outline, so it differs between designs.
  it('AC-53 draws the setback outline of the shown regime as a block on the setbacks step', () => {
    for (const regime of ['A', 'B'] as const) {
      const stage = stageOf(regime, 'setbacks');
      const scene = at('setbacks', regime);
      expect(scene.setbackOutline).toBe(stage.outline);
      expect(scene.setbackOutline).toEqual(ok.regimes[regime].envelope.setbackOutline);
      expect(scene.envelope).toBe(stage.blocks);
      expect(scene.envelope).toHaveLength(1);
      expect(scene.design).toBeNull();
    }
    expect(at('setbacks', 'A').setbackOutline).not.toEqual(at('setbacks', 'B').setbackOutline);
  });

  // AC-54: the height-plane step draws the stepped envelope but not the design.
  it('AC-54 draws the stepped envelope without the design on the height plane step', () => {
    for (const regime of ['A', 'B'] as const) {
      const scene = at('height-plane', regime);
      expect(scene.envelope).toEqual(ok.regimes[regime].envelope.blocks);
      expect(scene.setbackOutline).toBe(stageOf(regime, 'height-plane').outline);
      expect(scene.design).toBeNull();
    }
  });

  // AC-56: the step stays selected when the other design is shown.
  it('AC-56 keeps the step when the shown design changes', () => {
    const state = stateAfter([...withRoad, { type: 'showStage', stage: 'setbacks' }, { type: 'showDesign', regime: 'A' }]);
    expect(state.step).toBe('setbacks');
    expect(buildScene(state, ok).setbackOutline).toBe(stageOf('A', 'setbacks').outline);
  });

  // AC-58: a regime with no buildable ground draws nothing after the setbacks, and nothing throws.
  it('AC-58 draws no envelope on later steps for a regime with no buildable area', () => {
    // A plot 10 m wide leaves no ground inside Design B's setbacks.
    const narrow = evaluate({ ...FIXTURE_INPUT, plot: [[100.5, 13.7], [100.50009, 13.7], [100.50009, 13.70045], [100.5, 13.70045]] });
    if (narrow.status !== 'ok') throw new Error('the narrow plot must still evaluate to designs');
    expect(narrow.regimes.B.envelope.buildable).toBe(false);
    for (const step of ['setbacks', 'height-plane', 'far-cap'] as const) {
      const state = stateAfter([...withRoad, { type: 'showStage', stage: step }, { type: 'showDesign', regime: 'B' }]);
      const scene = buildScene(state, narrow);
      expect(scene.setbackOutline, step).toBeNull();
      expect(scene.envelope, step).toEqual([]);
    }
  });

  it('draws no envelope for any step while no road width is known', () => {
    const state = stateAfter([...drawP1, { type: 'showStage', stage: 'setbacks' }]);
    const needsRoad: EvaluateResult = { status: 'needs-road', plot: ok.plot, rules: [], warnings: [] };
    expect(buildScene(state, needsRoad).envelope).toEqual([]);
  });
});

describe('buildScene open space', () => {
  const ok = evaluate(FIXTURE_INPUT);
  if (ok.status !== 'ok') throw new Error('the fixture plot must evaluate to designs');
  const shown = (regime: 'A' | 'B', result: EvaluateResult = ok, extra: AppAction[] = []): ReturnType<typeof buildScene> =>
    buildScene(stateAfter([...withRoad, ...extra, { type: 'showDesign', regime }]), result);
  const withoutFloors = (): EvaluateResult => {
    const { openSpaceGround: _dropped, ...rest } = ok.regimes.A.design;
    return { ...ok, regimes: { ...ok.regimes, A: { ...ok.regimes.A, design: { ...rest, floors: [] } } } };
  };

  // AC-124: the shown design's uncovered ground is what gets drawn.
  it('AC-124 carries the open-space ground of the shown design on the last step', () => {
    const ground = ok.regimes.A.design.openSpaceGround;
    expect(ground && ground.length).toBeGreaterThan(0);
    expect(shown('A').openSpace).toBe(ground);
  });

  // AC-125: switching the shown design changes what is drawn; editing the inputs redraws it from the new result.
  it('AC-125 follows the selected design and the latest result', () => {
    const a = ok.regimes.A.design.openSpaceGround;
    const b = ok.regimes.B.design.openSpaceGround;
    expect(a).toBeDefined();
    expect(b).toBeDefined();
    expect(shown('B').openSpace).toBe(b);
    expect(shown('B').openSpace).not.toBe(shown('A').openSpace);

    const edited = evaluate({ ...FIXTURE_INPUT, roads: [{ edgeIndex: 0, widthM: 10 }] });
    if (edited.status !== 'ok') throw new Error('the edited plot must evaluate to designs');
    expect(shown('A', edited).openSpace).toBe(edited.regimes.A.design.openSpaceGround);
    expect(shown('A', edited).openSpace).not.toBe(a);
  });

  // AC-126: nothing is drawn while there is no complete, valid plot with a road width, or for a design with no floors.
  it('AC-126 draws no open space for an incomplete or invalid plot, with no road width, or for a design with no floors', () => {
    expect(buildScene(INITIAL_APP_STATE, null).openSpace ?? null).toBeNull();
    expect(buildScene(stateAfter(drawP1.slice(0, 3)), null).openSpace ?? null).toBeNull();
    const invalid: EvaluateResult = { status: 'invalid', issues: [{ code: 'edges-cross', message: 'Plot edges must not cross' }], plotAreaM2: null };
    expect(buildScene(stateAfter(drawP1), invalid).openSpace ?? null).toBeNull();
    const needsRoad: EvaluateResult = { status: 'needs-road', plot: ok.plot, rules: [], warnings: [] };
    expect(buildScene(stateAfter(drawP1), needsRoad).openSpace ?? null).toBeNull();
    expect(shown('A', withoutFloors()).openSpace ?? null).toBeNull();
  });

  // AC-124: the open space belongs with the design, so it is drawn only on the last step.
  it('AC-124 draws no open space on the earlier steps', () => {
    for (const step of ['plot', 'building-line', 'setbacks', 'height-plane'] as const) {
      expect(shown('A', ok, [{ type: 'showStage', stage: step }]).openSpace ?? null, step).toBeNull();
    }
    expect(shown('A', ok, [{ type: 'showStage', stage: 'far-cap' }]).openSpace).toBe(ok.regimes.A.design.openSpaceGround);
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
