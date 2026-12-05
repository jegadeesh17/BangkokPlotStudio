# Specification

What the tool does, for whom, and the acceptance criteria that define "done" for the first release, the second release ("Live rules and break-proofing"), the third release (presentation polish) and the fourth release ("Making the rules visible"), with later work listed briefly.

Last updated: 2026-12-05. Decisions behind the calls made here are recorded in [DECISIONS.md](DECISIONS.md).

## 1. Summary

**Problem.** Before paying an architect, a property developer in Bangkok wants a fast, trustworthy answer to "what can I legally build on this plot?". Today that means reading the city plan, several ministerial regulations and a municipal ordinance, then sketching by hand. This tool does it in the browser: the developer outlines a plot on a map of the real site, says which side faces a road and how wide the road is, and immediately sees the zoning and building rules that apply, the legal building envelope in 3D following the plot's actual outline, and two concept designs that fit, each with a pass/fail checklist.

**Scope.** One zone done properly: Bangkok Comprehensive Plan B.E. 2556 (2013), zone ย.10 (high-density residential), site area ย.10-7 (Sukhumvit Soi 16 to 24, Khlong Toei). The first release has one building type: residential condominium. The second release adds a second type, office, which differs only where our research supports a different rule (section 2). The FAR bonus is not modelled.

**Posture.** Prototype build order (thinnest end-to-end slice first), with a production bar on correctness: envelope geometry and floor-area maths are covered by automated tests.

**Persona.** A Bangkok property developer, not an architect, doing a pre-design feasibility check. Comfortable with a web map; does not know the regulation clause numbers and should not need to.

**Hard constraint.** The tool runs in a normal desktop browser at a public URL, built from a public GitHub repository, with no sign-in.

## 2. Rules modelled

All lengths in metres, areas in square metres measured on the ground. A = plot area, F = total floor area of a design, w = road width.

| Rule | Value | Source |
|---|---|---|
| Floor area ratio | F ≤ 8 × A | 2013 plan, Clause 17 (ย.10) |
| Open space | ≥ max(0.30 × A, 0.04 × F) | 2013 plan, Clause 17; Building Control Ordinance |
| Open space counts only | uncovered ground or structures ≤ 1.20 m high | open-space definition |
| Permeable share | ≥ 50% of the open space provided | 2013 plan, Clause 17 |
| Road building line | w < 10: 6 m from road centreline; 10 ≤ w ≤ 20: w/10 from the road boundary; w > 20: 2 m from the road boundary | Ministerial Regulation 55 |
| Height plane | height at any point ≤ 2 × horizontal distance from that point to the far side of the road | Ministerial Regulation 55 |
| Design A, mid-rise | height < 23 m and F < 10,000 m²; 3 m from every plot boundary | Building Control Ordinance (BMA, 2001) |
| Design B, tower | up to the FAR limit; 6 m from every plot boundary; a plot side ≥ 12 m on a road ≥ 10 m wide, or ≥ 18 m wide when F > 30,000 m² | Ministerial Regulation 33 |

Where two setbacks apply to the same edge (road building line and regime setback), the larger governs.

**Office (second release).** When the building type is Office, every rule above applies unchanged except these two. The project owner confirmed how both are modelled; the legal reading of the cited clauses stays provisional until the owner confirms it (S11).

| Rule | Value | Source |
|---|---|---|
| Open space (office) | ≥ max(0.10 × A, 0.04 × F), replacing the 0.30 × A residential minimum | Building Control Ordinance (BMA, 2001), Clause 52 and Ministerial Regulation 33, Clause 6 (non-residential 10% of plot area); 2013 plan, Clause 17 (4% term) |
| Office floor area vs road width | F > 5,000 m² only on a road ≥ 12 m wide; on a narrower road F is capped at 5,000 m². The exception for plots within 500 m of a rail station is not modelled. | 2013 plan, Clause 17 (conditional uses in ย.10: commerce over 5,000 m²) |

## 3. User journeys

### J1. Open the tool
1. The developer opens the public URL. No sign-in.
2. A 3D map loads centred on ย.10-7, showing real surrounding buildings extruded to their mapped heights, real roads, and the ย.10-7 outline labelled as approximate.
3. A short prompt says to draw a plot.

### J2. Draw a plot
1. The developer clicks points on the map to outline the plot (any polygon shape, convex or not) and closes it.
2. The plot area appears in m².
3. Invalid shapes (self-intersecting, under 100 m²) are rejected with a message saying why.
4. A plot partly or wholly outside ย.10-7 shows a warning; results are still computed.

### J3. Choose the road
1. The tool prompts "Click the plot edge that faces the road". Until an edge is chosen, no envelope or designs are shown.
2. The developer clicks an edge; it is highlighted. They type the road width in metres.
3. Optionally, for a corner plot, they mark a second edge and its road width. Building lines apply on both edges; the wider road governs the height plane.
4. Building type is shown as "Condominium" and cannot be changed in the first release (the second release adds the switch, J6).

### J4. Read the results
1. A rules panel lists each rule from section 2 with its number, the value computed for this plot, and the source.
2. The 3D view shows the allowed envelope on the real site: setbacks following the real plot outline, the road building line, and the sloped height plane.
3. Two concept designs, A (mid-rise) and B (tower), are drawn inside the envelope and can be toggled.
4. Each design has a checklist: one line per rule, required value, achieved value, pass or fail.
5. Each design lists its floors with per-floor area and a total that equals their sum.

### J5. Edit and see live updates
1. The developer drags a plot vertex, picks a different road edge, or changes the road width.
2. Rules, envelope, designs and checklists update without a page reload.

### J6. Switch building type (second release)
Starts from J4: results are shown for a condominium.
1. The developer picks "Office" in the building-type control.
2. Without a reload, the rules panel shows the office open-space minimum and the office floor-area condition, and the envelope, both designs and both checklists are recomputed. The plot, road edges and widths are kept.
3. Picking "Condominium" again restores the condominium results.

