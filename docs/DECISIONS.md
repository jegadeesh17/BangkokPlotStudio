# Architecture Decision Records

Why the tool is scoped and built the way it is, including the calls we made where the rules or the task were unclear.

| ID | Title | Status | Date |
|---|---|---|---|
| [ADR-0001](#adr-0001-model-the-2013-comprehensive-plan-not-the-2026-draft) | Model the 2013 Comprehensive Plan, not the 2026 draft | Accepted | 2026-12-04 |
| [ADR-0002](#adr-0002-one-zone-sukhumvit-soi-16-24-with-a-boundary-traced-from-the-official-map) | One zone, Sukhumvit Soi 16-24, with a boundary traced from the official map | Accepted | 2026-12-04 |
| [ADR-0003](#adr-0003-exclude-the-far-bonus) | Exclude the FAR bonus | Accepted | 2026-12-04 |
| [ADR-0004](#adr-0004-condominium-is-the-only-building-type) | Condominium is the only building type | Superseded by ADR-0022 | 2026-12-04 |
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
| [ADR-0022](#adr-0022-office-as-the-second-building-type-provisional) | Office as the second building type (provisional) | Accepted | 2026-12-04 |
| [ADR-0023](#adr-0023-envelope-stages-for-the-rule-stepper) | Envelope stages for the rule stepper | Accepted | 2026-12-04 |
| [ADR-0024](#adr-0024-suggested-road-edge-from-the-maps-road-lines-width-stays-typed) | Suggested road edge from the map's road lines; width stays typed | Accepted | 2026-12-04 |
| [ADR-0025](#adr-0025-shareable-state-in-the-page-address) | Shareable state in the page address | Accepted | 2026-12-04 |
| [ADR-0026](#adr-0026-design-a-fills-its-floor-area-limit-with-the-widest-plate-that-reaches-it) | Design A fills its floor-area limit with the widest plate that reaches it | Accepted | 2026-12-04 |
| [ADR-0027](#adr-0027-cut-line-for-the-second-release) | Cut line for the second release | Accepted | 2026-12-04 |
| [ADR-0028](#adr-0028-threejs-not-pursued-in-the-second-release) | three.js not pursued in the second release | Accepted | 2026-12-04 |
| [ADR-0029](#adr-0029-clicking-a-suggested-road-edge-confirms-it) | Clicking a suggested road edge confirms it | Accepted | 2026-12-05 |
| [ADR-0030](#adr-0030-third-release-is-presentation-only) | Third release is presentation-only | Accepted | 2026-12-05 |
| [ADR-0031](#adr-0031-open-space-on-the-map-computed-by-the-rules-engine) | Open space on the map computed by the rules engine | Accepted | 2026-12-05 |
| [ADR-0032](#adr-0032-what-if-lines-computed-by-re-running-the-rules-engine) | What-if lines computed by re-running the rules engine | Accepted | 2026-12-05 |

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
Status: Superseded by ADR-0022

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

Amended by [ADR-0026](#adr-0026-design-a-fills-its-floor-area-limit-with-the-widest-plate-that-reaches-it) (accepted 2026-12-04): when Design A's widest plate would stop short of its floor-area limit, a smaller plate that reaches it is used instead. The rest of this decision stands.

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
- Rejected: replacing deck.gl with three.js now. That stays an option for a later release, behind the existing rendering seam.

### Consequences
The shim relies on a property deck.gl reads internally, so it can break silently on an upgrade of either library. Both versions are pinned exactly, and the browser check fails on any console or page error, which catches this crash. If an upgrade breaks it, the fallback is to create the overlay with `interleaved: false` in `src/render/deck-renderer.ts`, at the cost of occlusion.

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

## ADR-0022: Office as the second building type (provisional)

Date: 2026-12-04
Status: Accepted

Supersedes [ADR-0004](#adr-0004-condominium-is-the-only-building-type). The project owner confirmed every modelling choice below on 2026-12-04. Still provisional: the legal reading, that is, whether the cited clauses apply to an office building in ย.10-7 as we read them, has not been confirmed against the Thai text. If that reading changes, the values in `src/rules/regulations.ts` change; the way they are modelled does not.

### Context
The project owner asked for a second building type so a developer can compare a condominium with an office on the same plot. Each building type has its own rules, and we only model a rule when our research supports it. Our two research reports (2026-12-04) support two differences for a non-residential building in ย.10-7; nothing else in them differs for an office.

### Options Considered
- An office that differs from the condominium only where the research supports it: a lower open-space minimum and the conditional-use limit on large commercial floor area.
- A fuller office rule set (parking, the rear walkway the Bangkok ordinance asks of commercial buildings, taller floors): closer to a real permit check, but parts of it are not researched for this zone and would be guesses.
- Another type such as hotel or mixed use: not asked for, and a non-goal.

### User's Chosen Architecture
The project owner chose the first option, with these two differences, each kept in `src/rules/regulations.ts` with its clause reference, and one stated gap:
1. **Open space:** at least max(10% of plot area, 4% of floor area), replacing the 30% residential minimum. The 10% is measured against the plot area, the same base as the 30% residential minimum. Sources: Building Control Ordinance (BMA, 2001, B.E. 2544), Clause 52 (10% of plot area for non-residential buildings); Ministerial Regulation 33, Clause 6 (10% of plot area for non-residential high-rise and extra-large buildings); the 4% term is the 2013 plan, Clause 17, as for the condominium. Ministerial Regulation 55, Clause 33 measures 10% against the largest floor for buildings under 23 m; we do not use that base.
2. **Large office floor area needs a 12 m road:** an office building counts as "commerce" under the ย.10 conditional uses, so total floor area over 5,000 m² is allowed only on a road at least 12 m wide (the wider road on a corner plot). On a narrower road both designs are capped at 5,000 m², not failed, and each capped design's notes say the road width set the cap, as the 30,000 m² tower cap does. Source: 2013 plan, Clause 17, conditional uses in ย.10 (commerce over 5,000 m²).
3. **Rail-station exception not modelled:** the plan allows commerce over 5,000 m² on a narrower road within 500 m of a rail station. The tool does not check distance to stations and states this as a known gap.

Every other rule is the condominium's: building lines, height plane, regime setbacks, the 23 m and 10,000 m² mid-rise thresholds, tower access and the 3.0 m floor height. In the engine, `EvaluateInput.buildingType` widens to `'condominium' | 'office'`, and the rule identifiers gain `'office-floor-area'`, which appears in the rules list and checklists only for an office. Messages that name the building type say "office" instead of "condo".

### Explicit Trade-offs Accepted
- Office floor counts and heights are optimistic, because real offices have taller floors than 3.0 m (S12).
- Parking, the commercial rear walkway and any other office-only rule are not checked.
- Adding a rule identifier widens a type that every checklist reader uses. It is additive: existing identifiers and values do not change, and the compiler points at any code that lists the identifiers exhaustively.
- Near a rail station the tool may cap an office at 5,000 m² that the law would allow (the exception above is not modelled).
- Capping rather than failing is the more useful answer for a developer, but it is the less strict reading; every design capped this way carries a note saying the road width set the cap, so the condition is never hidden.
- If an office turned out not to count as "commerce", the 5,000 m² condition would not apply to it at all, and the cap would be wrong in the cautious direction.

## ADR-0023: Envelope stages for the rule stepper

Date: 2026-12-04
Status: Accepted

### Context
The project owner wants the developer to see what each rule takes away: a step-through from the plot to the road building line, the setbacks, the height plane and the floor-area cap, with the 3D envelope shrinking one rule at a time. The rules engine builds these intermediate shapes internally but returns only the final envelope, and its metric plane and geometry kernel are private to it.

### Options Considered
- The engine returns an optional list of stages on each regime's envelope: geometry and the numbers each caption needs. The interface only picks a stage and writes its caption.
- The interface calls the engine several times with rules switched off: needs a rules-off switch in the engine's input, several full computations per frame, and repeats the stage logic outside the engine.
- The interface derives the stages from the final envelope: not possible without the metric plane and the geometry kernel.

### User's Chosen Architecture
The project owner chose the first option. `Envelope` gains an optional `stages` field. When present it holds exactly five stages in a fixed order ("Plot", "Road building line", "Setbacks", "Height plane", "Floor-area cap"), and the last stage's blocks are the envelope's own blocks, so the default step shows the same envelope as before. Each stage carries the buildable ground outline and 3D blocks after the rules so far, and the figures that SPEC Q9 asks for: ground removed in m² for the building-line and setback steps, envelope volume in m³ and front-face height for the height-plane step, and floor area removed for the floor-area-cap step (absent when the cap does not bind). The panel writes the captions. The scene type does not change: the scene builder shows the selected stage's outline and blocks in place of the final envelope, and draws the design only on the last step.

### Explicit Trade-offs Accepted
- Each computation does a little more work (about two more polygon operations and two more conversions per regime); the performance bound covers it (AC-92).
- The field is optional, so the test fixture and any caller that ignores it keep working; a caller that wants stages must handle their absence.
- Before the height plane there is no height limit, so the building-line and setback steps draw the ground outline as a prism up to the final envelope's height. That height is a display choice, not a legal limit; the caption speaks only of ground area.

## ADR-0024: Suggested road edge from the map's road lines; width stays typed

Date: 2026-12-04
Status: Accepted

### Context
Picking the road edge is a step the developer must otherwise do by hand. The vector map tiles already loaded for the base map carry road centrelines (the `transportation` layer of the OpenMapTiles schema that OpenFreeMap serves), but no legal road width, which is why [ADR-0005](#adr-0005-road-input-by-clicking-a-plot-edge-and-typing-its-width) has the user type it.

### Options Considered
- Suggest an edge from the road lines in the tiles the map has already loaded: no new request, no new dependency, no account.
- Ask an online OpenStreetMap query service for nearby roads: a new network dependency with rate limits and delay, for the same data.
- Also fill the width from the road's class or lane count: rejected, the legal width is not in the data (ADR-0005, SPEC non-goals).

### User's Chosen Architecture
The project owner chose the first option, with the width still typed; ADR-0005 stands. When a plot closes with no road edge chosen, an edge whose midpoint is within 25 m of a mapped road line and whose direction is within 20° of that road's direction is pre-selected and labelled "suggested"; if several qualify, the nearest wins (AC-60). Its width box stays empty, so no results show until the developer types a width. The suggestion runs once, when the plot closes, and never replaces an edge the developer chose. The rules engine is not involved: the matching geometry is a pure function in `src/app/road-suggestion.ts`, tested in Node, and the tile query is one method of the base map in `src/basemap/basemap.ts`, which keeps the tile source and layer names private.

### Explicit Trade-offs Accepted
- Road lines are centrelines and may be missing, misplaced or not yet loaded; then nothing is suggested and the first-release prompt shows (S13).
- Only road classes for vehicles count; a lane mapped as a service road can still be suggested, and the developer can click another edge.
- The suggestion uses a simple flat-earth distance, accurate to well under a metre at plot scale, rather than the engine's private projection.

## ADR-0025: Shareable state in the page address

Date: 2026-12-04
Status: Accepted

### Context
The project owner wants a developer to send a link that reopens the same plot, roads and building type. The tool has no backend and no storage, and that stays so (SPEC non-goals).

### Options Considered
- Keep the state in the page address after `#` (the fragment), which browsers never send to the server.
- Short links stored by a service: needs a backend or a third-party account, and stores plot locations.
- Keep the state in the query string (after `?`): it is sent to the host and lands in its request logs.
- For the plot inside the fragment: decimal coordinates are readable, but exact decimals for 50 vertices can pass 2,000 characters, and rounding them shifts results by a square metre or more (AC-77 asks for the same totals). Binary 64-bit numbers in URL-safe base64 are exact and take about 1,100 characters for 50 vertices.

### User's Chosen Architecture
The project owner chose the fragment. The format is versioned (`v=1`), carries the building type, the plot as URL-safe base64 of 64-bit floating-point longitude and latitude pairs, and the road edges with their widths. The tool updates the address without a reload or new history entries, at most a few times a second while dragging and immediately before "Copy link". On opening, a link is checked in full (format, vertex count, road edges, widths, building type) and the plot is checked with the rules engine's own validation; any failure opens the empty start state with a short message (AC-80). The codec is plain code in `src/app/share-link.ts` with no dependency.

### Explicit Trade-offs Accepted
- The plot part of a link is not human-readable.
- The format becomes a public promise: links already sent must keep opening, so a change needs a new version number while the old one still decodes.
- Anyone with a link sees where the plot is (S14).

## ADR-0026: Design A fills its floor-area limit with the widest plate that reaches it

Date: 2026-12-04
Status: Accepted

Amends [ADR-0015](#adr-0015-concept-designs-are-a-wide-low-slab-and-a-slim-tower). The project owner accepted it on 2026-12-04.

### Context
Design A uses the widest plate allowed (the footprint cap or the setback outline, whichever is smaller) and stacks whole floors while the total stays under its limit. When that plate is large compared with the limit, the next floor overshoots and stacking stops early. Two results look wrong to a developer:
- **Office on plot P1 (12 m road):** the plate is 1,496 m² and a 7th floor would pass 10,000 m², so Office Design A stops at 6 floors and 8,976 m², below the condominium's roughly 9,800 m², although the office's open-space rule is looser.
- **Large plots:** on a 100 m × 100 m condominium plot the plate is 7,000 m² and a second floor would pass 10,000 m², so Design A is a single storey.

### Options Considered
- The widest plate that reaches the limit: when stacking stopped early, try smaller plates sized to the limit and keep the widest that fills it.
- Always the most floors that fit: fills the limit too, but a large plot or a capped office becomes a narrow seven-storey block, losing Design A's wide, low character.
- A part-width top floor cut back from the road, as Design B does: reaches the limit, but on large plots it still gives a very low building with a small top floor, and it adds trimming to a design meant to be simple.
- Leave it and document it: an office showing less floor area than a condominium under looser rules reads as a fault.

### User's Chosen Architecture
The project owner chose the first option. In Design A only, when stacking stopped because the next floor would pass the limit, try smaller plates sized to the limit: for n floors from the fewest that could reach it up to 7, a plate of the limit divided by n (never under 400 m²). Take the first, so the widest, whose floors reach at least 99% of the limit. If none does, keep whichever of all the tried plates, including the original, gives the largest total, the original winning ties. Expected results: Office P1 becomes 7 floors of about 1,428 m² (about 9,996 m²); the 100 m × 100 m plot becomes 2 floors of about 5,000 m² instead of a single storey; Office P1 on an 8 m road becomes 4 floors of about 1,250 m² (about 5,000 m², before 4,488 m²); condominium P1 is unchanged at about 9,800 m², because its widest plate already fills all 7 floors.

### Explicit Trade-offs Accepted
Design A's total never goes down compared with the previous rule, because the original plate is always one of the candidates; a test checks this. Condominium results change on large plots where the old rule stopped early, so their expected values in the tests change with this decision; plot P1's expected values do not change. Design A's drawn footprint can now be smaller than its largest allowed footprint: on Office P1 the largest allowed footprint is 1,496 m² (AC-44), while the drawn plate is about 1,428 m². The search costs at most six more plate searches, usually one. The change stays inside `src/rules/designs.ts`.

## ADR-0027: Cut line for the second release

Date: 2026-12-04
Status: Accepted

### Context
The second release has a fixed deadline. Its scope is the building-type switch, the rule stepper, the road-edge suggestion, presentation extras (Thai land units, example plots, the share link) and break-proofing.

### Options Considered
- Build everything and slip the date if needed.
- Agree in advance what is cut first, so a late finish still ships a coherent release.

### User's Chosen Architecture
The project owner chose an agreed cut order. If time runs short, cut first the presentation extras (Thai land units, example plots, share link), then the road-edge suggestion, then the rule stepper. The building-type switch and break-proofing are never cut. A cut feature goes whole: its control, module and tests are left out and its acceptance criteria move to later work in the specification. The architecture keeps each cuttable feature additive and in its own module (optional engine fields, separate app and interface files), so cutting one does not touch the others. Work is built in the reverse of the cut order.

### Explicit Trade-offs Accepted
If the stepper is cut, the engine's optional stages are left out with it, so no unused computation ships. The order puts what a developer needs to trust the numbers ahead of convenience.

## ADR-0028: three.js not pursued in the second release

Date: 2026-12-04
Status: Accepted

### Context
The project owner made a three.js renderer conditional: only if the first release shipped on schedule and a visual gap appeared that deck.gl cannot close, such as shadows or materials. The first release shipped, but no visual gap that deck.gl cannot close was identified, so the condition never held.

### Options Considered
- Port the renderer to three.js behind the existing rendering seam.
- Keep deck.gl.

### User's Chosen Architecture
The project owner kept deck.gl and cancelled the three.js work for this release. The rendering seam stays ([ADR-0013](#adr-0013-architecture-pure-rules-engine-stepped-envelope-deckgl-behind-a-rendering-seam)), so the option remains open.

### Explicit Trade-offs Accepted
No shadows or material effects. The compatibility shim of [ADR-0020](#adr-0020-deckgl-interleaved-on-maplibre-6-through-a-compatibility-shim) remains a risk on library upgrades.

## ADR-0029: Clicking a suggested road edge confirms it

Date: 2026-12-05
Status: Accepted

### Context
When a plot closes, the tool may pre-select the edge that faces a mapped road and label it "suggested" ([ADR-0024](#adr-0024-suggested-road-edge-from-the-maps-road-lines-width-stays-typed)). Until now, clicking that edge removed it, because a click on any road edge toggles it off. A developer who agrees with the suggestion naturally clicks it to say "yes, this one", and instead loses it.

### Options Considered
- Clicking a suggested edge removes it, like any road toggle (the earlier behaviour): consistent with confirmed roads, but surprising when the suggestion is right, which is the common case.
- Clicking a suggested edge confirms it: the edge stays a road and the "suggested" label goes.

### User's Chosen Architecture
The project owner chose the second option (AC-104). In the editor's road toggle, a click on a road edge marked as suggested keeps the road and clears its suggested flag; its road-width box stays empty for the developer to fill. A click on a confirmed road edge still removes it, as before. The road row's remove control still removes a suggested road, so the developer can still reject a wrong suggestion in one step. Clicking a different edge while an unconfirmed suggestion exists still replaces it (AC-62). The change lives in the editor reducer only; the scene, the renderer and the rules engine do not change.

### Explicit Trade-offs Accepted
- A click on a road edge now does one of two things depending on its label, so the toggle is no longer uniform. The visible "suggested" label on the road row is what tells the two apart.
- Rejecting a suggestion by clicking the map now takes two clicks (confirm, then remove) instead of one; the road row's remove control is the one-step route.

## ADR-0030: Third release is presentation-only

Date: 2026-12-05
Status: Accepted

### Context
The third release makes the results easier to read for a client and fixes a few rough edges in the interface. The rules engine, its types and the shared-link format are already frozen and covered by tests; changing them now would put the numbers and every existing shared link at risk for a release whose aim is presentation.

### Options Considered
- Add new fields to the engine result for the summary, plain-language rule text and short design names.
- Build everything in the interface from the existing engine result, leaving the engine, its types and the link format untouched.

### User's Chosen Architecture
The project owner chose the second option. Each change, with the alternative we turned down where there was one:

- **Results summary** (AC-94 to AC-97): a "What you can build" section with a Design A / Design B comparison table, built in the interface from the existing `evaluate` result: the floor-area-ratio rule's value for the plot, each design's floors, height, footprint and checklist verdict. It rebuilds only when the result changes, so typing in a road-width box keeps focus.
- **Plain-language rules** (AC-98, AC-99): a title and one plain sentence per rule, kept in an interface map keyed by rule id. The engine's labels and legal limit text are unchanged and move behind a "Details" disclosure, closed by default. The open-space row reads each design's own requirement from that design's checklist line.
- **Short tab labels** (AC-100): "A · Mid-rise slab" and "B · Tower" exist in the interface only; design names in the engine and on the design cards are unchanged.
- **Point-of-interest layers hidden** (AC-103): the base map hides every style layer drawn from the points-of-interest source layer once the style has loaded; street names and the zone outline stay.
- **Camera reframes after a road-width change** (AC-105): the camera reframes the plot 0.8 s after the last road-width change, and only when the tallest design's height moved by 3 m or more since it was last framed; a vertex drag never reframes. Rejected: reframing on every keystroke, which moves the view while the developer is still typing.
- **Tile-failure notice** (AC-106): after the map's first load, 5 or more failed tile requests within 10 s show a non-blocking notice, hidden again when the map is next idle with no new failures. Rejected: a notice on any single failure; one failed tile still shows nothing, as in AC-87.

The rules engine (`src/rules/`), its types and the shared-link format version 1 (`src/app/share-link.ts`) do not change, so every result and every existing link stays the same. No new runtime or development dependency is added.

### Explicit Trade-offs Accepted
- Plain-language rule text lives apart from the engine's limit text, so a future rule change must update both; a test that every rule id has an entry catches a missing one, but not a sentence that has drifted from the law.
- The summary repeats figures that also appear in the design cards; both read the same result, so they cannot disagree.
- The 3 m and 0.8 s reframe thresholds and the 5-in-10 s notice threshold are judgement calls, not measured; they live as named constants so they can be tuned.

## ADR-0031: Open space on the map computed by the rules engine

Date: 2026-12-05
Status: Accepted

### Context
The fourth release shades on the map the ground the selected design leaves uncovered (AC-124 to AC-127), and its area must match the open-space figure in that design's checklist within 1 m² (AC-125). Drawing it needs a polygon difference: the plot minus the design's ground-floor footprint. Today every polygon operation lives in the rules engine (`src/rules/`, [ADR-0018](#adr-0018-geometry-clipper2-in-a-local-metric-plane-plus-a-small-hand-written-kernel)), and the engine's result has no open-space shape, only its area.

### Options Considered
- Compute the difference in the app or render layer from the plot ring and `floors[0].footprint`: no engine change, but polygon operations would leave the engine, and the shape could drift from the engine's own area figure (different plane, different rounding).
- A separate engine call that returns the open-space shape for a design: a second public function to keep in step with `evaluate`.
- Add the shape to the existing `Design` result as an optional field, computed where `openSpaceM2` is computed.

### User's Chosen Architecture
The project owner chose the third option. `Design` gains `openSpaceGround?: MultiPolygon` in longitude/latitude: the plot minus `floors[0].footprint`, computed in the engine's local plane with the same polygon operations and converted once. It is absent when the design has no floors. Invariant, checked by an engine test on the examples and the edge-case plots: the area of `openSpaceGround` equals `design.openSpaceM2` within 1 m². `src/rules/index.ts` exports it through the existing `Design` type. The renderer only draws it; `buildScene` copies it into the scene for the shown design. A second optional field, `permeableGround?: MultiPolygon` (a shape inside `openSpaceGround` whose area equals `permeableM2` within 1 m²), is reserved for the optional permeable shading (AC-128) and is added only if that criterion is built. A new structural rule makes the boundary checkable: only files under `src/rules/` import the polygon library.

The fields are additive and optional, so `evaluate`'s existing values, the canned test fixture (which leaves them out) and the shared-link format version 1 are unchanged.

### Explicit Trade-offs Accepted
- The engine result grows by one polygon per design, recomputed on every `evaluate` call (one more difference and conversion per design), even when the map does not show it.
- The engine now carries a field that exists only to be drawn; we accept that because the alternative puts geometry outside the module that owns it.

## ADR-0032: What-if lines computed by re-running the rules engine

Date: 2026-12-05
Status: Accepted

### Context
The fourth release tells the developer what a wider road or the other building type would allow (AC-116 to AC-123). Each line must show exactly what the tool shows after the developer makes that change (AC-122), must update within 1 s of the last input change, and must not slow the main computation below its under-100 ms bound (AC-38, AC-92). The same release adds a road-width slider (AC-110 to AC-115).

### Options Considered
- A new engine function that returns what-if figures: the engine's public interface grows and needs its own tests and fixture, with no time in this release for that.
- Re-run the existing `evaluate` on every frame for each variant: always current, but three extra engine calls per frame during drags would break the frame budget.
- Re-run the existing `evaluate` from the app layer after the input settles, with only the widest road's width or the building type changed.

### User's Chosen Architecture
The project owner chose the third option. A module in the app layer builds up to three variant inputs from the current engine input: the widest road (the engine's governing road: the largest width, the first such road on a tie) set to 10 m and to 12 m when that is wider than its current width, and the other building type with everything else unchanged. It runs `evaluate` on each once the input has been unchanged for 300 ms, one variant per browser task so typing stays responsive, never inside the per-frame scheduler. Results are cached by the same input fingerprint the scheduler uses (the serialised engine input), so switching design, step or tab, or hovering, does not re-run anything, and a result that arrives for an input that is no longer current is dropped. A pure function in the interface layer turns the current result and the variant results into the line text. Because the lines come from the same `evaluate`, AC-122 holds by construction.

The slider is interface only: it dispatches the same road-width action as the typed box, and the box stays. Exact typed widths keep working as decided in [ADR-0005](#adr-0005-road-input-by-clicking-a-plot-edge-and-typing-its-width), including widths outside the slider's 3 to 30 m range.

### Explicit Trade-offs Accepted
- The what-if lines lag the main results by up to about 0.6 s (300 ms wait plus up to three engine calls); until they are replaced, the previous lines stay visible but marked as updating.
- The app repeats the engine's rule for which road governs (largest width, first on a tie). A test on a corner plot whose two roads have equal widths checks that each line's figures equal the engine's result after the user makes that change, so a change in the engine's rule fails a test.
- Up to three extra engine calls run after each settled change; the existing performance test bounds each one.
