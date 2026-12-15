# maze-web Renderer

## Overview

Pixi.js-based rendering system. `MazeScene` owns a Pixi `Application` and orchestrates all renderers. Created by `App` once on mount, destroyed on unmount.

**Canvas density.** `App` initializes the `Application` (WebGL by default) with `antialias: true`,
`resolution: window.devicePixelRatio` and `autoDensity: true`: the canvas backing store is sized in
physical pixels (2x on Retina) while its CSS size follows the container, so the maze stays sharp
instead of being upscaled by the browser. The resolution is read once at init — moving the window to
a display with a different pixel ratio keeps the old density until reload. Eyedropper sampling
(`MazeScene.sampleColorAt`/`sampleRegionAt`) already converts through `renderer.resolution`; PNG
export renders into its own explicitly sized `RenderTexture`, independent of the screen density.

## Cairo geometry

Cairo uses the same integer point coordinates as `maze-core`, including Euclidean residue classes
for negative coordinates. Its geometry, like every tessellation's, comes from core's geometry snapshot
(`Specs/space.md`) through `cartesianCache.ts`; no per-tessellation geometry lives in the web.
Projection, grid bounds, selection, primitive inclusion, and edge hit-testing all consume it
through `tessellationProjection.ts` and `tessellationGeometry.ts`; invalid points in the unused 4×4
coordinate positions are never rendered or selected. The standard rectangular field follows the
core `cairo_rect(cols, rows)` layout: each fundamental 4-by-4 block contributes two points, then
the whole block rectangle is translated around the editor origin. Print sizing uses the same
polygon geometry and a bounded outer block layer to evaluate exact field bounds.


### Region queries and origin cell

- `originCell` (registry, `domain/geometry/tessellationUi.ts`) is the lattice cell used as the pattern anchor and origin marker. Cairo has unoccupied lattice coordinates, so it is `[2, 1]`; others `[0, 0]`. Read it through `originCellOf(cfg)`.
- `cellsInDisplayRect(rect, mode, cfg)` returns the cells touching a display-space rect. It splits the rect into chunks of at most `RECT_CHUNK_CELLS` (150) cells per side, queries core per chunk (each stays under `MAX_REGION_CANDIDATES`), dedupes and sorts by x then y.
- `GridRenderer` draws only cells returned by `cellsInDisplayRect` for the viewport plus `VIEWPORT_CELL_PAD` cells; it never iterates a lattice box, so unoccupied lattice coordinates are never requested.

## Shared pointer interaction primitives

`domain/pointerInteraction.ts` contains the domain-neutral mechanics shared by the preset and post-edit controllers:

- canvas-to-viewport coordinates and tessellation cell lookup;
- modal guards, hover reset, and pending-preview cancellation;
- nearest pointer-hit selection over caller-provided endpoint candidates;
- visited-target bookkeeping for edge and cell drag strokes.

The primitives do not import either editor's store, endpoint model, or renderer. Controllers retain
feature-specific hit candidate construction, prompts, drag previews, and store/command mutations.

## MazeScene

Top-level coordinator. Holds a single `viewport: Container` for the maze, plus separate synced overlay containers for editor UI. All containers move together on pan/zoom via `syncLayersToViewport()`.

**Synced overlay containers** (kept in sync with viewport position/scale):
- `fieldEditorOverlayContainer`
- `primitivePreviewContainer`
- `presetConnectionsContainer`
- `tessellationContainer`

**Interaction:**
- **Pan**: `pointerdown → pointermove` delta applied to `viewport.x/y`, synced to overlays.
- **Zoom**: wheel event → factor `1.1` (in) / `0.9` (out) around mouse position.
- Releasing the pointer outside the canvas or window `blur` cancels the active pointer gesture;
  release-only edits are not committed.
- In field edit mode: pointer events routed to `FieldEditController`.
- In preset connections mode: pointer events routed to `PresetConnectionsController`.

**Auto-fit**: on new maze generation, `fitMaze()` scales and centers viewport around all node centers. `refit(durationMs)` repeats this over time (e.g., on panel resize).

## Hover info panel