### J7. Step through the rules (second release)
Starts from J4, with either design selected.
1. The results show a rule stepper set to its last step, so the 3D view shows the final envelope, as in the first release.
2. The developer steps back to "Plot", then forward through "Road building line", "Setbacks", "Height plane" and "Floor-area cap".
3. At each step the 3D view shows the envelope with only the rules so far applied, and a one-line caption names the rule and how much it removed.
4. Switching between Design A and Design B keeps the current step and shows that design's regime.

### J8. Get a suggested road edge and Thai land units (second release)
Changes J2 step 2 and J3 steps 1-2.
1. The developer closes a plot. Its area is shown in m² and in rai, ngan and square wah.
2. If a mapped road runs close to and roughly parallel to one of the plot's edges, that edge is pre-selected as the road edge and labelled "suggested". The road-width box is empty; the developer types the width.
3. The developer can accept the suggestion by typing a width, or click a different edge instead.
4. If no mapped road is close, nothing is pre-selected and the first-release prompt to click the road edge is shown.

### J9. Load an example plot (second release)
Starts from J1.
1. The developer picks one of three examples: a regular plot, an odd-shaped corner plot, or a plot on a narrow road.
2. The example's plot, road edges and widths are loaded and results appear, without a reload. The camera frames the plot.
3. The developer can edit the example like a drawn plot (J5).

### J10. Share a link (second release)
Starts from J4.
1. As the developer edits, the page address keeps encoding the plot, road edges, widths and building type.
2. The developer copies the link and sends it to a colleague.
3. The colleague opens it and sees the same plot, roads, building type and results.
4. If the link is damaged, the tool opens in its empty start state with a short message saying the link could not be opened.

### J11. Awkward plots and unreliable conditions (second release)
Changes J2 to J5 only in how failures behave.
1. The developer draws a plot that crosses the zone boundary, is very long and thin, has a very sharp corner, or faces a road at an angle. Results are computed, or a plain message explains why there is no buildable area; the tool never shows an error for these shapes.
2. A map tile fails to load after the map has appeared. The map stays usable.
3. The computation reports an error. The road rows stay editable so the developer can correct the input.
4. On a phone, the legend does not cover the map credits, and a tall tower is fully in view after the camera frames the results.

### J12. See what the rules change
Starts from J4, with results shown. Changes J3 step 2 and J5 step 1 by adding a slider.
1. Under the "What you can build" headline, the developer reads what a wider road would allow, for example, for an office on plot P1 on an 8 m road, "On a 12 m road: up to 16,000 m² (now 5,000 m²)." No such line appears when widening the road would change nothing.
2. Below it, they read what the other building type would allow on the same plot and roads, and why the result differs or stays the same.
3. They drag the slider beside a road's width box. The box, the results and both lines follow. Marks on the slider at 10 m and 12 m show where the tower and office rules change.
4. On the map, the ground the selected design leaves uncovered is shaded as open space, with its own legend entry.
5. A design that cannot be built shows dashes in the comparison table instead of zeros, with its Fail reason.

## 4. Acceptance criteria (first release)

Worked examples use plot P1: a 40 m × 50 m rectangle (A = 2,000 m²) inside ย.10-7, with one 40 m side chosen as the road edge.

### Plot input (J1, J2)

- AC-01 Given the public URL, When it is opened in a private browser window, Then the map loads without any sign-in prompt.
- AC-02 Given the tool has loaded, When the map is shown, Then it is centred on ย.10-7, uses OpenFreeMap tiles with 3D building extrusions from the mapped building heights, and draws the ย.10-7 outline labelled "approximate".
- AC-03 Given a drawn polygon, When it is closed, Then its area is shown in m² and matches the true ground area within 0.5% (P1 shows 2,000 m² ± 10).
- AC-04 Given a concave (L-shaped) plot, When it is drawn, Then it is accepted and every later result uses its real outline, not its bounding box or convex hull.
- AC-05 Given a self-intersecting polygon, When it is closed or edited into that state, Then it is rejected with the message that edges must not cross, and no envelope or designs are shown.
- AC-06 Given a polygon with area < 100 m², When it is closed, Then it is rejected with a message stating the 100 m² minimum.
- AC-07 Given a plot with any part outside the ย.10-7 outline, When results are computed, Then a warning says the plot is outside the modelled zone and that results assume ย.10-7 rules, and all results are still shown.

### Road input (J3)

- AC-08 Given a valid plot and no road edge chosen, When results would be shown, Then the tool prompts the user to pick the road edge and shows no envelope and no designs.
- AC-09 Given a valid plot, When the user clicks one of its edges, Then that edge is highlighted as the road frontage and a road-width input appears.
- AC-10 Given a road-width input, When the value is not a number, is ≤ 0, or is > 100, Then it is rejected with a message and the previous results are kept.
- AC-11 Given a corner plot with two road edges of widths 8 m and 16 m, When results are computed, Then a building line is applied on each road edge for its own width, and the height plane uses the 16 m road.
- AC-12 Given any plot, When the building-type control is shown, Then it reads "Condominium" and offers no other type. (First release only; replaced in the second release by AC-40.)

### Rules (J4)

- AC-13 Given plot P1, When results are computed, Then the maximum total floor area shown is 16,000 m² (8 × 2,000).
- AC-14 Given plot P1 and a design with F = 16,000 m², When open space is checked, Then the required open space is 640 m² (max(600, 640)), the maximum building footprint is 1,360 m², and the required permeable area is ≥ 320 m² if exactly 640 m² of open space is provided.
- AC-15 Given plot P1 and a design with F = 9,800 m², When open space is checked, Then the required open space is 600 m² (max(600, 392)) and the maximum footprint is 1,400 m².
- AC-16 Given a road width of 8 m, When the road building line is computed, Then it lies 6 m from the road centreline, i.e. 2 m inside the plot's road edge.
- AC-17 Given a road width of 12 m, When the road building line is computed, Then it lies 1.2 m from the road boundary.
- AC-18 Given a road width of 24 m, When the road building line is computed, Then it lies 2 m from the road boundary.
- AC-19 Given road widths of exactly 10 m and 20 m, When the road building line is computed, Then it is 1.0 m and 2.0 m from the road boundary respectively (the 10 to 20 m band is inclusive at both ends).
- AC-20 Given a road of width w and a point inside the plot at perpendicular distance d from the road edge, When the height plane is evaluated, Then the maximum height there is 2 × (w + d) (w = 12, d = 6 gives 36 m).
- AC-21 Given any computed result, When the rules panel is shown, Then each rule in section 2 appears with its limit, the value for this plot and its source document.

