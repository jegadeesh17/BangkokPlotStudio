// The only file that imports deck.gl. One interleaved MapboxOverlay, so our volumes are depth-tested against the map's buildings.
import { MapboxOverlay } from '@deck.gl/mapbox';
import { PathLayer, ScatterplotLayer, SolidPolygonLayer } from '@deck.gl/layers';
import type { Layer, Position } from '@deck.gl/core';
import type { IControl, Map as MaplibreMap } from 'maplibre-gl';
import type { EnvelopeBlock, Floor, LngLat, MultiPolygon, Ring } from '../rules';
import { COLOURS, type Rgba } from './colours';
import type { PickTarget, Scene, SceneEdge, SceneRenderer } from './scene-types';

export interface DeckRendererOptions {
  /** Pass false to fall back to a separate canvas above the map (no occlusion by map buildings). */
  interleaved?: boolean;
}

interface Extrusion {
  polygon: Position[][];
  baseM: number;
  topM: number;
}

interface FloorExtrusion extends Extrusion {
  level: number;
}

// The editing handles stay visible and grabbable even where a building stands in front of the ground.
const ALWAYS_ON_TOP = { depthCompare: 'always' } as const;

const PICK_RADIUS_VERTEX = 9;
const PICK_RADIUS_EDGE = 7;

// Rings at height z, with holes. deck.gl extrudes upward from the ring's own z.
function withZ(ring: Ring, z: number): Position[] {
  return ring.map(([lng, lat]): Position => [lng, lat, z]);
}

function toPositions(points: readonly LngLat[]): Position[] {
  return points.map(([lng, lat]): Position => [lng, lat]);
}

function extrusions(footprint: MultiPolygon, baseM: number, topM: number): Extrusion[] {
  return footprint.map((polygon) => ({ polygon: polygon.map((ring) => withZ(ring, baseM)), baseM, topM }));
}

function envelopeData(blocks: readonly EnvelopeBlock[]): Extrusion[] {
  return blocks.flatMap((block) => extrusions(block.footprint, block.baseM, block.topM));
}

function floorData(floors: readonly Floor[]): FloorExtrusion[] {
  return floors.flatMap((floor) =>
    extrusions(floor.footprint, floor.baseM, floor.topM).map((e) => ({ ...e, level: floor.level })),
  );
}

function closedPath(ring: Ring): Position[] {
  return ring.length > 0 ? toPositions([...ring, ring[0]]) : [];
}

function edgeColour(edge: SceneEdge, valid: boolean): Rgba {
  if (edge.role === 'hover') return COLOURS.edgeHover;
  if (edge.role === 'road') return COLOURS.edgeRoad;
  return valid ? COLOURS.edgePlain : COLOURS.edgeInvalid;
}

// deck.gl 9.4 reads `map.transform.height` (and optional `_nearZ`/`_farZ`/`elevation`) while drawing interleaved.
// MapLibre 6 no longer exposes `map.transform`, so the draw callback throws and the whole map stops rendering.
// Supply the one property deck.gl needs: the map height in CSS pixels, which is what the old transform held.
function ensureTransformShim(map: MaplibreMap): void {
  const holder = map as unknown as { transform?: unknown };
  if (holder.transform !== undefined) return;
  Object.defineProperty(map, 'transform', {
    configurable: true,
    get: () => ({ height: map.getCanvas().clientHeight }),
  });
}

export class DeckSceneRenderer implements SceneRenderer {
  private readonly overlay: MapboxOverlay;
  private readonly map: MaplibreMap;
  // deck.gl adds its layers into the map style, so nothing is drawn until the style has loaded.
  private ready: boolean;
  private latest: Scene | null = null;

  constructor(map: MaplibreMap, options: DeckRendererOptions = {}) {
    this.map = map;
    ensureTransformShim(map);
    this.overlay = new MapboxOverlay({ interleaved: options.interleaved ?? true, layers: [] });
    map.addControl(this.overlay as unknown as IControl);
    this.ready = map.loaded();
    if (!this.ready) {
      map.once('load', () => {
        this.ready = true;
        if (this.latest) this.render(this.latest);
      });
    }
  }

  render(scene: Scene): void {
    this.latest = scene;
    if (!this.ready) return;
    this.overlay.setProps({ layers: this.layers(scene) });
  }

