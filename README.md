# Bangkok Plot Studio

A browser tool that shows what you can legally build on a plot in Bangkok zone ย.10-7 (Sukhumvit Soi 16-24): the zoning rules, a 3D building envelope among the real buildings, and two concept designs checked against those rules, for a condominium or an office.

**Live:** https://bangkok-plot-studio.vercel.app/ (no sign-in)

**Code:** https://github.com/jegadeesh17/BangkokPlotStudio

## What it does

You outline a plot on a map of the site (or load one of three example plots), click the edge that faces the road, type the road's width and pick a building type. The tool then shows:

- **What you can build:** the allowed floor area and a side-by-side comparison of the two designs (floor area, floors, height, footprint, pass or fail).
- **The rules that apply:** floor area ratio, open space, the permeable share, the building line from the road and the height plane.
- **A 3D allowed envelope:** the largest stepped volume the rules allow on your plot, drawn among the surrounding buildings.
- **Two concept designs**, one per legal regime: a wide mid-rise slab (Design A) and a slim tower (Design B). Each has a pass/fail checklist and a floor-by-floor table.
- **A rule stepper** that applies the rules one at a time (plot, building line, setbacks, height plane, floor-area cap) so you can see how much each one removes.
- **What-if lines** under the results: what a wider road (10 m or 12 m) or the other building type would allow on the same plot.
- **Open space on the map:** the ground the selected design leaves uncovered, with a legend entry.

Everything updates live when you move a corner of the plot, change the road width (type it or drag the slider, which marks 10 m and 12 m) or switch the building type. Plot areas show in m² and in rai, ngan and square wah.

## How to use it

1. Open the link above. The map starts on Sukhumvit Soi 16-24. To try it quickly, click **Regular plot**, **Corner plot** or **Narrow road**.
2. Or draw your own: click the corners of your plot, then click the first corner again to close the shape. You can drag a corner to reshape it.
3. The tool suggests the edge that faces a mapped road. Click it to confirm, or click another edge. Type the road width in metres or drag the slider beside it.
4. Pick **Condominium** or **Office**.
5. Read "What you can build", then the design checklists and the rules. Use "Apply the rules one at a time" to see each rule's effect on the 3D envelope. If the plot falls outside zone ย.10-7, the tool says so.
6. **Copy link** saves the plot, roads and building type in the page address, so you can share or reopen it.

## Rules modelled

The numbers come from four sources:

- **Bangkok Comprehensive Plan B.E. 2556 (2013), Clause 17**, for zone ย.10: floor area ratio of 8; open space of at least 30% of the plot or 4% of total floor area, whichever is larger; at least half of that open space permeable.
- **Ministerial Regulation 33**: high-rise rules that set Design B's setbacks and its minimum plot frontage on the road.
- **Ministerial Regulation 55**: the building line from the road, and the height plane (height at any point at most twice its horizontal distance to the far side of the road).
- **Building Control Ordinance B.E. 2544 (BMA, 2001)**: low-rise setbacks and open space that set Design A's limits.