### Envelope (J4)

- AC-22 Given plot P1 on a 12 m road, When the envelope is computed, Then the Design A regime footprint is the plot inset 3 m on every side (34 m × 44 m = 1,496 m²) and the Design B regime footprint is the plot inset 6 m on every side (28 m × 38 m = 1,064 m²).
- AC-23 Given plot P1 on a 12 m road, When the envelope is drawn, Then its top follows the height plane: 36 m at the Design B front face (6 m from the road edge), rising away from the road, and Design A's regime is capped below 23 m.
- AC-24 Given a 40 m × 50 m plot on a 6 m road, When the Design A envelope is computed, Then the front face is limited to 18 m (2 × (6 + 3)), below the 23 m mid-rise cap.
- AC-25 Given a plot whose setback inset is empty for a regime (e.g. a 5 m × 30 m plot for both regimes; a 10 m × 20 m plot for Design B only), When results are computed, Then "No buildable area" is shown for that regime and its design fails.
- AC-26 Given the envelope and designs, When the 3D view is shown, Then they are drawn at the plot's real location among the real surrounding buildings and roads, and the camera can orbit, pan and zoom.
- AC-27 Given each rule in section 2 that affects geometry (setbacks, building line, height plane, height cap), When its input is changed (road width, road edge, plot vertex), Then the envelope shape visibly changes accordingly.

### Designs and checklists (J4)

- AC-28 Given a valid plot and road, When results are computed, Then two designs are shown: A (mid-rise) and B (tower), each drawn inside its own regime's envelope.
- AC-29 Given Design A, When it is generated, Then its height is < 23 m and its total floor area is < 10,000 m², and both lines pass in its checklist.
- AC-30 Given Design B, When it is generated, Then its total floor area is ≤ 8 × A and it reaches the largest total the envelope, open-space rule and access rule allow.
- AC-31 Given either design, When its checklist is shown, Then it has one line per rule in section 2 that applies to it, each with required value, achieved value and pass or fail, and an overall pass only if every line passes.
- AC-32 Given either design, When its floor table is shown, Then the per-floor areas sum exactly (to the displayed m²) to the stated total floor area, and that total is the value used in the FAR and open-space checks.
- AC-33 Given either design, When its open space is reported, Then only ground not covered by the building (or covered by structures ≤ 1.20 m) is counted, and the permeable area is ≥ 50% of the open space provided.
- AC-34 Given a road narrower than 10 m, or a road edge shorter than 12 m, When results are computed, Then Design B fails its access line with the reason shown, and Design A is still generated and checked.
- AC-35 Given a road at least 10 m but under 18 m wide and a plot whose full FAR exceeds 30,000 m², When Design B is generated, Then its total floor area is capped at 30,000 m² and the checklist notes that the road width set the cap.
- AC-36 Given a corner plot, When the Design B access rule is checked, Then it passes if either road edge is ≥ 12 m long on a road of sufficient width.

### Live update (J5)

- AC-37 Given computed results, When a plot vertex is dragged, the road edge is changed, or the road width is edited, Then rules, envelope, designs and checklists all update without a page reload.
- AC-38 Given a plot of up to 50 vertices, When the full computation (rules, envelope, both designs, checklists) runs, Then it finishes in under 100 ms on a typical laptop, so dragging stays smooth.
- AC-39 Given an edit that makes the plot invalid (AC-05, AC-06), When it happens during a drag, Then the message appears and results return as soon as the plot is valid again, without a reload.

## 4b. Acceptance criteria (second release)

Worked examples again use plot P1 (section 4). Where a criterion does not name a building type, it holds for both. All criteria in section 4 keep holding with Condominium selected, except AC-12, which AC-40 replaces.

### Building type (J6)

- AC-40 Given any plot, When the building-type control is shown, Then it offers exactly two options, "Condominium" and "Office", operable by mouse and keyboard, with "Condominium" selected when the tool opens.
- AC-41 Given computed results, When the building type is switched in either direction, Then the rules panel, envelope, both designs and both checklists update without a page reload, and the plot vertices, road edges and road widths are unchanged.
- AC-42 Given Office and plot P1, When open space is checked for a design with F = 4,000 m², Then the required open space is 200 m² (max(0.10 × 2,000, 0.04 × 4,000)) and the maximum footprint is 1,800 m².
- AC-43 Given Office and plot P1, When open space is checked for a design with F = 16,000 m², Then the required open space is 640 m² (the 4% term governs) and the rules panel shows the open-space rule as "max(10% of plot, 4% of floor area)" with its source.
- AC-44 Given plot P1 on a 12 m road, When the type is switched from Condominium to Office, Then Design A's largest allowed footprint rises from 1,400 m² (30% open space) to 1,496 m² (now limited by the 3 m setbacks, not by open space), Design A's total floor area stays below 10,000 m², and Design B's total stays 16,000 m².
- AC-45 Given Office and a plot whose road (the wider road, for a corner plot) is narrower than 12 m, When a design would exceed 5,000 m², Then its total floor area is capped at 5,000 m² and its checklist notes that the road width set the cap (P1 on an 8 m road: Design A ≤ 5,000 m²).
- AC-46 Given Office and a road at least 12 m wide, When results are computed, Then no 5,000 m² cap is applied and the office floor-area line in the checklist passes.
- AC-47 Given Condominium, When results are computed, Then the rules panel and checklists show no office floor-area line and the open-space minimum is 30% of the plot, with every value in AC-13 to AC-36 unchanged.
- AC-48 Given Office, When any message or label names the building type (for example the minimum-floor message "Too small for a condo floor (400 m² minimum)"), Then it names an office instead of a condo.

