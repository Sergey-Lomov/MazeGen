# Marker layout (GitHub issue #735)

Positioning layer for several markers hosted by the same cell or the same split-tile node. Lives in
`maze-web/src/domain/selectors/mazeSelectors/markerLayout.ts`; both vector export renderers run it.

## Scope

A **host** is one node position (`hostKey`, from `buildNodePositions`, so a split-tile node's hub point
is its own host). Markers sharing a host get distinct **slots**, in this order:

1. start / finish markers (`buildMazeMarkers`),
2. the teleport point (all teleport edges touching that node share ONE slot and move together; with `teleportMergeMode` off, `mergeTeleports: false`, every teleport end gets its own slot),
3. vertical-connection markers (`vertical_passage` / `elevator`),
4. scenario node event markers (GitHub issue #1157; Vector by walls and Vector by corridors, #1174): one slot per node event, scaled like a vertical marker (`ScenarioNodeEventMarker.scale`), part of the marker scaler. See `scenario-node-events.md`. Passage events are not in the slots: they sit on a side or in a free cell (`scenario-passage-events.md`).

A host with a single marker is untouched. Cross-floor teleport **badge** ends are never laid out — they
already carry their own collision relocation (issue #480).

## Settings

A flat field on both `VectorByWallsSettings` and `VectorByCorridorsSettings` (`MarkerLayoutSettingsFields`),
shown in each panel's "Shared style" section, sub-section "Marker merging" (`MarkerLayoutRows`):

- `markerLayout`: `"auto" | "row" | "grid" | "radial"` (default `"auto"`). A saved project holding any other value (e.g. the removed `"overlap"`) falls back to the default on load, no migration. Plain enum, not link-registered.
- `markerScale`: number in 0..1 (default `0.6`, link-registered in `parameterLinksRegistry`; `markerLayout` is in `WALLS_PLAIN_PATHS`/`CORRIDORS_PLAIN_PATHS`). Shrink factor for every marker in a host with 2+
  markers; lone markers are untouched. All components scale together: fill, border, gap, caption text
  (baked into `MarkerData`), vertical-marker arrows/badges/hit area (`VerticalConnectionMarker.scale`, drawn
  inside a holder `Container` scaled about the marker position), teleport point border/gap
  (`TeleportEdge.fromScale`/`toScale`). Scaled radii feed the corridor widen patches and the
  `teleport_waypoint_overlap` warning. Marker index plates shrink with their marker too (`MarkerIndexLabel.scale`: plate size, offset, border, gap, corner radius and text).
Navigation labels (GitHub issue #1137, `navigation-markers.md`) read the laid-out host markers of their node (`laidOutHostMarkers`) to move clear of them.
The gap between neighboring markers is fixed (`MARKER_LAYOUT_SPACING` = 2 px) — not a setting.

## Arrangements (`computeLayoutOffsets`)

Pitch = `2 * maxFootprintRadius + MARKER_LAYOUT_SPACING`, with radii taken at `max(markerScale, MIN_LAYOUT_SCALE)` (0.5): below 0.5 the centers stay where they are at 0.5 and only the markers shrink; above it they spread out. `auto`: 2 → row, 3–4 → radial, 5+ → grid.

- **row** — horizontal, centered.
- **grid** — `ceil(sqrt(n))` columns, rows centered (a short last row is centered on its own).
- **radial** — on a circle, neighbors one pitch apart, first marker on top, clockwise.

The group is bounded: its outer edge must stay within `HOST_EXTENT_CELL` (half a tile) of the host, or
`HOST_EXTENT_SPLIT_NODE` (0.35 tile) for a split-tile node. Over-large groups have their offsets
scaled toward the center (markers may then overlap slightly, never leave the host).

## Renderer integration

`layoutExportMarkers` (`exportStyleBuilders.ts`) builds slot radii from the live styles (`verticalMarkerFootprint` lives in `VerticalConnectionRenderer.ts`) (start/finish
footprint, `teleportMarker`, per-kind vertical style incl. decorative) and returns laid-out copies; the
renderer then draws **only** from those copies (markers, teleports, vertical markers, avoidance
waypoints, group-override resolution, marker index endpoints). The geometry caches stay layout-free.
Marker index labels follow their marker (`shiftMarkerIndexLabels`).

### Vector by corridors

Per-marker widen patches follow the laid-out positions. `buildGroupBridgeMarkers` adds a circular
patch at the midpoint of every neighboring pair so the widened corridor is one continuous band through
the group.

## Fitting a host

A host bounds its group: `HOST_EXTENT_CELL` = 0.5 · tile, `HOST_EXTENT_SPLIT_NODE` = 0.35 · tile (measured from the
host center to the outer edge of the farthest marker, with radii taken at `max(markerScale, MIN_LAYOUT_SCALE)`). A group that does not fit never shrinks its markers further:
only the centers are squeezed together (markers may overlap), so the marker size depends on `markerScale` alone and is
monotonic in it (GitHub issue #869).

## Editor canvases

`GenerationRenderer`, `PostEditRenderer`, `MazeOverlayRenderer` and `PresetConnectionsRenderer` run the same layer through `EditorMarkerScene` (`pixi/EditorMarkerScene.ts`), which calls `layoutEditorMarkersOnHosts` (`pixi/editorMarkerLayout.ts`); the canvas supplies the split-node host keys (`buildSplitHostKeys` for a `NodeDto` graph, `buildPresetSplitHostKeys` in `presetSelectors.ts` for the preset editor). Fixed defaults (`DEFAULT_MARKER_LAYOUT_MODE` =
`"auto"`, `DEFAULT_MARKER_SCALE` = 0.6), no settings there. Slot sizes come from the fixed editor teleport and
vertical styles; the laid-out copies feed the renderers and the teleport-connector avoidance waypoints (`teleportAvoidanceOf`, shared with the export renderers: start, finish, vertical and event markers alike).
The layer also takes `events` (the scenario event markers of `pixi/editorScenarioEvents.ts`, see `scenario-node-events.md`, "Editing features"): they are laid out as the `event` slot kind, like in the export.

## Export warnings

`teleport_waypoint_overlap` measures overlap on the laid-out positions, so a start/finish stacked on a
teleport point only warns when the layout could not separate them. Vertical markers are not inputs of
that warning and take no slot there.

The teleport connector warnings (`teleport_connector_crosses_marker`, `teleport_connector_endpoint_detached`, `teleport_connector_too_short_for_arrow`; GitHub issue #1147) measure a marker shrunk by the layout at its drawn size: `MarkerFootprint.layoutScale` (from `VerticalConnectionMarker.scale` and `TeleportEdge.fromScale`/`toScale`, set by `footprintsOfVertical`/`footprintsOfTeleports`) multiplies the whole footprint radius, border and gap included. The marker scaler ignores it.

## Size adaptation (#819)

Layout runs first, on base sizes. The `MarkerScaler` is then fitted on the laid-out copies (`footprintsOfMarkers` / `footprintsOfVertical` / `footprintsOfTeleports`), and the final radius is `adaptation factor * layout scale`.
Limits: slot radii in the layout ignore the adaptation factor, and corridor bridge patches use the layout radius without it.
`markerIndexPlateBox` applies `MarkerIndexLabel.scale`; `verticalMarkerFootprint` is exported from `VerticalConnectionRenderer.ts`.

## Known limits

Teleport connector routing keeps its clearance around a shrunken point at the full marker radius (no visible effect).
Index labels anchor on the node's position from `buildNodePositions` (hub point on split tiles, GitHub issue #896), then take the layout shift. Index labels are paired with laid-out markers by `shiftKey(kind, nodeId)` (`MarkerIndexLabel.nodeId`; vertical markers use `fromNode`, teleport ends `fromNode`/`toNode`), not by position or order. With merged teleports every end node on the host shares the slot's shift; unmerged teleport ends are additionally keyed by the partner node (`MarkerIndexLabel.partnerId`) so several teleports on one node keep separate labels; a label without a partner match falls back to the bare node key (first end wins). The `teleport_waypoint_overlap` warning lays out only start/finish and teleport points (no vertical markers, and start/finish slots omit their gap), so it can differ slightly from the drawn layout.
