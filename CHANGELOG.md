# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- Zoning rules engine for zone ย.10-7 (Sukhumvit Soi 16-24): floor area ratio, open space and permeable share, building line, height plane, the allowed 3D envelope, and two concept designs (mid-rise slab and slim tower) with pass/fail checklists.
- Plot editor on a 3D map: draw any polygon, drag corners, pick the road-facing edge and type its width; results update live.
- Surrounding buildings from OpenStreetMap heights, with buildings inside the drawn plot hidden.
- Zone ย.10-7 outline traced from the official 2013 land-use map, labelled approximate, drawn through buildings with a light halo.
- Preview line and closing hint while drawing.
- 400 m² minimum floor plate in both designs, with a "too small for a condo floor" verdict.
- Design A / Design B tabs with keyboard support and a one-line verdict for each design.
- Map loading, failure and Retry states; drawing waits until the map has loaded.
- Camera that opens on the zone, frames the plot once it is drawn, and a "Recentre on plot" control.
- Collapsible legend and larger touch targets on phones.
- README, deployment guide and automated browser checks.
- Building type switch (Condominium / Office); rules, envelope, designs and checklists update live. Office open space is 10% of the plot, and office floor area on a road under 12 m is capped at 5,000 m² with a note (ADR-0022, provisional).
- Rule stepper: step through plot, building line, setbacks, height plane and floor-area cap to see how much each rule removes from the allowed envelope.
- Road-edge suggestion from the map's road lines after a plot is drawn; the road width is still typed.
- Areas shown in rai, ngan and square wah next to m².
- Three one-click example plots on real land beside named streets (regular, corner, narrow road).
- Shareable link that stores the plot, road edges, widths and building type in the page address.
- Fuzz, awkward-plot and performance tests for both building types.
- "What you can build" summary at the top of the results: the allowed floor area and a Design A / Design B table (floor area and its share of the limit, floors, height, footprint, pass or fail with the reason).
- Plain-language rule rows, with the legal formula and source in a "Details" disclosure; the open-space row states each design's own requirement.
- A small notice when map tiles keep failing after the map has loaded.
- Road-width slider beside each width box, from 3 to 30 m in 0.5 m steps, with marks at 10 m (tower) and 12 m (office over 5,000 m²).
- "What if" lines under the results: what a wider road (10 m or 12 m) or the other building type would allow on the same plot, worked out by re-running the rules engine once input settles (ADR-0032).
- Open space drawn on the map: the ground the selected design leaves uncovered, with a legend entry (ADR-0031).

### Changed

- Design A sizes its floor plate so the maximum floors land just under 10,000 m², instead of a single storey on large plots (ADR-0026).
- Camera framing keeps the top of the tall tower in view; the phone legend clears the map credits.
- "Drawing needs a mouse" shows only on devices without a fine pointer.
- Control borders have higher contrast.
- Clicking a suggested road edge confirms it instead of removing it; the road row's Remove control still removes it (ADR-0029).
- The camera reframes the plot shortly after a road-width change makes the tallest design grow or shrink by 3 m or more.
- Shorter design tab labels ("A · Mid-rise slab", "B · Tower"), the plot actions on one row on desktop, and clearer wording for the mid-rise floor-area limit in the rule stepper.
- Shop and point-of-interest icons are hidden on the base map; street names stay.
- A design with no floors shows "–" for floor area, floors, height and footprint in the summary and its card, instead of zeros.
- Open rule details close when a share link loads a different plot.
- Numbers and their units no longer wrap onto separate lines.

### Fixed

- Measured floor area now stays within the floor area ratio limit; floor areas are shown rounded down.
- Open-space and tower-access rules now have a single shared implementation.
- Setbacks are kept at very sharp plot corners.
- The road-width box keeps focus while typing.
- A failure in the rules engine shows an error state instead of stale results.
- A click after dragging a corner is no longer swallowed when the drag ended outside the map.
- Setbacks no longer drift by millimetres on very long, thin plots.
- One failed map tile after load no longer replaces the app with a full-screen error.
- Road rows stay editable while the rules engine shows an error, and a failing input is not recomputed again and again.
- Opening a shared link no longer adds a suggested road edge the link did not have; a damaged link shows a clear message.
- The page can no longer be scrolled past the panel into a blank area.
- The open-space rule row on a plot where one design cannot be built shows a plain sentence instead of the raw formula.