The full table, with the stated assumptions, is in [docs/SPEC.md, section 2](docs/SPEC.md#2-rules-modelled). The reasons for choosing these sources are in [docs/DECISIONS.md](docs/DECISIONS.md#adr-0009-regulation-sources). Regulation numbers come from the 2008 English translation of the ministerial regulations, and the core values were checked against later amendments.

## How it works

- **Rules engine** (`src/rules/`): pure TypeScript with no map, DOM or rendering imports, so it runs and tests in Node. It takes the plot outline and road input and returns the rules, the envelope and the two designs. Polygon arithmetic uses Clipper2 (`clipper2-ts`) in a local metric plane ([ADR-0017](docs/DECISIONS.md#adr-0017-metric-geometry-in-a-local-tangent-plane-on-the-wgs84-ellipsoid), [ADR-0018](docs/DECISIONS.md#adr-0018-geometry-clipper2-in-a-local-metric-plane-plus-a-small-hand-written-kernel)).
- **Rendering** (`src/render/`, `src/basemap/`): deck.gl draws the plot and envelope, interleaved with a MapLibre GL base map in the OpenFreeMap "liberty" style. Surrounding buildings are OpenStreetMap footprints with heights from OpenFreeMap's tiles.
- **Interface**: a small hand-written DOM editor and side panel. There is no UI framework and no backend, storage or API key.

The components, data flow and test strategy are in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Key decisions

- [We model the 2013 Comprehensive Plan](docs/DECISIONS.md#adr-0001-model-the-2013-comprehensive-plan-not-the-2026-draft), not the 2026 draft still under consultation.
- [The zone outline is traced from the official land-use map](docs/DECISIONS.md#adr-0002-one-zone-sukhumvit-soi-16-24-with-a-boundary-traced-from-the-official-map): georeferenced from its printed grid and aligned to OpenStreetMap roads, so it is approximate.
- [The FAR bonus (up to +20%) is excluded](docs/DECISIONS.md#adr-0003-exclude-the-far-bonus), so results show the base limit.
- [Office is the second building type](docs/DECISIONS.md#adr-0022-office-as-the-second-building-type-provisional), after condominium; its legal reading is marked provisional.
- [The two designs follow the two legal regimes](docs/DECISIONS.md#adr-0006-two-designs-follow-the-two-legal-regimes).
- [Open space counts at ground level only](docs/DECISIONS.md#adr-0007-open-space-counts-at-ground-level-only); podiums and decks above 1.20 m do not count.
- [Any floor under 400 m² is dropped](docs/DECISIONS.md#adr-0021-minimum-floor-plate-of-400-m-for-the-tower), so the upper floors do not taper to slivers.
- [The road edge is suggested from the map, the width is typed](docs/DECISIONS.md#adr-0024-suggested-road-edge-from-the-maps-road-lines-width-stays-typed), because mapped road widths are missing or are not the legal width.
- [The plot is shared through the page address](docs/DECISIONS.md#adr-0025-shareable-state-in-the-page-address), with no server or accounts.
- [Open space on the map is computed by the rules engine](docs/DECISIONS.md#adr-0031-open-space-on-the-map-computed-by-the-rules-engine), so the shape and the number always agree.
- [deck.gl rather than three.js for now](docs/DECISIONS.md#adr-0013-architecture-pure-rules-engine-stepped-envelope-deckgl-behind-a-rendering-seam), behind one rendering interface so three.js can replace it later.

The full list, with the alternatives we rejected, is in [docs/DECISIONS.md](docs/DECISIONS.md).

## Run locally

You need Node.js 22.12 or newer and npm 10 or newer.

```bash
npm ci                  # install exact versions from package-lock.json
npm run dev             # dev server at http://localhost:5173
npm run build           # type-check, then build to dist/
npm run preview         # serve dist/ at http://localhost:4173
npm test                # every test, including the slow ones
npm run test:fast       # type-check and the fast tests (skips *.slow.test.ts)
npm run build && npm run check:browser   # headless browser check
```

`npm run check:browser` drives the Google Chrome already installed on your machine, so Chrome must be present. No Playwright browser is downloaded. The check loads the live OpenFreeMap tiles, so it needs internet access.

**Windows: run the tests from an uppercase drive letter.** Start the commands from `C:\...` in PowerShell or `/c/...` in Git Bash. If your terminal opens the folder as `c:\...` (some editors do this), every test file fails with an error mentioning "reading 'config'". `cd` to the uppercase path and run the command again.

## Deploy

The app is a static Vite build hosted on Vercel, with no server and no environment variables. The build settings, how to make the production URL public, and how to roll back are in [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

## Limitations and what's next

**Limitations**

- The zone boundary is approximate, accurate to roughly 20-40 m. It was traced from one scan of the official map (about 13 m per pixel). Near the zone edge, the "outside the zone" warning is only as accurate as that trace.
- Condominium and office only. Hotels and mixed-use buildings are not modelled. The office rules (10% open space, 5,000 m² cap on roads under 12 m) are our reading and are marked provisional; the rail-station exception is not checked.
- The FAR bonus is not modelled, so the floor area limit shown is the base limit.
- The building mask hides whole OpenStreetMap buildings that touch the plot, not just the part of the building inside it.
- Floor-to-floor height is fixed at 3.0 m, so Design A has at most 7 floors within the 23 m limit.
- The 400 m² minimum floor plate means Design B can reach less floor area than the law allows on narrow roads or small plots. The results panel says so when it happens.
- Open space counts at ground level only, and the permeable share is an allocation, not a landscape design.
- Plot walls are assumed to have openings, so the stricter low-rise setback applies to Design A.
- The designs are massing studies (extruded floor plates), not architectural plans.
- Known interface issues: drawing needs a mouse or touch screen (no keyboard drawing yet); the map's zoom and compass controls are smaller than 44 px on touch screens.
- This is not legal advice. Check the Thai-language regulations and a licensed architect or the BMA before you rely on any number.

**Not yet built**

- Parking, unit-mix and saleable-area estimates for each design.
- Importing a plot outline from a file or coordinates; undo and redo for edits.
- Plots that straddle the zone boundary, very long thin plots, and roads that are not parallel to the plot edge.
- A printable one-page summary and a sun-path and shadow preview.
- Structured rule data for the interface text: some panel lines read the engine's English wording.

**Out of scope on purpose:** other zones, building types beyond condominium and office, the 2026 draft plan, a Thai-language interface, cost or revenue estimates, CAD or DWG export, and user accounts or saved plots.

## Documentation

- [docs/SPEC.md](docs/SPEC.md): what the tool does, the rules, the assumptions and the non-goals, with the acceptance criteria.
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): the stack, components, data flow, test strategy and setup requirements.
- [docs/DECISIONS.md](docs/DECISIONS.md): the architecture decision records, one per call, with the alternatives we rejected.
- [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md): build settings, the Vercel steps, the public URL check and rollback.
- [CHANGELOG.md](CHANGELOG.md): what has changed.

## Data and attribution

- **Base map and tiles:** [OpenFreeMap](https://openfreemap.org), © [OpenMapTiles](https://www.openmaptiles.org/), with data from [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors. OpenStreetMap data is licensed under the ODbL. The building heights come from OpenStreetMap through the same tiles.
- **Zone outline:** traced from the official 1:75,000 land-use map annexed to the 2013 plan, published by the Bangkok Metropolitan Administration and the Royal Gazette.
- **Regulations:** the 2013 Comprehensive Plan, Ministerial Regulations 33 and 55 (2008 English translation), and the Building Control Ordinance B.E. 2544.

## How this was built

Built with SEA (Software Engineering Agents), a multi-agent workflow on Claude Code, with the project owner making and reviewing every architecture and product decision. The owner directed, researched and reviewed; agents drafted the specs and architecture and wrote the code and tests under the owner's review. The specs and decision records in `docs/` are the audit trail for these choices.

## License

No license specified yet.