### Rule stepper (J7)

- AC-49 Given computed results, When the stepper is shown, Then it has five steps in this order: "Plot", "Road building line", "Setbacks", "Height plane", "Floor-area cap", each reachable by mouse and keyboard, and "Floor-area cap" is selected by default.
- AC-50 Given the stepper on its default step, When the 3D view is compared with the view when the stepper is not used, Then the envelope shown is the same final envelope.
- AC-51 Given plot P1 on a 12 m road, When the "Plot" step is selected, Then the 3D view shows the plot outline with no envelope above it and the caption states the plot area, 2,000 m².
- AC-52 Given plot P1 on a 12 m road, When the "Road building line" step is selected, Then the caption reads that the road building line removes 48 m² of buildable ground (1.2 m × 40 m), and the 3D view shows the plot without that strip.
- AC-53 Given plot P1 on a 12 m road, When the "Setbacks" step is selected, Then the caption states 888 m² removed for Design B (1,952 to 1,064 m²) or 456 m² removed for Design A (1,952 to 1,496 m²), matching the selected design.
- AC-54 Given plot P1 on a 12 m road, When the "Height plane" step is selected, Then the 3D view shows the envelope topped by the height plane (and, for Design A, the 23 m mid-rise cap), and the caption states, in one plain line, what the height plane is (each point of the building at most twice as high as its distance to the far side of the road), then the height at the front face (36 m for Design B) and the envelope volume in m³.
- AC-55 Given any valid plot and road, When the "Floor-area cap" step is selected, Then the caption states the floor area removed in m², equal to the floor area the height-plane envelope could hold in 3.0 m floors minus the design's maximum allowed floor area, or states "not binding" when that difference is zero or less.
- AC-56 Given the stepper on any step, When the user switches between Design A and Design B, Then the same step stays selected and the 3D view and caption show that design's regime.
- AC-57 Given the stepper on any step, When the plot, a road edge, a road width or the building type changes, Then the selected step is kept and the 3D view and caption recompute without a reload.
- AC-58 Given a plot whose setbacks leave no buildable area for the selected design, When the "Height plane" or "Floor-area cap" step is selected, Then the caption says "No buildable area" and no error is shown.
- AC-59 Given no valid plot or no road edge with a width, When results are not shown (AC-05, AC-06, AC-08), Then the stepper is not shown.

### Road-edge suggestion and Thai land units (J8)

- AC-60 Given a plot that closes with an edge whose midpoint is within 25 m of a mapped road line and whose direction is within 20° of that road's direction, When the plot closes, Then that edge is pre-selected as the road edge, highlighted and labelled "suggested", and if several edges qualify, the one with the nearest midpoint is chosen.
- AC-61 Given a suggested road edge, When it is shown, Then the road-width box is empty, the prompt asks for the road width, and no envelope or designs are shown until a width is typed (as AC-08).
- AC-62 Given a suggested road edge, When the user clicks a different edge, Then that edge becomes the road edge, the "suggested" label disappears, and the user can also remove the suggested edge.
- AC-63 Given a closed plot with no edge meeting the AC-60 thresholds, or with road lines not yet loaded, When the plot closes, Then no edge is pre-selected and the first-release prompt "Click the plot edge that faces the road." is shown.
- AC-64 Given any road edge, suggested or chosen, When the road-width box is shown, Then it is never filled from map data.
- AC-65 Given a suggested or chosen road edge, When a plot vertex is later dragged, Then no new suggestion replaces the user's road edges.
- AC-66 Given plot P1, When its area is shown, Then it reads "2,000 m²" together with "1 rai 1 ngan 0 sq wah".
- AC-67 Given a plot of 1,000 m², When its area is shown, Then the Thai units read "0 rai 2 ngan 50 sq wah".
- AC-68 Given a plot of 1,999.6 m², When its Thai units are shown, Then they read "1 rai 1 ngan 0 sq wah": the area is first rounded to whole square wah (1 sq wah = 4 m²), then split (1 ngan = 100 sq wah = 400 m², 1 rai = 4 ngan = 1,600 m²), so "100 sq wah" or "4 ngan" never appears.
- AC-69 Given a plot being edited, When a vertex is dragged, Then the Thai units update live together with the m² figure.

### Example plots (J9)

- AC-70 Given the tool has loaded, When the examples control is shown, Then it offers three examples: "Regular plot", "Corner plot" and "Narrow road".
- AC-71 Given any plot state, When an example is chosen, Then it replaces the current plot, road edges and widths without a page reload, keeps the selected building type, frames the camera on the plot, and lies wholly inside ย.10-7 (no outside-zone warning).
- AC-72 Given "Regular plot" is chosen, When results are computed, Then the plot is a rectangle with one road edge at least 12 m long on a road at least 12 m wide, and both designs are generated.
- AC-73 Given "Corner plot" is chosen, When results are computed, Then the plot has at least five vertices and at least one corner that is not a right angle, has two road edges with different widths, and a building line is applied on each (as AC-11).
- AC-74 Given "Narrow road" is chosen, When results are computed, Then the road is narrower than 10 m, Design B fails its access line with the reason shown, and Design A is generated and checked (as AC-34).
- AC-75 Given a loaded example, When the user drags a vertex, changes a road edge or edits a width, Then it behaves exactly as a drawn plot (AC-37).
- AC-93 Given each of the three examples, When it is loaded on the map, Then no mapped road line crosses or lies inside the plot, no mapped building overlaps it by more than 1 m², and each of its road edges faces a mapped street (edge midpoint within 25 m and direction within 20° of a road line, as AC-60).

### Shareable link (J10)

