// Turns app state and the engine's result into the Scene the renderer draws. Pure.
import { ZONE_OUTLINE } from '../rules';
import type { EvaluateResult, LngLat } from '../rules';
import type { EdgeRole, Scene, SceneEdge, ScenePreview } from '../render/scene-types';
import { prototypeStages } from './prototype-stages';
import type { AppState } from './store';

function edgesOf(state: AppState): SceneEdge[] {
  const { vertices, closed, roads } = state.editor;
  const count = closed ? vertices.length : vertices.length - 1;
  const edges: SceneEdge[] = [];
  for (let i = 0; i < count; i++) {
    const path: [LngLat, LngLat] = [vertices[i], vertices[(i + 1) % vertices.length]];
    const isRoad = roads.some((r) => r.edgeIndex === i);
    const isHover = closed && state.hover?.kind === 'edge' && state.hover.index === i;
    const role: EdgeRole = isRoad ? 'road' : isHover ? 'hover' : 'plain';
    edges.push({ index: i, path, role });
  }
  return edges;
}

function previewOf(state: AppState): ScenePreview | null {
  const { vertices, closed, cursor } = state.editor;
  if (closed || !cursor || vertices.length === 0) return null;
  const last = vertices[vertices.length - 1];
  // The pointer is already over the first corner (the same pick that makes a click close the ring), so snap the line to it.
  const closing = vertices.length >= 3 && state.hover?.kind === 'vertex' && state.hover.index === 0;
  const end = closing ? vertices[0] : cursor;
  if (last[0] === end[0] && last[1] === end[1]) return null;
  return { path: [last, end], closeHint: closing ? vertices[0] : null };
}

export function buildScene(state: AppState, result: EvaluateResult | null): Scene {
  const { vertices, closed } = state.editor;
  const plot = vertices.length === 0 ? null : { ring: vertices, closed, valid: result?.status !== 'invalid' };
  const scene: Scene = {
    zone: ZONE_OUTLINE,
    plot,
    handles: [...vertices],
    edges: edgesOf(state),
    setbackOutline: null,
    envelope: [],
    design: null,
  };
  const preview = previewOf(state);
  if (preview) scene.preview = preview;
  if (result?.status !== 'ok') return scene;

  const regime = result.regimes[state.shown];
  if (state.step !== 'far-cap') {
    // prototype: the stages come from the stand-in adapter; the engine's own `stages` replace this call later.
    const roads = state.editor.roads.flatMap((r) => (r.widthM === null ? [] : [{ edgeIndex: r.edgeIndex, widthM: r.widthM }]));
    const stage = prototypeStages(vertices, roads, result, state.shown).find((s) => s.id === state.step);
    if (stage) {
      // Before the setbacks the plot edges already show the outline, and the design appears only on the last step.
      return { ...scene, setbackOutline: state.step === 'plot' || stage.outline.length === 0 ? null : stage.outline, envelope: stage.blocks };
    }
  }
  return {
    ...scene,
    setbackOutline: regime.envelope.buildable ? regime.envelope.setbackOutline : null,
    envelope: regime.envelope.blocks,
    design: { floors: regime.design.floors, pass: regime.design.pass },
  };
}
