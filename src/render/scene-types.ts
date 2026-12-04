// What the renderer draws. buildScene (src/app/scene.ts) produces it; the renderer knows nothing about rules or editor state.
import type { EnvelopeBlock, Floor, LngLat, MultiPolygon, Ring } from '../rules';

export type EdgeRole = 'plain' | 'road' | 'hover';

export interface SceneEdge {
  index: number;
  path: [LngLat, LngLat];
  role: EdgeRole;
}

export interface Scene {
  /** Approximate outline of zone ย.10-7. */
  zone: Ring;
  plot: { ring: Ring; closed: boolean; valid: boolean } | null;
  /** Draggable vertices. */
  handles: LngLat[];
  edges: SceneEdge[];
  /** Ground outline of the shown regime's envelope. */
  setbackOutline: MultiPolygon | null;
  /** Shown regime only, translucent. */
  envelope: EnvelopeBlock[];
  /** Shown design only, solid. */
  design: { floors: Floor[]; pass: boolean } | null;
}

export type PickTarget = { kind: 'vertex'; index: number } | { kind: 'edge'; index: number };

export interface SceneRenderer {
  render(scene: Scene): void;
  /** Screen pixels relative to the map canvas; vertices win over edges. */
  pick(x: number, y: number): PickTarget | null;
  destroy(): void;
}

export const EMPTY_SCENE: Scene = {
  zone: [],
  plot: null,
  handles: [],
  edges: [],
  setbackOutline: null,
  envelope: [],
  design: null,
};