- AC-76 Given a closed plot, When the plot, a road edge, a road width or the building type changes, Then the page address is updated without a reload and without adding a browser history entry per change, and it encodes the plot vertices, road edges, road widths and building type.
- AC-77 Given a link copied from a tool showing results, When it is opened in a new private window, Then the same plot (same vertex count, area within 1 m²), road edges, road widths and building type are restored, and both designs show the same total floor areas as in the original.
- AC-78 Given computed results, When the user activates "Copy link", Then the current address is copied to the clipboard and a short confirmation, "Link copied", is shown.
- AC-79 Given a plot of 50 vertices with two road edges, When its link is built, Then the address is at most 2,000 characters long.
- AC-80 Given a link that cannot be decoded, or decodes to fewer than 3 vertices, a self-intersecting plot, a plot under 100 m², a road edge that is not an edge of the plot, a road width outside 0 < w ≤ 100, or an unknown building type, When it is opened, Then the tool shows its empty start state with the message "This link could not be opened. Draw a plot to start." and no uncaught error.
- AC-81 Given a link to a plot partly outside ย.10-7, When it is opened, Then the plot is restored with the outside-zone warning (AC-07) and results.

### Break-proofing (J11)

- AC-82 Given a plot that crosses the ย.10-7 outline, When it is drawn or a vertex is dragged across the outline, Then the outside-zone warning appears or disappears live, results are computed for the whole plot, and the envelope is not clipped to the zone.
- AC-83 Given a 5 m × 400 m plot with a 5 m side on the road, When results are computed, Then both designs show "No buildable area" and no error is shown.
- AC-84 Given a 14 m × 150 m plot with a 14 m side on a 12 m road, When results are computed, Then Design A is generated, Design B shows the minimum-floor message (AC-48), and no error is shown.
- AC-85 Given a triangular plot with a 5° interior angle, and a plot with a 1° spike, When results are computed, Then no error is shown, and every point of each envelope footprint lies inside the plot and at least its regime setback (within 0.01 m) from every plot edge.
- AC-86 Given a road edge at 30° or more to the nearest mapped road, or a corner plot whose two road edges meet at 60° or 120°, When results are computed, Then they are computed from the chosen edges as stated in S4 and S5 and no error is shown.
- AC-87 Given the map has finished its first load, When a single tile request then fails (network error or HTTP error status), Then no full-screen map error is shown and the map stays interactive; the full-screen error is shown only when the map style or first load fails.
- AC-88 Given the computation reports an error for the current input, When the error message is shown, Then each road row's width box and remove control stay enabled and editable, and a valid edit brings results back without a reload.
- AC-89 Given a Design B tower at least 150 m tall, When the camera frames the results, Then the whole tower, including its top, is inside the map viewport at 1280 × 800 and at 390 × 844 pixels.
- AC-90 Given a viewport 480 pixels wide or narrower (checked at 360 × 640 and 390 × 844), When the legend is shown, Then its box does not overlap the map credits (attribution) box.
- AC-91 Given a browser where the media query `(any-pointer: fine)` or `(any-pointer: coarse)` matches, When the tool loads, Then "Drawing needs a mouse or touch screen." is not shown; it is shown only when `(any-pointer: none)` matches.
- AC-92 Given the plots in AC-83 to AC-85 and a 50-vertex plot, for both building types and with the stepper stages computed, When the full computation runs, Then it meets the AC-38 bound of under 100 ms.

## 4c. Acceptance criteria (third release)

The third release is presentation polish: the rules, envelope, designs and shared-link format are unchanged, and every criterion in sections 4 and 4b keeps holding. Worked examples again use plot P1 (section 4).

### Results summary (J4)

