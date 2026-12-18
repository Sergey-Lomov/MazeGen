# Teleport connector routing

How a teleport pair's connecting line is drawn on the web canvas, for the `"orthogonal"` `TeleportConnectorStyle` (GitHub issue #293). Display-only routing concern — not something `maze-core` has any notion of.

## Location

`maze-web/src/domain/renderers/teleportConnectorAxes.ts` — bend axes per tessellation.
`maze-web/src/pixi/renderers/teleportConnectorRouter.ts` — `TeleportConnectorRouter`, all collision-avoidance routing.
`maze-web/src/pixi/renderers/teleportConnectorRouting.ts` — `routeStraightConnectors` (the `"straight"` style, no bends/collision-avoidance) and arrow placement.
`maze-web/src/pixi/renderers/teleportConnectorPlan.ts` — `routeTeleportConnectors`, the single entry that picks the router for a `connectorStyle` and derives marker clearances from the line style. Shared by `TeleportRenderer` and the export warning `teleport_connector_covers_one_way`, so the warning judges the path that is drawn.
`maze-web/src/pixi/renderers/TeleportRenderer.ts` — draws the routed result.

`maze-web/src/pixi/imageExport/TeleportConnectorEditController.ts` — canvas editor of manual paths.
`maze-web/src/pixi/sceneTypes.ts` — `isTeleportConnectorEditActive` / `isFloorLabelDragActive`, the predicates deciding whether an export edit mode owns canvas input.
`maze-web/src/store/exportEditStateSync.ts` — `installExportEditStateSync`, drops the connector edit state when the Rendering card closes, and the floor-label drag when the export card closes.
`maze-web/src/store/teleportConnectorPathSync.ts` — `installTeleportConnectorPathSync`, drops stale manual paths.

## Connector styles

- `"straight"` — a direct 2-point line, center to center. No collision avoidance; two collinear connectors can visually overlap.
- `"orthogonal"` — a single-bend polyline (3 points: start, bend, end), bending along one of the active tessellation's own face normals. Collisions between connectors sharing a corridor are avoided via offsetting (see below). Its bend join has its own **Corner style** field, linked to the export mode's shared Corner style by default; it can be overridden without changing the shared style or other dependents.
- `"curved"` — a sampled quadratic Bézier center-to-center connector. `teleportCurveDirection`
  selects `"inward"` or `"outward"` relative to the field origin and
  `teleportCurveStrength` (0..1) sets the control-point offset as a fraction of the endpoint
  span. These settings are shared by the live canvas and both vector export modes.

For the `radial` tessellation, the `"orthogonal"` style follows its own rings and spokes with one
corner. It considers two candidates: source spoke then target-ring arc, or source-ring arc then
target spoke. The route picks the candidate that avoids other teleport/start/finish markers, then
the shorter one. A connector touching the center remains a direct radial line. The `"straight"`
style and every other tessellation keep their existing behavior.

For a radial `"curved"` connector, the control point lies on the midpoint polar ray of the
endpoints' shortest angular arc.
The router considers inward and outward radii, rejects paths that pass through other rendered
teleport or waypoint markers when possible, then uses `teleportCurveDirection` to break a tie.
If either endpoint is the center, it falls back to a direct radial line.

## Route through seams (GitHub issue #873)

