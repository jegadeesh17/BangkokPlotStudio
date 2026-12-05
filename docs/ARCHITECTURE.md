# Architecture

How the tool is built: stack, modules and their seams, data flow, the rules engine's types, geometry, rendering, tests and performance.

Status: FROZEN

The first release's architecture was frozen on 2026-12-04. This revision adds the second release, "Live rules and break-proofing", as a change request against it: every change to a frozen contract is additive (a widened type or an optional field) and is recorded in [ADR-0022](DECISIONS.md#adr-0022-office-as-the-second-building-type-provisional-owner-to-confirm) to [ADR-0028](DECISIONS.md#adr-0028-threejs-not-pursued-in-the-second-release). The project owner accepted it on 2026-12-04 and it is frozen again; from here it changes only through a new ADR that supersedes the one it changes. The third release (2026-12-05) is presentation only and changes no frozen contract; see [Changes in the third release](#changes-in-the-third-release). The fourth release (2026-12-05) adds one optional field to the engine's `Design` result and one to `Scene`, both additive; see [Changes in the fourth release](#changes-in-the-fourth-release). The reasons behind each choice are in [DECISIONS.md](DECISIONS.md); the behaviour it must deliver is in [SPEC.md](SPEC.md).

## Overview

A static single-page app. The developer draws a plot on a 3D map of Sukhumvit Soi 16-24 (zone ย.10-7), or loads an example or a shared link, picks Condominium or Office, confirms the edge that faces the road (the tool may suggest one from the map's road lines) and types its width. A pure TypeScript rules engine turns that input into the applicable rules, a stepped 3D building envelope per legal regime with the stages that build it up rule by rule, two concept designs (A: wide low slab, B: slim tower) and their pass/fail checklists. deck.gl draws our geometry interleaved with a MapLibre base map whose surrounding buildings come from OpenStreetMap heights via OpenFreeMap. The page address carries the plot so it can be shared. There is no backend, no storage, no API key and no sign-in; the only network traffic is map tiles from `tiles.openfreemap.org`.

## Changes in the second release

| Change | Where it lives | Section | ADR |
|---|---|---|---|
| Office as a second building type | `src/rules/regulations.ts`, `designs.ts`, `checklist.ts`; app state; panel control | [Building types](#building-types) | ADR-0022 |
| Rule stepper | `src/rules/stages.ts` (optional `Envelope.stages`); `src/ui/stepper.ts`; `buildScene` | [Envelope stages](#envelope-stages) | ADR-0023 |
| Suggested road edge | `src/app/road-suggestion.ts` (pure); `Basemap.roadLines` (tile query) | [Road-edge suggestion](#road-edge-suggestion) | ADR-0024 |
| Shareable link | `src/app/share-link.ts` | [Shareable link](#shareable-link) | ADR-0025 |
| Design A fills its limit | `src/rules/designs.ts` | [Design generation](#design-generation) | ADR-0026 |
| Example plots on real land, Thai land units | `src/app/examples.ts`, `src/ui/format.ts`; `Basemap.buildingOutlines` (tile query) | [Example plots and Thai land units](#example-plots-and-thai-land-units) | none |
| Break-proofing | engine tests, basemap, panel, camera, CSS | [Break-proofing](#break-proofing) | none |

If time runs short, features are cut in the order of [ADR-0027](DECISIONS.md#adr-0027-cut-line-for-the-second-release): presentation extras (Thai units, examples, share link), then the edge suggestion, then the stepper. Building type and break-proofing are never cut. No new runtime or development dependency is added. The repository already holds stand-in versions of some of these features; [Stand-in code to delete](#stand-in-code-to-delete) lists them and what replaces each.

## Changes in the third release

Presentation only, recorded in [ADR-0029](DECISIONS.md#adr-0029-clicking-a-suggested-road-edge-confirms-it) and [ADR-0030](DECISIONS.md#adr-0030-third-release-is-presentation-only). Every frozen contract stays as it is: `src/rules/` (the engine, `EvaluateInput`, `EvaluateResult` and every rule label and limit text) and `src/app/share-link.ts` (link format version 1) do not change, and neither do `Scene`, `SceneRenderer` or the seams table. No new dependency.

| Change | Where it lives | AC | ADR |
|---|---|---|---|
| "What you can build" summary with a Design A / Design B table | `src/ui/summary.ts` (new): a pure builder `(result, buildingType) => HTMLElement`, first child of the results in `panel.ts` | AC-94 to AC-97 | ADR-0030 |
| Plain-language rule rows; engine limit text and source behind a closed "Details" | `src/ui/rule-copy.ts` (new): a map from every `RuleId` to a title and a plain sentence; `panel.ts` rules section | AC-98, AC-99 | ADR-0030 |
| Short design tab labels | `panel.ts` (an interface map; card headings keep the design name) | AC-100 | ADR-0030 |
| Plot buttons on one row; Design A floor-area-cap caption | `src/style.css`; `src/ui/stepper.ts` | AC-101, AC-102 | none |
| Point-of-interest layers hidden | `src/basemap/basemap.ts`: after the style loads, visibility `none` on every layer whose source layer is `poi` | AC-103 | ADR-0030 |
| Clicking a suggested road edge confirms it | `src/editor/editor-reducer.ts`, road toggle (see [Editor behaviour](#editor-behaviour)) | AC-104 | ADR-0029 |
| Camera reframes after a road-width change settles | `src/app/camera.ts`: pure `shouldReframe(prevTallestM, nextTallestM): boolean` (true at a change of 3 m or more); `main.ts` waits 800 ms after the last width change and compares with the height last framed; vertex drags never reframe | AC-105 | ADR-0030 |
| Notice when map tiles keep failing | a pure failure counter in `src/basemap/basemap.ts` (5 or more failures within 10 s after the first idle; cleared at the next idle with no new failures) feeding a non-blocking `role="status"` notice in `src/ui/map-status.ts` | AC-106 | ADR-0030 |

- **Testing:** `summary.ts` and `rule-copy.ts` are pure and tested in Node with the engine fixture (`summary.test.ts`; `rule-copy.test.ts` covers every `RuleId`); `shouldReframe` in `camera.test.ts`; the tile-failure counter with fake timers, like the AC-87 tests; the reducer change in `editor-reducer.test.ts`. The browser check gains the AC-96, AC-95 ("Narrow road"), AC-103 and AC-106 assertions.
- **Unchanged rules:** panel sections rebuild only when their data changes, so typing in a road-width box keeps focus (AC-97); the page never scrolls past the panel; `src/structure.test.ts` gains no exception.

## Changes in the fourth release

"Making the rules visible", recorded in [ADR-0031](DECISIONS.md#adr-0031-open-space-on-the-map-computed-by-the-rules-engine) and [ADR-0032](DECISIONS.md#adr-0032-what-if-lines-computed-by-re-running-the-rules-engine). Every change to a frozen contract is an added optional field: `Design.openSpaceGround` in the engine and `Scene.openSpace` at the renderer seam. `evaluate`'s existing values, `SceneRenderer`, `PickTarget`, the link format version 1 and the test commands are unchanged. No new dependency.

| Change | Where it lives | AC | ADR |
|---|---|---|---|
| Open-space shape per design | `src/rules/checklist.ts` (`buildDesign`: plot minus `floors[0].footprint`, absent with no floors); `Design.openSpaceGround?` in `src/rules/types.ts`, exported by `index.ts`; `permeableGround?` only if AC-128 is built | AC-124 to AC-126, AC-128 | ADR-0031 |
| Open space on the map | `Scene.openSpace?: MultiPolygon \| null` in `src/render/scene-types.ts`, filled by `buildScene` (`src/app/scene.ts`) from the shown design only when `Scene.design` is drawn; first layer in `src/render/deck-renderer.ts`; colour `OPEN_SPACE` (muted warm stone) in `src/render/colours.ts` | AC-124 to AC-126 | ADR-0031 |
| Legend entry | `index.html`: `<li><span class="swatch open-space"></span>Open space (ground left uncovered)</li>`; swatch colour in `src/style.css`, equal to `OPEN_SPACE` | AC-127 | none |
| What-if computation | `src/app/what-if.ts` (new): pure `whatIfVariants(input: EvaluateInput): WhatIfVariant[]` and `createWhatIfRunner({ evaluate, onResult, delayMs = 300 })` with `update(input: EvaluateInput \| null)`; wired in `main.ts` from each frame's engine input | AC-116 to AC-118, AC-122, AC-123 | ADR-0032 |
| What-if line text | `src/ui/what-if-lines.ts` (new): pure `whatIfLines(current: OkResult, set: WhatIfSet, type: BuildingType): string[]`, reusing `plotFloorAreaLimit` (`summary.ts`) and `floorAreaLimits`/`bindingLimit` (`rule-copy.ts`); rendered under the headline by `src/ui/summary.ts`; `Panel` gains `renderWhatIf(set: WhatIfSet \| null)` | AC-116 to AC-121 | ADR-0032 |
| Road-width slider | `src/ui/panel.ts` road rows: `<input type="range" min="3" max="30" step="0.5">` with `<datalist>` marks at 10 and 12 m, dispatching the same `setRoadWidthText` as the box; position from the last valid width, clamped to 3 to 30 | AC-110 to AC-115 | ADR-0032 |
| Dashes for a design with no floors; rule details closed on a new link | `src/ui/summary.ts`; `openLink` in `main.ts` (also run by the `hashchange` handler) closes every Details, as clearing the plot and loading an example already do | AC-107, AC-108 | none |

- **What-if types** (in `src/app/what-if.ts`): `WhatIfVariant = { kind: 'road'; widthM: 10 | 12; input: EvaluateInput } | { kind: 'type'; input: EvaluateInput }`; `WhatIfSet = { key: string; results: { variant: WhatIfVariant; result: EvaluateResult }[] }`, where `key` is `JSON.stringify` of the base input (the scheduler's cache key). The widest road is the engine's governing road: the largest width, the first in `input.roads` on a tie. Road variants are built for each of 10 and 12 m that is wider than it, even when AC-116 will show no line, because AC-117 needs the 10 m result.
- **Runner behaviour:** `update` with an unchanged key does nothing (design, step, tab or hover changes re-run nothing). A new key starts a 300 ms wait; then each uncached variant runs in its own `setTimeout(0)` task; results are cached in a map of the last 32 keys; before each run and before `onResult` the key is compared with the latest, and a stale result is dropped. An engine error in a variant omits that variant's line and never becomes `frame.error`. `update(null)` (no ok result) clears the lines at once. Until a new set arrives the summary keeps the previous lines with `aria-busy="true"` and a dimmed style, so the panel does not jump while typing.
- **Focus:** `renderWhatIf` replaces only the what-if list element; road rows are not rebuilt, so typing keeps focus (AC-97, AC-112).
- **Open-space layer:** a flat, non-extruded `SolidPolygonLayer` at ground level, drawn first, `depthWriteEnabled: false`, default depth test so nearby map buildings still hide it; not pickable. If the browser check shows it flickering against the map ground, lift it by 0.05 m.
- **Structural rule added:** only files under `src/rules/` import `clipper2-ts`, so polygon operations cannot move into the app or render layers (ADR-0031).
- **Testing:** engine test for the AC-125 invariant (area of `openSpaceGround` equals `openSpaceM2` within 1 m² on the examples and the AC-83 to AC-85 plots, absent with no floors); `scene.test.ts` for `openSpace` presence; `what-if.test.ts` (variants; runner with fake timers: wait, cache, stale drop, error); `what-if-lines.test.ts` against the real engine for P1 office on 8 m, "Narrow road", "Regular plot" and "Corner plot" (AC-116 to AC-121) and AC-122 by applying each line's change; `summary.test.ts` for AC-107; the AC-109 sweep against the real engine. The browser check gains the slider (AC-111, AC-115), a what-if line on P1, the open-space pixels and legend entry (AC-124, AC-127) and AC-108 via a `hashchange`.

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

No UI framework: the panel is plain DOM code. Turf.js is not used (ADR-0018). three.js is not used ([ADR-0028](DECISIONS.md#adr-0028-threejs-not-pursued-in-the-second-release)).

## Test commands

| Kind | Command |
|---|---|
| Full | `npm test` (`vitest run`: every test, including `*.slow.test.ts`) |
| Fast | `npm run test:fast` (`tsc --noEmit && vitest run --exclude "**/*.slow.test.ts"`) |
| One file | `npx vitest run src/rules/envelope.test.ts` |
| Build | `npm run build` (type-check, then `vite build` to `dist/`) |
| Browser check | `npm run build && npm run check:browser` |

`check:browser` runs `node scripts/browser-check.mjs`. Vitest has no markers, so the `.slow.test.ts` suffix is the `slow` marker: it covers tests that run a Vite build, start a server, time the engine, or fuzz. The fast suite must stay under about 15 seconds.

The type checker is the static check; there is no ESLint (see [Deliberately simple or left out](#deliberately-simple-or-left-out)). Conventions that matter are enforced by a structural test (`src/structure.test.ts`): files under `src/rules/` import nothing from `maplibre-gl`, `@deck.gl/*` or `src/render`, `src/editor`, `src/ui`, and reference no `window` or `document`; code outside `src/rules/` imports the engine only through `src/rules/index.ts`. The second release adds no exception to these rules, and one new rule: no file under `src/` is named `prototype-*` or contains a `// prototype:` comment, so the stand-in code cannot outlive the features that replace it. The fourth release adds one more: only files under `src/rules/` import `clipper2-ts`.

**Windows: run Vitest from an uppercase drive letter.** Start the commands from `C:\...` (PowerShell) or `/c/...` (Git Bash). If the working directory is spelled with a lowercase `c:\` (as some editors open terminals), every test file fails with an error mentioning "reading 'config'". `cd` to the uppercase path and run again.

## Preview and screenshot

- **Preview command:** `npm run dev`, then open http://localhost:5173. For the production bundle: `npm run build && npm run preview`, then http://localhost:4173.
- **Screenshot command:** `npm run build && npm run check:browser`; the check writes `plot-studio.png` (1440 × 900) to the system temp folder and prints its path. There is no separate Playwright CLI step, because no Playwright browser is downloaded.
- **Browser check** (`scripts/browser-check.mjs`): starts its own `vite preview` on port 4180 and stops it when done, pass or fail. It launches the locally installed Chrome headless with `chromium.launch({ channel: 'chrome' })` from `playwright-core`, opens `/?test`, waits for `map.loaded()`, and fails on any console or page error, which also catches a crash in the interleaved deck.gl draw ([ADR-0020](DECISIONS.md#adr-0020-deckgl-interleaved-on-maplibre-6-through-a-compatibility-shim)). If the live tiles are slow it reloads once before failing. First-release checks: plot P1 and a 12 m road through the test hook (panel values, both designs and checklists, design toggle, invalid width keeping results, vertex move), the same path with real mouse clicks and keyboard width entry, the building mask, the drawing preview, and a 390 px phone layout, with two screenshots.
- **Second-release checks** added to the same script: building-type switch on P1 (AC-40, AC-41, AC-44); stepper steps and captions on P1, including the plain height-plane line (AC-49 to AC-54); Thai units (AC-66); the three examples (AC-70 to AC-74) and their sites against the live road and building layers (AC-93, see [Example plots](#example-plots-and-thai-land-units)); a plot drawn along a mapped soi gets a suggested edge (AC-60); a link opened in a fresh browser context restores the plot and totals, and a damaged link shows the fallback message (AC-77, AC-80); "Copy link" with clipboard permission granted (AC-78); one tile request aborted with `page.route` after the first load leaves the map usable (AC-87); a 150 m tower framed at 1280 × 800 and 390 × 844 with no design-colour pixels in the canvas's top rows (AC-89); legend and attribution boxes not overlapping at 360 × 640 and 390 × 844 (AC-90); the pointer hint hidden in desktop Chrome (AC-91).
- **Test hook:** only when the URL contains `?test`, `main.ts` exposes `window.__plotStudio = { map, dispatch, failNextEvaluate, exampleSiteProblems }`. The check uses `map` to wait for loading and to turn plot coordinates into screen pixels, `dispatch` for fast setup, `failNextEvaluate()` to make the next engine call throw (AC-88, see [Break-proofing](#break-proofing)) and `exampleSiteProblems(id)` to check an example's site against the loaded tiles (AC-93). Nothing else reads it; without `?test` none of it exists.

## Components

```mermaid
flowchart LR
  user((Developer)) -->|clicks, drags, types| editor[editor: plot editor]
  user -->|width, type, design, step, example, copy| panel[ui: panel]
  editor -->|actions| store[app: store]
  panel -->|actions| store
  store -->|state changed| sched[app: frame scheduler]
  store -->|plot closed| suggest[app: road suggestion]
  suggest -->|roadLines bounds| basemap
  suggest -->|suggestRoadEdge| store
  store -->|state changed| link[app: share link]
  link <-->|read, replace| address[(page address)]
  sched -->|EvaluateInput| rules[[rules: evaluate]]
  rules -->|EvaluateResult| sched
  sched -->|Scene| renderer[render: SceneRenderer]
  sched -->|EvaluateResult| panel
  sched -->|engine input, after 300 ms quiet| whatif[app: what-if runner]
  whatif -->|variant inputs| rules
  whatif -->|WhatIfSet| panel
  renderer -->|deck.gl layers| basemap[basemap: MapLibre + OpenFreeMap]
  editor -->|pick x,y| renderer
  editor -->|unproject, pointer events| basemap
```

- **rules** (deep module): `evaluate(input)` and `parseRoadWidth(text)`. Hides the projection, the geometry kernel, the regulation table per building type, envelope stepping and stages, design generation, checklist measurement and rounding.
- **render**: `SceneRenderer` turns a `Scene` into pixels and answers "what is under this pixel". Hides deck.gl, layer order, colours, opacity, wireframes, picking radius.
- **basemap**: creates the MapLibre map, keeps the worker-URL fix, restyles the style's `building-3d` layer, fades it when a plot exists, hides the buildings that touch the plot (`setPlotMask`), reports load status (tile failures after the first load are not fatal), and returns road lines and building outlines from loaded tiles (`roadLines`, `buildingOutlines`). Hides style, source and layer ids.
- **editor**: a pure reducer (`editorReducer(state, event)`) plus a thin binding to map pointer events. Hides click-vs-drag, closing the ring, drag-pan toggling, the 50-vertex cap, and how a suggested road becomes a chosen one.
- **app**: the store, the frame scheduler, `toEvaluateInput(state)`, `buildScene(state, result)`, camera framing (`camera.ts`), the road-suggestion watcher, the share-link codec and binding, the example plots, and the what-if runner (`what-if.ts`), which re-runs `evaluate` on settled input with one change. Composition happens in `main.ts`.
- **ui**: the panel (building-type control, examples, results summary, rules table with plain-language copy, stepper and captions, checklists, floor tables, messages, road rows with width box and slider, design toggle, copy link), legend, map status (including the tile-failure notice) and number formatting (including Thai land units). The summary (`summary.ts`), rule copy (`rule-copy.ts`) and what-if line text (`what-if-lines.ts`) are pure builders over engine results.

## Seams

| Seam | Interface | Live adapter | Fake |
|---|---|---|---|
| app to rules | `evaluate(input: EvaluateInput): EvaluateResult` | `src/rules/evaluate.ts` | `src/rules/fixture.ts` (canned result for P1; test-only; has no `stages`, which exercises their absence) |
| app to renderer | `SceneRenderer` | `src/render/deck-renderer.ts` | `src/render/recording-renderer.ts` (stores the last scene; returns scripted picks) |
| app to map road lines | `RoadLineSource = (bounds: readonly [LngLat, LngLat]) => RoadLine[]` | `Basemap.roadLines` in `src/basemap/basemap.ts` | an array of lines in the test |
| app to map building outlines (example-site check only) | `BuildingSource = (bounds: readonly [LngLat, LngLat]) => Ring[]` | `Basemap.buildingOutlines` in `src/basemap/basemap.ts` | an array of rings in the test |
| app to page address | `AddressBar { read(): string; replace(hash: string): void }` | `location.hash` and `history.replaceState` (in `main.ts`) | an in-memory string in the test |
| rules to polygon library (internal) | `PolygonOps` | `src/rules/geo/clipper2-ops.ts` | none needed: the engine is tested end to end in Node |

The renderer seam is what would let three.js replace deck.gl later: only `deck-renderer.ts` imports deck.gl. `PickTarget` and `SceneRenderer` are unchanged since the first release; the fourth release adds the optional `Scene.openSpace` ([ADR-0031](DECISIONS.md#adr-0031-open-space-on-the-map-computed-by-the-rules-engine)), which the recording renderer simply stores.

```ts
// src/render/scene-types.ts (buildScene lives in src/app/scene.ts)
export interface Scene {
  zone: Ring;                                    // ย.10-7 outline
  plot: { ring: Ring; closed: boolean; valid: boolean } | null;
  handles: LngLat[];                             // draggable vertices
  preview?: { path: [LngLat, LngLat]; closeHint: LngLat | null };  // only while drawing
  edges: { index: number; path: [LngLat, LngLat]; role: 'plain' | 'road' | 'hover' }[];
  setbackOutline: MultiPolygon | null;           // ground outline of the shown regime's envelope (or selected stage)
  envelope: EnvelopeBlock[];                     // shown regime only (or selected stage), translucent
  design: { floors: Floor[]; pass: boolean } | null;  // shown design only, solid; null before the last step
  openSpace?: MultiPolygon | null;               // added: shown design's openSpaceGround, only when design is drawn
}
export type PickTarget = { kind: 'vertex'; index: number } | { kind: 'edge'; index: number };
export interface SceneRenderer {
  render(scene: Scene): void;
  pick(x: number, y: number): PickTarget | null;  // screen pixels; vertices win over edges
  destroy(): void;
}
```

## Data flow

1. A pointer event reaches the editor binding, which asks `renderer.pick(x, y)` and `map.unproject` for a ground position, then dispatches an action (`addVertex`, `closePlot`, `moveVertex`, `toggleRoadEdge`, `clearPlot`). The panel dispatches `setRoadWidthText`, `showDesign`, `setBuildingType`, `showStage` and `loadPlot` (examples).
2. The store applies the action and notifies subscribers.
3. When the plot goes from open to closed with no road chosen, the road-suggestion watcher asks `basemap.roadLines` for lines near the plot and, if an edge qualifies, dispatches `suggestRoadEdge`.
4. The frame scheduler coalesces notifications: at most one recompute per `requestAnimationFrame`, always on the latest state. Its cache key is the whole engine input, so a building-type change recomputes and a step or design change does not.
5. If the plot is closed, `toEvaluateInput(state)` builds `{ plot, roads, buildingType: state.buildingType }` and the scheduler calls `evaluate`. Roads without a valid width are left out. A thrown error becomes `frame.error`.
6. `buildScene(state, result)` picks the shown regime (A or B) and the selected stage and builds the `Scene`; `renderer.render(scene)` and `panel.render(frame)` run in the same frame.
7. The share-link binding writes the page address for a closed plot (at most every 300 ms while state changes, and at once before "Copy link") and removes the fragment when the plot is cleared.
8. At start-up, before the first frame, `main.ts` decodes the address. A valid link dispatches `loadPlot` and frames the camera; a damaged one dispatches `showNotice` with the fallback message and clears the fragment.
9. After each frame, `main.ts` passes the frame's engine input (or `null` when the result is not ok) to the what-if runner. Outside the frame, once the input has been unchanged for 300 ms, the runner evaluates the uncached variants one task at a time and hands the `WhatIfSet` to `panel.renderWhatIf`, which drops it if its key is no longer current ([Changes in the fourth release](#changes-in-the-fourth-release)).

## Rules engine interface

`src/rules/index.ts` exports `evaluate`, `parseRoadWidth`, `ZONE_OUTLINE` (the ย.10-7 outline as a `Ring` in longitude/latitude, for drawing), the types below and nothing else. Results come back in longitude/latitude so callers never see the metric plane. Lines marked "added" are the second release's additive changes; everything else is the frozen first-release contract.

```ts
export type LngLat = readonly [lng: number, lat: number];
export type Ring = readonly LngLat[];               // open ring, no repeated closing vertex
export type Polygon = readonly Ring[];              // [outer, ...holes]
export type MultiPolygon = readonly Polygon[];

export type BuildingType = 'condominium' | 'office';                        // added (ADR-0022)
export interface RoadInput { edgeIndex: number; widthM: number }  // edge i runs plot[i] -> plot[(i + 1) % n]
export interface EvaluateInput { plot: Ring; roads: readonly RoadInput[]; buildingType: BuildingType }  // widened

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
  | 'height-plane' | 'mid-rise' | 'tower' | 'tower-access'
  | 'office-floor-area';                                                    // added, office only (ADR-0022)

export interface RegimeResult { envelope: Envelope; design: Design }
export interface Envelope {
  regime: 'A' | 'B'; buildable: boolean; setbackOutline: MultiPolygon; blocks: EnvelopeBlock[];
  stages?: EnvelopeStage[];   // added (ADR-0023): when present, the five stages in order; stages[4].blocks equals blocks
}
export interface EnvelopeBlock { baseM: number; topM: number; footprint: MultiPolygon }  // equal steps merged

export type EnvelopeStageId = 'plot' | 'building-line' | 'setbacks' | 'height-plane' | 'far-cap';  // added
export interface EnvelopeStage {                                                                    // added
  id: EnvelopeStageId;
  label: string;                // "Plot" | "Road building line" | "Setbacks" | "Height plane" | "Floor-area cap"
  outline: MultiPolygon;        // buildable ground after the rules so far; the plot itself at 'plot'; [] when none
  groundAreaM2: number;         // area of outline
  blocks: EnvelopeBlock[];      // 3D volume after the rules so far; [] at 'plot'
  removed?: { value: number; unit: Unit };   // 'building-line', 'setbacks': ground m2; 'far-cap': floor area m2,
                                             // absent when not binding; absent on 'plot' and 'height-plane'
  volumeM3?: number;            // 'height-plane' only: envelope volume
  frontHeightM?: number;        // 'height-plane' only: height-plane limit at the envelope face nearest the governing road
  capacityM2?: number;          // 'far-cap' only: floor area the envelope holds in 3.0 m floors
  limitM2?: number;             // 'far-cap' only: the design's maximum allowed floor area
}

export interface Floor { level: number; baseM: number; topM: number; areaM2: number; footprint: MultiPolygon }
export interface Design {
  id: 'A' | 'B'; name: string; floors: Floor[];
  totalFloorAreaM2: number;    // integer, exactly the sum of floors[].areaM2
  footprintAreaM2: number; heightM: number; openSpaceM2: number; permeableM2: number;
  checklist: CheckLine[]; pass: boolean; notes: string[];   // e.g. "road width capped floor area at 30,000 m²"
  tooSmallForMinFloor?: boolean;   // buildable after setbacks, but no floor of at least 400 m² fits
  openSpaceGround?: MultiPolygon;  // added (ADR-0031): plot minus floors[0].footprint; absent with no floors;
                                   // its area equals openSpaceM2 within 1 m²
  permeableGround?: MultiPolygon;  // reserved (ADR-0031), only if AC-128 is built: inside openSpaceGround, area permeableM2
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

`evaluate` never throws on user input; every bad input becomes an `Issue`. A thrown error is a bug. `index.ts` additionally exports the types `BuildingType`, `EnvelopeStage` and `EnvelopeStageId`. `evaluate` always fills `stages`; the field is optional so the fixture and any caller that ignores it keep compiling. The same holds for `openSpaceGround`: `evaluate` fills it for every design with floors, and the fixture leaves it out.

## Building types

[ADR-0022](DECISIONS.md#adr-0022-office-as-the-second-building-type-provisional-owner-to-confirm). The project owner confirmed how the office is modelled (SPEC S11, Q7, Q8): open space at 10% of the plot area, an office counted as "commerce", and a cap with a note, not a failure, above 5,000 m² on a road under 12 m. Only the legal reading of the cited clauses stays provisional; if it changes, values in `regulations.ts` change and the structure below does not. All values live in `src/rules/regulations.ts`, each with its `SourceRef`; no other file holds a legal number.

```ts
// src/rules/regulations.ts (internal to the engine)
export interface BuildingTypeRules {
  openSpaceSiteRatio: number;        // condominium 0.30, office 0.10
  openSpaceSource: SourceRef;
  largeFloorArea: { aboveM2: number; minRoadM: number; source: SourceRef } | null;  // office: 5,000 m², 12 m; condominium: null
}
export const BUILDING_TYPE_RULES: Record<BuildingType, BuildingTypeRules>;
export function requiredOpenSpaceM2(plotAreaM2: number, floorAreaM2: number, type: BuildingType): number;
export function buildRuleLines(plotAreaM2: number, roadWidthsM: readonly number[], type: BuildingType): RuleLine[];
```

- `PlanContext` gains `buildingType`; the footprint cap, open-space check, design targets and rule lines read it. Nothing else in the engine branches on the type.
- **Open space:** `max(ratio × A, 0.04 × F)`, with `A` the plot area for both types. The rules line reads "max(30% of plot, 4% of floor area)" or "max(10% of plot, 4% of floor area)" (AC-43, AC-47). The office line's source is the Building Control Ordinance (BMA, 2001), Clause 52 and Ministerial Regulation 33, Clause 6.
- **Office floor-area condition:** with `w` the widest valid road, if `w < 12` both designs' targets are capped at 5,000 m² and each design whose uncapped target was higher gets the note "Road width capped floor area at 5,000 m²." (AC-45). The rules list shows an `office-floor-area` line. Its checklist line has `required { '>=', 12, 'm' }`, `achieved { w, 'm' }` when `w >= 12` (passes, AC-46), and `required { '<=', 5000, 'm2' }`, `achieved { F, 'm2' }` otherwise. Condominium results have no such line (AC-47). The cap works like the 30,000 m² tower cap: it lowers the target and explains itself; it never fails a design.
- **Rail-station exception:** not modelled, a stated known gap. The engine never looks at stations, so near one it may cap an office the law would allow. The `office-floor-area` rules line's `limit` text ends with "(rail-station exception not checked)" so the user sees the gap.
- **Labels:** the panel names the type from app state: the control reads "Condominium" or "Office", and the minimum-floor message reads "Too small for a condo floor" or "Too small for an office floor" (AC-48). The engine's own note texts do not name the type.
- **Unchanged for office:** building lines, height plane, regime setbacks, the 23 m and 10,000 m² mid-rise thresholds, tower access, the 30,000 m² narrow-road tower cap and 3.0 m floors (S12).

## Geometry and coordinate system

- **Plane:** a local tangent plane on the WGS84 ellipsoid, origin at the plot's bounding-box centre: `x = (lng - lng0) * N * cos(lat0)`, `y = (lat - lat0) * M`, with `M` and `N` the meridional and prime-vertical radii at `lat0` ([ADR-0017](DECISIONS.md#adr-0017-metric-geometry-in-a-local-tangent-plane-on-the-wgs84-ellipsoid)). Error is below 0.001% over a plot, far inside the 0.5% of AC-03. The inverse returns results to longitude/latitude. The zone outline is projected into the same plane for the containment test.
- **Hand-written kernel** (`src/rules/geo/kernel.ts`): ring orientation (normalised counter-clockwise), shoelace area and perimeter, duplicate-vertex removal (within 1 cm), proper segment-crossing test for self-intersection (O(n²), 1,225 pairs at 50 vertices), point-in-polygon, signed distance to a line, segment-to-segment distance, and an area-only half-plane clip used inside searches.
- **Clipper2** (`src/rules/geo/clipper2-ops.ts`, the `PolygonOps` adapter over `clipper2-ts`): `difference`, `intersection`, `union`, `area`, and `erode(shape, t)` = `inflatePaths(paths, -t, JoinType.Miter, EndType.Polygon)`. Paths are arrays of `{ x, y }` integer millimetres. Miter joins are exact at convex corners and slightly conservative at reflex corners, so an inset is never larger than the true one. Geometric checks use a 1 cm tolerance.
- **Per-edge setback inset:** each edge i gets a distance `d_i`: the regime setback (A: 3 m, B: 6 m), or on a road edge `max(regime setback, building line for that road's width)`. The building line from the road boundary is `6 - w/2` for `w < 10` (6 m from the centreline, S4), `w/10` for `10 <= w <= 20`, and 2 m above 20 m. The inset is `erode(plot, regime setback)`; for each road edge whose building line is larger (only roads under 6 m, regime A), it also subtracts a band of that depth along the edge (an open-path offset of the edge, `EndType.Round`). This follows concave outlines (AC-04); the P1 check is 50,000 × 40,000 mm inflated by -6,000 mm = 1,064 m² (AC-22).
- **Height plane:** the governing road is the widest chosen road (first chosen on a tie). For a point at signed perpendicular distance `d` from that road edge's line, the limit is `2 * (w + d)` (AC-20). Points behind the line get a lower or zero limit.
- **Stepped envelope:** step k spans `3(k-1)` to `3k` m. Its footprint is the regime inset intersected with the half-plane `d >= 3k/2 - w`, so the whole step, top included, sits under the plane: the envelope is the plane rounded down to whole floors (AC-23, AC-24). Regime A has at most 7 steps (21 m, under 23 m); regime B runs until the footprint is empty (guard: 200 steps). Consecutive identical steps merge into one block for drawing.

## Envelope stages

[ADR-0023](DECISIONS.md#adr-0023-envelope-stages-for-the-rule-stepper). Built in `src/rules/stages.ts` from geometry `evaluate` already holds; captions follow SPEC Q9.

| Stage | `outline` | `blocks` | Figures | P1, 12 m road |
|---|---|---|---|---|
| `plot` "Plot" | the plot | none | `groundAreaM2` = A | 2,000 m² (AC-51) |
| `building-line` "Road building line" | plot minus a band of each road's building-line depth along its edge (the band the inset already uses), no regime setback; shared by both regimes | one prism of `outline` from 0 to H | `removed` = A − ground | 48 m² removed (AC-52) |
| `setbacks` "Setbacks" | the regime inset (`setbackOutline`) | one prism of `outline` from 0 to H | `removed` = previous ground − inset area | B 888 m², A 456 m² (AC-53) |
| `height-plane` "Height plane" | the regime inset | the envelope's `blocks` (for A, including the 7-floor, 23 m cap) | `volumeM3` = Σ step area × 3; `frontHeightM` = `2 × (w + d_min)`, `d_min` the inset's nearest distance to the governing road | B: 36 m (AC-54) |
| `far-cap` "Floor-area cap" | the regime inset | the envelope's `blocks` | `capacityM2` = Σ step areas, rounded down; `limitM2` = min(8A, 10,000 for A or the tower target for B, 5,000 when the office cap applies); `removed` = capacity − limit when positive | AC-55 |

- H is the final envelope's top (`max topM`), at least 3 m. The "Road building line" and "Setbacks" steps are drawn up to H so the volume reads as shrinking towards the final envelope; before the height plane there is no height limit, so H is a display height only, never a figure in a caption or a check.
- When a regime has no buildable area, its `setbacks`, `height-plane` and `far-cap` stages have empty `outline` and `blocks`; the caption reads "No buildable area" (AC-58).
- **Captions** are written by `stageCaption(stage, regime, type)` in `src/ui/stepper.ts`, a pure function tested in Node: for example "Road building line: removes 48 m² of buildable ground", "Height plane: 36 m at the front face, N m³ envelope" (regime A adds "capped at 23 m (mid-rise)" when the plane is higher), "Floor-area cap: removes 12,000 m² of floor area" or "Floor-area cap: not binding".
- **Height-plane explanation:** the "Height plane" step's caption starts with one plain line that says what the rule is, before its figures: "Each point of the building can be at most twice as high as its distance to the far side of the road." It is the constant `HEIGHT_PLANE_EXPLANATION` in `stepper.ts`, shown also when the regime has no buildable area, and the browser check reads it (AC-54).
- **Scene:** `buildScene` reads `state.step`. It sets `setbackOutline` to the stage outline (null at `plot`, since the plot edges are already drawn), `envelope` to the stage blocks, and `design` only on `far-cap`. Without `stages` it behaves as on `far-cap`, so the default view equals the first-release view (AC-50).
- **Stepper control:** five buttons in a `role="radiogroup"`, arrow keys move the selection (AC-49). `state.step` defaults to `far-cap` and survives design, input and type changes (AC-56, AC-57). The stepper is hidden unless the result is `ok` (AC-59).

## Design generation

Both designs stack 3 m floors (S7) on one plate: the regime's ground step, shrunk evenly by `erode(base, t)`. Floor k is the plate intersected with step k's half-plane, so every floor lies inside its envelope step and above the ground footprint (open space is ground-level only, S3).

- **Footprint cap:** `A - requiredOpenSpace(A, F_target, type)` (AC-14, AC-15, AC-42); the largest allowed footprint is `min(cap, ground step area)` (AC-44 checks this value through a helper exported from `designs.ts` to its tests).
- **Minimum floor plate** ([ADR-0021](DECISIONS.md#adr-0021-minimum-floor-plate-of-400-m-for-the-tower)): in both designs a floor whose area under the height plane would be below 400 m² is dropped, never drawn as a sliver. Trimming to meet a target never takes a floor below 400 m².
- **Design A limit:** floors are kept while the measured running total stays under 10,000 m² (AC-29) and, for a capped office, at most 5,000 m² (AC-45). For sizing plates the target is `T_A = min(8A, 9,999, 5,000 when the office cap applies)`.
- **Design A, wide low slab** ([ADR-0015](DECISIONS.md#adr-0015-concept-designs-are-a-wide-low-slab-and-a-slim-tower), amended by [ADR-0026](DECISIONS.md#adr-0026-design-a-fills-its-floor-area-limit-with-the-widest-plate-that-reaches-it)):
  1. Baseline: plate area = `allowed`; `t` found by a secant search on area (bisection fallback, at most 8 erosions); floors 1 to 7 stacked as above.
  2. If the baseline stopped because the next floor would pass `T_A` (not because of the 7-floor cap, the height plane or the 400 m² minimum), try plates of area `T_A / n` for `n = ceil(T_A / allowed)` to 7, skipping any under 400 m². Take the first, so the widest, whose stack reaches at least `0.99 × T_A`.
  3. If none does, keep the candidate (baseline included) with the largest total; the baseline wins ties. Design A's total therefore never falls below the baseline rule's.
  4. Effect: condominium P1 is unchanged (about 9,800 m² on 7 floors of the 1,400 m² capped plate), because the baseline already fills 7 floors; Office P1 on a 12 m road goes from 6 × 1,496 = 8,976 m² to 7 floors of about 1,428 m² (about 9,996 m²); a 100 m × 100 m condominium plot goes from a single 7,000 m² storey to 2 floors of about 5,000 m²; Office P1 on an 8 m road goes from 3 floors (4,488 m²) to 4 floors of about 1,250 m².
- **Design B, slim tower** ([ADR-0016](DECISIONS.md#adr-0016-design-b-slimness-rule)): target `F_target = min(8A, 30,000 if the best qualifying road is 10 to under 18 m wide, 5,000 if the office cap applies)` (AC-30, AC-35, AC-45). Slim plate `P* = clamp(0.5 x allowed, 400, 1,500) m²`, never above `allowed`. Stacks count only floors of at least 400 m². If the slim plate's stack reaches `F_target` within the envelope, use it; otherwise bisect `t` (at most 10 steps) for the smallest plate that does; if even the allowed plate falls short, use it, show the largest total it reaches and add a note that the envelope and the 400 m² minimum limit the floor area. The excess over `F_target` is trimmed back from the road side starting at the top floor and moving down, never leaving a floor under 400 m².
- **Rounding:** each floor's area is rounded down to a whole m² once; the total is the integer sum and is the value used by every check (AC-32).
- **Checklists re-measure the geometry** rather than echo the generator: setbacks by segment distances from the ground footprint to each plot edge, height plane from each floor's nearest vertex to the road line, FAR and open space from the integer totals. Open space = plot area minus footprint. The design assigns half of its open space as planted ground, so the permeable line shows an assumption, labelled as such (AC-33).
- **Tower access** (AC-34, AC-36): passes if any road edge is at least 12 m long on a road at least 10 m wide (18 m when `F > 30,000`). A failing access line fails Design B but it is still generated and drawn.

## Rendering

`deck-renderer.ts` owns one `MapboxOverlay({ interleaved: true })`, so our geometry is depth-tested against the map's 3D buildings. MapLibre 6 no longer exposes `map.transform`, which deck.gl 9.4.2 reads while drawing interleaved, so the renderer calls `ensureTransformShim(map)` before creating the overlay ([ADR-0020](DECISIONS.md#adr-0020-deckgl-interleaved-on-maplibre-6-through-a-compatibility-shim)). The constructor option `interleaved: false` is the fallback if a later upgrade breaks this. Layers, in draw order:

| Layer | deck.gl type | Depth settings | Look |
|---|---|---|---|
| Open space | `SolidPolygonLayer`, flat at ground level, not pickable; only when `Scene.openSpace` is set | `depthWriteEnabled: false`, drawn first | muted warm stone (`OPEN_SPACE`); legend "Open space (ground left uncovered)" (AC-124, AC-127) |
| Zone outline | two `PathLayer`s (halo, then line) | `depthCompare: 'always'` | 3 px line on a 7 px light halo, faded once the plot is closed; legend says "Zone ย.10-7 (approx.)" (AC-02) |
| Setback outline | `PathLayer` on the ground | default | solid orange line |
| Design floors | `SolidPolygonLayer`, extruded, wireframe, one polygon per floor | default | teal when passing, red when failing |
| Envelope blocks | `SolidPolygonLayer`, extruded, wireframe | `depthWriteEnabled: false`, drawn after the designs | light blue, opacity about 0.2, edges visible |
| Plot edges | `PathLayer`, pickable, 8 px minimum width | `depthCompare: 'always'` | white; road edges thick orange (a suggested edge too); hover yellow |
| Vertex handles | `ScatterplotLayer`, pickable | `depthCompare: 'always'` | white dots, 6 px minimum radius |

The translucent envelope writes no depth and is drawn after the solid designs, so the design inside it stays visible. Plot edges and handles ignore depth so they stay visible and clickable. While drawing, `Scene.preview` adds a dashed line from the last corner to the cursor and a marker on the first corner when a click would close the plot. Stage prisms and stage blocks are ordinary envelope blocks; the renderer does not know about stages.

**Building mask:** `Basemap.setPlotMask(ring)` hides the OpenStreetMap buildings that touch the plot by adding `['!', ['<=', ['distance', plotPolygon], 0]]` to the style's `building-3d` layer filter, combined with the style's own filter (MapLibre 6.20 does not evaluate `within` for polygon features). Whole buildings touching the plot are hidden, not cut. The filter is reset only when the ring's identity changes. `setPlotMask(null)` (on Clear) brings the buildings back.

Basemap fades buildings to light grey at about 35% opacity once a plot is closed, so ours read first. The design toggle shows one regime's envelope and design at a time; both checklists stay in the panel.

## Editor behaviour

- **Draw:** pointer moves while drawing dispatch `pointerMove` for the preview line; each map click adds a vertex; clicking the first vertex, double-clicking or pressing Enter closes the ring; Escape cancels. At most 50 vertices.
- **Edit:** dragging a handle moves that vertex; clicking an edge toggles it as a road (at most two); "Clear plot" starts over. Vertices cannot be added or removed after closing, so road edge indexes stay valid.
- **Added events:**

```ts
// src/editor/editor-reducer.ts
export interface RoadState { edgeIndex: number; widthM: number | null; text: string; error: string | null;
  suggested: boolean }                       // added: true until the user types a valid width on it
export type EditorEvent = /* first-release events */
  | { type: 'loadPlot'; vertices: Ring; roads: readonly { edgeIndex: number; widthM: number | null }[] }  // closed plot; replaces all
  | { type: 'suggestRoadEdge'; edgeIndex: number }   // ignored unless the plot is closed and has no roads
  | { type: 'showNotice'; text: string };
```

- **Suggested road rules:** a valid width typed on a suggested road clears `suggested`. Clicking another edge while an unconfirmed suggestion exists replaces it (AC-62); clicking the suggested edge confirms it: the road stays, `suggested` becomes false and the width box stays empty (AC-104, [ADR-0029](DECISIONS.md#adr-0029-clicking-a-suggested-road-edge-confirms-it)). Clicking a confirmed road removes it, and the road row's remove control removes a suggested one. Dragging a vertex never adds or replaces a road (AC-65).

```ts
// src/app/store.ts (additions)
export interface AppState { editor: EditorState; shown: Regime; hover: PickTarget | null;
  buildingType: BuildingType;     // 'condominium' at start (AC-40)
  step: EnvelopeStageId }         // 'far-cap' at start (AC-49)
export type AppAction = /* first-release actions */
  | { type: 'setBuildingType'; buildingType: BuildingType }
  | { type: 'showStage'; stage: EnvelopeStageId }
  | { type: 'loadPlot'; vertices: Ring; roads: readonly { edgeIndex: number; widthM: number | null }[];
      buildingType?: BuildingType };   // examples omit it (type kept, AC-71); links set it
```

## Road-edge suggestion

[ADR-0024](DECISIONS.md#adr-0024-suggested-road-edge-from-the-maps-road-lines-width-stays-typed). The engine is not involved; `src/structure.test.ts` stays as it is.

```ts
// src/app/road-suggestion.ts — pure, tested in Node
export type RoadLine = readonly LngLat[];
export const SUGGEST_MAX_DISTANCE_M = 25;
export const SUGGEST_MAX_ANGLE_DEG = 20;
export function suggestRoadEdge(plot: Ring, roads: readonly RoadLine[]): number | null;
export function watchPlotClose(store: Store, roadLines: RoadLineSource): () => void;  // returns unsubscribe

// src/basemap/basemap.ts — the tile query
roadLines(bounds: readonly [LngLat, LngLat]): LngLat[][];  // added to Basemap
```

- **Geometry (owned by `road-suggestion.ts`):** project to metres with a flat approximation at the plot's latitude (`x = Δlng × 111,320 × cos(lat)`, `y = Δlat × 110,574`), accurate to well under a metre at plot scale, so the engine's private projection is not needed. For each plot edge, take its midpoint and direction; for each road segment, the distance from the midpoint to the segment and the angle between the two lines (modulo 180°). An edge qualifies if some segment is within 25 m and within 20°; among qualifying edges the smallest distance wins, then the lower index (AC-60). No qualifying edge or no lines gives `null` (AC-63).
- **Trigger (owned by `watchPlotClose`):** on the store change where the user closes a drawn plot (`editor.closed` goes from false to true with the same vertex list, which `closePlot` keeps and `loadPlot` replaces) and `editor.roads` is empty, it asks `roadLines` for the plot's bounding box padded by 30 m, and dispatches `suggestRoadEdge` if an edge qualifies. It never runs on later changes (AC-65).
- **Tile query (owned by `Basemap.roadLines`):** `map.querySourceFeatures('openmaptiles', { sourceLayer: 'transportation' })`, kept to features whose `class` is one of `motorway`, `trunk`, `primary`, `secondary`, `tertiary`, `minor` or `service` and whose `brunnel` is not `tunnel`, and whose bounding box meets the requested bounds; `LineString` and `MultiLineString` geometries flattened to lines. It returns `[]` before the style has loaded or when the area's tiles are not loaded (AC-63). Duplicated segments across tile borders do no harm.
- **Width:** the road-width box of a suggested road is empty and is never filled from map data (AC-61, AC-64); the prompt asks for the width.
- **Display:** "suggested" is a panel label only, on the road row. The `Scene` is unchanged: `buildScene` draws a suggested edge exactly like a chosen one (`role: 'road'`), and the renderer never learns the difference.
- **Shared helper:** `road-suggestion.ts` also exports `qualifyingEdges(plot, roads): { edgeIndex: number; distanceM: number }[]` (every edge meeting the 25 m and 20° thresholds, nearest first); `suggestRoadEdge` returns its first entry, and the example-site check reuses it.
- **Test runs:** the watcher runs under `?test` too, so the AC-60 browser check sees the real behaviour. Checks set up with `loadPlot` and roads never trigger it. The real-mouse drawing check reads the panel after closing the plot: if the edge it wants is already suggested it types the width; otherwise it clicks that edge, which replaces any unconfirmed suggestion (AC-62). It never clicks a suggested edge, because that confirms it rather than choosing a different one.

## Shareable link

[ADR-0025](DECISIONS.md#adr-0025-shareable-state-in-the-page-address). No backend and no storage; the fragment never reaches the server.

```ts
// src/app/share-link.ts
export interface SharedState { vertices: Ring; roads: readonly { edgeIndex: number; widthM: number | null }[]; buildingType: BuildingType }
export function encodeShareHash(state: SharedState): string;   // '#v=1&t=office&p=<base64url>&r=0:12,3:8'
export function decodeShareHash(hash: string, check: (input: EvaluateInput) => EvaluateResult):
  { ok: true; state: SharedState } | { ok: false };            // never throws
export interface AddressBar { read(): string; replace(hash: string): void }
export function bindShareLink(options: { store: Store; address: AddressBar; delayMs?: number }):
  { flush(): string; destroy(): void };                        // flush writes now and returns the full address
export const LINK_FAILED_MESSAGE = 'This link could not be opened. Draw a plot to start.';
```

- **Format, version 1:** parameters in `URLSearchParams` form after `#`. `v=1`; `t` = `condominium` or `office`; `p` = URL-safe base64 (no padding) of little-endian 64-bit floats `lng0, lat0, lng1, lat1, …`, so coordinates round-trip exactly and results are identical (AC-77); `r` = comma-separated `edge:width`, with an empty width for a road not yet given one. A 50-vertex plot with two roads is about 1,110 characters, under the 2,000 of AC-79.
- **Decoding checks** (any failure gives `{ ok: false }`, AC-80): `v` is `1`; `t` is a known type; `p` decodes to an even number of finite values, 3 to 50 vertices, longitudes in [-180, 180] and latitudes in [-90, 90]; at most two roads, distinct integer edges in `[0, n)`; widths accepted by `parseRoadWidth` or empty. Then `check({ plot, roads: [], buildingType })` (the live `evaluate`) must not return `invalid`, which covers crossing edges, under 100 m² and too-large plots without repeating those rules. A plot partly outside ย.10-7 is valid and opens with its warning (AC-81).
- **Writing:** `bindShareLink` subscribes to the store. For a closed plot it writes `encodeShareHash` with `history.replaceState` (no history entries, AC-76), trailing at most once per 300 ms, which also stays under browsers' limits on `replaceState` calls; a refused call is caught and ignored. For an open or cleared plot it removes the fragment. The `?test` query string is kept. "Copy link" calls `flush()` and copies its return value with `navigator.clipboard.writeText`, then shows "Link copied" (AC-78).
- **Opening:** `main.ts` decodes `location.hash` before the first frame. A `hashchange` (a link pasted into the same tab) is handled the same way, except when the fragment is the one the binding just wrote.

## Example plots and Thai land units

- **Examples** (`src/app/examples.ts`): `EXAMPLES: readonly { id: 'regular' | 'corner' | 'narrow'; label: string; vertices: Ring; roads: { edgeIndex: number; widthM: number }[] }[]`, literal coordinates inside ย.10-7: "Regular plot" (rectangle, a 12 m-plus road on an edge at least 12 m long), "Corner plot" (at least five vertices, one non-right corner, two roads of different widths), "Narrow road" (road under 10 m). Choosing one dispatches `loadPlot` without a building type and frames the camera (AC-70, AC-71). `examples.test.ts` evaluates each and checks AC-71 to AC-74, including no outside-zone warning.
- **Sites on real land** (AC-93): each example sits on open land (for example a surface car park or an empty lot) that no mapped road or building covers, beside a real street, with each road edge facing a street. The corners are traced from the OpenStreetMap data the base map shows; a comment above each example names the street each road edge faces and its OpenStreetMap way id, so the placement can be re-checked by hand on openstreetmap.org. The typed widths are our assumption for that street (the map carries no legal width) and are chosen to give each example its required outcome.
- **Site check, a pure function** in `examples.ts`, tested in Node with fake lines and rings:

```ts
export function exampleSiteProblems(example: ExamplePlot, roadLines: readonly RoadLine[], buildings: readonly Ring[]): string[];
// [] when the site is good; otherwise one plain sentence per problem
```

  It reports a problem when (1) any road line has a point inside the plot or crosses a plot edge; (2) any building outline overlaps the plot by more than 1 m² (tracing tolerance); (3) any of the example's road edges is missing from `qualifyingEdges(example.vertices, roadLines)` (within 25 m and 20° of a mapped road, AC-60); (4) `roadLines` is empty, so an unloaded area never passes silently. It uses the same flat metric approximation as `road-suggestion.ts`.
- **Where it runs:** in the browser check, against the live tiles. For each example the check dispatches `loadPlot`, waits for the map's `idle` event, then calls `window.__plotStudio.exampleSiteProblems(id)`, which `main.ts` wires to the pure function with `Basemap.roadLines` and `Basemap.buildingOutlines` over the plot's bounding box padded by 30 m, and fails on any non-empty list. `Basemap.buildingOutlines(bounds): Ring[]` reads `querySourceFeatures('openmaptiles', { sourceLayer: 'building' })`, outer rings only; it reads the source, not the `building-3d` layer, so buildings the plot mask hides are still seen. It returns `[]` when tiles are not loaded, which is why rule (4) checks road lines rather than buildings.
- **Thai land units** (`src/ui/format.ts`): `formatThaiArea(areaM2: number): string`. Round to whole square wah first (`round(A / 4)`), then split: 400 sq wah per rai, 100 per ngan, so "100 sq wah" or "4 ngan" never appears (AC-66 to AC-68). The panel shows it next to the m² figure, live during drags (AC-69).

## Break-proofing

Where each behaviour of SPEC J11 lives, so a fix lands in one module.

| AC | Behaviour | Lives in | Proof |
|---|---|---|---|
| AC-82 | Outside-zone warning toggles live; results for the whole plot; envelope not clipped to the zone | engine (already so) | engine test dragging a vertex across the outline |
| AC-83, AC-84 | 5 m × 400 m plot: both designs "No buildable area"; 14 m × 150 m: A generated, B minimum-floor message naming the type | engine; message in `src/ui/verdict.ts` | engine tests; verdict test for both types |
| AC-85 | 5° triangle and 1° spike: no error, every footprint point inside the plot and at least the setback (within 0.01 m) from every edge | engine (`clipper2-ops.ts` erode; if a shortfall shows, the fix is there) | envelope tests and the seeded fuzz in `invariants.slow.test.ts`, which gains this check |
| AC-86 | Road edge at 30° or more to the mapped road; corner roads meeting at 60° or 120° | engine (already from chosen edges, S4, S5) | engine tests |
| AC-87 | A failed tile after the first load is not fatal | `src/basemap/basemap.ts`: after the first `idle`, an `error` event that carries a `sourceId` (a tile) is logged and ignored; status turns to `error` only for a style failure or any failure before the first `idle` | basemap status logic tested with a fake event emitter; browser check aborts a tile |
| AC-88 | After an engine error the road rows stay enabled and a valid edit brings results back | `src/ui/panel.ts`: the error branch keeps the road rows and Clear; the scheduler already retries on the next change | browser check forces an engine error through the `?test`-only fault switch below, then edits a width |
| AC-89 | A 150 m tower fully in view after framing at 1280 × 800 and 390 × 844 | `src/app/camera.ts`: frame on the taller design's height; lower `FRAME_MIN_ZOOM` (to about 15) and replace the quarter-height cap on `offsetY` so the projected top stays inside the viewport with a margin | `camera.test.ts` with a pinhole model of MapLibre's camera (its vertical field of view) at both sizes; browser check by pixels |
| AC-90 | Legend never covers the map credits at 480 px wide or less | `src/style.css` and `src/ui/legend.ts`: below 481 px the legend sits above the attribution box (offset by its measured height) or collapses to a button | browser check compares bounding boxes |
| AC-91 | "Drawing needs a mouse or touch screen." only when `(any-pointer: none)` matches | `src/ui/panel.ts` via a pure helper taking `matchMedia` | unit test with a fake `matchMedia`; browser check |
| AC-92 | Awkward plots, both types, stages computed: under 100 ms | engine | `perf.slow.test.ts` (see [Performance](#performance)) |

The fault switch for AC-88 is one of two new test-only hooks in the app (the other is `exampleSiteProblems`): with `?test`, `window.__plotStudio.failNextEvaluate()` makes the scheduler's next call throw once. It is wired in `main.ts` by wrapping the `evaluate` passed to the scheduler, and is absent without `?test`.

## Errors and edge cases

| Case | Engine result | What the user sees | AC |
|---|---|---|---|
| Fewer than 3 distinct vertices | `invalid`, `too-few-vertices` | keep drawing | AC-05 |
| Edges cross (on close or during a drag) | `invalid`, `edges-cross` | red outline, "Plot edges must not cross"; no envelope or designs; results return when fixed | AC-05, AC-39 |
| Area under 100 m² | `invalid`, `too-small` | "Plot must be at least 100 m² (this one is N m²)" | AC-06 |
| Area over 1,000,000 m² | `invalid`, `too-large` | "Too large for one plot"; a guard for the local plane, not a rule | none |
| Any part outside ย.10-7 | warning `outside-zone`, results still computed, envelope not clipped | banner, toggled live during drags | AC-07, AC-82 |
| No road edge with a valid width | `needs-road` | "Click the plot edge that faces the road"; no envelope, designs or stepper | AC-08, AC-59 |
| Suggested edge, no width yet | `needs-road` | edge highlighted, road row labelled "suggested", empty width box, prompt for the width | AC-61 |
| No road lines loaded or none qualify | no suggestion | first-release prompt | AC-63 |
| Width not a number, ≤ 0 or > 100 | `parseRoadWidth` fails in the panel | message under the input; previous results kept | AC-10 |
| Inset empty for a regime | `buildable: false`; its later stages empty | "No buildable area" for that regime, also in the stepper caption; its design fails | AC-25, AC-58, AC-83 |
| Buildable but no 400 m² floor fits | `tooSmallForMinFloor` | "Too small for a condo floor" or "… an office floor" | AC-48, AC-84 |
| Road under 10 m or no 12 m frontage | Design B access line fails with reason | B drawn red; A unaffected | AC-34, AC-74 |
| Road 10 to under 18 m and `8A > 30,000` | `F_target` capped | note "road width capped floor area at 30,000 m²" | AC-35 |
| Office, widest road under 12 m | both targets capped at 5,000 m² | note on each capped design; office line in the checklist | AC-45 |
| Two roads | building line per road; height plane from the wider | both edges highlighted | AC-11, AC-36 |
| Inset or plate splits into parts | `MultiPolygon` everywhere | drawn as several blocks | AC-04 |
| Very sharp corner or spike | normal result | no error; setbacks hold to 0.01 m | AC-85 |
| Engine throws (a bug) | none; `frame.error` set | error message; road rows and Clear stay usable; next change retries | AC-88 |
| A tile fails after the first load | none | nothing; the map stays usable (full-screen error only for style or first-load failure) | AC-87 |
| 5 or more tiles fail within 10 s after the first load | none | non-blocking "Some map tiles failed to load. Check your connection."; hidden at the next idle with no new failures | AC-106 |
| Link damaged or invalid | not evaluated beyond the check | empty start state and "This link could not be opened. Draw a plot to start." | AC-80 |
| Browser refuses `replaceState` or the clipboard | none | address not updated (caught); "Copy failed: copy the address bar instead." | AC-76, AC-78 |
| No pointing device | none | "Drawing needs a mouse or touch screen." | AC-91 |

## Performance

- Target: `evaluate` under 100 ms for a 50-vertex plot (AC-38), aiming for under 20 ms so dragging stays near 60 frames per second.
- Budget per call: 2 insets, about 8 erosions for A (up to 6 more plate searches when the [Design A fill rule](#design-generation) runs, usually 1), about 14 for B, one area-only clip per floor inside searches, plus per call one building-line difference and about four more longitude/latitude conversions for the stages; final floor and step geometry built once with Clipper2.
- Drags call `evaluate` at most once per animation frame on the newest state, so a slow frame drops intermediate positions instead of queueing them. Changing the step or the shown design does not recompute.
- **Performance test** (`src/rules/perf.slow.test.ts`): for each input it warms up 5 runs, times 20, and asserts the **median under 100 ms** (AC-38, unchanged) and the **90th percentile (18th of 20 sorted) under 250 ms**. The inputs are the 50-vertex star plot plus the AC-83, AC-84 and AC-85 plots, each for both building types (AC-92). The 90th-percentile bound replaces the earlier worst-of-20 bound, which once failed at 298 ms while other test files ran in parallel and passed when the file ran alone: a single descheduled run can exceed any worst-case bound, while it takes three slow runs out of twenty to move the 90th percentile. We rejected running the file alone in a second Vitest command (steadier timing, but a second command to keep in step) and dropping the outlier bound (it would no longer catch a slow path that some runs hit).
- **What-if calls** (AC-123): up to three more `evaluate` calls per settled input change, run outside the frame scheduler after a 300 ms wait and one per task, so drags and typing keep the bounds above; worst case about 300 ms plus three calls under 100 ms each, inside the 1 s limit. Each is an ordinary `evaluate` call, so the performance test's median bound covers it; its inputs gain the 50-vertex star plot with its road at 10 m and 12 m.
- If the budget is missed, the next steps are, in order: fewer search iterations, then moving `evaluate` into a Web Worker (its input and output are plain data, so it can move unchanged).

## Test strategy

- **Rules (most tests):** Node, no DOM. Test plots are built in metres and converted with the inverse projection (`plotFromMetres(origin, points)`), so P1 is exactly 2,000 m². One `describe` block per area: projection round trip and AC-03; validation (AC-05, AC-06); zone (AC-07, AC-82); building line (AC-16 to AC-19); height plane (AC-20); FAR and open space (AC-13 to AC-15, AC-42, AC-43); envelope (AC-22 to AC-25, AC-27); designs and checklists (AC-28 to AC-36, AC-44 to AC-47); L-shaped and corner plots (AC-04, AC-11, AC-86); stages (AC-51 to AC-55, AC-58, and `stages[4].blocks` equal to `blocks`); awkward plots (AC-83 to AC-85). `test-helpers.ts` takes an optional building type.
- **Design A fill rule:** tests for the Office P1, large-plot and office narrow-road cases, and a property that Design A's total is never below the baseline rule's. Condominium large-plot expected values follow [ADR-0026](DECISIONS.md#adr-0026-design-a-fills-its-floor-area-limit-with-the-widest-plate-that-reaches-it); plot P1's do not change.
- **Invariants (slow):** a seeded fuzz of random simple polygons, road choices and both building types checks that `evaluate` never throws, floors sum to the total, every floor lies inside its envelope step, every envelope footprint keeps its setback from every edge (AC-85), `F <= 8A`, Design A stays under 23 m and 10,000 m², and an office on a road under 12 m stays at or under 5,000 m².
- **App and UI logic (Node):** `editorReducer` (load, suggest, replace, confirm), `appReducer` (type and step kept, AC-56, AC-57), `buildScene` per stage with the fixture and the recording renderer, `suggestRoadEdge` and `watchPlotClose` with fake road lines (AC-60 to AC-65), the share-link codec (round trip, every AC-80 failure, AC-79 length) and binding with a fake address bar and fake timers, `stageCaption` (including the height-plane explanation), `formatThaiArea`, the examples and `exampleSiteProblems` (a good site, a road through the plot, a building over it, a road edge facing no road, no road lines), camera framing (AC-89), basemap status logic (AC-87) and the pointer helper (AC-91).
- **Structure:** `src/structure.test.ts` (see Test commands), plus the check that no stand-in code is left.
- **Build:** `src/build-worker.slow.test.ts` keeps the MapLibre worker fix honest.
- **Browser:** `npm run check:browser` (see [Preview and screenshot](#preview-and-screenshot)) covers AC-01, AC-02, AC-26, the end-to-end path, and the second-release checks; panel DOM code is checked here rather than with a DOM test library. It needs Google Chrome on the machine, so it runs locally, not on Vercel.

## Directory layout

```
index.html                    map container and panel root
scripts/browser-check.mjs     headless Chrome check (playwright-core)
src/
  main.ts                     composition root; keeps setWorkerUrl; reads the link at start; ?test hook
  config.ts                   map settings and attribution
  structure.test.ts           import rules for the module boundaries
  app/        store.ts  scheduler.ts  input.ts (toEvaluateInput)  scene.ts (buildScene)  camera.ts
              road-suggestion.ts  share-link.ts  examples.ts                    (new)
  basemap/    basemap.ts
  editor/     editor-reducer.ts  bind-pointer.ts
  render/     scene-types.ts  deck-renderer.ts  recording-renderer.ts  colours.ts
  rules/      index.ts  types.ts  evaluate.ts  validate.ts  regulations.ts  zone.ts
              envelope.ts  stages.ts (new)  designs.ts  checklist.ts  road-width.ts
              fixture.ts  test-helpers.ts   (test-only: imported by tests, never by app code)
              geo/  local-plane.ts  kernel.ts  polygon-ops.ts  clipper2-ops.ts
              data/ zone-y10-7.geo.json   (traced from the official map, ADR-0002)
  ui/         panel.ts  dom.ts  format.ts  legend.ts  map-status.ts  verdict.ts
              stepper.ts  summary.ts  rule-copy.ts
  style.css
```

The layout above is the end state: `src/app/prototype-stages.ts`, `src/app/prototype-suggestion.ts` and `src/app/prototype-suggestion.test.ts` are gone (see [Stand-in code to delete](#stand-in-code-to-delete)). Example coordinates live only in `src/app/examples.ts`.

Tests sit next to the code they cover as `*.test.ts`; slow ones as `*.slow.test.ts`. New modules get their own test file (`stages.test.ts`, `road-suggestion.test.ts`, `share-link.test.ts`, `examples.test.ts`, `stepper.test.ts`). `regulations.ts` holds every number from SPEC section 2, including the office table, with its source, and is the only place those numbers appear.

## Configuration

No environment variables and no `.env.example`. Map style URL, start camera and attribution live in `src/config.ts`; the suggestion thresholds live in `src/app/road-suggestion.ts`.

## Setup requirements

**Tools**

| Tool | Minimum version | Check |
|---|---|---|
| Node.js | 22.12 | `node --version` |
| npm | 10 | `npm --version` |
| `playwright-core` (dev dependency) | 1.65.2 | `npx playwright-core --version` |
| Google Chrome (used by the browser check) | current stable | `chrome://version` in Chrome; no Playwright browser download is needed |
| Impeccable (optional, design review) | any | not needed to build or test |

The second release adds no tool.

**Accounts and credentials**

| Service | Environment variable | First needed | Where to get it | Cost | Tests without it |
|---|---|---|---|---|---|
| Vercel | none | first release, deploy only | vercel.com, GitHub sign-in | free Hobby plan | tests never deploy |

OpenFreeMap needs no account or key; the browser check uses the live tiles and Node tests use none. The second release adds no account.

**Local services**

None.

## Build order

The first release was built rules engine first, then deck.gl rendering and plot drawing, then the panel, live dragging and the zone outline; the project owner accepted that working slice on 2026-12-04.

Second release, in the reverse of the cut order ([ADR-0027](DECISIONS.md#adr-0027-cut-line-for-the-second-release)), so whatever is built last is what gets cut:

1. Building type: engine (office table, targets, checklist line), app state, control, labels; the Design A fill rule of [ADR-0026](DECISIONS.md#adr-0026-design-a-fills-its-floor-area-limit-with-the-widest-plate-that-reaches-it).
2. Break-proofing: engine tests for awkward plots, basemap tile errors, panel error state and the `failNextEvaluate` switch, camera framing, legend layout, pointer hint, performance test.
3. Rule stepper: `stages.ts`, scene selection, stepper control and captions, the height-plane explanation.
4. Road-edge suggestion: `roadLines`, `road-suggestion.ts`, editor events.
5. Presentation extras: Thai units, example plots re-placed on real sites with `buildingOutlines` and the site check, share link.

Each step that replaces stand-in code deletes it in the same change (next section).

## Stand-in code to delete

The repository holds stand-ins that show how the second-release features look. Each is replaced by the module named here and deleted, together with its tests and its call sites, in the same change that lands the replacement; none stays as dead code. The structural test fails while any `prototype-*` file or `// prototype:` comment remains.

| Stand-in | Replaced by | Also changes |
|---|---|---|
| `src/app/prototype-stages.ts` (stages derived outside the engine with a flat approximation; the design's total stands in for the floor-area limit) | the engine's `Envelope.stages`, built in `src/rules/stages.ts` | `src/app/scene.ts` reads `result.regimes[shown].envelope.stages`; `src/app/store.ts`, `src/ui/stepper.ts` and `src/ui/panel.ts` import `EnvelopeStage` and `EnvelopeStageId` from `src/rules/index.ts` |
| `src/app/prototype-suggestion.ts` and its test (marks the longest edge) | `src/app/road-suggestion.ts` with `Basemap.roadLines` | `main.ts` calls `watchPlotClose(store, basemap.roadLines)`, also under `?test` |
| The local `BuildingType` in `src/app/store.ts` and the hard-coded `'condominium'` in `src/app/input.ts` | `BuildingType` from `src/rules/index.ts`; `toEvaluateInput` passes `state.buildingType` | none |
| The "Office rules arrive in the build" note in `src/ui/panel.ts` and its `prototype-note` style | nothing: office results are real | `src/style.css` |
| The "Copy link" handler in `main.ts` that copies the address as it is | `bindShareLink(...).flush()` from `src/app/share-link.ts`, then the clipboard and "Link copied" | none |
| The three example rectangles in `src/app/examples.ts`, not matched to real lots or streets | examples on real sites that pass `exampleSiteProblems` (AC-93) | `examples.test.ts` |

If a feature is cut ([ADR-0027](DECISIONS.md#adr-0027-cut-line-for-the-second-release)), its stand-in is deleted too, with its control, rather than shipped.

## Expensive to change

| Item | Why it is expensive |
|---|---|
| `evaluate` input and output types (`EvaluateInput`, `EvaluateResult` and the types under [Rules engine interface](#rules-engine-interface)) | Every caller (store, scheduler, `buildScene`, panel, browser check) and most tests are written against them. Adding an optional field is cheap; renaming or reshaping one touches every layer. |
| The five rule-stepper stages: their names, their fixed order and the figures each carries | The stepper control, its captions, scene selection and the tests all depend on them. Adding, removing or reordering a stage means changing the engine, the interface and the expected values together. |
| The rule identifiers, now including `'office-floor-area'` | Checklist lines, the rules list and the tests are keyed by them. A new identifier is cheap; renaming one breaks every place that names it. |
| The building-type names (`'condominium'`, `'office'`) | They appear in the engine input, the app state, every shared link and the tests. Renaming one breaks links already sent. |
| The shared-link format (version 1) | Links that people have already sent must keep opening. Any change needs a new version number, and the tool must still read version 1. |
| The office rules: 10% of the plot as open space, office counted as "commerce", and a 5,000 m² cap (not a failure) on roads under 12 m | The project owner confirmed these modelling choices; only the legal reading is still to be confirmed. If that reading changes, the rules table, the office checklist line, the notes and many expected values in the tests change with it. |
| How Design A sizes its floor plate ([ADR-0026](DECISIONS.md#adr-0026-design-a-fills-its-floor-area-limit-with-the-widest-plate-that-reaches-it)) | Every Design A total and floor count in the tests, the examples and the stepper's floor-area figures follow from it. Changing it again means re-deriving those values, and a link reopened afterwards shows different totals for the same plot. |
| The base map's tile data: OpenFreeMap and the OpenMapTiles layer and class names (`transportation`, `building`) | The suggested road edge and the example-site check read these layers directly. If the provider or its schema changes, suggestions silently stop and the example check fails; the fix is in `basemap.ts` only, but it has to be found first. |
| The `SceneRenderer` seam (`Scene`, `PickTarget`, `render`, `pick`, `destroy`) | It keeps deck.gl inside one file and would let three.js replace it. The editor depends on `pick`; a change here means a change in the editor, `buildScene`, the recording renderer and their tests. |
| Local tangent plane plus Clipper2 on integer millimetres ([ADR-0017](DECISIONS.md#adr-0017-metric-geometry-in-a-local-tangent-plane-on-the-wgs84-ellipsoid), [ADR-0018](DECISIONS.md#adr-0018-geometry-clipper2-in-a-local-metric-plane-plus-a-small-hand-written-kernel)) | Every area, setback and height number in the engine and its tests depends on this projection, its tolerances and millimetre rounding. Changing either one shifts results and means re-checking every expected value. |
| deck.gl interleaved on MapLibre with the transform shim ([ADR-0020](DECISIONS.md#adr-0020-deckgl-interleaved-on-maplibre-6-through-a-compatibility-shim)) | Occlusion behind real buildings depends on it, and it rests on an internal property deck.gl reads. Versions are pinned; any upgrade of either library must pass the browser check before it lands. |
| The data in `src/rules/regulations.ts` | It is the single source of every legal number with its clause reference, now for two building types. Changing the plan modelled, adding zones, or confirming different office rules changes the rules table, the expected values in many tests and the sources shown to users. |
| Hosting as a static bundle with no backend | No API key, account or server exists anywhere; sharing works through the page address for that reason. Adding a backend later means a new deployment, configuration and security review. |

## Deliberately simple or left out

- No backend, storage or accounts; sharing is by link only, with the state in the page address (SPEC non-goals, S14).
- No ESLint: TypeScript 7's native compiler is new and lint tooling support for it is not settled; `tsc --noEmit` plus the structural test cover what matters here.
- No vertex insertion or deletion after closing, no undo; redraw instead.
- Designs come from one family (an evenly shrunk plate stacked inside the steps), so both read as boxy massing blocks; the project owner accepted this as the massing representation. Design B's total is the largest that family reaches; a tower pushed to the back of the plot could reach more on deep plots, and is not searched.
- The envelope rounds the height plane down to whole 3 m floors, so it can sit up to 3 m below the exact plane.
- Permeable area is an allocation, not a landscape design.
- Office differs from the condominium only in the two researched rules; parking, the commercial rear walkway and taller office floors are not modelled, and the rail-station exception is a stated known gap ([ADR-0022](DECISIONS.md#adr-0022-office-as-the-second-building-type-provisional-owner-to-confirm)).
- Road lines from the tiles only suggest an edge; the width is always typed ([ADR-0005](DECISIONS.md#adr-0005-road-input-by-clicking-a-plot-edge-and-typing-its-width)). If the tile schema's layer or class names change, suggestions silently stop and the manual prompt remains.
- No terrain (Bangkok is flat), no Overture buildings ([ADR-0014](DECISIONS.md#adr-0014-surrounding-buildings-from-openstreetmap-heights)).
- No Web Worker unless the performance budget is missed.