- AC-94 Given a valid plot with a road edge and width, When results are shown, Then they begin with a "What you can build" section above the design results, whose headline reads "Up to {allowed floor area} of floor area on this plot", where the allowed floor area is the strictest floor-area limit that applies to the plot for the chosen building type: 8 × plot area from the floor area ratio rule or, when stricter, the building type's cap (an office whose widest road is under 12 m is capped at 5,000 m²); when the cap is the binding limit, a muted line under the headline names why, for example "Office on a road under 12 m: capped at 5,000 m²" (Condominium on P1, the "Regular plot" example, reads "Up to 16,000 m² of floor area on this plot" with no reason line; Office on P1 with a widest road under 12 m reads "Up to 5,000 m² of floor area on this plot" with that reason line).
- AC-95 Given computed results, When the "What you can build" section is shown, Then a table with columns "Design A" and "Design B" has rows Floor area (with that design's share of the allowed floor area from AC-94, the same binding limit the headline states, as a whole percent, rounded, so an office design at 5,000 m² on a road under 12 m shows 100%, not 31%), Floors, Height, Footprint and Result, where Result reads "Pass", or "Fail" followed by the reason the design fails (the "Narrow road" example shows Fail with the access reason for Design B).
- AC-96 Given a 1440 × 900 desktop window, When the "Regular plot" example is loaded, Then the "What you can build" heading and the Floor area row are inside the visible area of the panel without scrolling.
- AC-97 Given computed results, When the plot, a road width or the building type changes, Then the summary headline and table update without a reload, and typing in a road-width box keeps keyboard focus in that box.

### Plain-language rules (J4)

- AC-98 Given computed results, When the rules panel is shown, Then each rule row shows a short title, the value for this plot and one plain-language sentence, and the legal limit text and source document sit inside a "Details" disclosure that is closed by default; a Details disclosure the user has opened stays open while the user types a road width or drags a plot corner.
- AC-99 Given computed results, When the open-space rule row is shown, Then it states each design's own required open space, "Design A needs {a} m², Design B needs {b} m²", taken from that design's open-space checklist line, and the rule "the larger of {p}% of the plot and 4% of the floor area", with p = 30 for Condominium and 10 for Office.

### Finish (J4, J5)

- AC-100 Given computed results, When the design tabs are shown, Then they read "A · Mid-rise slab" and "B · Tower", each fits on one line at 1440 px and at 390 px viewport width, and each design card heading keeps the full design name.
- AC-101 Given a 1440 px wide desktop window and a closed plot, When the plot actions are shown, Then "Recentre on plot", "Copy link" and "Clear plot" sit on one row, and showing "Link copied" does not move "Clear plot".
- AC-102 Given Design A and the "Floor-area cap" stepper step, When the cap is binding, Then the caption states the floor area removed and names the limit that binds: "a mid-rise building must stay under 10,000 m²" when the mid-rise 10,000 m² limit binds, "an office on a road under 12 m may have at most 5,000 m²" when the office road cap binds, or "the floor area ratio allows at most {x} on this plot" when the floor area ratio binds; and the Design B caption is unchanged from AC-55.
- AC-103 Given the base map has loaded, When it is shown, Then no shop or point-of-interest icons or labels are visible, while street names and the ย.10-7 outline stay visible.

### Interaction (J3, J5, J11)

- AC-104 Given a road edge labelled "suggested" (AC-60), When the user clicks it, Then the "suggested" label disappears, the edge stays a road edge, and its road-width box stays empty for the user to fill; Given a confirmed road edge, When the user clicks it, Then it is removed as before.
- AC-105 Given computed results, When a road-width change leaves the tallest design's height 3 m or more away from its height at the last camera framing (closing the plot, loading an example, opening a shared link, "Recentre on plot", or a previous reframe), Then the camera reframes the plot 0.8 s after the last road-width change; a road-width change that leaves the height under 3 m from that framed height does not reframe, and dragging a plot vertex never triggers a reframe by itself (but a later road-width change after a drag that moved the height by 3 m or more does reframe).
- AC-106 Given the map has finished its first load, When 5 or more tile requests fail within 10 s, Then the non-blocking notice "Some map tiles failed to load. Check your connection." is shown and the map stays interactive, and the notice is hidden at the next moment the map is idle with no new failures; because failed tiles are not retried automatically, that moment comes after the map redraws (for example after a pan or zoom), so the notice can stay visible until the user moves the map; a single failure shows no notice (as AC-87).

## 4d. Acceptance criteria (fourth release)

The fourth release makes the effect of the rules visible: what a wider road or the other building type would allow, a road-width slider, and the open space on the map. The rules, the designs and the shared-link format are unchanged, and every criterion in sections 4, 4b and 4c keeps holding. "Allowed floor area" means the headline value defined in AC-94. "The widest road" is the road that governs the height plane (S5) and the office floor-area condition (AC-45). Figures are shown as whole m² with thousands separators, as in the summary table. Worked examples use plot P1 (section 4) or the examples in J9; figures quoted from the examples are illustrations from the current rules engine, and the criteria are defined by the rule stated, not by those figures.

### Results summary edge cases (J4)

- AC-107 Given computed results where a design has no floors (its regime has no buildable area, AC-25, or no 400 m² floor fits, AC-84), When the "What you can build" table is shown, Then that design's column shows "–" (en dash) for Floor area, its share of the allowed floor area, Floors, Height and Footprint instead of 0 values, its Result still reads "Fail" followed by the reason, and the other design's column and the headline are unchanged (the "Corner plot" example shows "–" in the Design B column for both building types).

### Rule details (J10)

- AC-108 Given a rule "Details" disclosure the user has opened, When a share link for a different plot is opened in the same browser tab (the address changes without a full page load), Then every rule Details disclosure is closed when the new plot's results are shown, as it already is after clearing the plot, cancelling or closing a drawing, and loading an example.
- AC-109 Given each of the three examples, each building type, and the widest road set to 7, 8, 10 and 12 m in turn, When results are computed, Then every rule row shows its short title and plain-language sentence (AC-98) and, where a cap is the binding limit, the headline reason line (AC-94) and the "Floor-area cap" caption (AC-102) name the limit, and no rule row or limit name shows the rules engine's raw line text in their place; this is checked by an automated test against the real rules engine output, so a change in the engine's wording fails a test.

### Road-width slider (J3, J5)

- AC-110 Given a road row with a road edge, When it is shown, Then a range slider sits beside its typed width box (the box stays), with minimum 3 m, maximum 30 m and step 0.5 m, and the slider shows visible marks labelled "10 m · tower" at 10 m and "12 m · office over 5,000 m²" at 12 m.
- AC-111 Given a road row, When the user moves its slider, Then the width box shows the slider value (for example "10.5" or "12"), and the results, the summary, the what-if lines and the page address update as for a typed width (AC-37, AC-76), without a reload.
- AC-112 Given a road row, When the user types a valid width between 3 and 30 m in the box, Then the slider moves to that value (to the nearest 0.5 m step), and keyboard focus and the caret position stay in the box while typing.
- AC-113 Given a road row, When the user types a width outside 3 to 30 m that AC-10 accepts (for example 2 or 40), Then the results use the typed width and the slider sits at its nearest end (3 or 30 m) without changing the box; When the user types a width that AC-10 rejects, Then the AC-10 message is shown, the previous results are kept and the slider stays at the previous valid width.
- AC-114 Given a road row's slider, When it is reached with the Tab key, Then it has an accessible name that names its road edge with the same label the road row uses, and the arrow keys change the width by 0.5 m with the same effect as AC-111.
- AC-115 Given a viewport 390 × 844 pixels, When a plot with two road edges is shown, Then each road row's width box and slider are both visible and operable without horizontal scrolling of the page or panel.

### What-if lines (J4, J6)

- AC-116 Given computed results whose widest road is narrower than 12 m, When the summary is shown, Then for each candidate width c in 10 m and 12 m that is wider than the widest road, the tool computes the results with only the widest road's width set to c, and shows the line "On a {c} m road: up to {X} m² (now {Y} m²)." (or, when the plot has more than one road, "{R} at {c} m: up to {X} m² (now {Y} m²).", where R is the title of the widest road's row, for example "Road 1 at 12 m: up to {X} m² (now {Y} m²).") when the allowed floor area X at width c is greater than the allowed floor area at the next narrower width considered (the current width for the first candidate, 10 m for the 12 m candidate), where Y is the current allowed floor area (an office on plot P1 on an 8 m road shows "On a 12 m road: up to 16,000 m² (now 5,000 m²)." and no 10 m line for floor area).
- AC-117 Given computed results with a design whose Result is "Fail" and whose widest road is narrower than 10 m, When the results computed with only the widest road's width set to 10 m show that design as "Pass" and AC-116 shows no 10 m line, Then the summary shows the line "On a 10 m road: Design {D} would pass, with {F} m²." (or, when the plot has more than one road, "{R} at 10 m: Design {D} would pass, with {F} m².", where R is the title of the widest road's row, for example "Road 1 at 10 m: Design {D} would pass, with {F} m².") where F is that design's total floor area at 10 m (the "Narrow road" example as a condominium shows a 10 m line for Design B and no 12 m line).
- AC-118 Given computed results, When the widest road is 12 m or wider, or no candidate width meets AC-116 or AC-117, Then no road what-if line is shown; at most one line per candidate width is shown, the 10 m line first.
- AC-119 Given computed results, When the summary is shown, Then it also shows one type-difference line computed for the other building type with the same plot, road edges and widths; When the other type's allowed floor area differs from the current one, Then the line reads "As {an office | a condominium}: up to {X} m² ({+|−}{difference} m²): {reason}." with reason "an office on a road under 12 m is capped at 5,000 m²" when the other type is Office and "a condominium has no 5,000 m² cap on a road under 12 m" when it is Condominium (the "Narrow road" example as a condominium names the office cap).
- AC-120 Given equal allowed floor areas for both types, When the design whose total floor area differs most between the two types (Design A on a tie) differs by at least 1% of the allowed floor area, Then the line reads "As {an office | a condominium}: Design {D} up to {F} m² ({+|−}{difference} m²): the open-space minimum is {10 | 30}% of the plot instead of {30 | 10}%." with the other type's percentage first; when design D has no floors under the other type, "Design {D} up to {F} m²" in that line is replaced by "Design {D}: no floors" (matching the "–" of AC-107), never "up to 0 m²".
- AC-121 Given equal allowed floor areas for both types, When no design has floors under either type, Then the line reads "As {an office | a condominium}: the same here, because no design can be built on this plot."; When every design's total floor area is equal under both types, Then it reads "As …: the same here, because {why}."; When the largest difference is above 0 but under 1% of the allowed floor area, Then it reads "As …: nearly the same here, because {why}."; where D is the design chosen as in AC-120 and {why} is, in this order: the AC-102 limit phrase (for example "a mid-rise building must stay under 10,000 m²") when the "Floor-area cap" step is binding for design D under the other type; otherwise "the {s} m setbacks already leave about {p}% of the plot open" when design D's ground floor as an office equals its regime's setback inset within 1 m²; otherwise "Design {D} already leaves about {p}% of the plot open"; otherwise, when none of these applies (for example design D has no floors as an office, so p is undefined), the line has no "because" clause and reads "As …: the same here." or "As …: nearly the same here."; with s the regime setback (3 m for Design A, 6 m for Design B) and p the whole-percent share of the plot not covered by design D's ground floor as an office (the "Regular plot" example as a condominium, where Design A is 9,926 m² and as an office 9,996 m², reads "As an office: nearly the same here, because a mid-rise building must stay under 10,000 m²."; the "Corner plot" example reads "the same here").
- AC-122 Given any what-if line, When the user then makes the change it describes (sets the widest road to that width, or switches building type), Then the summary shows exactly the allowed floor area, design floor area and Result the line stated, because the what-if values come from the same rules engine with only the road width or the building type changed.
- AC-123 Given computed results, When the plot, a road width or the building type changes, Then the what-if lines show values for the new input within 1 s after the last change; when the building type changes, the earlier lines are cleared immediately and the new set appears within 1 s; while a road width is being typed or dragged, the earlier lines may stay visible, visibly dimmed and marked as updating (aria-busy="true" on their container), until the new set arrives within 1 s of the last change; lines for an earlier input are never shown undimmed; typing in a road-width box keeps focus there (AC-97), the AC-38 and AC-92 bound of under 100 ms still holds for the main computation, and each what-if computation for a 50-vertex plot also finishes in under 100 ms.

