# Specification

What the tool does, for whom, and the acceptance criteria that define "done" for the first release (M1), with later work (M2, M3) listed briefly.

Last updated: 2026-12-04. Decisions behind the calls made here are recorded in [DECISIONS.md](DECISIONS.md).

## 1. Summary

**Problem.** Before paying an architect, a property developer in Bangkok wants a fast, trustworthy answer to "what can I legally build on this plot?". Today that means reading the city plan, several ministerial regulations and a municipal ordinance, then sketching by hand. This tool does it in the browser: the developer outlines a plot on a map of the real site, says which side faces a road and how wide the road is, and immediately sees the zoning and building rules that apply, the legal building envelope in 3D following the plot's actual outline, and two concept designs that fit, each with a pass/fail checklist.

**Scope.** One zone done properly: Bangkok Comprehensive Plan B.E. 2556 (2013), zone ย.10 (high-density residential), site area ย.10-7 (Sukhumvit Soi 16 to 24, Khlong Toei). One building type: residential condominium. The FAR bonus is not modelled.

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
4. Building type is shown as "Condominium" and cannot be changed in M1.

### J4. Read the results
1. A rules panel lists each rule from section 2 with its number, the value computed for this plot, and the source.
2. The 3D view shows the allowed envelope on the real site: setbacks following the real plot outline, the road building line, and the sloped height plane.
3. Two concept designs, A (mid-rise) and B (tower), are drawn inside the envelope and can be toggled.
4. Each design has a checklist: one line per rule, required value, achieved value, pass or fail.
5. Each design lists its floors with per-floor area and a total that equals their sum.

### J5. Edit and see live updates
1. The developer drags a plot vertex, picks a different road edge, or changes the road width.
2. Rules, envelope, designs and checklists update without a page reload.

## 4. Acceptance criteria (M1)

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
- AC-12 Given any plot, When the building-type control is shown, Then it reads "Condominium" and offers no other type.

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

## 6. Later milestones

**M2: Core flows** (after the first release)
- Show plot area in rai and square wah as well as m².
- Parking, unit-mix and saleable-area estimates per design.
- Import a plot outline from a file or coordinates; undo and redo for edits.
- More edge cases: plots straddling the zone boundary, very long thin plots, roads not parallel to the edge.

**M3: Polish and edge cases** (if time allows)
- Shareable URL that encodes the plot and road.
- Printable one-page feasibility summary.
- Sun-path and shadow preview.

## 7. Non-goals

- Zones other than ย.10-7, and building types other than condominium.
- The FAR bonus (up to +20%).
- The 2026 draft revision of the Comprehensive Plan.
- Thai-language interface.
- Cost or revenue estimates.
- CAD or DWG export.
- User accounts, saving or sharing plots.

## 8. Open questions

- Q1. When the road is 10 to 18 m wide and full FAR exceeds 30,000 m², should Design B cap at 30,000 m² or fail? **Assumed:** cap and explain (AC-35), because a capped tower is the useful answer for the developer; failure is reserved for roads under 10 m or frontage under 12 m (AC-34).
- Q2. Is the permeable share 50% of the required or of the provided open space? **Assumed:** of the provided open space (AC-33), the stricter reading.
- Q3. What counts as "outside the zone": any part or the centroid? **Assumed:** any part (AC-07).
- Q4. Minimum plot size for rejection. **Assumed:** 100 m² (AC-06); smaller plots cannot host a condominium in any case.
- Q5. Road width bounds. **Assumed:** 0 < w ≤ 100 m (AC-10).
- Q6. Performance target. **Assumed:** under 100 ms per recomputation for up to 50 vertices (AC-38), measured in an automated test of the computation alone, excluding map rendering.
