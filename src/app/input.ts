// What the rules engine is asked, derived from app state.
import type { EvaluateInput, RoadInput } from '../rules';
import type { AppState } from './store';

/** Null until the plot is closed. Roads without a valid width are left out, which gives the "pick the road" result. */
export function toEvaluateInput(state: AppState): EvaluateInput | null {
  const { vertices, closed, roads } = state.editor;
  if (!closed) return null;
  const roadInputs: RoadInput[] = roads.flatMap((r) => (r.widthM === null ? [] : [{ edgeIndex: r.edgeIndex, widthM: r.widthM }]));
  // prototype: the engine only models condominium for now, so the selected building type is not sent yet.
  return { plot: vertices, roads: roadInputs, buildingType: 'condominium' };
}
