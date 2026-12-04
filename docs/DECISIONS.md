# Architecture Decision Records

Why the tool is scoped and built the way it is, including the calls we made where the rules or the task were unclear.

| ID | Title | Status | Date |
|---|---|---|---|
| [ADR-0001](#adr-0001-model-the-2013-comprehensive-plan-not-the-2026-draft) | Model the 2013 Comprehensive Plan, not the 2026 draft | Accepted | 2026-12-04 |
| [ADR-0002](#adr-0002-one-zone-sukhumvit-soi-16-24-with-a-boundary-traced-from-the-official-map) | One zone, Sukhumvit Soi 16-24, with a boundary traced from the official map | Accepted | 2026-12-04 |
| [ADR-0003](#adr-0003-exclude-the-far-bonus) | Exclude the FAR bonus | Accepted | 2026-12-04 |
| [ADR-0004](#adr-0004-condominium-is-the-only-building-type) | Condominium is the only building type | Accepted | 2026-12-04 |
| [ADR-0005](#adr-0005-road-input-by-clicking-a-plot-edge-and-typing-its-width) | Road input by clicking a plot edge and typing its width | Accepted | 2026-12-04 |
| [ADR-0006](#adr-0006-two-designs-follow-the-two-legal-regimes) | Two designs follow the two legal regimes | Accepted | 2026-12-04 |
| [ADR-0007](#adr-0007-open-space-counts-at-ground-level-only) | Open space counts at ground level only | Accepted | 2026-12-04 |
| [ADR-0008](#adr-0008-plot-walls-assumed-to-have-openings) | Plot walls assumed to have openings | Accepted | 2026-12-04 |
| [ADR-0009](#adr-0009-regulation-sources) | Regulation sources | Accepted | 2026-12-04 |
| [ADR-0010](#adr-0010-deployable-skeleton-before-the-architecture) | Deployable skeleton before the architecture | Accepted | 2026-12-04 |
| [ADR-0011](#adr-0011-technology-stack) | Technology stack | Accepted | 2026-12-04 |
| [ADR-0012](#adr-0012-open-questions-settled-by-stated-assumptions) | Open questions settled by stated assumptions | Accepted | 2026-12-04 |
| [ADR-0013](#adr-0013-architecture-pure-rules-engine-stepped-envelope-deckgl-behind-a-rendering-seam) | Architecture: pure rules engine, stepped envelope, deck.gl behind a rendering seam | Accepted | 2026-12-04 |
| [ADR-0014](#adr-0014-surrounding-buildings-from-openstreetmap-heights) | Surrounding buildings from OpenStreetMap heights | Accepted | 2026-12-04 |
| [ADR-0015](#adr-0015-concept-designs-are-a-wide-low-slab-and-a-slim-tower) | Concept designs are a wide low slab and a slim tower | Accepted | 2026-12-04 |
| [ADR-0016](#adr-0016-design-b-slimness-rule) | Design B slimness rule | Accepted | 2026-12-04 |
| [ADR-0017](#adr-0017-metric-geometry-in-a-local-tangent-plane-on-the-wgs84-ellipsoid) | Metric geometry in a local tangent plane on the WGS84 ellipsoid | Accepted | 2026-12-04 |
| [ADR-0018](#adr-0018-geometry-clipper2-in-a-local-metric-plane-plus-a-small-hand-written-kernel) | Geometry: Clipper2 in a local metric plane plus a small hand-written kernel | Accepted | 2026-12-04 |
| [ADR-0019](#adr-0019-a-small-custom-plot-editor-instead-of-a-drawing-library) | A small custom plot editor instead of a drawing library | Accepted | 2026-12-04 |
| [ADR-0020](#adr-0020-deckgl-interleaved-on-maplibre-6-through-a-compatibility-shim) | deck.gl interleaved on MapLibre 6 through a compatibility shim | Accepted | 2026-12-04 |
| [ADR-0021](#adr-0021-minimum-floor-plate-of-400-m-for-the-tower) | Minimum floor plate of 400 m² for the tower | Accepted | 2026-12-04 |

## ADR-0001: Model the 2013 Comprehensive Plan, not the 2026 draft

Date: 2026-12-04
Status: Accepted

### Context
Bangkok's Comprehensive Plan B.E. 2556 (2013) is the plan in force. A fourth revision (2026 draft) is under consultation and is not expected to take effect before mid or late 2027.

### Decision
The tool models the 2013 plan only.

### Alternatives considered
- Rejected: model the 2026 draft, because its numbers can still change and it does not govern permits today.
- Rejected: model both, because it doubles the rules work for one zone that must be done properly.

### Consequences
Results are correct for permits applied for today. The draft may rezone parts of Sukhumvit; the tool says which plan it models.

## ADR-0002: One zone, Sukhumvit Soi 16-24, with a boundary traced from the official map

Date: 2026-12-04
Status: Accepted

### Context
One zone done properly beats many done roughly. We found no open, machine-readable zoning boundary data for the 2013 plan.

### Decision
Zone ย.10 (high-density residential), site area ย.10-7 (Sukhumvit Soi 16 to 24, Khlong Toei). Its outline, in `src/rules/data/zone-y10-7.geo.json`, is traced from the official 1:75,000 land-use plan annexed to the 2013 Ministerial Regulation (`mr56-bma-landuse.pdf`, a single scan at about 13 m per pixel), and labelled "approximate" on the map. The method:

1. Georeference the scan from the map's printed UTM zone 47N grid ticks.
2. Colour-segment the brown high-density residential area that carries the ย.10-7 label, then outline it and simplify the outline to 48 vertices.
3. Correct for the older datum of the map grid: slide OpenStreetMap main roads (Ratchadaphisek, Rama IV, Asok Montri, Witthayu, Soi Sukhumvit 22) over the roads drawn on the map. The fitted shift is +75 m east and +130 m north; after it, 62% of road points land on map roads, against 6% before.

The result is about 0.88 km², at roughly lon 100.5619 to 100.5703 and lat 13.7208 to 13.7344, accurate to roughly 20 to 40 m. It is bounded by the commercial strip along Ratchadaphisek (west), Sukhumvit (north), Soi Sukhumvit 22 (east) and the commercial strip along Rama IV (south). The small park inside it (ส.-51) is a separate zone and is excluded. The file's `source` property records this method. The project owner checked the result and confirmed it.

### Alternatives considered
- Rejected: a whole-city zone lookup, because no open data exists and tracing every zone is out of reach.
- Rejected: no zone outline, because the developer then has no way to see whether the rules apply to their plot.
- Rejected: a rough box around the soi, because it is not credible against the official map.
- Rejected: Bangkok Metropolitan Administration GIS data, because it was not reachable or openly downloadable.
- Rejected: clicking the outline by hand over the scan, because it is slower and cannot be repeated the same way.

### Consequences
The outside-zone warning (AC-07) is only as accurate as the tracing, about 20 to 40 m. Plots within that distance of the edge may be misclassified; results are still computed and labelled. The map's default camera centre (lon 100.5635, lat 13.7295) lies inside the outline.

## ADR-0003: Exclude the FAR bonus

Date: 2026-12-04
Status: Accepted

### Context
The 2013 plan allows up to 20% extra floor area for features such as public open space or water retention, each needing evidence the developer supplies and the authority checks.

### Decision
The bonus is not modelled. The floor area limit is the base 8 × plot area.

### Alternatives considered
- Rejected: apply the bonus automatically, because it would overstate what is buildable without the evidence.
- Rejected: a bonus toggle, because the tool cannot check any of the conditions behind it.

### Consequences
Results are conservative. A developer pursuing the bonus needs an architect's assessment on top.

## ADR-0004: Condominium is the only building type

Date: 2026-12-04
Status: Accepted

### Context
Each building type brings its own parking, access and open-space rules. The target user is a condominium developer.

### Decision
The building type control shows "Condominium" and offers nothing else (AC-12).

### Alternatives considered
- Rejected: several types done shallowly, because correctness matters more than breadth.

### Consequences
The engine's input keeps a `buildingType` field so more types can be added without changing its shape.

## ADR-0005: Road input by clicking a plot edge and typing its width

Date: 2026-12-04
Status: Accepted

### Context
The building line and height plane depend on the road's width. OpenStreetMap rarely records road width in this area, and road centrelines do not tell us which plot edge is the frontage.

### Decision
The user clicks the plot edge that faces the road and types its width in metres. A corner plot may mark a second edge with its own width; each gets its own building line and the wider road sets the height plane (AC-11).

### Alternatives considered
- Rejected: infer the road and width from OSM, because widths are missing or unreliable.
- Rejected: a fixed default width, because it silently changes the envelope.

### Consequences
Works for any plot drawn anywhere. The road is assumed straight and of constant width along the edge (S4, S5).

## ADR-0006: Two designs follow the two legal regimes

Date: 2026-12-04
Status: Accepted

### Context
Thai rules split buildings into two regimes with different setbacks and limits: a mid-rise below 23 m and 10,000 m², and a high-rise or extra-large building under Ministerial Regulation 33.

### Decision
Design A is a mid-rise (under 23 m and 10,000 m², 3 m setbacks). Design B is a tower (up to the FAR limit, 6 m setbacks, road access rules). Each has its own envelope and checklist.

### Alternatives considered
- Rejected: two variants within one regime, because the real choice a developer faces is which regime to build under.

### Consequences
The two designs differ in kind, not only in shape, and each checklist cites the regime's own sources.

## ADR-0007: Open space counts at ground level only

Date: 2026-12-04
Status: Accepted

### Context
The open-space definition counts uncovered ground and structures no higher than 1.20 m. Podium roof gardens are sometimes argued to count.

### Decision
Open space is ground not covered by the building footprint. Podium roofs and decks above 1.20 m do not count (S3, AC-33).

### Alternatives considered
- Rejected: count podium roofs, because the definition does not support it and it overstates the footprint allowed.

### Consequences
Upper floors never overhang the ground footprint, which keeps open space a single subtraction.

## ADR-0008: Plot walls assumed to have openings

Date: 2026-12-04
Status: Accepted

### Context
For low-rise buildings the setback from a plot boundary depends on whether the facing wall has windows; walls with openings need more distance.

### Decision
Design A uses the 3 m setback for walls with openings on every boundary (S2).

### Alternatives considered
- Rejected: the smaller blank-wall distance, because a condominium almost always has windows on every side.

### Consequences
Design A is conservative. A design with blank walls could build slightly closer to the boundary.

## ADR-0009: Regulation sources

Date: 2026-12-04
Status: Accepted

### Context
Every number in the rules panel needs a source a reviewer can check.

### Decision
2013 plan Clause 17 (FAR 8, open space 4%, 50% permeable); Ministerial Regulation 33 Clauses 2 to 6 (high-rise and extra-large buildings); Ministerial Regulation 55 Clauses 41 and 44 to 46 (building line, height plane); BMA Building Control Ordinance B.E. 2544 Clauses 49 to 56 (low-rise setbacks and open space). Ministerial regulations are read in the 2008 English translation, with the core numbers checked as unchanged in later Regulations 61, 66, 68 and 69 (S9). All numbers live in `src/rules/regulations.ts` with their source.

### Alternatives considered
- Rejected: secondary summaries from property websites, because they disagree with each other.

### Consequences
A later amendment we missed would need one change in `regulations.ts`.

## ADR-0010: Deployable skeleton before the architecture

Date: 2026-12-04
Status: Accepted

### Context
The live URL had to exist early, and hosting problems are cheapest to find on day one.

### Decision
The project owner approved shipping a deployable map skeleton (Vite, TypeScript, MapLibre, OpenFreeMap on Vercel) before the architecture was written. The architecture builds on it rather than replacing it.

### Alternatives considered
- Rejected: design first, deploy later, because a late hosting failure would risk the whole delivery.

### Consequences
The stack's front end was fixed before this document. That skeleton surfaced the MapLibre worker bug early; its fix in `src/main.ts` and its build test stay.

## ADR-0011: Technology stack

Date: 2026-12-04
Status: Accepted

### Context
The tool must run at a public URL with no sign-in, show real surrounding buildings in 3D, and need no API keys or paid services.

### Options Considered
- Vite + TypeScript static app, MapLibre GL JS with OpenFreeMap tiles, Vercel hosting.
- Mapbox GL or Google Maps: rejected, both need keys and billing.
- A Python backend (FastAPI or Streamlit): rejected, a server adds hosting and latency for computation that fits in the browser.
- GitHub Pages: rejected while the repository is private, since free Pages needs a public repository.

### User's Chosen Architecture
The project owner chose a static Vite 8 + TypeScript (strict) app, MapLibre GL JS 6.20 with the OpenFreeMap "liberty" style (3D buildings from OSM `render_height`), hosted on Vercel, with deck.gl 9.4.2 for our 3D ([ADR-0013](#adr-0013-architecture-pure-rules-engine-stepped-envelope-deckgl-behind-a-rendering-seam)) and `clipper2-ts` 3.0.0 for polygon geometry ([ADR-0018](#adr-0018-geometry-clipper2-in-a-local-metric-plane-plus-a-small-hand-written-kernel)). The owner's initial geometry pick was Turf.js; the owner replaced it with `clipper2-ts` for the reasons in ADR-0018. The browser check uses `playwright-core` 1.65.2 driving the locally installed Chrome, so no test browser is downloaded.

### Explicit Trade-offs Accepted
- Everything runs on the user's machine, so a slow laptop computes slower; the engine budget is 100 ms (AC-38).
- We depend on OpenFreeMap's free public tile service staying up; there is no fallback tile source.

## ADR-0012: Open questions settled by stated assumptions

Date: 2026-12-04
Status: Accepted

### Context
The rules leave several points open (SPEC section 8). Each needed a call to build anything.

### Decision
The project owner accepted these: Q1 Design B is capped at 30,000 m² on roads 10 to under 18 m wide, not failed; Q2 the permeable share is 50% of the open space provided; Q3 any part of the plot outside the zone triggers the warning; Q4 plots under 100 m² are rejected; Q5 road width must be over 0 and at most 100 m; Q6 recomputation under 100 ms for up to 50 vertices. Floor-to-floor height is a fixed 3.0 m, so Design A has at most 7 floors (S7).

### Alternatives considered
- Rejected: fail Design B on roads under 18 m when full FAR exceeds 30,000 m², because a capped tower is the more useful answer.
- Rejected: measure permeability against the required open space, because the provided-space reading is stricter.

### Consequences
Each assumption is visible in the tool where it applies, and changing one is a change to `regulations.ts` or the engine's validation.

## ADR-0013: Architecture: pure rules engine, stepped envelope, deck.gl behind a rendering seam

Date: 2026-12-04
Status: Accepted

### Context
Correctness must be testable without a browser, the 3D must be readable to a non-architect, and the drawing technology should be replaceable.

### Options Considered
- Envelope as exact sloped surfaces: accurate, but needs 3D solid geometry and is harder to read and test.
- Envelope as setback polygons extruded in 3 m height steps: simple, testable, reads as floors.
- Draw with MapLibre's own `fill-extrusion`: no visible edges, so stacked volumes blur together.
- Draw with three.js in a custom layer: full control, much more hand-written 3D code.
- Draw with deck.gl interleaved with MapLibre: extruded polygons with wireframe edges, depth-tested against the map's buildings.
- Google photorealistic tiles or a satellite underlay: rejected, they need keys and billing and make our volumes harder to read.

### User's Chosen Architecture
The project owner chose:
- an envelope of setback polygons extruded in one step per 3 m floor, approximating the sloped height plane;
- all rules and geometry in one pure TypeScript module with no DOM or map code, unit-tested in Node, exposed as `evaluate(input)`;
- deck.gl 9.4 (`MapboxOverlay`, interleaved) for our 3D, behind one rendering interface (`SceneRenderer`) so three.js could replace it later;
- readability first: translucent envelope, solid designs, pass/fail colours, ground setback lines, faded surrounding buildings.

### Explicit Trade-offs Accepted
- The stepped envelope sits up to 3 m under the exact plane: conservative, never over.
- deck.gl adds roughly 150 to 200 kB gzipped to the bundle.
- deck.gl 9.4 has not been confirmed against MapLibre 6.20 in interleaved mode. If it fails, the fallback is `interleaved: false`, which draws on top of the map and loses occlusion by real buildings.

## ADR-0014: Surrounding buildings from OpenStreetMap heights

Date: 2026-12-04
Status: Accepted

### Context
The 3D context must show the real neighbouring buildings at sensible heights.

### Options Considered
- OpenStreetMap heights from the OpenFreeMap style's `render_height`: free, already in the base map.
- Overture Maps buildings: broader height coverage, but a separate data pipeline.

### User's Chosen Architecture
The project owner checked the area in a browser on 2026-12-04: towers in Sukhumvit Soi 16 to 24 show real heights. OSM via OpenFreeMap is used; the Overture fallback is dropped.

### Explicit Trade-offs Accepted
Buildings without a mapped height show at a default 10 m. Coverage is good here but not guaranteed elsewhere.

## ADR-0015: Concept designs are a wide low slab and a slim tower

Date: 2026-12-04
Status: Accepted

### Context
Two concept designs must fit their envelopes, be visibly different, and be generated deterministically so they can be tested.

### Options Considered
- Fill each envelope completely: shows the maximum but looks like the envelope itself.
- Hand-authored templates (L, U, bar): look designed but fail on odd plot shapes.
- A plate shrunk evenly from the envelope's footprint, stacked in 3 m floors: works for any shape and is easy to test.

### User's Chosen Architecture
The project owner chose the third option. Design A is a wide low slab: the envelope footprint shrunk evenly until it meets the footprint cap, stacked in 3 m floors, at most 7 floors, under 23 m and under 10,000 m². Design B is a slim tower: a smaller footprint that reaches the allowed floor area by going taller, leaving more open ground. Its slimness rule is [ADR-0016](#adr-0016-design-b-slimness-rule).

### Explicit Trade-offs Accepted
Designs are massing studies, not plans (S10). They are not searched for the best position on the plot, so a tower placed further from the road could reach more floor area on deep plots than Design B shows.

## ADR-0016: Design B slimness rule

Date: 2026-12-04
Status: Accepted

Amended by [ADR-0021](#adr-0021-minimum-floor-plate-of-400-m-for-the-tower): no floor of either design may be under 400 m², which changes how steps 4 and 5 below grow the plate and trim the top.

### Context
"Slim tower" needs a rule that is deterministic, testable and still meets AC-30: Design B must reach the largest total floor area the envelope, open-space rule and road access allow.

### Decision
1. Target floor area: `F_target = min(8 × A, 30,000 m² when the best qualifying road is 10 to under 18 m wide)`.
2. Allowed footprint: `allowed = min(A - max(0.30 A, 0.04 F_target), area of regime B's ground step)`.
3. Slim plate: `P* = min(allowed, max(400, min(1,500, 0.5 × allowed)))` m². Half the allowed footprint leaves visibly more open ground; 400 m² is about the smallest practical tower floor (a core plus four units); 1,500 m² is about the largest plate that still reads as a slim tower.
4. Stack the slim plate in 3 m floors within the stepped envelope. If it reaches `F_target`, use it. If not, grow the plate (bisecting the inset distance) to the smallest one that does. If even the allowed plate falls short, use it and note that the envelope limits the floor area.
5. Trim the top floor back from the road side so the total meets `F_target` to the square metre.

### Alternatives considered
- Rejected: a fixed floor count (say 30), because short and deep plots produce plates that do not fit.
- Rejected: always the full allowed footprint, because Design B would then look like a taller Design A.
- Rejected: the slimmest plate that reaches the target with no lower bound, because it produces unbuildable needles.

### Consequences
On plot P1 (40 m × 50 m, 12 m road) the 532 m² slim plate cannot reach 16,000 m² under the height plane, so the plate grows until it does; Design B still leaves more open ground than Design A. On narrow roads the height plane caps a slim plate, so the plate grows and Design B is slim only on wide roads or deep plots. The three constants live in `src/rules/designs.ts` and each has a test.

## ADR-0017: Metric geometry in a local tangent plane on the WGS84 ellipsoid

Date: 2026-12-04
Status: Accepted

### Context
Setbacks, areas and heights are in metres; the map works in longitude and latitude. Plot area must match the true ground area within 0.5% (AC-03).

### Decision
Project each plot into a flat plane centred on the plot, using the ellipsoid's north-south and east-west radii at that latitude. Compute everything in metres, then convert results back.

### Alternatives considered
- Rejected: UTM zone 47N, because it needs a projection library or a long formula, and its built-in scale factor must be corrected to report true ground area.
- Rejected: spherical formulas on longitude and latitude (as Turf.js uses), because at Bangkok's latitude they overstate area by about 0.4%, close to the 0.5% tolerance.
- Rejected: Web Mercator metres, because its scale error at 13.7°N is about 3%.

### Consequences
About 30 lines of code, no dependency, error far below a millimetre per 100 m across a plot. Plots larger than 1 km² are rejected as a guard, since the flat-plane approximation degrades over many kilometres.

## ADR-0018: Geometry: Clipper2 in a local metric plane plus a small hand-written kernel

Date: 2026-12-04
Status: Accepted

### Context
The engine needs, on any concave plot: per-edge setbacks (the road edge differs from the others), even inward shrinking for the design plates, clipping by the height plane, and splitting into several parts. It runs up to about 25 of these operations per recompute within 100 ms (AC-38). A new dependency needs a reason.

### Decision
The project owner chose `clipper2-ts` 3.0.0, exact-pinned: a TypeScript port of Angus Johnson's Clipper2 with built-in types. We use `inflatePaths(paths, delta, JoinType.Miter, EndType.Polygon)` for inward offsets, plus `intersect`, `union`, `difference` and `area`, on paths of `{ x, y }` integer millimetres, behind a small internal adapter (`PolygonOps`). The simple parts are hand-written: projection, area, crossing test, point-in-polygon and distances. A spike passed: a 50,000 × 40,000 mm rectangle inflated by -6,000 mm gives 1,064 m², the Design B footprint of plot P1 (AC-22).

### Alternatives considered
- Rejected: `clipper-lib` (Clipper 1 port), because it has been unmaintained since 2022 and is untyped CommonJS.
- Rejected: Turf.js, because it measures on a sphere in longitude and latitude, its buffer takes one uniform distance and pulls in a large JTS port, and it is heavier overall.
- Rejected: polyclip-ts, because it has no offset, so shrinking would need many slower boolean operations per recompute.
- Rejected: hand-written polygon booleans, because robust concave clipping is weeks of edge cases.

### Consequences
Typed ES module, no declaration shim. Miter joins are exact at convex corners and slightly conservative at reflex corners, so a setback is never understated. A road band deeper than the regime setback (roads under 6 m, Design A) is an extra open-path offset of that edge. The adapter keeps a replacement to one file.

## ADR-0019: A small custom plot editor instead of a drawing library

Date: 2026-12-04
Status: Accepted

### Context
The user must draw any polygon, drag its vertices, and click edges to mark roads, all on a tilted 3D map, with every change recomputed live (AC-37, AC-39).

### Decision
Write a small editor: a pure reducer for drawing and editing state, plus about 150 lines binding map pointer events. It uses `map.unproject` for ground positions and deck.gl picking (through `SceneRenderer.pick`) for vertices and edges.

### Alternatives considered
- Rejected: deck.gl community editable layers, because they are large, pull in many Turf modules and lag deck.gl releases.
- Rejected: Mapbox GL Draw, because MapLibre support is unofficial and it behaves poorly on a tilted map.
- Rejected: Terra Draw, because edge picking for roads would still be custom and its MapLibre 6 support is unconfirmed.

### Consequences
No drawing dependency, and the editor's states are unit-tested. We own click-versus-drag handling and hit testing. Vertices cannot be added or removed after the plot is closed; the user redraws instead.

## ADR-0020: deck.gl interleaved on MapLibre 6 through a compatibility shim

Date: 2026-12-04
Status: Accepted

### Context
Our envelopes and designs are drawn by deck.gl inside the MapLibre map ("interleaved"), so real buildings in front of them hide them, as in reality. deck.gl 9.4.2 reads `map.transform.height` while drawing this way, and MapLibre 6 removed `map.transform`. The draw call threw an error on every frame and the whole map went blank.

### Decision
Before creating the overlay, the renderer calls `ensureTransformShim(map)`, which adds a `transform` property returning `{ height }` taken from the map canvas, and does nothing if the property already exists. Two depth settings make the layers read correctly in the shared depth buffer: the translucent envelope uses `depthWriteEnabled: false` and is drawn after the designs, so the design inside it stays visible; plot edges and vertex handles use `depthCompare: 'always'`, so they stay visible and clickable even when something is in front of them.

### Alternatives considered
- Rejected: `interleaved: false` (deck.gl draws on its own canvas over the map), because our buildings would then always draw over real ones and lose occlusion. It stays as the fallback.
- Rejected: downgrading MapLibre to version 5, because it gives up the current release and the worker-loading fix the map already depends on.
- Rejected: replacing deck.gl with three.js now. That stays an option for a later milestone, behind the existing rendering seam.

### Consequences
The shim relies on a property deck.gl reads internally, so it can break silently on an upgrade of either library. Both versions are pinned exactly, and the browser check fails on any console or page error, which catches this crash. If an upgrade breaks it, the fallback is the renderer's `interleaved: false` option, at the cost of occlusion.

## ADR-0021: Minimum floor plate of 400 m² for the tower

Date: 2026-12-04
Status: Accepted

### Context
The height plane steps down towards the road, so the stepped envelope gets smaller at the top. Design B's floors followed it down to slivers: on plot P1 with a 12 m road the top floors were about 130, 98, 66 and 13 m². No lift and stair core can serve a floor that small, and the tower looked unrealistic, even though it was within the law. This amends [ADR-0016](#adr-0016-design-b-slimness-rule).

### Options Considered
- A fixed minimum floor area of 400 m², the smallest practical tower floor already used as the slim plate's lower bound in ADR-0016.
- A minimum as a share of the base plate (for example half of it). It scales oddly: on small plots it allows unusable floors, on large plots it drops floors that would be fine.
- Leaving the slivers as they are. Legally the most floor area, but not credible as a building.

### User's Chosen Architecture
The project owner chose a fixed 400 m² minimum. Any floor under 400 m² is dropped. Design B then grows its base plate with the same bisection as before until the floors that remain reach the target floor area. The top of the tower may still step back, but trimming to meet the target never leaves a floor under 400 m². If even the largest allowed plate cannot reach the target under this rule, Design B shows the largest total it can reach and a note explains why; its floor-area line still passes, because the total is under the limit. The same 400 m² minimum applies to Design A's floors.

### Explicit Trade-offs Accepted
On narrow roads and small plots Design B can reach less floor area than the law allows, so it no longer always shows the legal maximum; the note makes that visible. Design A may lose its top floors on plots where the height plane cuts them small. The 400 m² constant lives in `src/rules/designs.ts` and needs its own test.
