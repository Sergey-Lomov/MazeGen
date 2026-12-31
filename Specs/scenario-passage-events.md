# Scenario events on passages (GitHub issue #1159)

Events the scenario attaches to **basic passages** (`passage_events`, `kind: "basic"`) are drawn in Vector by walls and Vector by corridors (GitHub issue #1174; the one-way obstacles are the corridor chevron rows) like node events (`scenario-node-events.md`: the same marker look, labels, signs,
warnings), with the adaptations below. Teleport, vertical and elevator passage events are not drawn. A passage event is a `ScenarioNodeEvent` with `fromNode` set;
`buildScenarioNodeEventMarkers` skips it, `placeScenarioPassageEvents` places it.

## Settings

`VectorByWallsSettings.scenarioNodeEvents.passage` (`ScenarioPassageEventSettings`), group "On passages" of Scenario > Events. Global only, plain rows (no link target, no per-variable override).

- `scaling`: `none` | `marker` (default) | `all`. The side scale is `min(1, side length / TILE_SIZE)` (`passageSideScale`). `marker` shrinks the marker (body, border, gap, icon), `all` its labels too (`passageFit`). A marker in a callout cell is never scaled. A marker on a side takes no part in the cell-area size adaptation (`sizeAdaptation`, GitHub issue #819): `footprintsOfEvents` gives it adaptation 0 and the renderer asks the scaler with 0; only `scaling` sizes it. A callout marker keeps the adaptation of its cell.

Several markers on one side (no callout) share the contact point, so the marker layout (`marker-layout.md`) spreads them: always as a row **along the side** (`ScenarioPassageMarker.along`, the side's unit direction), whatever the layout mode. Hosts with any other marker keep the chosen mode.
- `calloutMode`: `always` | `when_needed` (default) | `never`. `when_needed` makes callouts for a side that carries more than one event, or that a one-way indicator covers.
- `maxCalloutLength` (default 2, at least 1): how many layers of cells the search covers: 1 is the passage's own two cells, 2 adds their neighbors, and so on. Linkable.
- `lineWidth` (default 1.5, at least 0): the callout line width. Linkable.
- `cornerStyle`: `round` | `miter`, the end of the line at the side: rounded, or pointed (the line narrows to a point). Linkable; by default it follows the common corner style (`cornerStyle` > `scenarioNodeEvents.passage.cornerStyle`).
- `colorMode`: `adaptive` (default) | `constant`; `lineColor` (default `0x3d9be9`), always stored, used by `constant` and as the adaptive fallback. Adaptive takes the marker's border color while its width is above 0 (and a body or a sign-colored border is drawn), else its body color, else its icon color, else `lineColor` (`scenarioCalloutColor`).

## Placement (`scenarioPassageEvents.ts`, `scenarioPassageData.ts`)

- Events of one side share it whichever direction they run. A side is the edge between two cells (`faceIndexTo` + `getFaceEdgeSegment`); an event whose cells share no side, or are one cell, is skipped.
- No callout: the marker sits at the side's contact point, scaled by `scaling`.
- Callout: each event takes its own cell, found by neighbor rings (BFS over the drawn floor's cells): ring 0 is the passage's two cells, ring 1 their neighbors, and so on `maxCalloutLength` layers in all. The first ring with a free cell wins; inside it the cell nearest to the contact point, then the lower row, then the lower column. A cell holding a maze node is allowed; the cell must be in the field and without markers, and its center must lie far enough from the attach point for the line to show: center-to-anchor distance minus the marker's footprint radius (fill, border, gap; `markerRadius`) is at least 8 (a constant: the line's width does not move a callout). A cell too near the side (a marker edge almost on the border, as in narrow cells of 3.4.3.6) is skipped, whatever the tessellation; the search goes on to the next cell or ring. The radius is the base one: the adaptation and the layout shrink are not applied.
- The line runs from the marker's footprint edge to an attach point on the side: the contact point, else fractions 0.5, 0.3, 0.7, 0.15, 0.85 along the side, the first clear of obstacles. Every event of a side leads to the same attach point.
- Occupied cells: start and finish nodes, teleport ends, vertical-connection markers, node-event markers, and cells already taken by callouts. Obstacles: the one-way wall indicators (`wallsOneWayObstacles`) the navigation labels (a round footprint of the label's larger half-side) and the passage condition plates (#1173, a round footprint of the plate's larger half-side; a door has no plate; the cells a plate's box reaches into are also occupied, so no callout sits under a plate that sticks out of its passage); a side with an obstacle on it is crowded, so an event on a conditioned passage goes to a callout under `when_needed` (with `never` it stays on the side, over the plate). The labels come from a pass of `computeNavigationData` over the markers before their layout (the renderer) or the warning env (the warnings); a node-mode label also occupies its cell.
- No free cell within the max length: the marker sits on the side, unscaled by callout rules, and the warning below shows.
- `placeFloorScenarioEvents` runs the node markers and the placement together; the renderer and the warnings share it.

## Drawing

`ScenarioEventRenderer` draws the callout lines (`ScenarioNodeEventRenderData.callout`) between the gap rings and the bodies (bottom to top: gaps, lines, bodies with borders), so a line runs over the marker's gap and under its body and border. It starts at the marker's center (hidden by the body; at the border's outer edge while the body is hidden) and is round capped or, for `cornerStyle` miter, keeps its width up to the border's edge and narrows to a point at the side. The event layer is a seam copy source, so lines are drawn per `CutPlan` offset with the markers.

## Warning

`scenario_callout_no_available_cell` (group `scenarioNodeEvents`, Vector by walls): a passage event wanted a callout (mode not `never`) but no free cell lay within `maxCalloutLength`. Highlights the passage's side. The title says "no available cell": a cell is unavailable when it holds a marker or when the line would not show from it (the minimum visible length above).


The export warnings about a passage event highlight what the event is shown on: its side while the marker sits on the side (an edge highlight drawn by the walls renderer through `RegionHighlightRenderer`'s boundary band, pulled back from the side's corners by the cell highlight inset), the callout cell while it sits in one (`computeScenarioWarnings`'s `targetOf`, built in the `scenarioNodeEvents` group from the same placement the renderer draws).
## Known limits

- The navigation pass for the obstacles runs before the marker layout, so a label moved by the layout may differ slightly.
- Edge-mode connector lines of teleports are not obstacles of a side.
- The overrides per variable do not cover the passage settings.