### Open space on the map (J4)

- AC-124 Given computed results and a selected design with floors, When the 3D view is shown, Then the plot ground not covered by that design's ground floor (the plot minus the ground-floor footprint) is drawn flat at ground level in a muted warm stone colour, below the building and envelope and above the base map.
- AC-125 Given the open-space area drawn in AC-124, When its area is measured, Then it equals the selected design's open-space figure in its checklist within 1 m², and switching between Design A and Design B, or editing the plot, road or building type, redraws it for the selected design without a reload.
- AC-126 Given a plot being drawn or edited into an incomplete or invalid state, or no road edge with a width, or a selected design with no floors, When the 3D view is shown, Then no open-space area is drawn.
- AC-127 Given an open-space area is drawn, When the legend is shown, Then it has the entry "Open space (ground left uncovered)" with a swatch in the same colour, and the legend still meets AC-90.
- AC-128 NOT BUILT (optional stretch) Given an open-space area is drawn, When the 3D view is shown, Then the permeable share of that ground (the design's permeable area figure, within 1 m²) is shaded green inside it, with its own legend entry "Permeable ground".

## 5. Assumptions and simplifications

These are deliberate calls, visible in the tool where relevant. Reasons are in [DECISIONS.md](DECISIONS.md).

- S1. The ย.10-7 outline is traced from the official 1:75,000 land-use map (method in ADR-0002) and is approximate, to roughly 20-40 m. The outside-zone warning (AC-07) is only as accurate as that tracing.
- S2. Plot walls are assumed to have openings, so the stricter 3 m low-rise setback applies to Design A.
- S3. Open space counts at ground level only; podium roofs and decks above 1.20 m do not count.
- S4. The plot's road edge is assumed to coincide with the road boundary; the road is assumed to have a constant width along that edge.
- S5. Distance to the far side of the road is measured perpendicular to the chosen road edge. For corner plots, only the wider road's plane governs height.
- S6. Fire-access road requirements for towers are assumed to fit within the 6 m setback; they are not modelled separately.
- S7. Floor-to-floor height is a fixed 3.0 m for both designs. Design A therefore has at most 7 floors (21 m).
- S8. The 4% open-space ratio is applied to both designs (for Design A it never governs in practice, but the check is shown).
- S9. Regulation numbers come from the 2008 English translation of the ministerial regulations, with core values checked as unchanged in later amendments.
- S10. The designs are massing studies (extruded floor plates), not architectural plans.
- S11. The project owner confirmed how the office rules in section 2 are modelled: the 10% open-space minimum is applied to the plot area, the same base the 30% residential minimum uses; an office is treated as "commerce" for the 5,000 m² floor-area condition; and above 5,000 m² on a road under 12 m the floor area is capped and explained, not failed. The legal reading of the cited clauses stays provisional until the owner confirms it. The rail-station exception is not modelled and is a known gap: near a station the tool may cap an office the law would allow.
- S12. Office designs use the same 3.0 m floor-to-floor height as condominiums (S7). Real offices are usually taller per floor, so office floor counts and heights are optimistic.
- S13. The suggested road edge (AC-60) comes from road lines in the map tiles, which are road centrelines and may be missing or misplaced. It is a convenience, not a legal determination; the user confirms it by typing the width.
- S14. A shared link contains the plot's coordinates in plain form. Anyone who has the link can see where the plot is.
- S15. The road what-if lines (AC-116, AC-117) change only the widest road's width and only to 10 m or 12 m, the two widths at which a rule changes (tower access and the office 5,000 m² condition); for a corner plot the other road keeps its width. Wider thresholds (the 18 m tower condition above 30,000 m²) are not offered.
- S16. The type-difference line (AC-119 to AC-121) compares the allowed floor area headline first and, only when that is equal, each design's total floor area. It does not compare Pass or Fail, heights or footprints, and the 1% threshold is measured against the allowed floor area.
- S17. The open space drawn on the map (AC-124) is ground level only, matching how open space is counted (S3). It shows where the uncovered ground is, not a landscape design.
- S18. The slider covers 3 to 30 m because it spans every rule threshold (6 m building-line band, 10, 12, 18 and 20 m) at a usable drag resolution; any width AC-10 accepts can still be typed.

## 6. Later work

Not scheduled; listed so the scope above stays honest.
- Parking, unit-mix and saleable-area estimates per design.
- Import a plot outline from a file or coordinates; undo and redo for edits.
- Printable one-page feasibility summary.
- Sun-path and shadow preview.
- Rail-station exception for the office floor-area condition (S11).

## 7. Non-goals

- Zones other than ย.10-7.
- Building types other than condominium and office (for example hotel, retail, mixed use).
- The FAR bonus (up to +20%).
- The 2026 draft revision of the Comprehensive Plan.
- Thai-language interface (Thai land units are shown, AC-66, but the interface stays in English).
- Cost or revenue estimates.
- CAD or DWG export.
- User accounts or saving plots on a server. Sharing is by link only (AC-76).
- Filling in the road width from map data (the legal width is not in the map data; ADR-0005).
- Drawing the height plane as a separate wedge in the 3D view (the envelope already shows its effect, AC-23).
- A street-level camera or walk-through view.

## 8. Open questions

- Q1. When the road is 10 to 18 m wide and full FAR exceeds 30,000 m², should Design B cap at 30,000 m² or fail? **Assumed:** cap and explain (AC-35), because a capped tower is the useful answer for the developer; failure is reserved for roads under 10 m or frontage under 12 m (AC-34).
- Q2. Is the permeable share 50% of the required or of the provided open space? **Assumed:** of the provided open space (AC-33), the stricter reading.
- Q3. What counts as "outside the zone": any part or the centroid? **Assumed:** any part (AC-07).
- Q4. Minimum plot size for rejection. **Assumed:** 100 m² (AC-06); smaller plots cannot host a condominium in any case.
- Q5. Road width bounds. **Assumed:** 0 < w ≤ 100 m (AC-10).
- Q6. Performance target. **Assumed:** under 100 ms per recomputation for up to 50 vertices (AC-38), measured in an automated test of the computation alone, excluding map rendering.
- Q7. Are the office rules right? **Assumed:** open space ≥ max(10% of plot, 4% of floor area), and office counts as "commerce" under the ย.10 conditional uses, so over 5,000 m² needs a road ≥ 12 m (S11). **Decided by the project owner (2026-12-04)** as modelled here; the legal reading of the clauses stays provisional until the owner confirms it.
- Q8. On a road narrower than 12 m, should an office over 5,000 m² be capped or fail? **Decided by the project owner (2026-12-04):** capped at 5,000 m² and explained (AC-45), matching how the tower cap is handled (Q1).
- Q9. What does the stepper count as "removed"? **Assumed:** buildable ground in m² for the building-line and setback steps, the resulting envelope volume in m³ (with the front-face height) for the height-plane step, because nothing is removed before a height limit exists, and floor area in m² for the floor-area-cap step (AC-51 to AC-55).
- Q10. How close and how parallel must a mapped road be to suggest an edge? **Assumed:** edge midpoint within 25 m of the road line and direction within 20° (AC-60). The 25 m allows for road centrelines lying up to half a wide road's width from the plot edge.
- Q11. How are Thai land units rounded? **Assumed:** to whole square wah before splitting into rai and ngan (AC-68).
- Q12. Should a link to an invalid plot open the plot with the usual rejection message, or fall back? **Assumed:** fall back to the empty start state (AC-80); a link is only shared from a valid state, so an invalid one is damaged.
- Q13. Is a "Copy link" control wanted, or only the address bar? **Assumed:** a "Copy link" control (AC-78), because copying from the address bar is easy to miss.
- Q14. The allowed floor area headline never depends on road width for a condominium, so a floor-area road line could only ever appear for an office. Should a condominium on a road under 10 m still get a road line? **Assumed:** yes, as a "would pass" line when widening to 10 m turns a failing design into a pass (AC-117), because that is the tower-access rule the 10 m slider mark points to.
- Q15. How large must a type difference be to report a number? **Assumed:** at least 1% of the allowed floor area (AC-120). On the "Regular plot" example the Design A difference is 70 m², under 1%, so it reads "nearly the same" and names the mid-rise 10,000 m² limit, which is what actually holds both types' Design A below 10,000 m² there (AC-121).
