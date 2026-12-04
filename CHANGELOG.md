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

### Fixed

- Measured floor area now stays within the floor area ratio limit; floor areas are shown rounded down.
- Open-space and tower-access rules now have a single shared implementation.
- Setbacks are kept at very sharp plot corners.
- The road-width box keeps focus while typing.
- A failure in the rules engine shows an error state instead of stale results.
- A click after dragging a corner is no longer swallowed when the drag ended outside the map.