Setting `teleportThroughSeams` (default on, both "Vector by walls" and "Vector by corridors", Teleports → Connector; the row is shown only while some floor's `floorTopology` has a fold; linkable like any boolean). A connector between two teleports goes through a seam whenever that is shorter, as if the field continued beyond the glue — whatever the connector style, and whether or not the cells are neighbours.

When on, `routeTeleportConnectors` (`seam` arg) post-processes every connector. In world units (`seamUnfold.ts`, `shortestSeamCrossing`): for each half-edge of each isometric seam the target is unfolded into the source side's frame with `fromPartner`; the straight line to the unfolded target must cross that half-edge's face chain (source on the cell's own side, unfolded target on the far side) and be shorter than the direct distance. The shortest such crossing wins.

The connector is then routed in the unfolded frame with its own style: the edge's `to` is replaced by the unfolded target and the whole set goes through the usual router (orthogonal bends and collision offsets, curved Béziers, radial rings, straight), so the shape is the one the field-continued-beyond-the-seam would give. The routed polyline is cut at its first crossing of the glued face (`cutPolylineAtChain`): `points` = source → crossing point, `RoutedConnector.partnerPoints` = the same point on the partner face (inverse of `fromPartner`) followed by the rest of the path mapped back, ending exactly on the target. Nothing is drawn between the two crossing points, so after assembling along the seam the pieces form the usual connector. If the routed shape never crosses that face (an orthogonal path can skirt it), the connector falls back to the two straight pieces of the straight line through the seam. The unfolded target takes part in the orthogonal router's collision weighting like any endpoint, although it lies in the other side's frame.

A topological-only seam has no transform, so the unfold is built from its chain ends (`Seam.endpoints`, `seamUnfold.ts`): the rigid motion that lays the partner's face chain on this face chain with matching ends, choosing the variant that puts the partner's cell on the far side of the glue (a mirror one when needed). Everything above then applies unchanged. Edges without a shorter way through a seam and cross-floor badge points are unchanged. Each piece is stroked, gapped and given arrows on its own (`center`/`double` arrows therefore repeat per piece). The export warning `teleport_connector_covers_one_way` is given the same `seam` context and checks both pieces of a split connector. The shape is cut at its first crossing of any face glued by the same unfold (`SeamCrossing.chains`), since a routed shape (e.g. an orthogonal bend) may leave the field through a neighbouring face of the same glue. The renderers pass only `{ cfg }` as the `seam` context when the setting is on (`teleportThroughSeams !== false`, so a missing value counts as on); the seam model comes from `getSeamModel(cfg)`.

## Manual connector paths (GitHub issue #301)

An export connector can carry a user-authored path, identified by its unordered pair of underlying
teleport node ids. Every manual path has `nodes` (polyline vertices and cubic anchors), plus
optional `controls` (two cubic Bezier controls per consecutive node pair), and a `mode`.
`"polyline"` joins nodes and ignores controls. `"curve"` uses nodes and controls as ordinary
cubic Bezier segments. Switching to curve mode creates straight controls only when they do not
exist; switching back leaves controls persisted but ignored. A manual path is drawn exactly as
authored. New controls sit up to one-and-a-half tiles from their anchors along the local path
tangent, so the initial curve is smooth. The distance is capped at a third of the segment length so
short segments never curl into a loop; a node without a direction of its own (coincident neighbours,
backtracking path) uses the segment direction, and a zero-length segment gets controls on its anchors. Dragging an anchor translates its adjacent controls;
dragging one control rotates its paired control around their common anchor while preserving that
paired control's length, keeping a G1 join. Controls and dotted control-to-anchor guides are shown
only for the selected anchor. Inserting a node on a curve splits its cubic segment with the
de Casteljau construction, preserving the drawn path; deleting an interior node regenerates the
remaining segment controls. A manual path never receives an automatic bend choice or corridor offset.
Its intermediate points are
nevertheless supplied to the automatic router's avoidance set, so subsequent automatic connectors
do not cut through a manual bend. A manual path replaces the connector's routed path, so a connector
that goes through a seam (GitHub issue #1094) is authored in the unfolded frame of the routing above:
the editor edits the whole uncut path (`RoutedConnector.unfolded`, ending on the unfolded target) as
one path, and the stored path is cut at the glued face like an automatic one, so both pieces are kept.
The editor draws every point on the side of the seam where its part of the connector is drawn
(`connectorSeamFrame.ts`): the points from `UnfoldedPath.firstFar` on — judged by position along the
path against the cut, not by geometry — are shown at their partner-side position (`toPartner`), a curve
handle on its anchor's side, and a drag or an inserted point is mapped back (`fromPartner`). The segment
that crosses the seam (at `UnfoldedPath.cutAt`) is hit-tested as its two drawn pieces. The ends of a manual seam path are kept as
authored (not snapped back to the markers), so an end dragged off its marker leaves a gap and raises
`teleport_connector_endpoint_detached` (judged on the first piece's start and the partner piece's end), as
without a seam; a manual path that no longer crosses the face is drawn as authored, without the straight fallback. Only a connector with a manual path skips the automatic router; every other
connector is still routed through its seam. A path stored before this rule, in display coordinates,
does not cross the face and falls back to the straight two pieces.

A manual path whose teleport pair no longer exists among the maze's teleport edges (the teleport was
deleted) is stale (GitHub issue #950). `installTeleportConnectorPathSync` drops it whenever the store's
`edges` change, so every way a teleport can disappear (post-edit, preset, regeneration) is covered in
one place; it is skipped when there are no manual paths, and nothing is dropped while the maze has no
edges at all.

A cross-floor teleport (endpoints on different floors, GitHub issue #989) is drawn on each floor
from its own marker to a floor badge, so one shared path cannot fit both floors. Each floor's piece
is its own manual path under the key `<pair>@<node id of the endpoint on that floor>`
(`crossFloorSegmentKey`, e.g. `3:7@7`), authored in that floor's own coordinates — floors with
different field sizes need nothing extra. `teleportConnectorKey` picks the key from the edge's
`toFloor`/`fromFloor`; same-floor keys are unchanged. A segment is otherwise an ordinary manual path
(modes, editing, warnings, export, cut transfers, project save/load); its ends are stored as authored
and are not re-anchored when the marker or badge later moves, as for a same-floor path. The editor
list shows one row per segment, naming the connector's own two ends: for a cross-floor piece the
teleport node on that floor and the floor badge cell on the same floor (`buildTeleportConnectorSegments`,
built like the export renderers' per-floor teleport edges), for a same-floor connector its two nodes.
The arrow between the bubbles is the standard `->` for a one-way teleport and `<->` for a two-way one;
the badge side of a one-way piece is its far end on that floor (`from` on the arrival floor). The
pieces of one cross-floor teleport are listed together (at the place of the first piece authored),
marked by a link icon centered on the divider between them (tooltip: the two segments are parts of the
connector of one cross-floor teleport); each row hovers and focuses on its own. Hovering
a node bubble highlights that node's cell, a badge bubble highlights the badge cell
(`hoveredTeleportCells`, drawn by the mode renderer next to `hoveredTeleportNodeIds`), and the arrow
or the row highlights both. Clicking a bubble or the row switches to the segment's floor. Staleness is judged per segment:
a pair that crosses floors keeps only its two segment keys, so a legacy plain-pair path for such a
pair is dropped, as is any segment whose pair disappeared or no longer crosses floors
(`retainLiveTeleportConnectorPaths` takes the nodes to read their levels).

Project loading restores manual paths after the saved post-edit command log has been replayed and
confirmed (GitHub issue #955). This ordering retains a path belonging to a teleport created by that
log: it is not present in the regenerated baseline, but is present in the final loaded maze. Paths
whose pairs remain absent from that final maze are still discarded.

Connector editing belongs to the export feature (GitHub issue #947). The editor owns canvas input
only while `isTeleportConnectorEditActive` holds: `teleportConnectorEdit` is set, the open card is
`rendering` (the card that hosts the renderer's settings and its editor panel; the export card shows only the resulting connectors) and the active render mode is the edited one. The controller router
(`MazeScene.getController`), the editor's own pointer handler, its hit plane and the
Escape/Delete keys all use this one predicate, so switching to another feature hands canvas input
to that feature. `installExportEditStateSync` additionally drops the edit state when the
open card changes away from `rendering`, so returning to it starts with editing off. The
floor-label drag follows the same rule (`isFloorLabelDragActive`: export card, the drag's render
mode and floor; its state is dropped by the same sync).

The connector editor explains these interactions in place: left-click a point to select it or a path
to insert a point; right-click a point to delete it; and hold the platform modifier while moving a
point to snap it to a field anchor. In Cubic curve mode, holding Alt while moving a handle adjusts
it independently, while holding Shift adjusts its paired handles symmetrically. A handle released by Alt and dragged back near its pair's line snaps onto it and keeps the pair aligned for the rest of that drag (Alt held drops that lock, so the pair stays free after Alt is released); the curve element of a composition uses the same helpers (`moveCurvePoint`, `stickyAlignment`), so both behave alike. Holding P
hides every point marker and guide so the connectors render as they will in the maze (GitHub issue #998);
the editor ignores pointer presses meanwhile, and releasing P (or losing window focus) restores the
markers. A preview still held when editing ends is dropped, so the next session starts with the
markers shown. The left- and right-button hints use LMB/RMB keycaps.

When a manually authored connector path is hovered on the canvas, its corresponding editor row is
highlighted and scrolled into view as needed (GitHub issue #1005). Selecting a connector point is
canvas-only and does not affect the list. Hovering an automatic connector does not materialize a path
or affect the list. The hover zone includes each teleport endpoint's visible marker, not only the
connector line.

The editor panel also shows the connector geometry warnings (GitHub issue #952) as a collapsible "Warnings (N)"
section above the connector list, always visible even at N = 0 and expanded by default; its expanded state is persisted in
`vectorByWallsSectionsExpanded` under `teleportConnectorEditorWarnings`. The entries are the same `ExportWarningBubble`s
as in the export settings panel, produced by `computeTeleportConnectorWarningsAcrossFloors`: it runs only the
`teleportConnectors` warning group (through the shared per-group cache) and `useModeWarnings` feeds it, so the
list is recomputed from the current settings and updates as paths change. Hovering one
highlights the offending parts. The warnings cover all connectors of the project.
While a control point is dragged (`teleportConnectorDragging`, GitHub issue #1149) the
settings subscribers of the editor panel, the Rendering card (settings panel, warning lists) and the zone
overrides hold their last settings (`useMazeStoreHeldWhileConnectorDrag`) and catch up once on release:
each pointer move rewrites the manual paths, and re-rendering those panels and re-checking every connector per move made the drag lag.
Only the canvas follows the pointer during the drag.
The flag is set on pointer down and cleared on release, cancel, `finishTeleportConnectorEdit` and controller destroy.
On the canvas side during the drag:

- Pointer moves are coalesced: only the latest one per animation frame is applied (flushed on release); a cancel drops the pending one.
- Each applied step writes the paths once and redraws the overlay once; store-change redraws of the overlay are limited to one per frame
  and skipped when the last drawn state is current.
- `getTeleportConnectorPaths` rebuilds the render plan only when its inputs changed since the last render. The scene reads the paths
  from the renderer instance that draws the active card (the Rendering card or the image export), not from a second one.
- The navigation layer is not rebuilt: its labels stay in place (the dragged connector's own label keeps its old spot) and are
  redrawn once on release. The first render always draws it.
- `NavigationRenderer` keeps one shape `Graphics` for color/symbol markings and clears it per render, instead of creating one per
  render (that leaked heap on every drag step).

## Bend axes

**Brick exception (GitHub issue #940).** Unlike the face-normal rule below, brick uses the three
axes {0°, 45°, 135°}. Horizontal routes stay within a row; the two diagonals route between rows
shifted by half a cell without a vertical leg across their half-edges.

An orthogonal connector's single bend must run along an axis *perpendicular* to the tessellation's own cell faces (a connector crossing a wall head-on, not running alongside it):

- **Square** — 2 axes, 0°/90° (horizontal/vertical).
- **Hex** — 3 axes, 60° apart. Axis set depends on `orientation`: `flat_top` faces run along {0°,60°,120°} so their normals are {30°,90°,150°}; `pointy_top` is `flat_top` rotated 30°, so its faces run along {30°,90°,150°} and its normals land back on {0°,60°,120°}. The two orientations do **not** share one axis set.
- **Triangle** — 3 axes, {0°,60°,120°}, the same set for every orientation (`r0`/`r90`/`r180`/`r270`).
- **Other kinds** — see `CONNECTOR_AXES` in `teleportConnectorAxes.ts`. Every set must satisfy one rule: no axis line through a cell center may run along a cell edge (a connector would then lie on a wall). Truncated hexagonal (3.12.12) therefore uses only {0°,60°,120°}, the lattice directions; 30°/90°/150° would lie on the shared walls of lattice-neighbor dodecagons. A web test checks this rule for that kind. Truncated trihexagonal (4.6.12) uses {0°,60°,120°} too, checked by a web test. Snub square (3.3.4.3.4) has edges along every multiple of 30°, so it uses the six odd multiples of 15° (15°, 45°, …, 165°), checked by a web test. Elongated triangular (3.3.3.4.4) uses {0°,30°,150°}: the vertical direction runs along the vertical walls of the half-shifted neighboring band; a web test checks this too.

0°/90° use exact `{1,0}`/`{0,1}` vectors rather than `Math.cos`/`Math.sin` (which land on e.g. `6.123e-17` instead of `0`) — square's offset math relies on an exactly-zero component to keep coordinates exact integers for axis-aligned input.

## Candidate paths and selection

For a connector between `from` and `to`, a candidate single-bend path exists for every ordered pair of distinct (non-parallel) axes from the tessellation's axis set: first leg from `from` along the pair's first axis to the bend (the two axis-lines' intersection), second leg from the bend along the second axis to `to`. Square gives 2 candidates (h-then-v / v-then-h); hex/triangle give 6 (3 axes × 2 ordered non-equal pairs... actually 3×2=6 ordered pairs excluding same-axis pairs).

Selection is **greedy**, not a global optimum:

1. **First pass** — each connector picks its best candidate weighed against every *other* connector's full candidate set (not yet resolved to a single choice), so the first pass doesn't depend on connector processing order.
2. **Refinement passes** (2 more, so 3 total) — each connector re-picks against a *snapshot* of every other connector's actual chosen path from the previous pass (not live-updating mid-pass, to stay order-independent within a pass). Resolves cases where a connector avoided a neighbor's candidate the neighbor never actually chose, missing a cheaper joint rearrangement both would agree to.
3. Capped at a small fixed count rather than iterating to a fixpoint — can still settle into a local optimum, or in principle oscillate, but empirically resolves what a single pass leaves on the table.

"Best" candidate = fewest weighted collisions (see below), ties broken toward shorter total path length, remaining ties toward axis-pair order (earlier pairing wins).

## Badge end tie-break (GitHub issue #897)

A cross-floor badge end (`TeleportEdge.toFloor`/`fromFloor`) is recorded on every candidate as `OrthogonalPath.badgeEnd`. A marker displaced by the marker layout sits off its cell center while the badge sits exactly on one, so two candidates of equal length can differ in where the long leg runs. After collision count and total length, `bestAgainst` prefers the candidate whose leg ending at the badge is longer (`badgeLegLength`), so that leg runs through the badge center instead of along the displaced marker line past the badge edge. Collisions and length still win over this tie-break. The badge flag is part of the router cache key. Radial orthogonal routing (`routeRadialConnectors`) applies the same preference, but ranks it above total length (its two candidates never tie on length): collisions first, then the longer badge-end leg, then length. Straight and curved connectors are unaffected.

## Collision weighting

Two segments (from possibly-different connectors) collide when they share an axis, the same perpendicular offset from the origin (within floating-point epsilon), and their spans along that axis overlap. Each such overlap counts as 1 collision.

**Endpoint weighting**: a candidate whose actual leg (as a finite line, independent of axis/parallelism — checked via clamped point-to-segment distance, not just same-axis overlap) passes within `endpointRadius` of another connector's own `from`/`to` marker point adds a flat `ENDPOINT_COLLISION_WEIGHT` (3) penalty on top of ordinary mid-path collisions, per colliding other-connector. This makes a path that would visually cut through someone else's marker strongly disfavored even at the cost of a couple of ordinary mid-path overlaps elsewhere.

`endpointRadius` (`endpointCollisionRadius`) = `(markerRadius + markerBorderWidth + connectorGapWidth + connectorWidth/2) * 1.25` — sum of everything that visually extends the marker's on-screen footprint, padded 25% so a colliding path never merely grazes the marker's exact boundary. `TeleportRenderer` folds `TeleportLineStyle.edgeGapWidth` (GitHub issue #302 — the marker's own floor-colored gap ring, see `image-export.md`) into `markerBorderWidth` when building this style, so a connector correctly avoids cutting through the gap ring too, not just the marker/border proper. Computed once per `route()` call, not per candidate/pass comparison. Endpoint weighting is skipped entirely (radius 0) when the caller has no marker style in hand.

**Waypoint weighting** (GitHub issue #300, always on, independent of "avoid field exit"): the same `ENDPOINT_COLLISION_WEIGHT` penalty applies, once per waypoint marker (`route()`'s `waypoints` param), when a candidate's own leg passes within `endpointRadius` of that waypoint's world position — same clamped point-to-segment check as the endpoint weighting above, just against a plain point instead of another connector's own `from`/`to`. `route()` itself has no notion of what a waypoint "is" — every caller builds its own `waypoints` array from whatever markers it renders, so the avoidance set only ever covers what that specific canvas actually draws. As of GitHub issue #518, every `TeleportRenderer` caller that has the relevant marker data in hand feeds it in: start/finish markers (GitHub issue #300, `buildMazeMarkers`'s own `.pos`), vertical passage/elevator markers (`buildVerticalConnectionMarkers`'s own `.pos`), one-way indicator centers (`buildOneWayWallIndicatorPositions` for "Vector by walls"'/the live canvas's wall chevron/arrow/triangle, `buildOneWayCorridorIndicatorPositions` for "Vector by corridors"' chevron row — both the same segment midpoint the renderer itself draws the indicator at), and split junction hub centers (`buildSplitJunctionPositions`, one per distinct `SplitPassage.pointKey`). A caller with no such markers of its own (e.g. the preset-connections canvas has no one-way wall indicator concept) simply omits that source — nothing to avoid there.

All six call sites assemble their `waypoints` array through one shared helper, `buildTeleportAvoidanceWaypoints` (`selectors/mazeSelectors/teleport.ts`), rather than each hand-rolling the same concatenation: it takes each source above as an independent optional field (`markers`, `verticalMarkers`, `oneWayWallEdges` + `cfg`, `oneWayCorridorSegments`, `splitPassages`) and flattens whichever ones are provided into the final array, so a caller only has to pass the sources it actually has.

## Avoid field exit (GitHub issue #300)

An optional top-priority penalty, off by default, toggled via Export → Vector by walls → Teleports → Connector's "Avoid field exit" (only shown while `teleportConnectorStyle` is `"orthogonal"`). When on, a candidate whose path strays outside the maze field's own cell footprint at any point gets a flat `FIELD_EXIT_WEIGHT` (1,000,000) penalty — large enough to outrank every other weight (mid-path collisions, endpoint/waypoint collisions, length) combined, so a connector prefers any in-field detour over stepping outside, falling back to an out-of-field path only when every candidate leaves the field.

"Inside the field" is checked against the union of the maze's own cell polygons (`getCellVertices`, `tessellationGeometry.ts`), not a bounding box — a non-rectangular field (hex/triangle shapes, custom field outlines) is respected exactly. A candidate's own two segments are sampled at fixed intervals (`FIELD_EXIT_SAMPLE_STEP`, 10 world units — a quarter tile) plus both segment endpoints; a candidate "leaves the field" if any sampled point falls outside every cell's polygon (ray-casting point-in-polygon, inclusive of a cell's own edge). Sampling (rather than an endpoint-only check) is what catches a bend that cuts across a concave notch in the field's own outline mid-leg, not just at its ends.

`route()`'s `fieldCells` param (the maze's own node cell coordinates) backs this check; empty or omitted with `avoidFieldExit` on is the same as leaving the toggle off — nothing to be outside of, so no candidate is ever penalized.

**Checked against the drawn line's own visual width, not its centerline.** A connector draws as a real stroked line, `connectorWidth / 2 + connectorGapWidth` wide on each side of its centerline (see `TeleportRenderer`'s own `connectorWidth + connectorGapWidth * 2` full-width draw call) — the field-exit check offsets each sampled point perpendicular to its own segment's axis by that half-width (`fieldExitLineHalfWidth`) and requires *both* offset points to stay inside the field, not just the centerline itself. A candidate whose centerline stays just inside the field but whose drawn border would visibly poke outside it (e.g. running flush along the field's own edge) is still flagged as leaving the field. `fieldExitLineHalfWidth` derives from the same `endpointStyle` (`connectorWidth`/`connectorGapWidth`) `route()` already takes for endpoint-collision weighting — omitted entirely, the check falls back to the centerline only.

Sampling against `cellPolygons` is a plain linear scan per point, no spatial index — cheap for the maze sizes exercised so far, but scales with cell count × sample count × candidate count × refinement passes when the toggle is on; worth a spatial bucket (keyed by cell coordinate) if a large maze with this toggle enabled turns out slow in practice.

## Corridor offsetting

Once every connector's path is chosen, segments that share an axis, perpendicular offset, and overlapping span are clustered together via union-find across all connectors (not within a single connector). Each cluster's members are offset symmetrically perpendicular to their shared axis by `gap * (localIndex - (clusterSize - 1) / 2)`, ordered by connector index for determinism. A segment with nothing to share a corridor with stays in a cluster of size 1 (zero offset) — the majority of connectors draw exactly on-grid.

A connector's bend point is nudged by both of its segments' own offsets in sequence (unclamped — no marker to stay inside at the bend). Its start/end points are nudged only by their own segment's offset, clamped to `maxEndpointOffset` (the teleport marker's own true visual radius — fill radius plus border plus edge gap width, GitHub issue #302: `size*TILE_SIZE + borderWidth + edgeGapWidth`, not just the fill radius) so a large cluster can't visibly drift a connector's endpoint outside its own marker (gap ring included).

## Degenerate bend snapping

When `from`/`to` are collinear with one of the two candidate axes, that axis's own leg is geometrically degenerate (zero length) — but the bend point is computed via `axisIntersection`'s line-intersection division, which can land a few ULPs off the exact `from`/`to` coordinate instead of exactly on it. A stroked segment with a sub-epsilon but nonzero length still has *some* direction (pure floating-point noise), which a round line-join draws as a visible spike jutting out from the shared endpoint.

Fix: once a computed bend point is numerically within `AXIS_EPSILON` (1e-6) of `from` or `to`, it is snapped exactly onto that point — collapsing the degenerate leg to a true zero-length point, so the renderer draws a clean two-point line instead of a spike.

## Caching

`TeleportConnectorRouter` caches its last result against a structural (value-based, not reference-based) key of `(edges, gap, maxEndpointOffset, cfg, endpointStyle, waypoints, avoidFieldExit, fieldCells)`. Building the key is O(edge count), cheap relative to the routing itself (O(edge count² × axis count²) for the first pass alone) — cheap enough that a caller rebuilding its own `edges` array from scratch every render (same content, different reference) still gets a cache hit without needing to keep a stable array reference itself. One `TeleportConnectorRouter` instance lives per `TeleportRenderer`.

## Connector and floor badge color

Without group customization a connector is drawn in `style.connectorColor` and a cross-floor badge in `style.floorBadge.fillColor`/`borderColor`. With group customization on (`TeleportRenderer`'s `groupCustomization`), both always follow the group's border: `override.borderColor` when the (resolved, see `store/teleportGroupLinks.ts`) group override carries one, otherwise the common marker border (`style.edgeBorderColor`). A connector between two groups' endpoints takes the first endpoint's override. The common connector/badge colors therefore do not apply to teleports while customization is on, and toggling a group's border link can never change a connector's color on its own (GitHub issue #729). In the settings panel the common connector color row (and the floor badge fill/border rows) are disabled with an explanatory tooltip while customization is on.
