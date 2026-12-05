// The only file that imports deck.gl. One interleaved MapboxOverlay, so our volumes are depth-tested against the map's buildings.
import { MapboxOverlay } from '@deck.gl/mapbox';
import { PathLayer, ScatterplotLayer, SolidPolygonLayer, TextLayer } from '@deck.gl/layers';
import type { Layer, Position } from '@deck.gl/core';
import type { IControl, Map as MaplibreMap } from 'maplibre-gl';
import type { EnvelopeBlock, Floor, LngLat, MultiPolygon, Ring } from '../rules';
import { COLOURS, LABEL_FONT, OPEN_SPACE, type Rgba } from './colours';
import type { PickTarget, Scene, SceneEdge, ScenePreview, SceneRenderer } from './scene-types';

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

// The ground sits a hair above the map's own ground so the two never fight for the same depth.
const OPEN_SPACE_LIFT_M = 0.05;

// Zone outline width and its light halo, in screen pixels. Kept below the plot edges (4 to 8 px) so they stay the focus.
const ZONE_LINE_PX = 3;
const ZONE_CASING_PX = 7;

// Rubber-band line: dash and gap lengths in screen pixels.
const DASH_PX = 9;
const GAP_PX = 6;
const CLOSE_RING_RADIUS_PX = 14;

// Pick radii in screen pixels. A finger is far less precise than a mouse, so coarse pointers get bigger targets.
const PICK_RADIUS_VERTEX = 11;
const PICK_RADIUS_EDGE = 7;
const PICK_RADIUS_VERTEX_COARSE = 16;
const PICK_RADIUS_EDGE_COARSE = 12;
const HANDLE_RADIUS_PX = 9;

function isCoarsePointer(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
}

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

function openSpaceData(ground: MultiPolygon): Position[][][] {
  return ground.map((polygon) => polygon.map((ring) => withZ(ring, OPEN_SPACE_LIFT_M)));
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
    const coarse = isCoarsePointer();
    const vertex = this.overlay.pickObject({ x, y, radius: coarse ? PICK_RADIUS_VERTEX_COARSE : PICK_RADIUS_VERTEX, layerIds: ['plot-handles'] });
    if (vertex && vertex.index >= 0) return { kind: 'vertex', index: vertex.index };
    const edge = this.overlay.pickObject({ x, y, radius: coarse ? PICK_RADIUS_EDGE_COARSE : PICK_RADIUS_EDGE, layerIds: ['plot-edges'] });
    const picked = edge?.object as SceneEdge | undefined;
    if (picked) return { kind: 'edge', index: picked.index };
    return null;
  }

  destroy(): void {
    this.map.removeControl(this.overlay as unknown as IControl);
  }

  private layers(scene: Scene): Layer[] {
    const valid = scene.plot?.valid ?? true;
    // Drawn through buildings like the plot edges, but first, so edges, handles and the preview always paint over it.
    // Once a plot is closed it fades, so the plot reads first.
    const zoneFaded = scene.plot?.closed === true;
    const zoneData = scene.zone.length > 0 ? [scene.zone] : [];
    const zoneLayer = (id: string, colour: Rgba, width: number): PathLayer<Ring> =>
      new PathLayer<Ring>({
        id,
        parameters: ALWAYS_ON_TOP,
        data: zoneData,
        getPath: closedPath,
        getColor: colour,
        getWidth: width,
        widthUnits: 'pixels',
        jointRounded: true,
        pickable: false,
        updateTriggers: { getColor: [zoneFaded] },
      });
    const zoneCasing = zoneLayer('zone-outline-casing', zoneFaded ? COLOURS.zoneCasingFaded : COLOURS.zoneCasing, ZONE_CASING_PX);
    const zoneLine = zoneLayer('zone-outline', zoneFaded ? COLOURS.zoneLineFaded : COLOURS.zoneLine, ZONE_LINE_PX);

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

    // Flat on the ground, first among the volumes: the building and envelope draw over it, and it never hides them.
    const openSpaceLayer = new SolidPolygonLayer<Position[][]>({
      id: 'open-space',
      data: scene.openSpace ? openSpaceData(scene.openSpace) : [],
      getPolygon: (d) => d,
      extruded: false,
      filled: true,
      getFillColor: OPEN_SPACE,
      material: false,
      pickable: false,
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
      getRadius: HANDLE_RADIUS_PX,
      pickable: true,
    });

    // Opaque design before the translucent envelope, so the envelope blends over it.
    return [zoneCasing, zoneLine, openSpaceLayer, setbackLayer, designLayer, envelopeLayer, edgeCasing, edgeLayer, ...this.previewLayers(scene.preview), handleLayer, ...this.closeHintLayers(scene.preview)];
  }

  // deck.gl's dash extension is a separate package, so the dashes are cut here from the line's length on screen.
  private dashes(path: [LngLat, LngLat]): [LngLat, LngLat][] {
    const [a, b] = path;
    const pa = this.map.project([a[0], a[1]]);
    const pb = this.map.project([b[0], b[1]]);
    const length = Math.hypot(pb.x - pa.x, pb.y - pa.y);
    if (!Number.isFinite(length) || length <= DASH_PX) return [path];
    const at = (t: number): LngLat => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    const out: [LngLat, LngLat][] = [];
    for (let start = 0; start < length; start += DASH_PX + GAP_PX) {
      out.push([at(start / length), at(Math.min(start + DASH_PX, length) / length)]);
    }
    return out;
  }

  private previewLayers(preview: ScenePreview | null | undefined): Layer[] {
    if (!preview) return [];
    const segments = this.dashes(preview.path);
    const line = (id: string, colour: Rgba, width: number): PathLayer<[LngLat, LngLat]> =>
      new PathLayer<[LngLat, LngLat]>({
        id,
        parameters: ALWAYS_ON_TOP,
        data: segments,
        getPath: (s) => toPositions(s),
        getColor: colour,
        getWidth: width,
        widthUnits: 'pixels',
        pickable: false,
      });
    return [line('plot-preview-casing', COLOURS.previewCasing, 5), line('plot-preview', COLOURS.previewLine, 3)];
  }

  private closeHintLayers(preview: ScenePreview | null | undefined): Layer[] {
    const corner = preview?.closeHint;
    if (!corner) return [];
    const data = [corner];
    return [
      new ScatterplotLayer<LngLat>({
        id: 'close-hint-ring',
        parameters: ALWAYS_ON_TOP,
        data,
        getPosition: (p): Position => [p[0], p[1]],
        filled: false,
        stroked: true,
        getLineColor: COLOURS.closeRing,
        lineWidthUnits: 'pixels',
        getLineWidth: 3,
        radiusUnits: 'pixels',
        getRadius: CLOSE_RING_RADIUS_PX,
        pickable: false,
      }),
      new TextLayer<LngLat>({
        id: 'close-hint-label',
        parameters: ALWAYS_ON_TOP,
        data,
        getPosition: (p): Position => [p[0], p[1]],
        getText: () => 'Click to close',
        getColor: COLOURS.closeLabel,
        getSize: 13,
        sizeUnits: 'pixels',
        fontFamily: LABEL_FONT,
        fontWeight: 600,
        background: true,
        getBackgroundColor: COLOURS.closeLabelBackground,
        backgroundPadding: [6, 3],
        getTextAnchor: 'start',
        getAlignmentBaseline: 'bottom',
        getPixelOffset: [CLOSE_RING_RADIUS_PX + 4, -(CLOSE_RING_RADIUS_PX + 2)],
        pickable: false,
      }),
    ];
  }
}