Thin DOM bar docked at the bottom of the canvas column (`HoverInfoPanel`), showing the grid `x, y` under the cursor. Works uniformly across every card except `quality` (raw HTML5 canvas, no Pixi stage) — one shared mechanism rather than a per-feature reimplementation.

The bar also shows field-editor geometry (GitHub issue #863): `Selection: W×H (N)` for the current selection preview and `<Shape name>: W×H (N)` while a shape primitive or polygon is being built. `W`/`H` are the inclusive grid-coordinate spans of the cells (distinct x / y range) and `N` the cell count. `FieldEditController` computes it (`pixi/fieldSizeReadout.ts`) and pushes it through `MazeScene.setFieldSizeListener`; cleared when the preview/selection is cleared.

The zoom readout is also exposed as a reset control: clicking the percentage label or pressing `Shift+1` resets the active viewport back to 100% scale without running fit-to-screen.

**`HoverProvider`** (`pixi/hoverTypes.ts`): `getHoverInfo(canvasX, canvasY): HoverInfo | null`. `canvasX/canvasY` are raw DOM pointer-event coordinates (before viewport pan/zoom is undone) — each provider does its own transform. Returns `null` only when hover info can't be determined at all (no active projection/viewport); coordinates outside the current field/graph bounds still return a valid `HoverInfo`.

**`DefaultHoverProvider`** (`pixi/hoverProviders.ts`): today's only implementation, used by every card. Converts canvas coords → viewport-local coords → grid coords via the active `TessellationProjection` (`canvasToGrid`, also reused by `FieldEditController.toGrid`).

**Resolution**: `MazeScene.getHoverProvider(st)` mirrors `getController(st)` — resolves which provider is active per `openCard`. Currently always returns the single cached `hoverProvider` instance; a future per-feature override (e.g. edge hit-testing, out of scope for now) would branch here instead, the same way `getController` branches per card. The config used to build the projection is picked via `TESSELLATION_CONFIG_BY_CARD` (a `Record<FeatureId, ...>` lookup, separate from `refit()`'s own config-selection — the two answer different questions and are not shared).

**Wiring**: `SceneInteraction` calls `getHoverProvider(st).getHoverInfo(...)` unconditionally on every `pointermove`, pushing the result to `MazeScene.setHoverListener`'s registered callback (`HoverInfoPanel`'s `setState`). Cleared (`null`) on `pointerleave`, `pointerupoutside`, and window `blur`. `setHoverListener` supports exactly one listener — registering a new one clears the previous.

## GenerationRenderer

Renders the active maze inside `viewport`. Subscribes to `mazeStore` directly. Receives only `viewport: Container` — all layer containers are created internally.

**Layer stack (z-order, bottom to top):**

| Layer | Renderer | Purpose |
|-------|----------|---------|
| `gridContainer` | `GridRenderer` | Own grid layer, bottom-most (see `CLAUDE.md`'s renderer-ownership rule) |
| `floorContainer` | `CellFillRenderer` | Fill all cells with `FLOOR_COLOR` |
| `closedCellsContainer` | `CellFillRenderer` | Fill isolated cells (no edges) with `WALL_COLOR` |
| `wallsContainer` | `WallRenderer` | Draw wall/passage edges |
| `splitJunctionContainer` | `SplitJunctionRenderer` | Draw split points' independent passages |
| `teleportContainer` | `TeleportRenderer` | Draw teleport edge markers |
| `markersContainer` | `WaypointsRenderer` | Draw start/finish markers |

**Visibility:** all layers hidden when `openCard !== "generation" || !showMaze`.

**Store subscription fires `renderAll` when:**
- `nodes`, `edges`, `start`, `finish`, `fieldConfig`, `activeFieldConfig` change
- `debugMode`, `debugArena`, `debugStep` change

**Debug view projection (`debugView`)** — event-tree based (GitHub issue #124/#125), replaces the old per-step full-graph-snapshot model:
- When `debugMode`: `selectDebugMazeView(debugArena, debugStep)` replays the event tape up to `debugStep` (from the nearest checkpoint, see `Specs/event_log.md`'s Intermediate Snapshot Checkpointing) to reconstruct `nodes`/`edges`, memoized per `(debugArena, debugStep)` pair (GitHub issue #139) so repeated calls for the same pair are free; falls back to live `state.nodes`/`state.edges` when there's no arena yet
- Start/finish stay hidden for the whole debug replay — Recursive Backtracker doesn't emit events for them (see `Specs/event_log.md`), so there's no reconstructed value to show until generation's real (non-debug) result is used instead

**Closed cells** (`closedCells` layer): nodes with no edges (neither `from` nor `to`) in the current edge set. Rendered in `WALL_COLOR` to visually merge with walls.

## Layer Renderers

### GridRenderer

The viewport grid is cached while panning: it is drawn over the viewport plus a margin (20% of the
viewport size per side, at least a few cells), and a pan that keeps the viewport inside that drawn
area reuses the existing world-space geometry. Zoom and leaving the drawn area redraw it
(GitHub issue #889: zoomed-out drags no longer rebuild the grid on every cell crossed). A redraw
asks core for the cell edges through `gridEdgesNearDisplayRect` (`domain/tessellationGeometry.ts`): it splits the
area into fixed grid-aligned chunks of 32 cells per side and keeps each chunk's edge commands (each shared edge once, from
`geometry_region_edges`) in a cache keyed by tessellation and orientation and capped by command count (least recently used
chunks go first), so only newly exposed chunks reach core. An edge on a chunk border may be drawn from both chunks. If the viewport would require more than `MAX_VIEWPORT_GRID_CELLS` cells, the background
grid is temporarily suppressed because it is below a useful visual scale; maze geometry remains
visible. This also prevents extreme zoom-out from turning every pointermove into an unbounded grid
rebuild (GitHub issue #650).

### CellFillRenderer
Fills a list of cells with a single color/alpha. Accepts `CellFillGroup | CellFillGroup[]`. Draws each cell's display-space path (`getCellPath`, `tracePath`); an inset highlight works on the flattened `getCellVertices` polygon. `insetPolygon` ignores consecutive coincident vertices so every corner gets inset.

### WallRenderer
Draws wall segments between cell pairs. Each `WallEdge` specifies two cell coordinates, passage kind (`both/forward/backward/none`), and style (`solid/faint/invalid`). One-way passages get a directional triangle marker at the face's core contact point. Strokes follow the shared edge's path (`SharedEdge.path`), so arcs stay arcs. Split points (more than one `NodeDto` per point) are excluded entirely — see `SplitJunctionRenderer` below.

### SplitJunctionRenderer (GitHub issue #223/#231/#234/#294)
Draws a split point's independent passages — wired into `PostEditRenderer` (its own instance), `GenerationRenderer` (its own instance, geometry cached alongside `wallEdges`/`teleportEdges`, keyed additionally on `start`/`finish` since `specialNodeIds` depends on them), `AnalyticsRenderer` (via `MazeOverlayRenderer`, which owns a `SplitJunctionRenderer` layer alongside its walls/floor/teleports/markers), and `PresetConnectionsRenderer` (GitHub issue #231 — presets run before generation, so its instantiation has no `NodeId`/`specialNodeIds` concept, identity is `presetEndpointKey` instead) — see `Specs/post-edit.md`'s Rendering section and `Specs/preset-connections.md`'s "Split nodes" section for the full geometry/color rules. Each `SplitPassage` (one per connected node) draws its `wallSegments` (its own share of the wall on every face it connects across) plus `connectors` linking those shares — a single straight line between the two shares for a node with exactly 2 plain two-way connections, or one line per share from a small circle point otherwise. A one-way's arrowhead is drawn on its connector line (never on the along-face segment); an `isUndefined` share/connector draws desaturated (`disabledOfNumber`) instead of the node's normal color. `render()` also takes `wallFaces` — faces where every one of a point's nodes explicitly has `wall`, drawn once as a plain solid wall (`canvas.wall.default`) instead of per-node segments. A `wallSegment` and a `wallFace` may carry a `polyline` (the flattened arc of a curved face, GitHub issue #800); it is drawn as consecutive straight pieces chained at their shared vertices, and an absent one means the straight chord. All per-node drawing in the node's own color. Built by `buildSplitPassagesCore`/`buildSplitPassages`/`buildPresetSplitPassages` (`mazeSelectors.ts`/`presetSelectors.ts`), sharing the geometric algorithm with the dialog's tile diagram via `domain/splitFaceLayout.ts`. Every post-generation caller builds `specialNodeIds` the same way: `start`/`finish` plus every teleport edge's `from`/`to` (presets have no such concept).

**Wall-segment cap (GitHub issue #304/#317).** A `wallSegment`'s two ends draw `cap: "butt"` only where a real neighbor sits — an internal division point where this face is shared with another node's own sub-segment, or (for a chained multi-face path, see below) a tile vertex a `join` applies at instead. An end that lands on the face's own real endpoint (`SplitFaceSegment.atFaceStart`/`atFaceEnd`, `domain/splitFaceLayout.ts` — set when this share's `v0`/`v1` is the first/last in that face's division order) has no such neighbor and instead follows the caller's own cap (`wallFaceStyleOverride?.cap`, defaulting to `"round"` when no override is given, same default `wallFaces` itself uses). Since Pixi's `stroke()` applies one `cap` to both of a path's ends, a path with exactly one free end draws `"butt"` first and gets that one end's own round/square cap patched in afterward as a standalone filled shape (`computeSquareCapPatch`, `pixi/renderers/wallUtils.ts` — pure geometry shared with `VectorByCorridorsRenderer`'s own free-end restore, so neither feature-renderer owns the other's utility); a path with both ends free (e.g. a lone node spanning the whole face) draws once with the real cap directly. Connectors have no such concept — their outer end is always either a hub point (several connectors meet there) or a shared face-division point — so they stay `cap: "butt"` unconditionally.

**Special shapes (GitHub issue #294/#845).** `render()`'s third param, `SplitStyleOverride`, also carries `specialShapes?: boolean` — defaults to **on** when the caller passes no override at all (every caller above except `VectorByWallsRenderer`, see `Specs/image-export.md`'s "Splits" section). A recognized degree-4 topology (`detectSplitSpecialShapeKind`, `mazeSelectors.ts` — `"bridge"`: two nodes each a straight-through opposite-face pair; `"diagonal"`: two nodes each an adjacent-face pair) draws via `drawSplitSpecialShape` instead of that point's ordinary per-node `SplitPassage` entries, in the plain wall color/width (never a node's own identity color) and always `cap: "butt"` (a special shape's free ends already sit on the tile's own face boundary, so a round/square cap would protrude past it). This treatment applies to regular-square cells and four-face radial ring cells alike; radial cells reuse the same bridge and diagonal-divider silhouettes over their curved annular boundaries. `wallFaces` draw first, special shapes on top, so an ordinary neighboring wall's own protruding join gets painted over rather than poking past the special shape's line. Geometry (`SplitSpecialShape`, `domain/renderers/types.ts`) is computed unconditionally by `buildSplitPassagesCore` alongside every point's ordinary passages (`SplitPassagesResult.specialShapes`), so the toggle costs no extra geometry pass either way. A point with a **one-way** connection (`one_way_out`/`one_way_in`) on any face is never recognized as a special shape (`detectSplitSpecialShapeKind` returns `null`) — GitHub issue #477: every special-shape silhouette is symmetric and carries no arrowhead, so it would hide the directionality; the point falls back to the ordinary per-node hub connectors, which draw the one-way arrow.

### WaypointsRenderer
Draws filled circles at given positions (start/finish markers). Positions are in screen coordinates (pre-computed by selector). A split-point marker's own position comes from `buildNodePositions`/`getSplitAwareNodePosition` (`tessellationGeometry.ts`/`mazeSelectors.ts`) — the generic hub-circle slot, or `specialSplitNodePoint`'s dedicated bridge/diagonal point when the point is recognized as one (GitHub issue #318, independent of this renderer's own `specialShapes` drawing toggle above) — see `Specs/post-edit.md`'s "Marker/teleport anchoring"/"Shape-aware node point" notes.

**Rounded marker geometry (GitHub issue #577).** Filled marker silhouettes, floor badges, vertical
badges, and marker-index plates use closed polygon/arc paths from `renderers/markerShapes.ts`.
The marker bodies and plates must not use Pixi's fan-based `circle()` or `roundRect()` primitives:
their antialiased tessellation can expose zoom-dependent hairlines against a gap ring or frame.
`drawRoundedRect()` is the shared path primitive for rounded plates. Marker frames and gap
underlays use a geometric offset contour (miter-limited, with bevel/round joins as appropriate),
then fill the inner contour; they must not use GPU strokes or uniform scaling for the outer shape.

## Graph Renderers

`MazeGraphRenderer` (`MazeGraphRenderer.ts`, extends `BaseGraphRenderer`) and `NavGraphRenderer` render directed graph overlays with nodes (circles) and edges (lines with arrowheads). `MazeGraphRenderer` is owned by `AnalyticsRenderer` (the analysis feature); it is not part of `GenerationRenderer`'s layer stack.

**Node colors:** `0x4a9eff` (normal), `0xff9f4a` (hover), `0xff4a4a` (selected), `0x44dd88` (start), `0xdd4466` (finish).

**Node labels** (`showNodeIds`/`showCoords` debug toggles): drawn as MSDF `BitmapText` in the fixed regular weight (`MSDF_FONT_FAMILY`), positioned top-left of the node — not centered, so `makeCenteredLabel` is not used here (see "MSDF label font" below).

**Edge rendering:** groups pairs by `min(from,to):max(from,to)`. Bidirectional = plain line. One-way = line + arrowhead at destination.

**Arrowhead geometry:**
```
side = min(0.3 * edgeLen, NODE_RADIUS * 3)
height = side * sqrt(3) / 2
tip = endPt
base = tip - unitDir * height
left/right = base ± perp * side/2
```

## MSDF label font (GitHub issue #352)

Every canvas text label is drawn as a **multi-channel signed distance field** `BitmapText`, not pixi's plain `Text`. Plain `Text` rasterizes each instance at a fixed pixel size and blurs once the viewport zooms past it; an MSDF `BitmapText` stays crisp at any zoom because the GPU reconstructs the glyph edges from the distance field.

**Baking.** pixi.js v8 has no runtime MSDF generator, so the atlases are baked offline by `tools/msdf/generate.mjs` (`npm run gen:msdf` from `maze-web/`) from `tools/msdf/<Font>-{Regular,Bold}.ttf` (Roboto is Apache-2.0; Noto Sans, Noto Sans Condensed, Noto Serif, Fira Sans, Fira Mono, Arimo, Tinos, Cousine and Open Sans are SIL OFL 1.1, GitHub issue #982). Two weights per font — MSDF glyph shapes can't be synthesized bold at runtime, so a font offers only the weights it was baked with (`MSDF_FONTS` in `domain/renderers/fontChoice.ts`; the font picker lists exactly those, GitHub issue #973). Output is committed under `public/fonts/<id>-{regular,bold}-msdf.{fnt,png}` and **must** be `.fnt` (AngelCode XML): pixi's bitmap-font loader recognizes only `.fnt`/`.xml` by file extension; a `.json` atlas loads as a plain object and `BitmapText` silently falls back to a blurry runtime canvas font. Baked at `fontSize` 54 / `distanceRange` 8 with a 1024×1024 maximum texture size and smart-size output. Charset: the same sets the runtime-converted atlases use (GitHub issue #1142) — base Latin letters, `COMMON` (digits, ASCII punctuation, brackets, `\ | < > ~ ^ $`, `№ « » – — … ° ± × ÷ € • · §`) from `rasterFont/charsetSets.ts` and every locale's declaration in `i18n/localeCharsets.ts` (Cyrillic for `ru`) — so a glyph is available in every font family; extend those sets and re-commit both weights of every font when a new label needs a new glyph.

**Runtime** (`pixi/renderers/msdfFont.ts`):
- `loadMsdfFont()` — loads the default Roboto atlases (both weights) through `loadMsdfFamily`, idempotent, awaited once at app startup in `App.tsx` before `setReady` (so there's no flash of missing labels); it rejects when the download fails. Every other font of `MSDF_FONTS` is loaded on demand by `loadMsdfFamily(family)` (`pixi/renderers/msdfLoader.ts`, GitHub issue #982): one shared `Assets.load` per atlas, cached, never rejecting (`false` on failure, retried by a later request), announcing a new font with `LABEL_FONT_LOADED_EVENT`. Until a font's atlases are installed `msdfFace` returns the default font's face, so labels never break while it downloads (see `Specs/font-picker.md`, "MSDF font loading"). The init chain has a `.catch` that logs a failed WebGL/font init rather than hanging silently on the loading screen.
- Successful renderer initialization is silent; `App.tsx` does not log Pixi's selected renderer. Initialization failures remain reported by the existing `.catch` above.
- `msdfFontFamily(font)` — resolves a `LabelFont` (`{ family, weight }`) to the `face` name of the atlas with the nearest baked weight (`"Roboto-Regular"` for 400, `"Roboto-Bold"` for 700). `MSDF_FONT_FAMILY` is the regular-weight name, for call sites with a single fixed weight. `MSDF_FONTS` is the per-font registry (family key, label, baked faces `{ weight, atlasName, url }`); a font baked with other weights only needs another entry there plus its atlases from `tools/msdf/generate.mjs`. An unknown family, and a baked font that is not loaded yet, render as the default MSDF font. The bundled fonts besides Roboto (Noto Sans, Noto Sans Condensed, Noto Serif, Fira Sans, Fira Mono, Arimo, Tinos, Cousine, Open Sans) are keyed `msdf:<id>`.
- `makeCenteredLabel(text, fontFamily, fontSize, fill)` — builds a `BitmapText`, sets `anchor.set(0.5)`, and folds a vertical correction into `pivot.y` so the label is centered on its **glyph ink**, not the font line box (`anchor` alone centers the line box, leaving descender-less labels — digits, roman numerals, uppercase — sitting low). The correction is computed from the installed atlas's own metrics (`yOffset`, glyph height, `lineHeight`, `baseLineOffset`, `baseMeasurementFontSize`), matching pixi's own `getBitmapTextLayout` + `BitmapText.updateBounds` math — no hand-tuned constant. Returns `pivot.y = 0` if the font isn't installed or no glyph in `text` carries metrics.

**Call sites.** `floorBadge.ts` (cross-floor badge digit, bold — `fitTeleportBadgeFontSize` probes each candidate label with a throwaway `BitmapText`; currently unused — badge size is an absolute px setting since GitHub issue #701, the fit is kept for GitHub issue #707), `MarkerIndexRenderer` (marker-index plate label — plate width measured with a throwaway `BitmapText` probe, since MSDF advance widths differ from the system font `CanvasTextMetrics` would measure), `VerticalConnectionRenderer` (elevator floor-number badges — `fitElevatorBadgeFontSize` also probes with a `BitmapText` and is likewise kept unused), `MazeGraphRenderer` (debug node labels, fixed regular). `TeleportRenderer` and `RegionOverlayRenderer` reach it indirectly through `drawFloorBadge`.

## Lifecycle

### Cairo split special shape (issue #718)

The Cairo degree-5 `cairo_diagonal_divider`, `cairo_adjacent_divider`, and `cairo_bridge_2x3` use the same
`specialShapes` geometry channel as the existing square/hex split shapes. The parallel form's
wall-mode path is a broken line from the corner shared by canonical faces `1-2`, through the tile
centre, to the corner shared by `3-4`; Cor1 owns `2-3` and Cor2 owns `1-4`. The adjacent form
draws canonical side `0` and a straight segment from corner `2-3` to side-0's midpoint; Cor1 owns
`1-2` and Cor2 owns `3-4`. The 2x3 bridge draws a tapered bridge from canonical face `1` to face
`4`. In wall mode its `0-2-3` fork node remains suppressed with the other ordinary passages; in
Vector by corridors it is restored as a normal three-face corridor underlay, with the bridge deck
drawn above it. The corridor mode clips the bridge's background gap to the actual convex cell, so
the two ends may be different lengths without crossing the grid. Its bridge marker is centered
between face-1 and face-4 centres, while the fork marker is one third of the way from corner `2-3`
to side-0's midpoint.

For the parallel Cairo divider in Vector by corridors, the canonical `2-3` connection is drawn
above `1-4` regardless of node input order. Its bow amount is scaled so a configured `0.5` uses
the same effective bend as the previous `0.3`; the lower `1-4` connection has no gap underlay.
The upper gap is clipped to the cell polygon at large widths.

`destroy()` on all renderers: unsubscribes from store, destroys Pixi objects, removes event listeners.