  pick(x: number, y: number): PickTarget | null {
    const vertex = this.overlay.pickObject({ x, y, radius: PICK_RADIUS_VERTEX, layerIds: ['plot-handles'] });
    if (vertex && vertex.index >= 0) return { kind: 'vertex', index: vertex.index };
    const edge = this.overlay.pickObject({ x, y, radius: PICK_RADIUS_EDGE, layerIds: ['plot-edges'] });
    const picked = edge?.object as SceneEdge | undefined;
    if (picked) return { kind: 'edge', index: picked.index };
    return null;
  }

  destroy(): void {
    this.map.removeControl(this.overlay as unknown as IControl);
  }

  private layers(scene: Scene): Layer[] {
    const valid = scene.plot?.valid ?? true;
    const zoneLayer = new PathLayer<Ring>({
      id: 'zone-outline',
      data: scene.zone.length > 0 ? [scene.zone] : [],
      getPath: closedPath,
      getColor: COLOURS.zoneLine,
      getWidth: 2,
      widthUnits: 'pixels',
      pickable: false,
    });

    const setbackLayer = new PathLayer<Ring>({
      id: 'setback-outline',
      data: (scene.setbackOutline ?? []).flatMap((polygon) => polygon),
      getPath: closedPath,
      getColor: COLOURS.setbackLine,
      getWidth: 3,
      widthUnits: 'pixels',
      pickable: false,
    });

    const envelopeLayer = new SolidPolygonLayer<Extrusion>({
      id: 'envelope',
      data: envelopeData(scene.envelope),
      getPolygon: (d) => d.polygon,
      getElevation: (d) => d.topM - d.baseM,
      extruded: true,
      wireframe: true,
      filled: true,
      getFillColor: COLOURS.envelopeFill,
      getLineColor: COLOURS.envelopeEdge,
      material: false,
      pickable: false,
      // Translucent: it must not write depth, or it would hide the design drawn inside it.
      parameters: { depthWriteEnabled: false },
    });

    const design = scene.design;
    const designLayer = new SolidPolygonLayer<FloorExtrusion>({
      id: 'design-floors',
      data: design ? floorData(design.floors) : [],
      getPolygon: (d) => d.polygon,
      getElevation: (d) => d.topM - d.baseM,
      extruded: true,
      wireframe: true,
      filled: true,
      getFillColor: design?.pass === false ? COLOURS.designFailFill : COLOURS.designPassFill,
      getLineColor: COLOURS.designEdge,
      material: { ambient: 0.55, diffuse: 0.6, shininess: 20, specularColor: [60, 60, 60] },
      pickable: false,
      updateTriggers: { getFillColor: [design?.pass] },
    });

    const edgeCasing = new PathLayer<SceneEdge>({
      id: 'plot-edge-casing',
      parameters: ALWAYS_ON_TOP,
      data: scene.edges,
      getPath: (e) => toPositions(e.path),
      getColor: COLOURS.edgeCasing,
      getWidth: 8,
      widthUnits: 'pixels',
      capRounded: true,
      pickable: false,
    });

    const edgeLayer = new PathLayer<SceneEdge>({
      id: 'plot-edges',
      parameters: ALWAYS_ON_TOP,
      data: scene.edges,
      getPath: (e) => toPositions(e.path),
      getColor: (e) => edgeColour(e, valid),
      getWidth: (e) => (e.role === 'road' ? 6 : 4),
      widthUnits: 'pixels',
      widthMinPixels: 4,
      capRounded: true,
      pickable: true,
      updateTriggers: { getColor: [valid], getWidth: [scene.edges.map((e) => e.role).join()], getPath: [scene.edges.length] },
    });

    const handleLayer = new ScatterplotLayer<LngLat>({
      id: 'plot-handles',
      parameters: ALWAYS_ON_TOP,
      data: scene.handles,
      getPosition: (p): Position => [p[0], p[1]],
      getFillColor: COLOURS.handleFill,
      getLineColor: COLOURS.handleLine,
      stroked: true,
      lineWidthUnits: 'pixels',
      getLineWidth: 2,
      radiusUnits: 'pixels',
      getRadius: 6,
      pickable: true,
    });

    // Opaque design before the translucent envelope, so the envelope blends over it.
    return [zoneLayer, setbackLayer, designLayer, envelopeLayer, edgeCasing, edgeLayer, handleLayer];
  }
}
