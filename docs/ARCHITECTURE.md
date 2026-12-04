# Architecture

How the tool is built: stack, modules and their seams, data flow, the rules engine's types, geometry, rendering, tests and performance.

Status: FROZEN

Frozen: 2026-12-04, after the project owner accepted the first working slice. From here on, change it only through a change request with a superseding ADR. The reasons behind each choice are in [DECISIONS.md](DECISIONS.md); the behaviour it must deliver is in [SPEC.md](SPEC.md).

## Overview

A static single-page app. The developer draws a plot on a 3D map of Sukhumvit Soi 16-24 (zone ย.10-7), clicks the edge that faces the road and types its width. A pure TypeScript rules engine turns that input into the applicable rules, a stepped 3D building envelope per legal regime, two concept designs (A: wide low slab, B: slim tower) and their pass/fail checklists. deck.gl draws our geometry interleaved with a MapLibre base map whose surrounding buildings come from OpenStreetMap heights via OpenFreeMap. There is no backend, no API key and no sign-in; the only network traffic is map tiles from `tiles.openfreemap.org`.

## Technology stack

| Concern | Choice | Version |
|---|---|---|
| Language | TypeScript, `strict` | 7.0.2 |
| Bundler and dev server | Vite | 8.4.1 |
| Base map | MapLibre GL JS with the OpenFreeMap "liberty" style | 6.20.0 |
| Our 3D | deck.gl: `@deck.gl/core`, `@deck.gl/layers`, `@deck.gl/mapbox` (`MapboxOverlay`, interleaved) | 9.4.2 |
| Polygon booleans and offsets | `clipper2-ts` (TypeScript port of Clipper2, built-in types) behind an internal adapter ([ADR-0018](DECISIONS.md#adr-0018-geometry-clipper2-in-a-local-metric-plane-plus-a-small-hand-written-kernel)) | 3.0.0 |
| Test runner | Vitest (Node environment) | 5.1.2 |
| Browser check | `playwright-core`, driving the Google Chrome already installed (`channel: 'chrome'`) | 1.65.2 |
| Hosting | Vercel, static `dist/` ([DEPLOYMENT.md](DEPLOYMENT.md)) | |

No UI framework: the panel is a few hundred lines of DOM code. Turf.js is not used (ADR-0018).

## Test commands

| Kind | Command |
|---|---|
| Full | `npm test` (`vitest run`: every test, including `*.slow.test.ts`) |
| Fast | `npm run test:fast` (`tsc --noEmit && vitest run --exclude "**/*.slow.test.ts"`) |
| One file | `npx vitest run src/rules/envelope.test.ts` |
| Build | `npm run build` (type-check, then `vite build` to `dist/`) |
| Browser check | `npm run build && npm run check:browser` |

`check:browser` runs `node scripts/browser-check.mjs`. Vitest has no markers, so the `.slow.test.ts` suffix is the `slow` marker: it covers tests that run a Vite build, start a server, time the engine, or fuzz. The fast suite must stay under about 15 seconds.

The type checker is the static check; there is no ESLint (see [Deliberately simple or left out](#deliberately-simple-or-left-out)). Conventions that matter are enforced by a structural test (`src/structure.test.ts`): files under `src/rules/` import nothing from `maplibre-gl`, `@deck.gl/*` or `src/render`, `src/editor`, `src/ui`, and reference no `window` or `document`; code outside `src/rules/` imports the engine only through `src/rules/index.ts`.

**Windows: run Vitest from an uppercase drive letter.** Start the commands from `C:\...` (PowerShell) or `/c/...` (Git Bash). If the working directory is spelled with a lowercase `c:\` (as some editors open terminals), every test file fails with an error mentioning "reading 'config'". `cd` to the uppercase path and run again.

## Preview and screenshot

- **Preview command:** `npm run dev`, then open http://localhost:5173. For the production bundle: `npm run build && npm run preview`, then http://localhost:4173.
- **Screenshot command:** `npm run build && npm run check:browser`; the check writes `plot-studio.png` (1440 × 900) to the system temp folder and prints its path. There is no separate Playwright CLI step, because no Playwright browser is downloaded.
- **Browser check** (`scripts/browser-check.mjs`): starts its own `vite preview` on port 4180 (so it does not collide with a preview the developer already has open on 4173) and stops it when done, pass or fail. It launches the locally installed Chrome headless with `chromium.launch({ channel: 'chrome' })` from `playwright-core`, opens `/?test`, waits for `map.loaded()`, and fails on any console or page error, which also catches a crash in the interleaved deck.gl draw ([ADR-0020](DECISIONS.md#adr-0020-deckgl-interleaved-on-maplibre-6-through-a-compatibility-shim)). If the live tiles are slow and the map has not loaded in time, it reloads the page once before failing. It sets plot P1 and a 12 m road through the test hook and asserts the panel (16,000 m² floor-area limit, both designs and checklists, the design toggle, an invalid width keeping results, a moved vertex updating the panel), saves a screenshot, then clears the plot and repeats the path with real mouse clicks: four corners, a click on the first corner to close, a click on the road edge, and the width typed on the keyboard. It also checks the building mask (the 2 OpenStreetMap buildings touching P1 render none while the plot is drawn and after a vertex move, and return after Clear) and, from pixels, the drawing preview line and closing hint. It ends with a 390 px phone-width layout check and a second screenshot: 30 checks in all.
- **Test hook:** only when the URL contains `?test`, `main.ts` exposes `window.__plotStudio = { map, dispatch }`. The check uses `map` to wait for loading and to turn plot coordinates into screen pixels for its clicks, and `dispatch` for the fast setup path and the vertex move. Nothing else reads it.

## Components

```mermaid
flowchart LR
  user((Developer)) -->|clicks, drags, types| editor[editor: plot editor]
  user -->|road width, design toggle| panel[ui: panel]
  editor -->|actions| store[app: store]
  panel -->|actions| store
  store -->|state changed| sched[app: frame scheduler]
  sched -->|EvaluateInput| rules[[rules: evaluate]]
  rules -->|EvaluateResult| sched
  sched -->|Scene| renderer[render: SceneRenderer]
  sched -->|EvaluateResult| panel
  renderer -->|deck.gl layers| basemap[basemap: MapLibre + OpenFreeMap]
  editor -->|pick x,y| renderer
  editor -->|unproject, pointer events| basemap
```

- **rules** (deep module): `evaluate(input)` and `parseRoadWidth(text)`. Hides the projection, the geometry kernel, the regulation table, envelope stepping, design generation, checklist measurement and rounding.
- **render**: `SceneRenderer` turns a `Scene` into pixels and answers "what is under this pixel". Hides deck.gl, layer order, colours, opacity, wireframes, picking radius.
- **basemap**: creates the MapLibre map, keeps the worker-URL fix, restyles the style's `building-3d` layer from `render_height`, fades it when a plot exists, and hides the buildings that touch the plot (`setPlotMask(ring)`, see [Rendering](#rendering)). Hides style and layer ids.
- **editor**: a pure reducer (`editorReducer(state, event)`) plus a thin binding to map pointer events. Hides click-vs-drag, closing the ring, drag-pan toggling, the 50-vertex cap.
- **app**: the store (state and `dispatch`), the frame scheduler, `toEvaluateInput(state)` (`src/app/input.ts`: the engine input derived from state, or `null` while the plot is open) and `buildScene(state, result)`. Composition happens in `main.ts`.
- **ui**: the panel (rules table, checklists, floor tables, messages, road-width inputs, design toggle, legend) and number formatting.

## Seams

| Seam | Interface | Live adapter | Fake |
|---|---|---|---|
| app to rules | `evaluate(input: EvaluateInput): EvaluateResult` | `src/rules/evaluate.ts` | `src/rules/fixture.ts` (canned result for P1; test-only, imported by tests such as the scene tests and never by app code) |
| app to renderer | `SceneRenderer` | `src/render/deck-renderer.ts` | `src/render/recording-renderer.ts` (stores the last scene; returns scripted picks) |
| rules to polygon library (internal) | `PolygonOps` | `src/rules/geo/clipper2-ops.ts` | none needed: the engine is tested end to end in Node |

The renderer seam is what would let three.js replace deck.gl later: only `deck-renderer.ts` imports deck.gl.

```ts
// src/render/scene-types.ts (buildScene lives in src/app/scene.ts)
export interface Scene {
  zone: Ring;                                    // ย.10-7 outline
  plot: { ring: Ring; closed: boolean; valid: boolean } | null;
  handles: LngLat[];                             // draggable vertices
  preview?: { path: [LngLat, LngLat]; closeHint: LngLat | null };  // only while drawing: last corner to cursor (snapped to the first
                                                 // corner when a click would close); closeHint marks that corner, else null
  edges: { index: number; path: [LngLat, LngLat]; role: 'plain' | 'road' | 'hover' }[];
  setbackOutline: MultiPolygon | null;           // ground outline of the shown regime's envelope
  envelope: EnvelopeBlock[];                     // shown regime only, translucent
  design: { floors: Floor[]; pass: boolean } | null;  // shown design only, solid
}
export type PickTarget = { kind: 'vertex'; index: number } | { kind: 'edge'; index: number };
export interface SceneRenderer {
  render(scene: Scene): void;
  pick(x: number, y: number): PickTarget | null;  // screen pixels; vertices win over edges
  destroy(): void;
}
```

## Data flow

1. A pointer event reaches the editor binding, which asks `renderer.pick(x, y)` and `map.unproject` for a ground position, then dispatches an action (`addVertex`, `closePlot`, `moveVertex`, `toggleRoadEdge`, `clearPlot`). The panel dispatches `setRoadWidth` and `showDesign`.
2. The store applies the action and notifies subscribers.
3. The frame scheduler coalesces notifications: at most one recompute per `requestAnimationFrame`, always on the latest state.
4. If the plot is closed, `toEvaluateInput(state)` builds `{ plot, roads, buildingType: 'condominium' }` and the scheduler calls `evaluate` with it. Roads without a valid width are left out.
5. `buildScene(state, result)` picks the shown regime (A or B) and builds the `Scene`; `renderer.render(scene)` and `panel.render(state, result)` run in the same frame.

## Rules engine interface

`src/rules/index.ts` exports `evaluate`, `parseRoadWidth`, `ZONE_OUTLINE` (the ย.10-7 outline as a `Ring` in longitude/latitude, for drawing), the types below and nothing else. Results come back in longitude/latitude so callers never see the metric plane.

```ts
export type LngLat = readonly [lng: number, lat: number];
export type Ring = readonly LngLat[];               // open ring, no repeated closing vertex
export type Polygon = readonly Ring[];              // [outer, ...holes]
export type MultiPolygon = readonly Polygon[];

export interface RoadInput { edgeIndex: number; widthM: number }  // edge i runs plot[i] -> plot[(i + 1) % n]
export interface EvaluateInput { plot: Ring; roads: readonly RoadInput[]; buildingType: 'condominium' }

export type EvaluateResult =
  | { status: 'invalid'; issues: Issue[]; plotAreaM2: number | null }
  | { status: 'needs-road'; plot: PlotFacts; rules: RuleLine[]; warnings: Issue[] }
  | { status: 'ok'; plot: PlotFacts; rules: RuleLine[]; warnings: Issue[];
      regimes: { A: RegimeResult; B: RegimeResult } };

export type IssueCode = 'too-few-vertices' | 'too-many-vertices' | 'edges-cross' | 'too-small'
  | 'too-large' | 'bad-road-edge' | 'bad-road-width' | 'outside-zone';
export interface Issue { code: IssueCode; message: string }
export interface PlotFacts { areaM2: number; perimeterM: number; edgeLengthsM: number[]; outsideZone: boolean }

export type Unit = 'm' | 'm2' | 'ratio' | 'percent';
export interface SourceRef { document: string; clause: string }
export interface RuleLine { id: RuleId; label: string; limit: string; valueForPlot: number | null; unit: Unit; source: SourceRef }
export type RuleId = 'far' | 'open-space' | 'open-space-definition' | 'permeable' | 'building-line'
  | 'height-plane' | 'mid-rise' | 'tower' | 'tower-access';

export interface RegimeResult { envelope: Envelope; design: Design }
export interface Envelope { regime: 'A' | 'B'; buildable: boolean; setbackOutline: MultiPolygon; blocks: EnvelopeBlock[] }
export interface EnvelopeBlock { baseM: number; topM: number; footprint: MultiPolygon }  // equal steps merged
export interface Floor { level: number; baseM: number; topM: number; areaM2: number; footprint: MultiPolygon }
export interface Design {
  id: 'A' | 'B'; name: string; floors: Floor[];
  totalFloorAreaM2: number;    // integer, exactly the sum of floors[].areaM2
  footprintAreaM2: number; heightM: number; openSpaceM2: number; permeableM2: number;
  checklist: CheckLine[]; pass: boolean; notes: string[];   // e.g. "road width capped floor area at 30,000 m²"
}
export interface CheckLine {
  ruleId: RuleId | 'buildable-area' | 'setbacks';
  label: string;
  required: { comparator: '<' | '<=' | '>='; value: number; unit: Unit };
  achieved: { value: number; unit: Unit };
  pass: boolean; reason?: string;
}

export const ZONE_OUTLINE: Ring;
export function evaluate(input: EvaluateInput): EvaluateResult;
export function parseRoadWidth(text: string): { ok: true; widthM: number } | { ok: false; message: string };
```

`evaluate` never throws on user input; every bad input becomes an `Issue`. A thrown error is a bug.

## Geometry and coordinate system

- **Plane:** a local tangent plane on the WGS84 ellipsoid, origin at the plot's bounding-box centre: `x = (lng - lng0) * N * cos(lat0)`, `y = (lat - lat0) * M`, with `M` and `N` the meridional and prime-vertical radii at `lat0` ([ADR-0017](DECISIONS.md#adr-0017-metric-geometry-in-a-local-tangent-plane-on-the-wgs84-ellipsoid)). Error is below 0.001% over a plot, far inside the 0.5% of AC-03. The inverse returns results to longitude/latitude. The zone outline is projected into the same plane for the containment test.
- **Hand-written kernel** (`src/rules/geo/kernel.ts`): ring orientation (normalised counter-clockwise), shoelace area and perimeter, duplicate-vertex removal (within 1 cm), proper segment-crossing test for self-intersection (O(n²), 1,225 pairs at 50 vertices), point-in-polygon, signed distance to a line, segment-to-segment distance, and an area-only half-plane clip used inside searches.
- **Clipper2** (`src/rules/geo/clipper2-ops.ts`, the `PolygonOps` adapter over `clipper2-ts`): `difference`, `intersection`, `union`, `area`, and `erode(shape, t)` = `inflatePaths(paths, -t, JoinType.Miter, EndType.Polygon)`. Paths are arrays of `{ x, y }` integer millimetres. Miter joins are exact at convex corners and slightly conservative at reflex corners (a square corner where the exact setback is a quarter circle), so an inset is never larger than the true one. Geometric checks use a 1 cm tolerance.
- **Per-edge setback inset:** each edge i gets a distance `d_i`: the regime setback (A: 3 m, B: 6 m), or on a road edge `max(regime setback, building line for that road's width)`. The building line from the road boundary is `6 - w/2` for `w < 10` (6 m from the centreline, S4), `w/10` for `10 <= w <= 20`, and 2 m above 20 m. The inset is `erode(plot, regime setback)`; for each road edge whose building line is larger (only roads under 6 m, regime A), it also subtracts a band of that depth along the edge (an open-path offset of the edge, `EndType.Round`). This follows concave outlines (AC-04); the P1 check is 50,000 × 40,000 mm inflated by -6,000 mm = 1,064 m² (AC-22).
- **Height plane:** the governing road is the widest chosen road (first chosen on a tie). For a point at signed perpendicular distance `d` from that road edge's line, the limit is `2 * (w + d)` (AC-20). Points behind the line get a lower or zero limit.
- **Stepped envelope:** step k spans `3(k-1)` to `3k` m. Its footprint is the regime inset intersected with the half-plane `d >= 3k/2 - w`, so the whole step, top included, sits under the plane: the envelope is the plane rounded down to whole floors (AC-23, AC-24). Regime A has at most 7 steps (21 m, under 23 m); regime B runs until the footprint is empty (guard: 200 steps). Consecutive identical steps merge into one block for drawing.

## Design generation

Both designs stack 3 m floors (S7) on one plate: the regime's ground step, shrunk evenly by `erode(base, t)`. Floor k is the plate intersected with step k's half-plane, so every floor lies inside its envelope step and above the ground footprint (open space is ground-level only, S3).

- **Footprint cap:** `A - max(0.30 A, 0.04 F_target)` (AC-14, AC-15).
- **Minimum floor plate** ([ADR-0021](DECISIONS.md#adr-0021-minimum-floor-plate-of-400-m-for-the-tower)): in both designs a floor whose area under the height plane would be below 400 m² is dropped, never drawn as a sliver. Trimming to meet a target never takes a floor below 400 m².
- **Design A, wide low slab** ([ADR-0015](DECISIONS.md#adr-0015-concept-designs-are-a-wide-low-slab-and-a-slim-tower)): plate area = `min(cap, base area)`; `t` found by a secant search on area (bisection fallback, at most 8 erosions). Floors 1 to 7, whole floors only, keeping floors while the running total stays under 10,000 m² (AC-29).
- **Design B, slim tower** ([ADR-0016](DECISIONS.md#adr-0016-design-b-slimness-rule)): target `F_target = min(8 A, 30,000 if the best qualifying road is 10 to under 18 m wide)` (AC-30, AC-35). Slim plate `P* = clamp(0.5 x allowed, 400, 1,500) m²`, never above `allowed = min(cap, base area)`. Stacks count only floors of at least 400 m². If the slim plate's stack reaches `F_target` within the envelope, use it; otherwise bisect `t` (at most 10 steps) for the smallest plate that does; if even the allowed plate falls short, use it, show the largest total it reaches and add a note that the envelope and the 400 m² minimum floor limit the floor area (the floor-area line still passes, since the total is under the limit). The excess over `F_target` is trimmed back from the road side starting at the top floor and moving down, never leaving a floor under 400 m², so the total meets `F_target` to the square metre.
- **Rounding:** each floor's area is rounded to a whole m² once; the total is the integer sum and is the value used by every check (AC-32).
- **Checklists re-measure the geometry** rather than echo the generator: setbacks by segment distances from the ground footprint to each plot edge, height plane from each floor's nearest vertex to the road line, FAR and open space from the integer totals. Open space = plot area minus footprint. The design assigns half of its open space as planted ground, so the permeable line shows an assumption, labelled as such (AC-33).
- **Tower access** (AC-34, AC-36): passes if any road edge is at least 12 m long on a road at least 10 m wide (18 m when `F > 30,000`). A failing access line fails Design B but it is still generated and drawn.

## Rendering

`deck-renderer.ts` owns one `MapboxOverlay({ interleaved: true })`, so our geometry is depth-tested against the map's 3D buildings. MapLibre 6 no longer exposes `map.transform`, which deck.gl 9.4.2 reads while drawing interleaved, so the renderer calls `ensureTransformShim(map)` before creating the overlay; it supplies `{ height }` from the canvas ([ADR-0020](DECISIONS.md#adr-0020-deckgl-interleaved-on-maplibre-6-through-a-compatibility-shim)). The constructor option `interleaved: false` is the fallback if a later upgrade breaks this. Layers, in draw order:

| Layer | deck.gl type | Depth settings | Look |
|---|---|---|---|
| Zone outline | two `PathLayer`s (halo, then line) | `depthCompare: 'always'` | 3 px line on a 7 px light halo, drawn through buildings, faded once the plot is closed; legend says "Zone ย.10-7 (approx.)" (AC-02) |
| Setback outline | `PathLayer` on the ground | default | solid orange line |
| Design floors | `SolidPolygonLayer`, extruded, wireframe, one polygon per floor | default | solid: teal when passing, red when failing; floor lines visible |
| Envelope blocks | `SolidPolygonLayer`, extruded, wireframe | `depthWriteEnabled: false`, drawn after the designs | light blue, opacity about 0.2, edges visible |
| Plot edges | `PathLayer`, pickable, 8 px minimum width | `depthCompare: 'always'` | white; road edges thick orange; hover yellow |
| Vertex handles | `ScatterplotLayer`, pickable | `depthCompare: 'always'` | white dots, 6 px minimum radius |

The translucent envelope writes no depth and is drawn after the solid designs, so the design inside it stays visible through it. Plot edges and handles ignore depth so they stay visible and clickable when a building or the envelope is in front of them. While drawing, `Scene.preview` adds a dashed line from the last corner to the cursor and a marker on the first corner when a click would close the plot; the dashes are built as short path segments in the renderer, so `@deck.gl/extensions` is not needed.

**Building mask:** `Basemap.setPlotMask(ring)` hides the OpenStreetMap buildings that touch the plot by adding `['!', ['<=', ['distance', plotPolygon], 0]]` to the style's `building-3d` layer filter, combined with the style's own filter (a `within` filter would be simpler, but MapLibre 6.20 does not evaluate `within` for polygon features). Whole buildings touching the plot are hidden, not cut. The filter runs in the tile worker and is reset only when the ring's identity changes, so a redraw with the same ring costs nothing. `setPlotMask(null)` (on Clear) brings the buildings back.

Each block and floor is a ring at `z = baseM` with an elevation of the block height; the first rendering step verifies that deck.gl 9.4 extrudes from the ring's z and falls back to separate base offsets if not. Basemap fades buildings to light grey at about 35% opacity once a plot is closed, so ours read first. The design toggle shows one regime's envelope and design at a time; both checklists stay in the panel.

## Editor behaviour

- **Draw:** pointer moves while drawing dispatch `pointerMove`, which stores the editor's `cursor` (cleared when the pointer leaves the map) for the preview line; each map click adds a vertex; clicking the first vertex, double-clicking or pressing Enter closes the ring (double-click zoom is off while drawing); Escape cancels. At most 50 vertices.
- **Edit:** dragging a handle moves that vertex (map panning is disabled during the drag); clicking an edge toggles it as a road (at most two; a third click asks to remove one first); "Clear plot" starts over. Vertices cannot be added or removed after closing, so road edge indexes stay valid.

## Errors and edge cases

| Case | Engine result | What the user sees | AC |
|---|---|---|---|
| Fewer than 3 distinct vertices | `invalid`, `too-few-vertices` | keep drawing | AC-05 |
| Edges cross (on close or during a drag) | `invalid`, `edges-cross` | red outline, "Plot edges must not cross"; no envelope or designs; results return when fixed | AC-05, AC-39 |
| Area under 100 m² | `invalid`, `too-small` | "Plot must be at least 100 m² (this one is N m²)" | AC-06 |
| Area over 1,000,000 m² | `invalid`, `too-large` | "Too large for one plot"; a guard for the local plane, not a rule | none |
| Any part outside ย.10-7 | warning `outside-zone`, results still computed | banner: outside the modelled zone, results assume ย.10-7 rules | AC-07 |
| No road edge with a valid width | `needs-road` | "Click the plot edge that faces the road"; rules shown, no envelope or designs | AC-08 |
| Width not a number, ≤ 0 or > 100 | `parseRoadWidth` fails in the panel | message under the input; previous results kept | AC-10 |
| Inset empty for a regime | `buildable: false` | "No buildable area" for that regime; its design fails | AC-25 |
| Road under 10 m or no 12 m frontage | Design B access line fails with reason | B drawn red; A unaffected | AC-34 |
| Road 10 to under 18 m and `8A > 30,000` | `F_target` capped | note "road width capped floor area at 30,000 m²" | AC-35 |
| Two roads | building line per road; height plane from the wider | both edges highlighted | AC-11, AC-36 |
| Inset or plate splits into parts | `MultiPolygon` everywhere | drawn as several blocks | AC-04 |

## Performance

- Target: `evaluate` under 100 ms for a 50-vertex plot (AC-38), aiming for under 20 ms so dragging stays near 60 frames per second. `src/rules/perf.slow.test.ts` measures the median of 20 runs after warm-up on a 50-vertex star-shaped plot.
- Budget per call: 2 insets, about 8 erosions for A, about 14 for B, one area-only clip per floor inside searches; final floor and step geometry built once with Clipper2. Clipper2 operations on these sizes are expected to take well under a millisecond; the performance test confirms it.
- Drags call `evaluate` at most once per animation frame on the newest state, so a slow frame drops intermediate positions instead of queueing them.
- If the budget is missed, the next steps are, in order: fewer search iterations, then moving `evaluate` into a Web Worker (its input and output are plain data, so it can move unchanged).

## Test strategy

- **Rules (most tests):** Node, no DOM. Test plots are built in metres and converted with the inverse projection (`plotFromMetres(origin, points)`), so P1 is exactly 2,000 m². One `describe` block per area: projection round trip and AC-03; validation (AC-05, AC-06); zone (AC-07); building line (AC-16 to AC-19); height plane (AC-20); FAR and open space (AC-13 to AC-15); envelope (AC-22 to AC-25, AC-27 by comparing results before and after an input change); designs and checklists (AC-28 to AC-36); L-shaped and corner plots (AC-04, AC-11).
- **Invariants (slow):** a seeded fuzz of random simple polygons and road choices checks that `evaluate` never throws, floors sum to the total, every floor lies inside its envelope step, `F <= 8A`, and Design A stays under 23 m and 10,000 m².
- **Editor and scene:** `editorReducer` and `buildScene` are pure and tested with the fixture result and the recording renderer.
- **Structure:** `src/structure.test.ts` (see Test commands).
- **Build:** `src/build-worker.slow.test.ts` keeps the MapLibre worker fix honest.
- **Browser:** `npm run check:browser` (`playwright-core` 1.65.2 launching the installed Chrome via `channel: 'chrome'`, no Playwright browser download) covers AC-01, AC-02, AC-26 and the end-to-end path, and saves the screenshot; panel DOM code is checked here rather than with a DOM test library. It needs Google Chrome on the machine, so it runs locally, not on Vercel.

## Directory layout

```
index.html                    map container and panel root
scripts/browser-check.mjs     headless Chrome check (playwright-core)
src/
  main.ts                     composition root; keeps setWorkerUrl; ?test hook
  config.ts                   map settings and attribution
  structure.test.ts           import rules for the module boundaries
  app/        store.ts  scheduler.ts  input.ts (toEvaluateInput)  scene.ts (buildScene)
  basemap/    basemap.ts
  editor/     editor-reducer.ts  bind-pointer.ts
  render/     scene-types.ts  deck-renderer.ts  recording-renderer.ts  colours.ts
  rules/      index.ts  types.ts  evaluate.ts  validate.ts  regulations.ts  zone.ts
              envelope.ts  designs.ts  checklist.ts  road-width.ts
              fixture.ts  test-helpers.ts   (test-only: imported by tests, never by app code)
              geo/  local-plane.ts  kernel.ts  polygon-ops.ts  clipper2-ops.ts
              data/ zone-y10-7.geo.json   (traced from the official map, ADR-0002; `source` property records the method)
  ui/         panel.ts  dom.ts  format.ts
  style.css
```

Tests sit next to the code they cover as `*.test.ts`; slow ones as `*.slow.test.ts`. `regulations.ts` holds every number from SPEC section 2 with its source, and is the only place those numbers appear.

## Configuration

No environment variables and no `.env.example`. Map style URL, start camera and attribution live in `src/config.ts`.

## Setup requirements

**Tools**

| Tool | Minimum version | Check |
|---|---|---|
| Node.js | 22.12 | `node --version` |
| npm | 10 | `npm --version` |
| `playwright-core` (dev dependency) | 1.65.2 | `npx playwright-core --version` |
| Google Chrome (used by the browser check) | current stable | `chrome://version` in Chrome; no Playwright browser download is needed |
| Impeccable (optional, design review) | any | not needed to build or test |

**Accounts and credentials**

| Service | Environment variable | First needed | Where to get it | Cost | Tests without it |
|---|---|---|---|---|---|
| Vercel | none | first release, deploy only | vercel.com, GitHub sign-in | free Hobby plan | tests never deploy |

OpenFreeMap needs no account or key; the browser check uses the live tiles and Node tests use none.

**Local services**

None.

## Build order

1. Rules engine with the P1 tests (AC-13 to AC-25 first).
2. deck.gl rendering of the envelope and both designs on the map, then plot drawing and the road-edge click.
3. Panel, live vertex dragging, the zone outline file.

There was no separate design round: steps 1 to 3 together were the prototype the project owner reviewed. The owner accepted that slice on 2026-12-04 and this document was frozen.

Next, before further features:

1. Hide or cut the existing OpenStreetMap buildings that stand inside the drawn plot, so they do not show through the envelope and designs. Done: whole buildings are hidden (see [Rendering](#rendering)).
2. While drawing, show a rubber-band line from the last corner to the cursor. Done: `Scene.preview`.
3. Fix the buildable-area checklist wording, which currently reads "Required at least 1 m²"; it should say that a buildable area must exist.
4. Apply the 400 m² minimum floor plate of [ADR-0021](DECISIONS.md#adr-0021-minimum-floor-plate-of-400-m-for-the-tower) in `src/rules/designs.ts`; the accepted slice predates it.

## Expensive to change

| Item | Why it is expensive |
|---|---|
| `evaluate` input and output types (`EvaluateInput`, `EvaluateResult` and the types under [Rules engine interface](#rules-engine-interface)) | Every caller (store, scheduler, `buildScene`, panel, browser check) and most tests are written against them. Adding an optional field is cheap; renaming or reshaping one touches every layer. |
| The `SceneRenderer` seam (`Scene`, `PickTarget`, `render`, `pick`, `destroy`) | It is what keeps deck.gl inside one file and would let three.js replace it. The editor depends on `pick`; a change here means a change in the editor, `buildScene`, the recording renderer and their tests. |
| Local tangent plane plus Clipper2 on integer millimetres ([ADR-0017](DECISIONS.md#adr-0017-metric-geometry-in-a-local-tangent-plane-on-the-wgs84-ellipsoid), [ADR-0018](DECISIONS.md#adr-0018-geometry-clipper2-in-a-local-metric-plane-plus-a-small-hand-written-kernel)) | Every area, setback and height number in the engine and its tests (P1 at exactly 2,000 m², the 1,064 m² inset) depends on this projection, its tolerances and millimetre rounding. Changing either one shifts results and means re-checking every expected value. |
| deck.gl interleaved on MapLibre with the transform shim ([ADR-0020](DECISIONS.md#adr-0020-deckgl-interleaved-on-maplibre-6-through-a-compatibility-shim)) | Occlusion behind real buildings depends on it, and it rests on an internal property deck.gl reads. Versions are pinned; any upgrade of either library must pass the browser check before it lands. |
| The data in `src/rules/regulations.ts` | It is the single source of every legal number with its clause reference. Changing the plan modelled (2013 versus the 2026 draft, [ADR-0001](DECISIONS.md#adr-0001-model-the-2013-comprehensive-plan-not-the-2026-draft)) or adding zones changes the rules table, the expected values in most tests and the sources shown to users. |
| Hosting as a static bundle with no backend | No API key, account or server exists anywhere; adding a backend later means a new deployment, configuration and security review. |

## Deliberately simple or left out

- No backend, storage, accounts or sharing (SPEC non-goals).
- No ESLint: TypeScript 7's native compiler is new and lint tooling support for it is not settled; `tsc --noEmit` plus the structural test cover what matters here.
- No vertex insertion or deletion after closing, no undo; redraw instead.
- Designs come from one family (an evenly shrunk plate stacked inside the steps). Design B's total is the largest that family reaches; a tower pushed to the back of the plot could reach more on deep plots, and is not searched.
- The envelope rounds the height plane down to whole 3 m floors, so it can sit up to 3 m below the exact plane.
- Permeable area is an allocation, not a landscape design.
- No terrain (Bangkok is flat), no road geometry from OSM (the user types the width), no Overture buildings ([ADR-0014](DECISIONS.md#adr-0014-surrounding-buildings-from-openstreetmap-heights)).
- No Web Worker unless the performance budget is missed.
