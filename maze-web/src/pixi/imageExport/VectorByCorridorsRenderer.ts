import { CoordinateWarningHighlight } from "../CoordinateWarningHighlight";
import { AlphaFilter, Container, Graphics, type GraphicsContext } from "pixi.js";
import { GapGraphics } from "../renderers/gapLayers";
import { buildNavigationGraph } from "../../domain/selectors/mazeSelectors/navigationMarkers";
import { randomColorAt, separatedHueFractions } from "../../domain/renderers/randomColor";
import { BackdropImageLayer } from "./backdropImage";
import { floorIdsWithCut } from "./exportContent";
import { useMazeStore } from "../../store/mazeStore";
import { liveState, type StateSource } from "../floorView";
import { modeRendererCardOpen, type ModeRendererCard } from "./modeRendererCard";
import { buildCorridorSegments, shortestCorridorFaceAcrossFloors, buildMazeMarkers, buildTeleportEdges, buildTeleportFloorInputs, buildSplitPassages, maxSplitNodeCount, selectFloorScopedMaze, selectNodeLevelResolver, selectVerticalPassagePairSet, buildVerticalConnectionMarkers, buildMarkerIndexLabels, markerIndexPlateFootprint, type CorridorSegment } from "../../domain/selectors/mazeSelectors";
import { LABEL_FONT_LOADED_EVENT } from "../../domain/renderers/fontChoice";
import type { ElevatorBadgeObstacle } from "../renderers/elevatorBadgeLayout";
import { hasAnyGlue } from "../selectors/colorFieldRegistry";
import { buildSplitHostKeys, buildGroupBridgeMarkers, shiftMarkerIndexLabels } from "../../domain/selectors/mazeSelectors/markerLayout";
import { MarkerIndexRenderer, type MarkerIndexRenderData } from "../renderers/MarkerIndexRenderer";
import { NavigationRenderer, type NavigationRenderData } from "../renderers/NavigationRenderer";
import { NavigationDeferral } from "../renderers/NavigationDeferral";
import { computeNavigationData, corridorLineAnchors, type NavigationInput } from "./navigationData";
import { corridorsOneWayObstacles, corridorsDoorChevronExtent, alignmentMarkObstacles } from "./navigationObstacles";
import { SeamCopyRenderer } from "../renderers/SeamCopyRenderer";
import { buildSeamCopySources } from "./seamCopySources";
import { drawTrimMask } from "./seamTrim";
import { getSeamModel } from "../../domain/selectors/seams";
import { FloorLabelRenderer, floorLabelPosition } from "../renderers/FloorLabelRenderer";
import { WaypointsRenderer } from "../renderers/WaypointsRenderer";
import { ScenarioEventRenderer, type ScenarioNodeEventRenderData } from "../renderers/ScenarioEventRenderer";
import { ScenarioConditionRenderer, type ScenarioConditionRenderData } from "../renderers/ScenarioConditionRenderer";
import { conditionAvoidancePoints, conditionEventInput, conditionObstacles, doorIndicatorOffset, doorOneWayClearances, layoutScenarioConditions, nodePairKey, oneWaySidesOfSegments, withoutConditionedOneWaySegments } from "./scenarioConditionData";
import { resolveScenarioPassageConditions } from "../../domain/selectors/mazeSelectors/scenarioPassageConditions";
import { buildScenarioDrawables, buildScenarioWidenMarkers, footprintsOfEvents, scenarioCalloutColor, scenarioFootprintRadius } from "./scenarioNodeEventData";
import { placeFloorScenarioEvents } from "./scenarioPassageData";
import { resolveScenarioNodeEvents } from "../../domain/selectors/mazeSelectors/scenarioNodeEvents";
import { buildMarkerScaler } from "../../domain/markerScale";
import { footprintsOfMarkers, footprintsOfTeleports, footprintsOfVertical } from "../markerFootprints";
import { TeleportRenderer } from "../renderers/TeleportRenderer";
import { VerticalConnectionRenderer } from "../renderers/VerticalConnectionRenderer";
import { drawMarkerWidenPatches } from "../renderers/markerWidenPatches";
import { drawOneWayChevronRow } from "../renderers/wallUtils";
import { buildTeleportGroups } from "../../domain/selectors/teleportGroups";
import { withResolvedGroupOverrides } from "../../store/teleportGroupLinks";
import { resolveRendererGroupOverrides, getProjectTeleportGroups } from "../selectors/projectTeleportGroups";
import { teleportAvoidanceOf } from "../editorMarkerLayout";
import { resolveEffectiveEndpoints, buildMarkerStyle, buildTeleportLineStyle, buildVerticalConnectionStyle, buildEffectiveSplitNodeColors, buildMarkerIndexEndpointResolver, layoutExportMarkers, BackgroundGridLayer, ExportWarningHighlight } from "./VectorByWallsRenderer";
import { computeVectorByCorridorsWarningsAcrossFloors } from "../selectors/exportWarnings";
import { buildExportZoneValues } from "../../store/exportZoneOverrides";
import { VariantPool, ZoneVariants } from "./zoneVariants";
import { computeTopologyWarnings } from "../selectors/topologyWarnings";
import type { NodeDto, EdgeDto } from "../../wasm/types";
import { isHiddenSpecialMirror, type MarkerData, type Viewport, type TeleportEdge, type SplitPassage, type SplitSpecialShape, type VerticalConnectionMarker } from "../../domain/renderers/types";
import { buildTeleportWidenMarkers, buildVerticalWidenMarkers, clipStrokeToConvexPolygon, computeDiagonalGapPatchGeometry, drawDiagonalConnectorRibbon, selectInwardJunctionWedge, type JunctionRay } from "./vectorByCorridorsGeometry";
import { buildCorridorContour, buildCorridorContourInstances, traceCorridorContour, type CorridorShapeCache, type CorridorTargetCache } from "./vectorByCorridorsContour";
import { buildCorridorLineTiles, traceCorridorLineTile } from "./vectorByCorridorsLineTiles";
import { CorridorTileLayer, type CorridorTileInstance } from "./corridorTileLayer";
import type { NavigationSettings, NavigationSizeDraft, VectorByCorridorsSettings } from "../../store/storeTypes";
import type { FieldConfig } from "../../fieldConfig";
import { TILE_SIZE } from "../../domain/constants";
import { disabledOfNumber } from "../../styles/palette";
import type { ModeRenderer, ModeRendererOptions, RenderPass } from "./modeRendererFactory";
import { resolveBackgroundColor, measureContentMargin, type ExportMargin } from "../../domain/imageExport/exportMargins";
import { ExportMarginMemo } from "./exportMarginMemo";
import { selectExportGlueTabs } from "./glueTabExport";
import { GlueTabRenderer } from "../renderers/GlueTabRenderer";
import { cellCenterBounds, exactCellBounds, getCellCenter, getCellVertices, pointInPolygon } from "../../domain/tessellationGeometry";

type SplitPoint = { x: number; y: number };
type SplitClipViews = { clipView: Graphics; gapView: Graphics };
type SplitConnectorLine = (
  from: SplitPoint,
  to: SplitPoint,
  color: number,
  oneWayOut: boolean | undefined,
  width?: number,
  target?: Graphics,
  capOverride?: "butt" | "round" | "square",
) => void;
type SplitOneWayStyle = { color: number; thickness: number; width: number; join: "round" | "miter"; cap: "square" | "round" };


/** "Vector by corridors" render mode's own renderer (GitHub issue #310) — draws every basic
 * passage between geometrically adjacent cells as a stroked line between their centers
 * (`buildCorridorSegments`), the inverse of "Vector by walls"' "gap in the wall" reading. Per
 * `maze-web/CLAUDE.md`'s feature-renderer ownership rule: its own `Container` and its own
 * `Graphics`, never shared with `VectorByWallsRenderer` or any other feature's renderer — its own
 * `TeleportRenderer` instance (GitHub issue #313) follows the same rule, even though teleports
 * aren't tied to the corridor-vs-wall visual model and render identically to "Vector by walls"'
 * own. Its background/grid section (GitHub issue #309) is its own `BackgroundGridLayer` instance,
 * same shared-mechanics-own-instance convention as `ExportWarningHighlight`. Split points are
 * skipped entirely — their own follow-up sub-issue, same as `VectorByCorridorsSettings`' own doc
 * comment. */
/** The cells inside each navigation edge: tile cell id to the edge's number, and how many edges there are. */
/** `hues`: the position of every edge along the hue range, neighbouring edges (those meeting at a junction or dead end) far apart. */
type NavEdgeCells = { byCell: ReadonlyMap<string, number>; hues: readonly number[] };
const EMPTY_NAV_EDGES: NavEdgeCells = { byCell: new Map(), hues: [] };
const EMPTY_CELL_HUES: ReadonlyMap<string | number, number> = new Map();

export class VectorByCorridorsRenderer implements ModeRenderer {
  getTeleportConnectorPaths(): readonly import("../renderers/teleportConnectorRouting").ConnectorEditPath[] {
    const state = this.source();
    // Hit tests and the overlay ask for the paths many times per pointer move; the plan is rebuilt only when its inputs changed.
    if (!this.renderedFrom(state)) this.renderAll(state);
    return this.teleports.renderers.flatMap((renderer) => renderer.getConnectorPaths());
  }
  private readonly glueTabRenderer: GlueTabRenderer;
  private readonly backgroundGrid: BackgroundGridLayer<VectorByCorridorsSettings>;
  private readonly corridorsContainer: Container;
  /** Corridor network tiles, below `corridors` (see `updateCorridorTiles`). */
  private readonly corridorTiles = new CorridorTileLayer();
  private readonly corridors: Graphics;
  /** Split connectors and the other lines the split shapes draw on the corridor layer: in the overlay, below
   *  `splitShapesLayer`, so a shifted cut copy's corridors never cover a split line's caps (GitHub issue #888). */
  private splitSurface!: GapGraphics;
  /** The split lines' own layer (the only one while gaps are simulated). */
  get splitLines(): Graphics {
    return this.splitSurface.first;
  }
  /** Holds the split lines' surface at its place in the overlay stack, so it can be made anew when the gap mode changes. */
  private readonly splitLinesHolder: Container;
  /** The shapes over the corridors, rendered in their own texture while the gaps are cut out (`erase`), so a cut reaches
   *  them but never the corridor material, the background or the backdrop picture. */
  private readonly ink: Container;
  /** The shapes over the corridors: in the overlay of the backgrounds while gaps are simulated (GitHub issue #888), inside `ink` while they are cut out. */
  private readonly top: Container;
  /** The corridor material while the gaps are cut out: the network, the split lines and shapes and the marker widen patches, isolated from `ink`. */
  private readonly material: Container;
  private readonly materialFilter = new AlphaFilter({ alpha: 1, antialias: "on" });
  private readonly inkFilter = new AlphaFilter({ alpha: 1, antialias: "on" });
  private erase = false;
  private readonly backdrop = new BackdropImageLayer(() => this.rerenderLoadedImage());
  /** One permanent overlay layer (above `corridorsContainer` and `splitLines`) holding every special split
   *  shape's (bridge/diagonal) own throwaway per-tile `Graphics` for this frame, in draw order —
   *  each `clipViewAt()` call appends its own `gapView` (background-colored gap patch) immediately
   *  followed by its own `clipView` (connector line/ribbon), so every node's own patch sits directly
   *  under its own line, and the next node's patch/line pair layers on top of that — never one
   *  global "all patches, then all lines" pass, which put every patch above every line regardless of
   *  which node either belonged to. Neither view uses a Pixi mask (GitHub issue #314 follow-up: an
   *  earlier masked version — a tile-sized rect `Graphics` assigned as `gapView.mask` — repeatedly
   *  corrupted the *entire* canvas into a thin clipped border the moment `gapView` actually had
   *  content to draw, `splitGapWidth > 0`, regardless of Container nesting/isolation attempts; not
   *  worth the debugging cost against a renderer that must also support non-square tessellations,
   *  where a single rect mask was already the wrong shape). Both shapes stay within their own tile
   *  purely by their own geometry instead: `clipView`'s connector line/ribbon is already cut to the
   *  tile's face boundaries by construction (`drawDiagonalConnectorRibbon`'s own two short ends, the
   *  bridge's own through/cross lines), and `gapView`'s patch has its own length/width clamped
   *  numerically to the tile's own half-size at each draw site instead of relying on a mask to bound
   *  an oversized stroke. Recreated every `drawSplitPassages` call, destroyed and cleared at the
   *  start of the next one — `this.corridors.clear()` only clears its own drawn shapes, not this
   *  extra layer's children, so it needs its own lifecycle. */
  private readonly splitShapesLayer: Container;
  private splitClipScratch: Container[] = [];
  /** Marker widen patches must sit above split-gap geometry and below the marker containers. */
  private readonly markerWidenContainer: Container;
  private readonly markerWiden: Graphics;
  private readonly teleportContainer: Container;
  private teleports!: VariantPool<TeleportRenderer>;
  private readonly markersContainer: Container;
  /** Scenario variable events and passage conditions (GitHub issue #1174), above the connection markers, below the marker-index plates. */
  private readonly scenarioContainer: Container;
  private scenarioConditions!: ScenarioConditionRenderer;
  private scenarioNodeEvents!: ScenarioEventRenderer;
  private markers!: WaypointsRenderer;
  /** Own instance, not shared with `VectorByWallsRenderer`'s own — per
   *  `maze-web/CLAUDE.md`'s feature-renderer ownership rule (GitHub issue #348, "Vector by
   *  corridors" parity follow-up to #347). */
  private readonly verticalContainer: Container;
  private verticalConnections!: VariantPool<VerticalConnectionRenderer>;
  /** Own instance, per `maze-web/CLAUDE.md`'s feature-renderer ownership rule (GitHub issue #471).
   *  Two layers: gap rings below the connection markers, plate bodies above. */
  private readonly markerIndexGapContainer: Container;
  private readonly markerIndexBodyContainer: Container;
  /** Marker index plates and elevator badges carried over a glued face (GitHub issue #981). */
  private readonly seamCopies: SeamCopyRenderer;
  /** Cuts the plates and badges at a glued face, one mask per masked layer; set only while the floor has glues. */
  private readonly seamTrimMasks: readonly { mask: Graphics; target: Container }[];
  private seamTrimInputs: { nodes: NodeDto[]; floorId: string; cfg: FieldConfig; topology: unknown } | null = null;
  private markerIndex!: VariantPool<MarkerIndexRenderer>;
  private navigation!: NavigationRenderer;
  private readonly floorLabelContainer: Container;
  private readonly floorLabel: FloorLabelRenderer;
  private readonly warningHighlightContainer: Container;
  private readonly coordinateWarning: CoordinateWarningHighlight;
  /** Own instance, not shared with `VectorByWallsRenderer`'s own — per
   *  `maze-web/CLAUDE.md`'s feature-renderer ownership rule. Highlights the currently hovered
   *  export warning's cells (GitHub issue #313 follow-up: this mode's warnings section had no
   *  hover-highlight wiring at all), see `computeVectorByCorridorsWarningsAcrossFloors`. Draw mechanics
   *  shared with `VectorByWallsRenderer`'s own via `ExportWarningHighlight`. */
  private readonly warningHighlight: ExportWarningHighlight<VectorByCorridorsSettings>;

  private viewport: Viewport = { x: 0, y: 0, w: 0, h: 0, scale: 1 };
  private readonly marginMemo = new ExportMarginMemo();
  /** What the content was last drawn from: a card that shows again is not drawn anew when nothing changed meanwhile (GitHub issue #1130). */
  private renderedInputs: readonly unknown[] | null = null;
  /** Draws the backdrop pass only (`ModeBackdrop`): the floor's content is never built (GitHub issue #1130). */
  private readonly backdropOnly: boolean;
  private unsubscribe: (() => void) | null = null;
  /** Redraws only the navigation layer (and the seam copies that carry it) with other navigation settings, on the inputs of the
   *  last full render (GitHub issue #1140): what the labels avoid does not depend on their own size. Replaced by every full render. */
  private navigationPreview: ((navigation: NavigationSettings) => void) | null = null;
  /** The navigation layer currently shows a previewed value, so the committed one must be drawn again once the preview ends. */
  private navigationPreviewed = false;
  private readonly navigationDeferral = new NavigationDeferral();
  /** A backdrop picture that finished loading is drawn once it is there. */
  private readonly rerenderLoadedImage = () => {
    const state = this.source();
    this.renderedInputs = null;
    if (modeRendererCardOpen(state.openCard, this.card)) this.renderAll(state);
  };
  private readonly rerenderLoadedFont = () => {
    this.marginMemo.clear();
    this.renderedInputs = null;
    const state = this.source();
    if (modeRendererCardOpen(state.openCard, this.card)) this.renderAll(state);
  };

  private geometryCache: {
    rawNodes: NodeDto[];
    rawEdges: EdgeDto[];
    activeFloorId: string;
    cfg: FieldConfig;
    start: number | null;
    finish: number | null;
    splitNodeColors: readonly number[];
    teleportAvoidFieldExit: boolean;
    segments: CorridorSegment[];
    teleportEdges: TeleportEdge[];
    /** The split points for one corridor thickness (their connectors divide that width), built once per thickness a zone uses. */
    splitFor: (thickness: number) => { passages: SplitPassage[]; specialShapes: SplitSpecialShape[] };
    replaceTwoFloorElevatorsWithStairs: boolean;
    verticalConnectionMarkers: VerticalConnectionMarker[];
  } | null = null;

  /** Shortest passage face over all floors, memoized on the maze data alone: the thickness slider
   *  must not rebuild every floor's segments. Contour widths never exceed it. */
  private faceLimitCache: { nodes: NodeDto[]; edges: EdgeDto[]; floors: unknown; cfg: FieldConfig; limit: number } | null = null;

  private corridorFaceLimit(state: { nodes: NodeDto[]; edges: EdgeDto[]; floors: { id: string }[] }, cfg: FieldConfig): number {
    const cache = this.faceLimitCache;
    if (cache && cache.nodes === state.nodes && cache.edges === state.edges && cache.floors === state.floors && cache.cfg === cfg) return cache.limit;
    const limit = shortestCorridorFaceAcrossFloors(state.nodes, state.edges, state.floors, cfg);
    this.faceLimitCache = { nodes: state.nodes, edges: state.edges, floors: state.floors, cfg, limit };
    return limit;
  }

  /** Corridor width for contour shapes: one width on every floor, however short a face is elsewhere. */
  private contourWidth(settings: VectorByCorridorsSettings): number {
    return Math.min(settings.thickness, this.faceLimitCache?.limit ?? Infinity);
  }

  /** Inputs `corridorTiles` was last built from — see `updateCorridorTiles`. */
  private corridorTileInputs: { segments: CorridorSegment[]; signature: string } | null = null;
  private tileColorOf: ((cellId: string | number) => number) | null = null;
  private splitFaceNeighbours: { x: number; y: number; cellId: string }[] = [];
  private navEdgeCellsCache: { nodes: NodeDto[]; edges: EdgeDto[]; cfg: FieldConfig; pinned: string; value: NavEdgeCells } | null = null;

  /** The cells of each navigation edge (GitHub issue #1171): the corridor between two junctions, plus a dead end at its end,
   *  with teleport and elevator hops left out. Maps a tile's cell id to its edge's number. */
  private navEdgeCells(nodes: NodeDto[], edges: EdgeDto[], pinned: (number | null)[], cfg: FieldConfig): NavEdgeCells {
    const pinnedKey = pinned.join(",");
    const last = this.navEdgeCellsCache;
    if (last && last.nodes === nodes && last.edges === edges && last.cfg === cfg && last.pinned === pinnedKey) return last.value;
    const nodeById = new Map(nodes.map((node) => [node.id, node]));
    const byCell = new Map<string, number>();
    const links = buildNavigationGraph(nodes, edges, pinned).links.filter((link) => !link.hop);
    const keyOf = (id: number): string | null => {
      const node = nodeById.get(id);
      if (!node) return null;
      const centre = getCellCenter(node.x, node.y, cfg);
      return Math.round(centre.x * 1e6) + "," + Math.round(centre.y * 1e6);
    };
    const degree = new Map<number, number>();
    for (const link of links) {
      degree.set(link.from, (degree.get(link.from) ?? 0) + 1);
      degree.set(link.to, (degree.get(link.to) ?? 0) + 1);
    }
    const isDeadEnd = (id: number) => degree.get(id) === 1;
    const assign = (id: number, edge: number, overwrite: boolean) => {
      const key = keyOf(id);
      if (key !== null && (overwrite || !byCell.has(key))) byCell.set(key, edge);
    };
    // Order matters: cells inside an edge and dead ends that have cells before them are settled first and never reassigned.
    links.forEach((link, edge) => {
      const inner = link.path.slice(1, -1);
      for (const id of inner) assign(id, edge, true);
      if (inner.length === 0) return;
      for (const id of [link.from, link.to]) if (isDeadEnd(id)) assign(id, edge, false);
    });
    // A fork joins the first (lowest-numbered) edge that has cells of its own, so it never forms an edge alone.
    links.forEach((link, edge) => {
      if (link.path.length <= 2) return;
      for (const id of [link.from, link.to]) if (!isDeadEnd(id)) assign(id, edge, false);
    });
    // A dead end right next to a fork has no cells of its own: it takes the fork's color instead of forming an edge alone.
    links.forEach((link, edge) => {
      if (link.path.length > 2) return;
      const [a, b] = [keyOf(link.from), keyOf(link.to)];
      const shared = (a === null ? undefined : byCell.get(a)) ?? (b === null ? undefined : byCell.get(b)) ?? edge;
      for (const id of [link.from, link.to]) assign(id, shared, false);
    });
    const value = { byCell, hues: separatedHueFractions(links.map((link) => [`n${link.from}`, `n${link.to}`])) };
    this.navEdgeCellsCache = { nodes, edges, cfg, pinned: pinnedKey, value };
    return value;
  }

  private cellHuesCache: { segments: CorridorSegment[]; cells: Set<string | number>; value: Map<string | number, number> } | null = null;

  /** The position along the hue range of every corridor cell (GitHub issue #1171), cells linked by a corridor segment far apart. */
  private cellHueFractions(segments: CorridorSegment[]): ReadonlyMap<string | number, number> {
    const last = this.cellHuesCache;
    if (last && last.segments === segments && last.cells === this.corridorTileCells) return last.value;
    const cells = [...this.corridorTileCells];
    const pointsOf = new Map<string, string[]>(cells.map((cell) => [String(cell), []]));
    const keyOf = (point: { x: number; y: number }) => Math.round(point.x * 1e6) + "," + Math.round(point.y * 1e6);
    for (const segment of segments) {
      const [a, b] = [keyOf(segment.v0), keyOf(segment.v1)];
      const link = a < b ? `${a}|${b}` : `${b}|${a}`;
      pointsOf.get(a)?.push(link);
      pointsOf.get(b)?.push(link);
    }
    const fractions = separatedHueFractions(cells.map((cell) => pointsOf.get(String(cell)) ?? []));
    const value = new Map<string | number, number>(cells.map((cell, i) => [cell, fractions[i]]));
    this.cellHuesCache = { segments, cells: this.corridorTileCells, value };
    return value;
  }

  /** The cells of `corridorTiles` the random corridor color paints (GitHub issue #1171). Built with the tiles. */
  private corridorTileCells = new Set<string | number>();
  /** The navigation line anchors of the last build: label settings (offset, marking, ...) re-render without touching the geometry. */
  private lineAnchorCache: { segments: CorridorSegment[]; cfg: FieldConfig; width: number; radius: number | undefined; anchors: Map<number, { x: number; y: number }> } | null = null;
  private readonly targetCache: CorridorTargetCache = new Map();

  private lineAnchors(nodes: Map<number, NodeDto>, segments: CorridorSegment[], cfg: FieldConfig, settings: VectorByCorridorsSettings): Map<number, { x: number; y: number }> {
    const width = this.contourWidth(settings);
    const radius = settings.junctionRadius;
    const cache = this.lineAnchorCache;
    if (cache && cache.segments === segments && cache.cfg === cfg && cache.width === width && cache.radius === radius) return cache.anchors;
    if (this.targetCache.size > 4096) this.targetCache.clear();
    const anchors = corridorLineAnchors(nodes.values(), segments, cfg, width, radius, this.targetCache);
    this.lineAnchorCache = { segments, cfg, width, radius, anchors };
    return anchors;
  }

  /** Contour tile shapes by key, kept across rebuilds so an edit only builds shapes it hasn't seen. */
  private readonly contourShapeCache: CorridorShapeCache = new Map();

  constructor(root: Container, private readonly source: StateSource = liveState, private readonly card: ModeRendererCard = "image_export", options: ModeRendererOptions = {}) {
    this.backdropOnly = options.backdropOnly === true;
    window.addEventListener(LABEL_FONT_LOADED_EVENT, this.rerenderLoadedFont);
    this.backgroundGrid = new BackgroundGridLayer(root);
    this.glueTabRenderer = new GlueTabRenderer(this.backgroundGrid.glueTabs);
    // Only the corridors are content; everything else sits in the overlay, above the corridors of every cut copy (GitHub issue #888).
    this.top = new Container();
    this.backgroundGrid.overlay.addChild(this.top);
    const container = this.top;
    this.backgroundGrid.content.addChild(this.backdrop.container);
    this.corridorsContainer = new Container();
    this.material = new Container();
    this.ink = new Container();

    this.corridorsContainer.addChild(this.corridorTiles.container);
    this.corridors = new Graphics();
    this.corridorsContainer.addChild(this.corridors);

    this.splitLinesHolder = new Container();
    container.addChild(this.splitLinesHolder);

    this.splitShapesLayer = new Container();
    container.addChild(this.splitShapesLayer);

    this.markerWidenContainer = new Container();
    container.addChild(this.markerWidenContainer);
    this.markerWiden = new Graphics();
    this.markerWidenContainer.addChild(this.markerWiden);

    this.markerIndexGapContainer = new Container();
    container.addChild(this.markerIndexGapContainer);

    this.teleportContainer = new Container();
    container.addChild(this.teleportContainer);

    this.markersContainer = new Container();
    container.addChild(this.markersContainer);

    this.verticalContainer = new Container();
    container.addChild(this.verticalContainer);

    this.scenarioContainer = new Container();
    container.addChild(this.scenarioContainer);

    this.markerIndexBodyContainer = new Container();
    container.addChild(this.markerIndexBodyContainer);
    this.buildGapRenderers(!this.source().vectorByCorridorsSettings.simulateGaps);
    this.seamCopies = new SeamCopyRenderer(container);
    this.seamTrimMasks = [this.markerIndexGapContainer, this.verticalContainer, this.markersContainer, this.scenarioContainer, this.markerIndexBodyContainer].map((target) => {
      const mask = new Graphics();
      container.addChild(mask);
      return { mask, target };
    });

    this.floorLabelContainer = new Container();
    container.addChild(this.floorLabelContainer);
    this.floorLabel = new FloorLabelRenderer(this.floorLabelContainer);

    this.warningHighlightContainer = new Container();
    this.backgroundGrid.highlight.addChild(this.warningHighlightContainer);
    this.warningHighlight = new ExportWarningHighlight(this.warningHighlightContainer);
    // Inside the warning highlight container (shown with the renderer): above the boundary highlight, below the connector shapes.
    const coordinateWarningContainer = new Container();
    this.warningHighlightContainer.addChildAt(coordinateWarningContainer, 1);
    this.coordinateWarning = new CoordinateWarningHighlight(coordinateWarningContainer, (state) => modeRendererCardOpen(state.openCard, this.card));

    this.syncVisibility(this.source());
    this.subscribe();
  }

  /** The renderers that draw gaps, made for the gap mode: with `erase` they cut the gaps out of the ink, which is then rendered in its own texture. */
  private buildGapRenderers(erase: boolean): void {
    this.erase = erase;
    this.material.filters = erase ? [this.materialFilter] : null;
    this.ink.filters = erase ? [this.inkFilter] : null;
    const content = this.backgroundGrid.content;
    const materialParts = [this.splitLinesHolder, this.splitShapesLayer, this.markerWidenContainer];
    if (erase) {
      // The corridor material (the network, split lines and shapes, marker widen patches) is one isolated group: the gaps of a split shape
      // cut the corridors under it, and no gap of the shapes over the corridors ever reaches it. Those shapes are the `ink` group above.
      this.material.addChild(this.corridorsContainer, ...materialParts);
      content.addChild(this.material);
      this.ink.addChild(this.top);
    } else {
      // Gaps are painted: the corridors are content, everything else sits in the overlay of the backgrounds, above the corridors of every cut copy.
      content.addChild(this.corridorsContainer);
      materialParts.forEach((part, index) => this.top.addChildAt(part, index));
      this.backgroundGrid.overlay.addChild(this.top);
    }
    content.addChild(this.ink);
    this.splitSurface = new GapGraphics(this.splitLinesHolder, erase);
    this.teleports = new VariantPool(() => new TeleportRenderer(this.teleportContainer, erase));
    this.markers = new WaypointsRenderer(this.markersContainer, erase);
    this.verticalConnections = new VariantPool(() => new VerticalConnectionRenderer(this.verticalContainer, erase));
    this.markerIndex = new VariantPool(() => new MarkerIndexRenderer(this.markerIndexGapContainer, this.markerIndexBodyContainer, erase));
    this.navigation = new NavigationRenderer(this.markerIndexBodyContainer, erase);
    this.scenarioConditions = new ScenarioConditionRenderer(this.scenarioContainer, erase);
    this.scenarioNodeEvents = new ScenarioEventRenderer(this.scenarioContainer, erase);
  }

  /** Switches the gap mode: the renderers of the old mode are dropped and the next draw makes them anew. */
  private setGapMode(erase: boolean): void {
    if (erase === this.erase) return;
    this.splitSurface.destroy();
    this.teleports.destroy();
    this.markers.destroy();
    this.verticalConnections.destroy();
    this.markerIndex.destroy();
    this.navigationPreview = null;
    this.navigation.destroy();
    this.scenarioConditions.destroy();
    this.scenarioNodeEvents.destroy();
    this.buildGapRenderers(erase);
  }

  private subscribe(): void {
    let prev = this.source();
    this.unsubscribe = useMazeStore.subscribe((live) => {
      const state = this.source === liveState ? live : this.source();
      const visibilityChanged = state.openCard !== prev.openCard;
      if (visibilityChanged) this.syncVisibility(state);

      const dataChanged =
        state.nodes !== prev.nodes ||
        state.edges !== prev.edges ||
        state.start !== prev.start ||
        state.finish !== prev.finish ||
        state.postEditMeta !== prev.postEditMeta ||
        state.postEditDraftSplitPoints !== prev.postEditDraftSplitPoints ||
        state.scenario !== prev.scenario ||
        state.activeFieldConfig !== prev.activeFieldConfig ||
        state.activeFloorId !== prev.activeFloorId ||
        state.floors !== prev.floors ||
        state.floorTopology !== prev.floorTopology ||
        state.pngExportSettings.cuts !== prev.pngExportSettings.cuts;
      const settingsChanged =
        state.vectorByCorridorsSettings !== prev.vectorByCorridorsSettings ||
        state.exportZoneOverrides !== prev.exportZoneOverrides ||
        state.zones !== prev.zones ||
        state.zoneGroups !== prev.zoneGroups;
      // The navigation layer skipped by a drag is redrawn once the drag ends (GitHub issue #1149).
      const navigationReleased = this.navigationDeferral.released(state.teleportConnectorDragging);
      if ((dataChanged || settingsChanged || navigationReleased) && modeRendererCardOpen(state.openCard, this.card)) {
        this.renderAll(state);
      } else if (this.source === liveState && state.navigationSizeDraft !== prev.navigationSizeDraft && modeRendererCardOpen(state.openCard, this.card)) {
        this.previewNavigation(state.navigationSizeDraft, state.vectorByCorridorsSettings.navigation);
      } else if ((state.hoveredExportWarningKey !== prev.hoveredExportWarningKey || state.hoveredTeleportNodeIds !== prev.hoveredTeleportNodeIds || state.hoveredTeleportCells !== prev.hoveredTeleportCells) && modeRendererCardOpen(state.openCard, this.card)) {
        this.renderWarningHighlight(state);
      }

      prev = state;
    });
  }

  /** Live preview of a dragged navigation setting (GitHub issue #1140): the navigation layer alone, no full render. */
  private previewNavigation(draft: NavigationSizeDraft | null, committed: NavigationSettings): void {
    const size = draft?.mode === "vector_by_corridors" ? draft.size : null;
    if (!this.navigationPreview || (size === null && !this.navigationPreviewed)) return;
    this.navigationPreviewed = size !== null;
    this.navigationPreview(size === null ? committed : { ...committed, size });
  }

  private syncVisibility(state: ReturnType<typeof useMazeStore.getState>): void {
    const visible = modeRendererCardOpen(state.openCard, this.card);
    this.backgroundGrid.setVisible(visible);
    this.corridorsContainer.visible = visible;
    this.splitLinesHolder.visible = visible;
    this.backdrop.container.visible = visible;
    this.splitShapesLayer.visible = visible;
    this.markerWidenContainer.visible = visible;
    this.teleportContainer.visible = visible;
    this.markersContainer.visible = visible;
    this.scenarioContainer.visible = visible;
    this.verticalContainer.visible = visible;
    this.markerIndexGapContainer.visible = visible;
    this.markerIndexBodyContainer.visible = visible;
    this.seamCopies.container.visible = visible;
    this.floorLabelContainer.visible = visible;
    this.warningHighlightContainer.visible = visible;
    if (!visible) return;
    if (!this.renderedFrom(state)) {
      this.renderAll(state);
      return;
    }
    // Nothing to redraw, but the viewport and the hover highlight moved on while the card was hidden.
    this.onViewportChanged(this.viewport.x, this.viewport.y, this.viewport.w, this.viewport.h, this.viewport.scale);
    this.renderWarningHighlight(state);
  }

  onViewportChanged(x: number, y: number, w: number, h: number, scale: number): void {
    this.viewport = { x, y, w, h, scale };
    this.backgroundGrid.onViewportChanged(this.viewport);
    const state = this.source();
    if (modeRendererCardOpen(state.openCard, this.card)) {
      this.backgroundGrid.render(state.vectorByCorridorsSettings, state.activeFieldConfig);
    }
  }

  /** Pixel-accurate export margin (GitHub issue #324 follow-up) — reads the actual drawn geometry's
   *  own world-space bounds (`Container.getLocalBounds()`, exact per pixi's own stroke/join/cap/
   *  shape math) instead of re-deriving an approximation of it. `renderAll` runs unconditionally
   *  first (not gated on `openCard === "image_export"` the way the store-subscription path is) — see
   *  `VectorByWallsRenderer.getRequiredExportMargin`'s own doc comment for why: that gate is a perf
   *  optimization for the on-screen instance only, and a caller reading this margin (a throwaway
   *  measurement-only instance, or any instance queried before its card was ever opened) needs
   *  correct bounds regardless.
   *  The background fill/grid and warning highlight are excluded; glue tabs are included because
   *  they are exported artwork that can extend beyond the cells. */
  getRequiredExportMargin(): ExportMargin {
    const state = this.source();
    if (state.nodes.length === 0) return { left: 0, right: 0, top: 0, bottom: 0 };
    const inputs = this.marginInputs(state);
    const known = this.marginMemo.get(inputs);
    if (known) return known;
    if (!this.renderedFrom(state)) this.renderAll(state);

    // `getLocalBounds()`, not `getBounds()` — the live instance's containers sit under
    // `MazeScene`'s own pan/zoom-transformed layer, so world-space `getBounds()` would read this
    // maze's on-screen position/zoom into the margin instead of its actual drawn content size.
    // `PngExporter`'s temporary instance never gets positioned at all before this method runs (its
    // own `exportContainer.position`/`scale.set` happen afterward), so `getLocalBounds()` there is
    // simply a no-op identity transform away from `getBounds()` — same result either way.
    // Floor-scoped (GitHub issue #348), same reason `renderAll` scopes its own `nodes` — the
    // *drawn* content is only ever one floor's worth, so the bounds basis must match.
    const floorNodes = selectFloorScopedMaze(state.nodes, state.edges, state.floors, state.activeFloorId).nodes;
    const cellBounds = cellCenterBounds(floorNodes, state.activeFieldConfig);
    return this.marginMemo.set(inputs, measureContentMargin(
      [this.backgroundGrid.glueTabs, this.corridorsContainer, this.splitLinesHolder, this.splitShapesLayer, this.markerWidenContainer, this.teleportContainer, this.markersContainer, this.scenarioContainer, this.verticalContainer, this.markerIndexGapContainer, this.markerIndexBodyContainer, this.floorLabelContainer],
      cellBounds,
    ));
  }

  private renderedFrom(state: ReturnType<typeof useMazeStore.getState>): boolean {
    const drawn = this.renderedInputs;
    const now = this.marginInputs(state);
    return drawn !== null && drawn.length === now.length && drawn.every((ref, i) => Object.is(ref, now[i]));
  }

  /** What the drawn content is a function of: the margin measured from the same references is the same (`ExportMarginMemo`). */
  private marginInputs(state: ReturnType<typeof useMazeStore.getState>): readonly unknown[] {
    return [
      state.nodes, state.edges, state.start, state.finish, state.postEditMeta, state.postEditDraftSplitPoints, state.activeFieldConfig,
      state.activeFloorId, state.floors, state.floorFields, state.floorTopology, state.smoothPrimitives, state.pngExportSettings?.cuts,
      state.exportZoneOverrides, state.zones, state.zoneGroups, state.vectorByCorridorsSettings, state.scenario,
    ];
  }

  readonly hasOverlay = true;

  get layers(): ModeRenderer["layers"] {
    return this.backgroundGrid;
  }

  setRenderPass(pass: RenderPass): void {
    this.marginMemo.clear();
    this.backgroundGrid.setPass(pass);
  }

  prepareForExport(): void {
    this.backgroundGrid.drawGridImmediately();
  }

  getBackgroundColor(): number {
    const state = this.source();
    return resolveBackgroundColor("vector_by_corridors", { vectorByWallsSettings: state.vectorByWallsSettings, vectorByCorridorsSettings: state.vectorByCorridorsSettings });
  }

  private renderAll(state: ReturnType<typeof useMazeStore.getState>): void {
    this.renderAllInner(state);
    this.renderedInputs = this.marginInputs(state);
  }

  private renderAllInner(state: ReturnType<typeof useMazeStore.getState>): void {
    if (this.backdropOnly) {
      this.backgroundGrid.render(state.vectorByCorridorsSettings, state.activeFieldConfig);
      return;
    }
    const cfg = state.activeFieldConfig;
    this.setGapMode(!state.vectorByCorridorsSettings.simulateGaps);

    this.glueTabRenderer.render(selectExportGlueTabs(state, state.vectorByCorridorsSettings.glueTabs), state.vectorByCorridorsSettings.glueTabs);
    this.backgroundGrid.render(state.vectorByCorridorsSettings, cfg);

    // Scoped to `activeFloorId` (GitHub issue #348, parity follow-up to #347) — see
    // `VectorByWallsRenderer.renderAll`'s own doc comment on this same scoping.
    const rawEndpoints = resolveEffectiveEndpoints(state);
    const { nodes, edges, start: effStart, finish: effFinish } = selectFloorScopedMaze(
      state.nodes, state.edges, state.floors, state.activeFloorId, rawEndpoints.start, rawEndpoints.finish,
    );
    this.backdrop.render(state.vectorByCorridorsSettings, nodes.length > 0 ? exactCellBounds(nodes, cfg) : null);
    const resolveNodeLevel = selectNodeLevelResolver(state.nodes);
    const verticalPairs = selectVerticalPassagePairSet(state.edges);
    const activeFloorIndex = Math.max(state.floors.findIndex((f) => f.id === state.activeFloorId), 0);

    const settings = state.vectorByCorridorsSettings;
    const splitNodeColors = settings.splitNodeColors;
    // Zone overrides of the export parameters (GitHub issue #1040): an element draws with the settings of the cell that owns it.
    const zoneValues = buildExportZoneValues(state.exportZoneOverrides, "corridors", state.zones, state.zoneGroups, settings);
    const variants = new ZoneVariants(settings, (cells) => zoneValues.settingsAt(activeFloorIndex, cells));
    const ownerById = new Map(nodes.map((n) => [n.id, n]));
    const cellOfNode = (id: number | null | undefined): [number, number][] => { const node = id == null ? undefined : ownerById.get(id); return node ? [[node.x, node.y]] : []; };
    // A marker has no node of its own here, so it belongs to the cell whose centre is nearest.
    const cellNodes = zoneValues.any ? nodes.map((node) => ({ node, centre: getCellCenter(node.x, node.y, cfg) })) : [];
    const cellNear = (pos: readonly number[]): [number, number][] => {
      let best: NodeDto | null = null;
      let bestDistance = Infinity;
      for (const { node, centre } of cellNodes) {
        const distance = (centre.x - pos[0]) ** 2 + (centre.y - pos[1]) ** 2;
        if (distance < bestDistance) { best = node; bestDistance = distance; }
      }
      return best ? [[best.x, best.y]] : [];
    };
    const tileVariants = new Map<string, number>();
    for (const { node, centre } of cellNodes) {
      tileVariants.set(Math.round(centre.x * 1e6) + "," + Math.round(centre.y * 1e6), variants.of([[node.x, node.y]]));
    }
    const tileVariantOf = (cellId: string | number): number => tileVariants.get(String(cellId)) ?? 0;

    if (
      !this.geometryCache ||
      this.geometryCache.rawNodes !== state.nodes ||
      this.geometryCache.rawEdges !== state.edges ||
      this.geometryCache.activeFloorId !== state.activeFloorId ||
      this.geometryCache.cfg !== cfg ||
      this.geometryCache.start !== effStart ||
      this.geometryCache.finish !== effFinish ||
      this.geometryCache.splitNodeColors !== splitNodeColors ||
      this.geometryCache.replaceTwoFloorElevatorsWithStairs !== settings.replaceTwoFloorElevatorsWithStairs ||
      this.geometryCache.teleportAvoidFieldExit !== settings.teleportAvoidFieldExit
    ) {
      const nodeById = new Map(nodes.map((n) => [n.id, n]));

      // Marker/teleport-carrying split nodes always keep their hub point (never straighten into a
      // plain 2-passage connector) — same rationale as `VectorByWallsRenderer`'s own
      // `specialNodeIds`: a marker/teleport line landing on a straightened connector would sit on
      // it with nothing marking which point along it is actually special.
      const specialNodeIds = new Set<number>();
      if (effStart !== null) specialNodeIds.add(effStart);
      if (effFinish !== null) specialNodeIds.add(effFinish);
      for (const e of edges) {
        if (e.kind === "teleport") { specialNodeIds.add(e.from); specialNodeIds.add(e.to); }
      }

      const effectiveSplitNodeColors = buildEffectiveSplitNodeColors(splitNodeColors, maxSplitNodeCount(nodes));
      const splitByThickness = new Map<number, { passages: SplitPassage[]; specialShapes: SplitSpecialShape[] }>();
      const splitFor = (thickness: number) => {
        let found = splitByThickness.get(thickness);
        if (!found) {
          if (splitByThickness.size > 8) splitByThickness.clear();
          const built = buildSplitPassages(nodes, edges, cfg, specialNodeIds, {}, {}, effectiveSplitNodeColors, thickness);
          found = { passages: built.passages, specialShapes: built.specialShapes };
          splitByThickness.set(thickness, found);
        }
        return found;
      };

      this.geometryCache = {
        rawNodes: state.nodes, rawEdges: state.edges, activeFloorId: state.activeFloorId, cfg,
        start: effStart, finish: effFinish, splitNodeColors,
        teleportAvoidFieldExit: settings.teleportAvoidFieldExit,
        segments: buildCorridorSegments(nodes, edges, cfg),
        teleportEdges: (() => {
          const { floorContext, spread } = buildTeleportFloorInputs({
            unscopedNodes: state.nodes,
            unscopedEdges: state.edges,
            floors: state.floors,
            activeFloorId: state.activeFloorId,
            start: rawEndpoints.start,
            finish: rawEndpoints.finish,
            allowOutOfField: !settings.teleportAvoidFieldExit,
            fieldCells: state.nodes.map((n): [number, number] => [n.x, n.y]),
          });
          return buildTeleportEdges(nodeById, edges, cfg, floorContext, spread);
        })(),
        splitFor,
        replaceTwoFloorElevatorsWithStairs: settings.replaceTwoFloorElevatorsWithStairs,
        verticalConnectionMarkers: buildVerticalConnectionMarkers(nodeById, edges, cfg, resolveNodeLevel, activeFloorIndex, verticalPairs, state.edges, state.vectorByCorridorsSettings.replaceTwoFloorElevatorsWithStairs),
      };
    }

    // Corridor network (GitHub issue #736): one tile per cell, shared per tile shape — see
    // `updateCorridorTiles`. Everything drawn into `corridors` below sits on top of the tiles.
    this.corridors.clear();
    this.splitSurface.clear();
    this.corridorFaceLimit(state, cfg);
    this.updateCorridorTiles(variants, this.geometryCache.segments, tileVariantOf, tileVariants, () => this.navEdgeCells(nodes, edges, [effStart, effFinish], cfg));

    // One-way passage indicator (GitHub issue #312) — a row of chevrons drawn at each one-way
    // segment's midpoint, on top of the plain stroke just drawn above. `oneWayColor` defaults to
    // the canvas background, so the row reads as a break cut into the corridor line rather than an
    // indicator sitting on top of it, without needing to actually clip the stroked path itself.
    // `oneWayLength` is a multiplier of the chevron's own full opening width (GitHub issue #312
    // follow-up), not an absolute pixel size — so the chevron's opening angle stays constant as
    // `oneWayWidth`/`thickness` change, instead of visibly flattening/sharpening on its own.
    // Passage conditions (GitHub issue #1174): a plate (or a door wall across the corridor) at the passage center. Laid out before the chevrons:
    // a one-way passage with a condition draws no indicator (its direction arrows stand for it).
    const nodeById = new Map(nodes.map((n) => [n.id, n]));
    const conditionDrawables = layoutScenarioConditions({
      conditions: resolveScenarioPassageConditions(state.scenario, state.nodes, state.postEditDraftSplitPoints), nodeById, cfg, settings,
      oneWaySides: oneWaySidesOfSegments(this.geometryCache.segments, nodeById), corridorWidth: this.contourWidth(settings),
      lineAnchors: settings.renderStyle === "contour" && settings.join !== "miter" ? this.lineAnchors(nodeById, this.geometryCache.segments, cfg, settings) : undefined,
    });
    const corridorSegments = withoutConditionedOneWaySegments(this.geometryCache.segments, conditionDrawables);
    // A one-way door keeps its indicator: a single chevron moved along the passage to stand clear of the door's symbol.
    const doorShifts = doorOneWayClearances(conditionDrawables, settings.scenarioConditions.doorThickness, true);
    for (const seg of corridorSegments) {
      if (!seg.oneWayDir) continue;
      // A one-way passage belongs to the cell it leads out of.
      const leadsFromV0 = seg.oneWayDir.dx * (seg.v1.x - seg.v0.x) + seg.oneWayDir.dy * (seg.v1.y - seg.v0.y) >= 0;
      const style = variants.list[variants.of(cellOfNode(leadsFromV0 ? seg.fromNode : seg.toNode))];
      const oneWayFullWidth = style.oneWayWidth * style.thickness;
      const oneWayLengthPx = style.oneWayLength * oneWayFullWidth;
      const doorShift = doorShifts.get(nodePairKey(seg.fromNode, seg.toNode));
      // A door's indicator stands on the corridor's own leg from the door (toward the cell the passage leads to, for the open door toward the one it comes from) and points along the passage there.
      const dirX = doorShift ? doorShift.flow[0] : seg.oneWayDir.dx;
      const dirY = doorShift ? doorShift.flow[1] : seg.oneWayDir.dy;
      const offset = doorShift === undefined ? [0, 0] : doorIndicatorOffset(doorShift, corridorsDoorChevronExtent(oneWayLengthPx, style.oneWayThickness));
      const cx = (doorShift ? doorShift.center[0] : (seg.v0.x + seg.v1.x) / 2) + offset[0];
      const cy = (doorShift ? doorShift.center[1] : (seg.v0.y + seg.v1.y) / 2) + offset[1];
      drawOneWayChevronRow(
        this.corridors, cx, cy, dirX, dirY,
        doorShift === undefined ? style.oneWayCount : 1, oneWayLengthPx, style.oneWayGap,
        {
          color: style.oneWayColor,
          thickness: style.oneWayThickness,
          // `drawOneWayChevron`'s own `width` is a half-opening (opening spans `2 * width`), so
          // halve the desired full opening (`oneWayFullWidth`) here.
          width: oneWayFullWidth / 2,
          join: style.oneWayJoin,
          cap: style.oneWayJoin === "miter" ? "square" : "round",
        },
      );
    }

    // Marker positioning layer (GitHub issue #735) — several markers on one host get distinct slots;
    // everything below (widen patches, teleports, markers, index labels) uses the laid-out copies.
    const verticalStyle = buildVerticalConnectionStyle(settings, settings.color);
    // Each endpoint takes the settings of the zone holding its cell, so a regeneration that moves it follows that zone.
    const startVariant = variants.list[variants.of(cellOfNode(effStart))];
    const finishVariant = variants.list[variants.of(cellOfNode(effFinish))];
    const cache = this.geometryCache;
    // Scenario variable events (GitHub issues #1157, #1159): global, never per zone. The passage events judge their sides on a pass of the
    // navigation labels over the unlaid-out markers (the labels barely move).
    const scenarioNodeEventList = resolveScenarioNodeEvents(state.scenario, state.nodes, state.postEditDraftSplitPoints);
    const passageEventsOn = settings.scenarioNodeEvents.passage.calloutMode !== "never" && scenarioNodeEventList.some((event) => event.fromNode !== undefined);
    const oneWayObstacles = corridorsOneWayObstacles(corridorSegments, settings, doorShifts);
    const navigationLabels = passageEventsOn
      ? computeNavigationData({
        nodes: state.nodes, edges: state.edges, floorNodeById: nodeById, cfg, settings, start: rawEndpoints.start, finish: rawEndpoints.finish,
        floorStart: effStart, floorFinish: effFinish, floorEdges: edges, activeFloorIndex, teleportEdges: cache.teleportEdges, verticalMarkers: cache.verticalConnectionMarkers, verticalStyle,
        edgeObstacles: settings.navigation.mode === "edge" && settings.navigation.positioning === "adaptive" ? [...oneWayObstacles, ...alignmentMarkObstacles(state, "vector_by_corridors"), ...conditionObstacles(conditionDrawables, settings.scenarioConditions.doorThickness)] : undefined,
        lineAnchors: settings.navigation.mode !== "none" && settings.renderStyle === "contour" && settings.join !== "miter" ? this.lineAnchors(nodeById, this.geometryCache.segments, cfg, settings) : undefined,
      })?.labels
      : undefined;
    // A node event sits where its corridor passes through the cell (the contour does not always cross the center), unless the node hosts another marker, which sits at the center.
    const markerHosts = new Set<number>([effStart, effFinish, ...cache.teleportEdges.flatMap((edge) => [edge.fromNode, edge.toNode]), ...cache.verticalConnectionMarkers.map((marker) => marker.fromNode)].filter((id): id is number => id != null));
    const nodeAnchors = scenarioNodeEventList.some((event) => event.fromNode === undefined) && settings.renderStyle === "contour" && settings.join !== "miter"
      ? new Map([...this.lineAnchors(nodeById, this.geometryCache.segments, cfg, settings)].filter(([id]) => !markerHosts.has(id)))
      : undefined;
    const { markers: scenarioMarkers } = placeFloorScenarioEvents({
      navigationLabels, nodeAnchors,
      events: scenarioNodeEventList, nodeById, edges, cfg, fieldCells: nodes.map((n): [number, number] => [n.x, n.y]), endpointNodes: [effStart, effFinish],
      teleportEdges: cache.teleportEdges, verticalMarkers: cache.verticalConnectionMarkers, oneWayObstacles, settings,
      ...conditionEventInput(conditionDrawables),
    });
    const scenarioDrawables = buildScenarioDrawables(scenarioMarkers, settings);
    const scenarioRadius = new Map(scenarioMarkers.map((marker, i) => [marker, scenarioFootprintRadius(scenarioDrawables[i])]));
    const layoutWith = (verticalMarkers: VerticalConnectionMarker[]) => layoutExportMarkers({
      markers: buildMazeMarkers(
        nodeById, effStart, effFinish, cfg,
        buildMarkerStyle(startVariant.startMarker, startVariant.color),
        buildMarkerStyle(finishVariant.finishMarker, finishVariant.color),
        edges,
      ),
      teleportEdges: cache.teleportEdges,
      verticalMarkers,
      settings,
      verticalStyle,
      splitHostKeys: buildSplitHostKeys(nodeById, edges, cfg),
      events: { markers: scenarioMarkers, radius: (marker) => scenarioRadius.get(marker) ?? 0 },
    });
    const layout = layoutWith(cache.verticalConnectionMarkers);
    // "Replace two-floor elevators with stairs" can differ per zone: the markers are built (and laid out) once per value in use.
    const layoutByStairs = new Map<boolean, ReturnType<typeof layoutWith>>([[settings.replaceTwoFloorElevatorsWithStairs, layout]]);
    const layoutFor = (replaceWithStairs: boolean) => {
      let found = layoutByStairs.get(replaceWithStairs);
      if (!found) {
        found = layoutWith(buildVerticalConnectionMarkers(nodeById, edges, cfg, resolveNodeLevel, activeFloorIndex, verticalPairs, state.edges, replaceWithStairs));
        layoutByStairs.set(replaceWithStairs, found);
      }
      return found;
    };
    const verticalOf = (variant: number) =>
      layoutFor(variants.list[variant].replaceTwoFloorElevatorsWithStairs).verticalMarkers.filter((marker) => variants.of(cellOfNode(marker.fromNode)) === variant);
    const markerData = layout.markers;

    // Marker size adaptation (GitHub issue #819): one scaler for every marker kind on this floor,
    // fitted against the laid-out positions (GitHub issue #735).
    const teleportStyle = buildTeleportLineStyle(settings, settings.color);
    const scaler = buildMarkerScaler(cfg, [
      ...footprintsOfMarkers(markerData),
      ...footprintsOfVertical(layout.verticalMarkers, verticalStyle),
      ...footprintsOfTeleports(layout.teleportEdges, teleportStyle),
      ...footprintsOfEvents(scenarioDrawables, layout.eventMarkers),
    ]);

    this.markerWiden.clear();
    // Widen the corridor stroke under each marker so it doesn't get visually swallowed by/collide
    // with the passage line (GitHub issue #311). This has its own layer, above split-gap geometry:
    // a split gap is background-colored and must not be able to cut a hairline through the marker's
    // corridor-colored expansion (GitHub issue #561). The layer remains below the marker containers.
    // Under a random corridor color a patch takes the color of the cell its marker sits in (the cell whose centre is nearest).
    let markerCellList: { centre: { x: number; y: number }; key: string }[] | null = null;
    const markerCells = () => markerCellList ??= nodes.map((node) => { const centre = getCellCenter(node.x, node.y, cfg); return { centre, key: Math.round(centre.x * 1e6) + "," + Math.round(centre.y * 1e6) }; });
    const cellColorAt = (style: VectorByCorridorsSettings) => (pos: readonly number[]): number => {
      if (style.randomCorridorColorMode === "off" || !this.tileColorOf) return style.color;
      let best: string | null = null;
      let bestDistance = Infinity;
      for (const { centre, key } of markerCells()) {
        const distance = (centre.x - pos[0]) ** 2 + (centre.y - pos[1]) ** 2;
        if (distance < bestDistance) { best = key; bestDistance = distance; }
      }
      if (best === null) return style.color;
      // A split cell has no tile: its patch takes the color of the split passage the marker sits on.
      return this.corridorTileCells.has(best) ? this.tileColorOf(best) : this.splitPassageColorAt(style, { x: pos[0], y: pos[1] });
    };
    const widen = (markers: MarkerData[], variant: number) => {
      const style = variants.list[variant];
      drawMarkerWidenPatches(this.markerWiden, markers, cellColorAt(style), style.thickness, style.markerWidenPadding, style.markerWidenShape, style.join, scaler);
    };
    variants.partition(markerData, (marker) => cellNear(marker.pos)).forEach((part, variant) => widen(part, variant));
    // Bridge patches between neighboring markers of one host (GitHub issue #735): keep the widened
    // corridor one continuous band through the whole group instead of separate bulges.
    variants.partition(buildGroupBridgeMarkers(layout.groups), (marker) => cellNear(marker.pos)).forEach((part, variant) => widen(part, variant));

    // Teleport markers get the same widen patch, reusing the one `markerWidenPadding`/
    // `markerWidenShape` settings (GitHub issue #313 follow-up), no separate teleport-only setting.
    // Groups computed once here and handed to `buildTeleportWidenMarkers`, rather than it calling
    // `buildTeleportGroups` again itself: `TeleportRenderer.render` below already recomputes the
    // same grouping internally for the same `teleportEdges`, so this avoids a third redundant pass.
    const teleportGroups = settings.teleportGroupCustomization ? buildTeleportGroups(layout.teleportEdges, settings.teleportMergeMode) : [];
    // Overrides are stored under project-wide (cross-floor merged) group keys; re-key them onto this floor's groups.
    const teleportGroupOverrides = settings.teleportGroupCustomization
      ? resolveRendererGroupOverrides(teleportGroups, withResolvedGroupOverrides(settings).teleportGroupOverrides, {
        nodes: state.nodes, edges: state.edges, cfg, floors: state.floors,
        avoidFieldExit: settings.teleportAvoidFieldExit, start: rawEndpoints.start, finish: rawEndpoints.finish,
        mergeTeleports: settings.teleportMergeMode,
      })
      : settings.teleportGroupOverrides;
    // A teleport connector belongs to the cell it starts in, a vertical connection to the cell of its node.
    const teleportParts = variants.partition(layout.teleportEdges, (edge) => cellOfNode(edge.fromNode));
    teleportParts.forEach((part, variant) => widen(buildTeleportWidenMarkers(part, { ...variants.list[variant], teleportGroupOverrides }, teleportGroups), variant));

    // Vertical-connection markers get the same widen patch (GitHub issue #348, parity follow-up to
    // #313's teleport widen patch): one shared `markerWidenPadding`/`markerWidenShape`, no
    // separate vertical-only setting.
    for (let variant = 0; variant < variants.list.length; variant++) widen(buildVerticalWidenMarkers(verticalOf(variant), variants.list[variant]), variant);

    // Scenario event markers (GitHub issue #1174) widen the corridor under them like the other markers.
    variants.partition(buildScenarioWidenMarkers(scenarioDrawables, layout.eventMarkers), (marker) => cellNear(marker.pos)).forEach((part, variant) => widen(part, variant));

    // Split points (GitHub issue #314) — drawn after the plain corridor stroke and marker widen
    // patches (so a split hub sitting under a start/finish/teleport marker is already widened the
    // same way a plain corridor is), before the markers/teleports themselves land on top.
    // Each split point draws with the settings of its own cell; the clip scratch of every variant stays until the next frame.
    for (const g of this.splitClipScratch) g.destroy();
    this.splitClipScratch = [];
    const cellOfPoint = (key: string): [number, number][] => { const [x, y] = key.split(",").map(Number); return Number.isFinite(x) && Number.isFinite(y) ? [[x, y]] : []; };
    for (let variant = 0; variant < variants.list.length; variant++) {
      const style = variants.list[variant];
      const split = this.geometryCache.splitFor(style.thickness);
      this.drawSplitPassages(
        style,
        split.passages.filter((passage) => variants.of(cellOfPoint(passage.pointKey)) === variant),
        split.specialShapes.filter((shape) => variants.of(cellOfPoint(shape.pointKey)) === variant),
        cfg,
      );
    }

    // Same `TeleportRenderer` "Vector by walls" uses (GitHub issue #313) — teleports aren't tied to
    // the corridor-vs-wall visual model, so the settings and rendering transfer as-is.
    // Also avoid vertical passage/elevator markers and one-way corridor chevrons (GitHub issue #518).
    const teleportWaypoints = teleportAvoidanceOf(layout, {
      oneWayCorridorSegments: corridorSegments,
      splitPassages: this.geometryCache.splitFor(settings.thickness).passages,
      extraPoints: conditionAvoidancePoints(conditionDrawables),
    });
    this.teleports.drawAll(Math.max(teleportParts.length, 1), (renderer, variant) => {
      const style = variants.list[variant ?? 0];
      renderer.render({
      edges: variant === null ? [] : teleportParts[variant] ?? [],
      scaler,
      // `floorColor` occludes an outline (exit-only) teleport point's own line pass-through and
      // fills its gap rings — on this canvas that's the corridor's own color, not the canvas
      // background, since a teleport point sits directly on the passage line, not on an empty
      // floor tile the way "Vector by walls"' floor does.
      lineStyle: buildTeleportLineStyle(style, style.color),
      groupCustomization: settings.teleportGroupCustomization,
      groupOverrides: teleportGroupOverrides,
      // Cross-floor teleport/elevator badges are always click-to-switch-floor on the export
      // canvas (GitHub issue #478) — a read-only view like `GenerationRenderer`/`AnalyticsRenderer`,
      // so no tool-driven gating applies.
      floorNavigable: true,
      cfg,
      waypoints: teleportWaypoints,
      avoidFieldExit: settings.teleportAvoidFieldExit,
      fieldCells: nodes.map((n): [number, number] => [n.x, n.y]),
      mergeTeleports: settings.teleportMergeMode,
      seam: settings.teleportThroughSeams !== false ? { cfg } : undefined,
      manualPaths: settings.manualTeleportConnectorPaths,
      });
    });

    const waypointData = { markers: markerData, scaler };
    this.markers.render(waypointData);

    let markerIndexPlates: ElevatorBadgeObstacle[] = [];
    const markerIndexData: MarkerIndexRenderData[] = [];
    // A zone can switch the plates on for its own cells (GitHub issue #1040), so the labels are also built when one sets that.
    const zoneEnablesIndex = zoneValues.any && state.exportZoneOverrides.some((o) => o.mode === "corridors" && "markerIndex.enabled" in o.params);
    if (settings.markerIndex.enabled || zoneEnablesIndex) {
      const resolveEndpointVisual = buildMarkerIndexEndpointResolver({
        teleportEdges: layout.teleportEdges,
        teleportStyle,
        groupCustomization: settings.teleportGroupCustomization,
        mergeTeleports: settings.teleportMergeMode,
        groupOverrides: teleportGroupOverrides,
        verticalStyle,
      });
      const projectGroups = getProjectTeleportGroups({
        nodes: state.nodes, edges: state.edges, cfg, floors: state.floors,
        avoidFieldExit: settings.teleportAvoidFieldExit, start: rawEndpoints.start, finish: rawEndpoints.finish,
        mergeTeleports: settings.teleportMergeMode,
      });
      const indexLabels = buildMarkerIndexLabels(state.nodes, state.edges, cfg, activeFloorIndex, settings.markerIndex, resolveEndpointVisual, scaler, projectGroups);
      const shiftedLabels = shiftMarkerIndexLabels(indexLabels.labels, layout.shifts, layout.scales);
      // A plate belongs to the cell of the node it is anchored on.
      const labelParts = variants.partition(shiftedLabels, (label) => cellOfNode(label.nodeId));
      markerIndexPlates = labelParts.flatMap((labels, variant) => (variants.list[variant].markerIndex.enabled ? labels.map((label) => markerIndexPlateFootprint(label, variants.list[variant].markerIndex)) : []));
      for (let variant = 0; variant < variants.list.length; variant++) {
        const style = variants.list[variant];
        markerIndexData.push({ ...indexLabels, labels: style.markerIndex.enabled ? labelParts[variant] ?? [] : [], style: style.markerIndex, floorColor: style.color });
      }
    }
    this.markerIndex.drawAll(markerIndexData.length, (renderer, variant) => (variant === null ? renderer.clear() : renderer.render(markerIndexData[variant])));

    // Navigation markers (GitHub issue #1137) share the marker index layers; they are global, never per zone.
    const navigationInput: Omit<NavigationInput, "settings"> = {
      nodes: state.nodes, edges: state.edges, floorNodeById: nodeById, cfg,
      start: rawEndpoints.start, finish: rawEndpoints.finish, floorStart: effStart, floorFinish: effFinish, floorEdges: edges,
      activeFloorIndex, teleportEdges: layout.teleportEdges, verticalMarkers: layout.verticalMarkers, verticalStyle,
      connectorLeaves: settings.navigation.mode === "edge" ? this.teleports.renderers.flatMap((renderer) => renderer.getConnectorLeaves()) : undefined,
      edgeObstacles: settings.navigation.mode === "edge" && settings.navigation.positioning === "adaptive"
        ? [...oneWayObstacles, ...alignmentMarkObstacles(state, "vector_by_corridors"), ...conditionObstacles(conditionDrawables, settings.scenarioConditions.doorThickness), ...this.teleports.renderers.flatMap((renderer) => renderer.getConnectorObstacles())]
        : undefined,
      // Contour corridors do not always run through the cell center; the miter join and the legacy lines start at it.
      lineAnchors: settings.navigation.mode !== "none" && settings.renderStyle === "contour" && settings.join !== "miter"
        ? this.lineAnchors(nodeById, this.geometryCache.segments, cfg, settings)
        : undefined,
    };
    const drawNavigation = (navigationSettings: NavigationSettings): NavigationRenderData | null => {
      const navigation = computeNavigationData({ ...navigationInput, settings: { ...settings, navigation: navigationSettings } });
      const data: NavigationRenderData | null = navigation ? { labels: navigation.labels, style: navigationSettings, floorColor: settings.color } : null;
      this.navigation.render(data ?? { labels: [], style: navigationSettings, floorColor: settings.color });
      return data;
    };
    // Labels are not rebuilt while a connector is dragged: they stay in place and are redrawn on release (GitHub issue #1149).
    const scenarioData: ScenarioNodeEventRenderData = {
      markers: scenarioDrawables.map((drawable, i) => ({ ...drawable, marker: layout.eventMarkers[i] })),
      floorColor: settings.color, scaler,
      callout: { width: settings.scenarioNodeEvents.passage.lineWidth, cornerStyle: settings.scenarioNodeEvents.passage.cornerStyle, colorOf: (drawable) => scenarioCalloutColor(drawable, settings.scenarioNodeEvents.passage) },
    };
    this.scenarioNodeEvents.render(scenarioData);
    // A door is a wall across the corridor; a plate stands on the corridor itself, with no wall under it.
    const conditionData: ScenarioConditionRenderData = {
      drawables: conditionDrawables, style: settings.scenarioConditions, floorColor: settings.color,
      wall: { color: settings.color, width: settings.oneWayThickness, cap: settings.join === "miter" ? "square" : "round", join: settings.join === "miter" ? "miter" : "round", plateWall: false },
    };
    this.scenarioConditions.render(conditionData);
    const navigationDeferred = this.navigationDeferral.begin(state.teleportConnectorDragging);
    const navigationData = navigationDeferred ? null : drawNavigation(settings.navigation);

    // A vertical connection belongs to the cell of its node.
    const verticalData = variants.list.map((style, variant) => ({
      markers: verticalOf(variant),
      style: buildVerticalConnectionStyle(style, style.color),
      scaler,
      // Vertical-passage markers navigate to their target floor on the export canvas (GitHub
      // issue #478) - always-on, same as `GenerationRenderer`'s read-only canvas.
      interactive: true,
      // Elevator floor badges keep clear of the index plates drawn above the markers (GitHub issue #964).
      badgeObstacles: markerIndexPlates,
    }));
    this.verticalConnections.drawAll(verticalData.length, (renderer, variant) => renderer.render(variant === null ? { ...verticalData[0], markers: [] } : verticalData[variant]));
    // A glued face cuts the plates and badges; what they lose is drawn on the other side (GitHub issue #981).
    const glued = this.updateSeamTrim(state, nodes);
    const renderSeamCopies = (navigation: NavigationRenderData | null): void => this.seamCopies.render(cfg, glued ? verticalData.flatMap((vertical, variant) => buildSeamCopySources({ markerIndex: markerIndexData[variant] ?? null, navigation: variant === 0 ? navigation : null, vertical, waypoints: variant === 0 ? waypointData : null, scenarioNodeEvents: variant === 0 ? scenarioData : null, scenarioConditions: variant === 0 ? conditionData : null, eraseGaps: this.erase })) : []);
    if (!navigationDeferred) renderSeamCopies(navigationData);
    this.navigationPreviewed = false;
    this.navigationPreview = (navigationSettings) => renderSeamCopies(drawNavigation(navigationSettings));

    this.floorLabel.render(
      settings.floorLabel,
      floorLabelPosition(settings.floorLabel, state.activeFloorId, exactCellBounds(nodes, cfg), cfg),
      activeFloorIndex,
      state.floors.length,
      settings.color,
      state.floors[activeFloorIndex]?.title,
    );

    this.renderWarningHighlight(state);
  }

  /** Masks the marker index plates and vertical markers at the glued faces of the active floor (GitHub issue #981);
   *  the same mask as "Vector by walls" (`trimMaskPolygons`). No mask without glues. Returns whether the floor has any. */
  private updateSeamTrim(state: ReturnType<typeof useMazeStore.getState>, nodes: NodeDto[]): boolean {
    const cfg = state.activeFieldConfig;
    if (getSeamModel(cfg).isEmpty) {
      for (const { mask, target } of this.seamTrimMasks) {
        target.mask = null;
        mask.clear();
      }
      this.seamTrimInputs = null;
      return false;
    }
    const inputs = { nodes: state.nodes, floorId: state.activeFloorId, cfg, topology: state.floorTopology?.[state.activeFloorId] };
    const previous = this.seamTrimInputs;
    if (!previous || previous.nodes !== inputs.nodes || previous.floorId !== inputs.floorId || previous.cfg !== inputs.cfg || previous.topology !== inputs.topology) {
      const bounds = exactCellBounds(nodes, cfg);
      const span = Math.max(bounds.maxX - bounds.minX, bounds.maxY - bounds.minY, 1);
      const cells = nodes.map((node): [number, number] => [node.x, node.y]);
      for (const { mask } of this.seamTrimMasks) drawTrimMask(mask, cells, cfg, span + 512);
      this.seamTrimInputs = inputs;
    }
    for (const { mask, target } of this.seamTrimMasks) target.mask = mask;
    return true;
  }

  /** Draws every split point's own corridor lines (GitHub issue #314) — each node's connector
   *  (`SplitPassage.connectors`, built by `buildSplitPassages`/`splitFaceLayout.ts`, same geometry
   *  the "Vector by walls" split-junction reading uses) as a colored line in that node's own
   *  identity color, at half the ordinary corridor's own `thickness` (a split connector reads as a
   *  thinner sub-passage sharing a tile with its sibling nodes, not a full corridor in its own
   *  right), with a chevron-row one-way indicator (same `drawOneWayChevronRow` the plain corridor
   *  segments use, GitHub issue #312) on a directed connector. There is no wall segment to divide a
   *  shared face into per-node shares in this render mode — a split tile has no walls at all — so
   *  only `passages[*].connectors` are drawn, never `wallSegments`.
   *
   *  A recognized degree-4 "bridge"/"diagonal" topology (`SplitSpecialShapeKind`) draws its own
   *  dedicated shape instead of the two nodes' generic connector reading, when `splitSpecialShapes`
   *  is on, at full corridor thickness (same as an ordinary corridor, not halved) and in the render
   *  mode's own plain corridor color (`settings.color`), never a node's own identity color — same
   *  "neutral, doesn't belong to one node" convention `SplitJunctionRenderer`'s wall-mode special
   *  shapes already use: `"bridge"` draws the through corridor (node 0) as a plain straight line
   *  underneath, uninterrupted, with the cross corridor (node 1) drawn on top of it and a
   *  background-colored gap (`splitGapWidth`) cut into the *cross* line itself where it crosses the
   *  through corridor — the through line itself draws underneath, uninterrupted; "diagonal" draws each
   *  node's own connector as an arc bowed away from the tile's own `corner0`-`corner1` diagonal
   *  (`splitDiagonalBowAmount`) instead of a
   *  straight line, so the two nodes' lines don't visually cross at the tile center. */
  private drawSplitPassagesThroughLineMatch(a: { x: number; y: number }, b: { x: number; y: number }): boolean {
    return Math.abs(a.x - b.x) < 1e-6 && Math.abs(a.y - b.y) < 1e-6;
  }

  /** Returns split passages in their normal order, except when a special divider explicitly marks
   *  one node as the visual top layer. The marker is stored as a node index because Cairo's
   *  canonical face numbers are not the same thing as the order in which split nodes happen to
   *  be supplied. */
  private orderSpecialDiagonalPassages(passages: SplitPassage[], topNodeIndex?: number): SplitPassage[] {
    if (topNodeIndex === undefined) return passages;
    const top = passages.find((passage) => passage.nodeIndex === topNodeIndex);
    if (!top) return passages;
    return [...passages.filter((passage) => passage !== top), top];
  }

  /** Draws the corridor network as per-cell tiles (GitHub issue #736) via `corridorTiles`, picking
   *  one of three tile shapes:
   *  - **Contour, round join** (GitHub issues #493, #726): one filled shape per tile
   *    (`buildCorridorContourInstances`), each shaped only from its own passages — a ribbon from every
   *    passage's face to a shared target point, joined around it with corners rounded to
   *    `settings.junctionRadius`. Adjacent tiles draw mirror borders on the shared face.
   *  - **Miter join, either rendering mode**: straight `butt` lines from the cell centre with a
   *    miter join, a square cap at a dead end and `computeMiterJunctionPatch` wedges at a junction of
   *    3+ lines (GitHub issue #443 follow-up) — a `"square"` cap would protrude past neighbors at a
   *    non-perpendicular junction (`traceCorridorLineTile`).
   *  - **Legacy line, round join** (GitHub issue #510): straight `butt` lines plus a centre disc.
   *  Line tiles split every centre-to-centre segment at its midpoint, so they draw exactly what the
   *  former chained-path stroke drew. Tiles are rebuilt only when the segments or shape settings
   *  change, and then only the cells whose shape changed (`CorridorTileLayer.update`); the color
   *  is a tint. */
  private updateCorridorTiles(variants: ZoneVariants<VectorByCorridorsSettings>, segments: CorridorSegment[], variantOf: (cellId: string | number) => number, cellVariants: ReadonlyMap<string, number>, navEdgeOfCell: () => NavEdgeCells): void {
    const geometries = variants.list.map((settings) => {
      const kind = settings.join === "miter" ? "miter" : settings.renderStyle === "contour" ? "contour" : "round_line";
      return { kind, width: kind === "contour" ? this.contourWidth(settings) : settings.thickness, junctionRadius: settings.junctionRadius } as const;
    });
    const shapeKeys = geometries.map((g) => `${g.kind}/${g.width}/${g.kind === "contour" ? g.junctionRadius : 0}`);
    // Variants sharing a shape (a zone that only recolours) count as one, so a colour-only edit keeps the built tiles.
    const assignment = variants.list.length > 1 ? [...cellVariants.values()].map((variant) => shapeKeys.indexOf(shapeKeys[variant])).join(",") : "";
    const signature = `${[...new Set(shapeKeys)].join("|")}#${assignment}`;
    const inputs = this.corridorTileInputs;
    if (!inputs || inputs.segments !== segments || inputs.signature !== signature) {
      type Tile = CorridorTileInstance & { draw: (context: GraphicsContext) => void };
      const tiles: Tile[] = [];
      const colorIndex = new Set<string | number>();
      geometries.forEach((geometry, index) => {
        const { kind, width, junctionRadius } = geometry;
        const owns = (cellId: string | number) => variants.list.length === 1 || variantOf(cellId) === index;
        if (kind === "contour") {
          // Keys carry the half-width and radius, so the cache stays valid across settings; it only
          // needs a bound against unbounded growth while a slider is dragged.
          if (this.contourShapeCache.size > 4096) this.contourShapeCache.clear();
          for (const instance of buildCorridorContourInstances(segments, width, junctionRadius, this.contourShapeCache)) {
            if (!owns(instance.cellId)) continue;
            colorIndex.add(instance.cellId);
            tiles.push({
              cellId: instance.cellId, key: instance.key, offset: instance.offset,
              draw: (context) => { traceCorridorContour(context, [instance.shape]); context.fill(0xffffff); },
            });
          }
        } else {
          const join = kind === "miter" ? "miter" : "round";
          for (const tile of buildCorridorLineTiles(segments, width, join)) {
            if (!owns(tile.cellId)) continue;
            colorIndex.add(tile.cellId);
            tiles.push({ cellId: tile.cellId, key: tile.key, offset: tile.offset, draw: (context) => traceCorridorLineTile(context, tile.ports, width, join) });
          }
        }
      });
      this.corridorTiles.update(tiles, (tile, context) => tile.draw(context));
      this.corridorTileInputs = { segments, signature };
      this.corridorTileCells = colorIndex;
    }
    // `per_segment`: the cells inside one navigation edge share the edge's color; the ends of an edge (forks, dead ends) and
    // cells outside any edge take their own, numbered after the edges.
    const navEdges = variants.list.some((settings) => settings.randomCorridorColorMode === "per_segment") ? navEdgeOfCell() : EMPTY_NAV_EDGES;
    const cellHues = variants.list.some((settings) => settings.randomCorridorColorMode !== "off") ? this.cellHueFractions(segments) : EMPTY_CELL_HUES;
    const colorOf = (cellId: string | number): number => {
      const settings = variants.list[variantOf(cellId)];
      if (settings.randomCorridorColorMode === "off" || !this.corridorTileCells.has(cellId)) return settings.color;
      const edge = settings.randomCorridorColorMode === "per_segment" ? navEdges.byCell.get(String(cellId)) : undefined;
      const fraction = edge !== undefined ? navEdges.hues[edge] : cellHues.get(cellId) ?? 0;
      return randomColorAt({ prototype: settings.randomColorPrototype, hueMin: settings.randomHueMin, hueMax: settings.randomHueMax }, fraction);
    };
    this.corridorTiles.setTintBy(colorOf);
    this.tileColorOf = colorOf;
    // Where a corridor meets a split cell: the face midpoint and the neighbouring cell's tile, which gives a split passage its color.
    this.splitFaceNeighbours = segments
      .filter((segment) => segment.v1TouchesSplit)
      .map((segment) => ({ x: segment.v1.x, y: segment.v1.y, cellId: Math.round(segment.v0.x * 1e6) + "," + Math.round(segment.v0.y * 1e6) }));
  }

  /** The corridor face (a face midpoint with a corridor tile across it) nearest to `point`, with its squared distance. */
  private nearestSplitFace(point: { x: number; y: number }): { cellId: string; distance: number } | null {
    let best: { cellId: string; distance: number } | null = null;
    for (const face of this.splitFaceNeighbours) {
      const distance = (face.x - point.x) ** 2 + (face.y - point.y) ** 2;
      if (!best || distance < best.distance) best = { cellId: face.cellId, distance };
    }
    return best;
  }

  /** The color of the split passage ending at `point` on a face: the random corridor color of the cell across that face (GitHub issue #1171),
   *  or the plain corridor color while the random color is off. */
  private splitFaceColor(settings: VectorByCorridorsSettings, point: { x: number; y: number } | undefined): number {
    if (settings.randomCorridorColorMode === "off" || !point || !this.tileColorOf) return settings.color;
    const face = this.nearestSplitFace(point);
    return face ? this.tileColorOf(face.cellId) : settings.color;
  }

  /** The color of the split passage nearest to `point`: the passage whose connector line or share line passes closest. */
  private splitPassageColorAt(settings: VectorByCorridorsSettings, point: { x: number; y: number }): number {
    let best: SplitPassage | null = null;
    let bestDistance = Infinity;
    const distanceToSegment = (a: { x: number; y: number }, b: { x: number; y: number }): number => {
      const dx = b.x - a.x, dy = b.y - a.y;
      const t = Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / ((dx * dx + dy * dy) || 1)));
      return Math.hypot(point.x - (a.x + t * dx), point.y - (a.y + t * dy));
    };
    for (const passage of this.geometryCache?.splitFor(settings.thickness).passages ?? []) {
      const distance = Math.min(
        ...passage.connectors.map((connector) => distanceToSegment(connector.from, connector.to)),
        ...passage.wallSegments.map((segment) => distanceToSegment(passage.center, segment.center)),
      );
      if (distance < bestDistance) { best = passage; bestDistance = distance; }
    }
    return best ? this.splitPassageColor(settings, best) : settings.color;
  }

  /** A split node's passage takes the color of the corridor it really connects to: of its shares, the one lying on a corridor face
   *  (a share on a wall face is far from every such face), so the passage and that corridor are one color. */
  private splitPassageColor(settings: VectorByCorridorsSettings, passage: SplitPassage): number {
    if (settings.randomCorridorColorMode === "off" || !this.tileColorOf) return settings.color;
    let best: { cellId: string; distance: number } | null = null;
    for (const segment of passage.wallSegments) {
      const face = this.nearestSplitFace(segment.center);
      if (face && (!best || face.distance < best.distance)) best = face;
    }
    return best ? this.tileColorOf(best.cellId) : settings.color;
  }

  private drawSplitPassages(settings: VectorByCorridorsSettings, passages: SplitPassage[], specialShapes: SplitSpecialShape[], cfg: FieldConfig): void {
    passages = passages.filter((passage) => !isHiddenSpecialMirror(passage, settings.splitSpecialShapes));
    if (settings.renderStyle === "legacy_line") {
      this.drawSplitPassagesLegacy(settings, passages, specialShapes, cfg);
      return;
    }
    this.drawSplitPassagesContour(settings, passages, specialShapes, cfg);
  }

  /** Shared per-call setup for both split-passage renderers (GitHub issue #510): resets the clip
   *  scratch, builds the `clipViewAt`/`drawConnectorLine`/one-way helpers, and draws every plain
   *  (non-special) connector — the part that was always byte-identical between `"contour"` and
   *  `"legacy_line"` mode. Returns the closures the mode-specific special-shape blocks need, plus
   *  `useSpecial` (the caller returns early when it's off). This is boilerplate + the plain-connector
   *  pass, not special-shape geometry — the two modes' special-shape drawing stays fully separate,
   *  as GitHub issue #510 requires.
   *
   *  No mask on either view (GitHub issue #314 follow-up, see `splitShapesLayer`'s own doc comment
   *  for why) — `clipView`'s own geometry is already cut exactly to the tile's face boundaries, and
   *  `gapView`'s own draw sites clamp their patch's length/width numerically to the tile's own
   *  half-size instead. `gapView` added before `clipView` (both per-call, into the same
   *  `splitShapesLayer`) so *this node's own* patch sits directly under *this node's own* line —
   *  the gap patch is a background-colored cut, not an overlay, so it needs to stay under the line
   *  it's meant to interrupt; the next `clipViewAt()` call's own pair then layers on top of that,
   *  never one global "all patches, then all lines" pass across every node. */
  private setupSplitPassageDraw(settings: VectorByCorridorsSettings, passages: SplitPassage[], specialShapes: SplitSpecialShape[]): {
    clipViewAt: () => SplitClipViews;
    drawConnectorLine: SplitConnectorLine;
    oneWayStyle: SplitOneWayStyle;
    oneWayLengthPx: number;
    useSpecial: boolean;
    bridgeUnderlayPassages: SplitPassage[];
  } {
    const clipViewAt = (): { clipView: Graphics; gapView: Graphics } => {
      const gapView = new Graphics();
      if (this.erase) gapView.blendMode = "erase";
      this.splitShapesLayer.addChild(gapView);
      this.splitClipScratch.push(gapView);

      const clipView = new Graphics();
      this.splitShapesLayer.addChild(clipView);
      this.splitClipScratch.push(clipView);
      return { clipView, gapView };
    };

    const cap = settings.join === "miter" ? ("square" as const) : ("round" as const);
    const oneWayFullWidth = settings.oneWayWidth * settings.thickness;
    const oneWayLengthPx = settings.oneWayLength * oneWayFullWidth;
    const oneWayStyle = {
      color: settings.oneWayColor,
      thickness: settings.oneWayThickness,
      width: oneWayFullWidth / 2,
      join: settings.oneWayJoin,
      cap: settings.oneWayJoin === "miter" ? ("square" as const) : ("round" as const),
    };

    const drawConnectorLine = (from: { x: number; y: number }, to: { x: number; y: number }, color: number, oneWayOut: boolean | undefined, width: number = settings.thickness, target: Graphics = this.splitSurface.ink(), capOverride?: "butt" | "round" | "square"): void => {
      target.moveTo(from.x, from.y).lineTo(to.x, to.y).stroke({ width, color, cap: capOverride ?? cap, join: settings.join });
      if (oneWayOut === undefined) return;
      const dx = to.x - from.x, dy = to.y - from.y;
      const len = Math.hypot(dx, dy) || 1;
      const dir = oneWayOut ? 1 : -1;
      const cx = (from.x + to.x) / 2, cy = (from.y + to.y) / 2;
      drawOneWayChevronRow(target, cx, cy, (dx / len) * dir, (dy / len) * dir, settings.oneWayCount, oneWayLengthPx, settings.oneWayGap, oneWayStyle);
    };

    const useSpecial = settings.splitSpecialShapes;

    // Special-shape points draw their own dedicated geometry in the caller, bypassing this loop
    // entirely for that point's own connectors. A Cairo 2x3 bridge keeps the other node's fork
    // as a separate ordinary-corridor underlay, selected below and rendered by the mode-specific
    // caller before the bridge deck is layered on top.
    const specialPointKeys = new Set(useSpecial ? specialShapes.map((s) => s.pointKey) : []);
    const bridgeUnderlayPointKeys = new Set(
      useSpecial
        ? specialShapes.filter((shape) => shape.kind === "bridge" && !shape.throughLine).map((shape) => shape.pointKey)
        : [],
    );

    const pointOnFace = (
      point: { x: number; y: number },
      face: { v0: { x: number; y: number }; v1: { x: number; y: number } },
    ): boolean => {
      const dx = face.v1.x - face.v0.x;
      const dy = face.v1.y - face.v0.y;
      const lengthSquared = dx * dx + dy * dy;
      if (lengthSquared <= 1e-12) return Math.hypot(point.x - face.v0.x, point.y - face.v0.y) <= 1e-6;
      const t = ((point.x - face.v0.x) * dx + (point.y - face.v0.y) * dy) / lengthSquared;
      if (t < -1e-6 || t > 1 + 1e-6) return false;
      return Math.abs((point.x - face.v0.x) * dy - (point.y - face.v0.y) * dx) <= 1e-6 * Math.sqrt(lengthSquared);
    };

    const isBridgePassage = (passage: SplitPassage, shapesAtPoint: SplitSpecialShape[]): boolean => {
      if (passage.wallSegments.length === 0) return false;
      const bridgeFaces = shapesAtPoint
        .filter((shape): shape is Extract<SplitSpecialShape, { kind: "bridge" }> => shape.kind === "bridge")
        .flatMap((shape) => shape.crossFaces);
      return bridgeFaces.length > 0 && passage.wallSegments.every((segment) =>
        bridgeFaces.some((face) => pointOnFace(segment.center, face)));
    };

    const bridgeUnderlayPassages = passages.filter((passage) => {
      if (!bridgeUnderlayPointKeys.has(passage.pointKey)) return false;
      const shapesAtPoint = specialShapes.filter((shape) => shape.pointKey === passage.pointKey);
      return !isBridgePassage(passage, shapesAtPoint);
    });

    // Plain (non-special) connectors draw at half the ordinary corridor's own thickness (GitHub
    // issue #314 follow-up) — a split connector reads as a thinner "sub-passage" sharing a tile
    // with its sibling nodes, not a full corridor in its own right; special-shape geometry
    // (bridge/diagonal) stays at full thickness, same as an ordinary corridor.
    const plainConnectorWidth = settings.thickness / 2;

    // Every face share draws its own straight line to the point's own center (GitHub issue #314
    // follow-up) — never `connectors`' hub fan-out or 2-share straightening, both wall-geometry
    // concerns with nothing to divide/separate on a corridor tile with no walls at all.
    for (const passage of passages) {
      if (specialPointKeys.has(passage.pointKey)) continue;
      for (const seg of passage.wallSegments) {
        const color = seg.isUndefined ? disabledOfNumber(passage.color) : passage.color;
        drawConnectorLine(passage.center, seg.center, color, seg.oneWayOut, plainConnectorWidth);
      }
    }

    return { clipViewAt, drawConnectorLine, oneWayStyle, oneWayLengthPx, useSpecial, bridgeUnderlayPassages };
  }

  /** Converts the Cairo bridge's ordinary three-face split passage into the same per-cell
   *  contour input used by a normal corridor junction. The resulting tile is drawn on the shared
   *  corridor layer; the bridge's own dedicated layer is appended afterwards and therefore sits
   *  above it. */
  private bridgeUnderlaySegments(passage: SplitPassage, cfg: FieldConfig): CorridorSegment[] {
    const cellVertices = this.splitCellVertices(passage.pointKey, cfg);
    return passage.wallSegments.map((segment) => {
      const dx = segment.v1.x - segment.v0.x;
      const dy = segment.v1.y - segment.v0.y;
      const length = Math.hypot(dx, dy) || 1;
      let faceNormal = { x: -dy / length, y: dx / length };
      const fromCentre = { x: segment.center.x - passage.center.x, y: segment.center.y - passage.center.y };
      if (faceNormal.x * fromCentre.x + faceNormal.y * fromCentre.y < 0) {
        faceNormal = { x: -faceNormal.x, y: -faceNormal.y };
      }
      return {
        v0: passage.center,
        v1: segment.center,
        faceMidpoint: segment.center,
        faceNormal,
        faceLength: length,
        cellVertices0: cellVertices,
        fromNode: passage.nodeIndex ?? -1,
        toNode: passage.nodeIndex ?? -1,
        v1TouchesSplit: true,
      };
    });
  }

  private drawBridgeUnderlayContour(settings: VectorByCorridorsSettings, passages: SplitPassage[], cfg: FieldConfig): void {
    for (const passage of passages) {
      const segments = this.bridgeUnderlaySegments(passage, cfg);
      if (segments.length === 0) continue;
      const contour = buildCorridorContour(segments, this.contourWidth(settings), settings.junctionRadius);
      if (contour.length === 0) continue;
      traceCorridorContour(this.splitSurface.ink(), contour);
      this.splitSurface.ink().fill(this.splitPassageColor(settings, passage));
    }
  }

  /** Under random corridor colors a bridge line ends square at the cell face, so a round cap never spills into a neighbour of another color (GitHub issue #1171). */
  private bridgeLineCap(settings: VectorByCorridorsSettings): "butt" | undefined {
    return settings.randomCorridorColorMode === "off" ? undefined : "butt";
  }

  private drawBridgeUnderlayLines(
    settings: VectorByCorridorsSettings,
    passages: SplitPassage[],
    drawConnectorLine: ReturnType<VectorByCorridorsRenderer["setupSplitPassageDraw"]>["drawConnectorLine"],
  ): void {
    for (const passage of passages) {
      for (const segment of passage.wallSegments) {
        const color = segment.isUndefined ? disabledOfNumber(passage.color) : this.splitPassageColor(settings, passage);
        drawConnectorLine(passage.center, segment.center, color, segment.oneWayOut, settings.thickness, this.splitSurface.ink(), this.bridgeLineCap(settings));
        // The butt cap leaves the line's centre end square: round it off so the lines of one passage still join smoothly.
        if (this.bridgeLineCap(settings)) this.splitSurface.ink().circle(passage.center.x, passage.center.y, settings.thickness / 2).fill(color);
      }
    }
  }

  /** Draws one bridge's shared through/cross geometry. Both render styles use the same layer
   *  order and the same cell-clipped gap; only the ordinary fork underlay differs by style. */
  private drawBridgeSpecialShape(
    settings: VectorByCorridorsSettings,
    shape: Extract<SplitSpecialShape, { kind: "bridge" }>,
    cfg: FieldConfig,
    clipViewAt: () => SplitClipViews,
    drawConnectorLine: SplitConnectorLine,
    throughDrawnForPoint: Set<string>,
  ): void {
    const crossMid0 = { x: (shape.crossFaces[0].v0.x + shape.crossFaces[0].v1.x) / 2, y: (shape.crossFaces[0].v0.y + shape.crossFaces[0].v1.y) / 2 };
    const crossMid1 = { x: (shape.crossFaces[1].v0.x + shape.crossFaces[1].v1.x) / 2, y: (shape.crossFaces[1].v0.y + shape.crossFaces[1].v1.y) / 2 };
    const bridgeCellVertices = this.splitCellVertices(shape.pointKey, cfg, [
      crossMid0,
      crossMid1,
      { x: (crossMid0.x + crossMid1.x) / 2, y: (crossMid0.y + crossMid1.y) / 2 },
      ...(shape.throughLine ?? []),
    ]);

    if (shape.throughLine && !throughDrawnForPoint.has(shape.pointKey)) {
      throughDrawnForPoint.add(shape.pointKey);
      const [throughFrom, throughTo] = shape.throughLine;
      const { clipView: throughClipView } = clipViewAt();
      drawConnectorLine(throughFrom, throughTo, this.splitFaceColor(settings, throughFrom), undefined, settings.thickness, throughClipView, this.bridgeLineCap(settings));
    }

    const crossViews = clipViewAt();
    if (settings.splitGapWidth > 0) {
      const gridInset = 0.5 / (this.viewport.scale || 1);
      const dx = crossMid1.x - crossMid0.x, dy = crossMid1.y - crossMid0.y;
      const len = Math.hypot(dx, dy) || 1;
      const ux = dx / len, uy = dy / len;
      const half = Math.max(0, len / 2 - gridInset);
      const gapWidth = Math.min(settings.thickness + 2 * settings.splitGapWidth, TILE_SIZE - 2 * gridInset);
      const gapFrom = {
        x: (crossMid0.x + crossMid1.x) / 2 - ux * half,
        y: (crossMid0.y + crossMid1.y) / 2 - uy * half,
      };
      const gapTo = {
        x: (crossMid0.x + crossMid1.x) / 2 + ux * half,
        y: (crossMid0.y + crossMid1.y) / 2 + uy * half,
      };
      const clippedGap = bridgeCellVertices
        ? clipStrokeToConvexPolygon(crossMid0, crossMid1, gapWidth, bridgeCellVertices, gridInset)
        : null;
      if (clippedGap) {
        crossViews.gapView.poly(clippedGap.flatMap((point) => [point.x, point.y])).fill(settings.background);
      } else if (!bridgeCellVertices) {
        crossViews.gapView
          .moveTo(gapFrom.x, gapFrom.y)
          .lineTo(gapTo.x, gapTo.y)
          .stroke({ width: gapWidth, color: settings.background, cap: "butt", join: settings.join });
      }
    }

    drawConnectorLine(crossMid0, crossMid1, this.splitFaceColor(settings, crossMid0), undefined, settings.thickness, crossViews.clipView, this.bridgeLineCap(settings));
  }

  /** `"contour"` mode's own special-shape drawing (GitHub issue #493/#509) — draws recognized
   *  degree-4 "bridge"/"diagonal" topologies via `buildCorridorContour`/`traceCorridorContour`
   *  where `join === "round"`. Independent of `drawSplitPassagesLegacy`'s special-shape block — see
   *  GitHub issue #510's own "no shared logic between render styles" requirement (the shared
   *  `setupSplitPassageDraw` above is boilerplate + the plain-connector pass, not special-shape
   *  geometry). */
  private splitCellVertices(pointKey: string, cfg: FieldConfig, referencePoints: { x: number; y: number }[] = []): { x: number; y: number }[] | undefined {
    const [x, y] = pointKey.split(",").map(Number);
    const vertices = Number.isFinite(x) && Number.isFinite(y) ? getCellVertices(x, y, cfg) ?? undefined : undefined;
    if (!vertices || referencePoints.length === 0) return vertices;
    // A malformed/mismatched synthetic shape must not be clipped against an unrelated cell;
    // returning undefined preserves the renderer's established fallback in that case.
    const isStrictlyInside = (point: { x: number; y: number }) => pointInPolygon(point, vertices) && vertices.every((vertex, index) => {
      const next = vertices[(index + 1) % vertices.length];
      return Math.abs((next.x - vertex.x) * (point.y - vertex.y) - (next.y - vertex.y) * (point.x - vertex.x)) > 1e-6;
    });
    if (!referencePoints.some(isStrictlyInside)) return undefined;
    return vertices;
  }

  /** Finds the face axis nearest a split connector endpoint. Both split render styles need the
   *  same axis to cut the ribbon end flush with the ordinary corridor segment. */
  private faceDirectionAt(passage: SplitPassage, point: SplitPoint): SplitPoint {
    let best: (typeof passage.wallSegments)[number] | null = null;
    let bestDistance = Infinity;
    for (const segment of passage.wallSegments) {
      const dx = segment.v1.x - segment.v0.x;
      const dy = segment.v1.y - segment.v0.y;
      const length = Math.hypot(dx, dy) || 1;
      const t = Math.max(0, Math.min(1, ((point.x - segment.v0.x) * dx + (point.y - segment.v0.y) * dy) / (length * length)));
      const projected = { x: segment.v0.x + dx * t, y: segment.v0.y + dy * t };
      const distance = Math.hypot(point.x - projected.x, point.y - projected.y);
      if (distance < bestDistance) {
        bestDistance = distance;
        best = segment;
      }
    }
    return best ? { x: best.v1.x - best.v0.x, y: best.v1.y - best.v0.y } : { x: 1, y: 0 };
  }

  private drawSplitPassagesContour(settings: VectorByCorridorsSettings, passages: SplitPassage[], specialShapes: SplitSpecialShape[], cfg: FieldConfig): void {
    const { clipViewAt, drawConnectorLine, oneWayStyle, oneWayLengthPx, useSpecial, bridgeUnderlayPassages } = this.setupSplitPassageDraw(settings, passages, specialShapes);

    if (!useSpecial) return;
    // The universal contour engine draws only the round join; miter keeps plain connector lines.
    if (settings.join === "round") this.drawBridgeUnderlayContour(settings, bridgeUnderlayPassages, cfg);
    else this.drawBridgeUnderlayLines(settings, bridgeUnderlayPassages, drawConnectorLine);

    // A point recognized as `"hex_triple_bridge"`/`"hex_triple_corridor"` (GitHub issue #319)
    // emits 2 special-shape entries sharing the same `pointKey` (the third node's own "through"
    // corridor is common context for both, not a separate entry of its own) — drawn only once per
    // point, on the first entry that carries it (`shape.throughLine`/`"diagonal"`'s own optional
    // `throughLine`), so the second entry doesn't redraw the exact same line on top of itself.
    const throughDrawnForPoint = new Set<string>();
    // Same dedup for the diagonal-ribbon block below (GitHub issue #319's `"hex_triple_corridor"`
    // and, in principle, any future multi-entry `"diagonal"` point) — `nodePassages` already
    // includes every node sharing this `pointKey`, not just the two faces this one shape entry
    // describes, so drawing it once per *entry* would redraw every node's own ribbon once per entry
    // sharing the point instead of once total.
    const diagonalRibbonDrawnForPoint = new Set<string>();

    for (const shape of specialShapes) {
      if (shape.kind === "diagonal" && shape.dividerJunctions) {
        const nodePassages = passages.filter((passage) => passage.pointKey === shape.pointKey);
        const cellVertices = settings.join === "round" ? this.splitCellVertices(shape.pointKey, cfg) : undefined;
        nodePassages.forEach((passage, nodeIndex) => {
          const junction = shape.dividerJunctions?.[nodeIndex];
          if (!junction) return;
          for (const segment of passage.wallSegments) {
            if (settings.join === "round") {
              const outerContourSegments = passage.wallSegments.map((other) => ({
                v0: passage.center,
                v1: other.center,
                cellVertices0: cellVertices,
                v1TouchesSplit: true,
              }));
              const orderedOuter = outerContourSegments
                .map((other) => ({ other, angle: Math.atan2(other.v1.y - passage.center.y, other.v1.x - passage.center.x) }))
                .sort((a, b) => a.angle - b.angle);
              let outerTurn: typeof outerContourSegments = [];
              if (orderedOuter.length >= 3) {
                let widestGap = -1;
                let widestIndex = 0;
                for (let i = 0; i < orderedOuter.length; i++) {
                  const next = i + 1 < orderedOuter.length ? orderedOuter[i + 1].angle : orderedOuter[0].angle + Math.PI * 2;
                  const gap = next - orderedOuter[i].angle;
                  if (gap > widestGap) {
                    widestGap = gap;
                    widestIndex = i;
                  }
                }
                outerTurn = [
                  orderedOuter[widestIndex].other,
                  orderedOuter[(widestIndex + 1) % orderedOuter.length].other,
                ];
              }
              // Match the established diagonal-ribbon treatment: draw a wider background pass
              // first, then the colored arc on top. The underlay belongs to the outer arc only;
              // the inner junction contour must remain untouched.
              if (settings.splitGapWidth > 0 && outerTurn.length === 2) {
                const gridInset = 0.5 / (this.viewport.scale || 1);
                const gapWidth = Math.min(settings.thickness + 2 * settings.splitGapWidth, TILE_SIZE - 2 * gridInset);
                const gap = this.splitSurface.gap();
                traceCorridorContour(gap, buildCorridorContour(outerTurn, gapWidth, settings.junctionRadius));
                gap.fill(settings.background);
              }
              traceCorridorContour(this.splitSurface.ink(), buildCorridorContour(outerContourSegments, this.contourWidth(settings), settings.junctionRadius));
              this.splitSurface.ink().fill(this.splitPassageColor(settings, passage));
              if (outerTurn.length === 2) {
                traceCorridorContour(this.splitSurface.ink(), buildCorridorContour(outerTurn, this.contourWidth(settings), settings.junctionRadius));
                this.splitSurface.ink().fill(this.splitPassageColor(settings, passage));
              }
              break;
            }
            // Miter join from here on: the round join drew the whole node above and broke out.
            drawConnectorLine(junction, segment.center, this.splitPassageColor(settings, passage), segment.oneWayOut, settings.thickness, this.splitSurface.ink(), "butt");

            // Patch the seam between this angled split ray and the ordinary corridor continuing
            // beyond the hex face. Both strokes are butt-cut at `segment.center`; the two-ray
            // miter patch closes the resulting corner without adding anything at the split's own
            // internal convergence point.
            const faceDx = segment.v1.x - segment.v0.x, faceDy = segment.v1.y - segment.v0.y;
            let outward = { x: -faceDy, y: faceDx };
            const fromTileCenter = {
              x: segment.center.x - passage.center.x,
              y: segment.center.y - passage.center.y,
            };
            if (outward.x * fromTileCenter.x + outward.y * fromTileCenter.y < 0) {
              outward = { x: -outward.x, y: -outward.y };
            }
            const rays: JunctionRay[] = [
              { dir: { x: junction.x - segment.center.x, y: junction.y - segment.center.y }, width: settings.thickness },
              { dir: outward, width: settings.thickness },
            ];
            const inward = {
              x: passage.center.x - segment.center.x,
              y: passage.center.y - segment.center.y,
            };
            const inwardWedge = selectInwardJunctionWedge(rays, inward);
            if (inwardWedge) {
              const wedge = inwardWedge;
              this.splitSurface.ink().moveTo(segment.center.x + wedge.points[0].x, segment.center.y + wedge.points[0].y);
              for (let i = 1; i < wedge.points.length; i++) {
                this.splitSurface.ink().lineTo(segment.center.x + wedge.points[i].x, segment.center.y + wedge.points[i].y);
              }
              this.splitSurface.ink().closePath().fill(this.splitPassageColor(settings, passage));
            }
          }
        });
      } else if (shape.kind === "bridge") {
        this.drawBridgeSpecialShape(settings, shape, cfg, clipViewAt, drawConnectorLine, throughDrawnForPoint);
        // Bridge geometry is shared by both render styles; this branch only selects the common
        // layer-ordering method above.
      } else {
        // Every node's own connector (the same straight 2-share line the generic reading would
        // draw) drawn as a ribbon, bowed outward (away from the tile's own center) instead of
        // running straight, so several nodes' ribbons don't visually cross each other right at the
        // tile center — drawn once per point (`diagonalRibbonDrawnForPoint`), not once per
        // `"diagonal"` entry, since `nodePassages` below already covers every node sharing this
        // point (GitHub issue #319: a `"hex_triple_corridor"` point has 2 `"diagonal"` entries for
        // its 2 corner-cut nodes, but only 1 ribbon pass is needed — the entry loop itself is just
        // how the shape geometry happens to be split, not how many nodes there are to draw).
        if (diagonalRibbonDrawnForPoint.has(shape.pointKey)) continue;
        diagonalRibbonDrawnForPoint.add(shape.pointKey);

        // Both nodes bow by the same `bowFrac` — `drawDiagonalConnectorRibbon`
        // itself resolves "outward" independently per node from each face's own geometry, so unlike
        // an earlier version there's no need to pick a signed `side` here (GitHub issue #314
        // follow-up: that earlier per-node sign was the actual cause of one node's ribbon bowing
        // inward while the other bowed outward instead of both consistently outward). `bowFrac` is
        // `settings.splitDiagonalBowAmount` directly (0..1), not scaled by `TILE_SIZE` — it's a
        // fraction of each long edge's own ray-intersection distance, not a raw pixel offset, so
        // `1.0` always lands the control points exactly at that intersection regardless of tile
        // size or face geometry. See `drawDiagonalConnectorRibbon`'s own doc comment for how it's
        // applied without ever moving the ribbon's own corner points off the tile-face boundary.
        // A `"hex_triple_corridor"` point's third node (the opposite-face-pair one) draws below,
        // after both ribbons, as its own dedicated 2-plain-passage straight connector — that's the
        // exact same line `computeSplitConnectors` would hand this node in `passages` too (same
        // face-midpoint endpoints), so it's excluded here by matching endpoints, not drawn a second
        // time as a bowed ribbon.
        const throughLine = shape.throughLine;
        const match = (p: { x: number; y: number }, q: { x: number; y: number }) => this.drawSplitPassagesThroughLineMatch(p, q);
        const isThroughPassage = (p: SplitPassage) =>
          !!throughLine && p.connectors.length === 1 &&
          ((match(p.connectors[0].from, throughLine[0]) && match(p.connectors[0].to, throughLine[1])) ||
            (match(p.connectors[0].from, throughLine[1]) && match(p.connectors[0].to, throughLine[0])));
        const nodePassages = this.orderSpecialDiagonalPassages(
          passages.filter((p) => p.pointKey === shape.pointKey && !isThroughPassage(p)),
          shape.topNodeIndex,
        );
        // Sharp/miter corridor style never draws this ribbon's bowed curve, regardless of
        // `bowFrac` — a curve reads as inconsistent next to a sharp-style corridor network. See
        // `drawDiagonalConnectorRibbon`'s own `sharp` param doc comment.
        const sharpRibbon = settings.join === "miter";

        // Background-colored gap frame drawn around each connector before its own trapezoid (GitHub
        // issue #314 follow-up) — same "wider background pass underneath" technique the bridge
        // shape uses, so it reads as visually separated from the grid/background around it. Clamped
        // to the tile's own size minus a grid-line inset, same reasoning as the bridge shape's own
        // `gapWidth` clamp (no mask backs this — see `splitShapesLayer`'s own doc comment for why).
        const gridInset = 0.5 / (this.viewport.scale || 1);
        const gapWidth = Math.min(settings.thickness + 2 * settings.splitGapWidth, TILE_SIZE - 2 * gridInset);
        const cellVertices = this.splitCellVertices(shape.pointKey, cfg, nodePassages.flatMap((passage) => passage.connectors.flatMap((connector) => [
          connector.from,
          connector.to,
          { x: (connector.from.x + connector.to.x) / 2, y: (connector.from.y + connector.to.y) / 2 },
        ])));

        for (const passage of nodePassages) {
          const { clipView, gapView } = clipViewAt();
          const bowFrac = shape.topNodeIndex !== undefined && passage.nodeIndex === shape.topNodeIndex
            ? Math.min(1, settings.splitDiagonalBowAmount * 0.6)
            : settings.splitDiagonalBowAmount;

          // A face's own direction at each connector endpoint (GitHub issue #314 follow-up) — the
          // endpoint's own `wallSegments[i].center` matches `connector.from`/`to` exactly (both
          // come from the same `buildSplitPassagesCore` share-center computation), so a coordinate
          // match finds the right face's `v0`-`v1` axis to cut the ribbon's own end along.
          //
          // Matched by distance to the face's own `v0`-`v1` line, not `wallSegments[i].center`
          // itself — `connector.from`/`to` come from `computeSplitConnectors`'s own unshifted face
          // *midpoint*, while `wallSegments[i].center` can be shifted off that midpoint when
          // `corridorConnectorWidth` divides the face among several nodes sharing it (see
          // `buildSplitPassagesCore`'s own `corridorConnectorWidth` doc comment) — an exact
          // coordinate match would silently miss every shifted segment and fall through to a wrong
          // fallback axis (GitHub issue #314 follow-up: the actual cause of the trapezoid degrading
          // into stray triangles).
          for (const connector of passage.connectors) {
            const mx = (connector.from.x + connector.to.x) / 2, my = (connector.from.y + connector.to.y) / 2;
            const fromFaceDir = this.faceDirectionAt(passage, connector.from);
            const toFaceDir = this.faceDirectionAt(passage, connector.to);

            // Filled ribbon instead of a stroked line (GitHub issue #314 follow-up) — a stroke's
            // own `cap`/`join` geometry couldn't be made to butt flush at `from`/`to` (a `square`
            // cap extended past the tile boundary the plain corridor stub stitches up against). A
            // filled shape has no such failure mode, and its own two short ends are cut exactly
            // along each face's own direction so they land flush against the plain corridor's own
            // segment there, unmoved by `bow`. See `drawDiagonalConnectorRibbon`'s own doc comment.
            const drawGap = settings.splitGapWidth > 0 && !sharpRibbon &&
              (shape.topNodeIndex === undefined || passage.nodeIndex === shape.topNodeIndex);
            if (drawGap) {
              const { gapFrom, gapTo, clampedGapWidth } = computeDiagonalGapPatchGeometry(connector.from, connector.to, fromFaceDir, toFaceDir, gridInset, gapWidth, cellVertices, bowFrac);
              if (clampedGapWidth > 1e-7) {
                drawDiagonalConnectorRibbon(gapView, gapFrom, gapTo, fromFaceDir, toFaceDir, clampedGapWidth, settings.background, bowFrac, sharpRibbon);
              }
            }

            drawDiagonalConnectorRibbon(clipView, connector.from, connector.to, fromFaceDir, toFaceDir, settings.thickness, this.splitPassageColor(settings, passage), bowFrac, sharpRibbon);

            if (connector.oneWayOut === undefined) continue;
            const ddx = connector.to.x - connector.from.x, ddy = connector.to.y - connector.from.y;
            const dlen = Math.hypot(ddx, ddy) || 1;
            const dir = connector.oneWayOut ? 1 : -1;
            drawOneWayChevronRow(clipView, mx, my, (ddx / dlen) * dir, (ddy / dlen) * dir, settings.oneWayCount, oneWayLengthPx, settings.oneWayGap, oneWayStyle);
          }
        }

        // Drawn last, on top of both ribbons above (user-requested ordering for the "3 parallel
        // passages" pattern: 2 adjacent pairs' ribbons plus 1 opposite-pair straight connector,
        // the opposite-pair one reading as the topmost of the three). Being topmost now, it needs
        // its own gap patch cutting into the two ribbons underneath — same "this node's own patch,
        // then this node's own line" pairing every other connector here uses, mirroring `"bridge"`'s
        // own cross-corridor patch (there the *cross* corridor is topmost and patches the through
        // corridor; here it's the *through* one, patching both ribbons).
        if (throughLine && !throughDrawnForPoint.has(shape.pointKey)) {
          throughDrawnForPoint.add(shape.pointKey);
          const [throughFrom, throughTo] = throughLine;
          const { clipView: throughClipView, gapView: throughGapView } = clipViewAt();

          if (settings.splitGapWidth > 0 && settings.join !== "miter") {
            const tx = throughTo.x - throughFrom.x, ty = throughTo.y - throughFrom.y;
            const tlen = Math.hypot(tx, ty) || 1;
            const ux = tx / tlen, uy = ty / tlen;
            const cx = (throughFrom.x + throughTo.x) / 2, cy = (throughFrom.y + throughTo.y) / 2;
            // 90% of the through line's own length, same reasoning as the bridge shape's own
            // cross-corridor patch above — a short patch left a sliver of the underlying ribbons
            // poking out past the through line's visible edge.
            const half = Math.max(0, tlen / 2 - gridInset);
            const gapFrom = { x: cx - ux * half, y: cy - uy * half };
            const gapTo = { x: cx + ux * half, y: cy + uy * half };
            throughGapView
              .moveTo(gapFrom.x, gapFrom.y)
              .lineTo(gapTo.x, gapTo.y)
              .stroke({ width: gapWidth, color: settings.background, cap: "butt", join: settings.join });
          }

          drawConnectorLine(throughFrom, throughTo, this.splitFaceColor(settings, throughFrom), undefined, settings.thickness, throughClipView, this.bridgeLineCap(settings));
        }
      }
    }
  }

  /** `"legacy_line"` mode's own special-shape drawing (GitHub issue #510) — restored verbatim from
   *  the pre-#493-rework renderer (git `ac2e998~1`, before `buildCorridorContour`/
   *  `traceCorridorContour` were used by the mode renderer). A recognized degree-4 "bridge" topology draws the through
   *  corridor as a plain straight line underneath and the cross corridor on top with a
   *  background-colored gap cut into it; "diagonal" draws each node's own connector as a bowed
   *  ribbon (`drawDiagonalConnectorRibbon`, sharp/straight under `join === "miter"`) instead of a
   *  straight line, so the two nodes' lines don't visually cross at the tile center — never a
   *  contour fill, regardless of `join`. Independent of `drawSplitPassagesContour`'s special-shape
   *  block — no shared drawing logic beyond geometry helpers that already predate #493
   *  (`vectorByCorridorsGeometry.ts`) and the mode-agnostic `setupSplitPassageDraw` boilerplate. */
  private drawSplitPassagesLegacy(settings: VectorByCorridorsSettings, passages: SplitPassage[], specialShapes: SplitSpecialShape[], cfg: FieldConfig): void {
    const { clipViewAt, drawConnectorLine, oneWayStyle, oneWayLengthPx, useSpecial, bridgeUnderlayPassages } = this.setupSplitPassageDraw(settings, passages, specialShapes);

    if (!useSpecial) return;

    // Legacy line mode has no filled contour pass, so keep the same ordinary-corridor width and
    // line treatment for the fork while preserving the mode's existing split rendering below.
    this.drawBridgeUnderlayLines(settings, bridgeUnderlayPassages, drawConnectorLine);

    const throughDrawnForPoint = new Set<string>();
    const diagonalRibbonDrawnForPoint = new Set<string>();

    for (const shape of specialShapes) {
      if (shape.kind === "diagonal" && shape.dividerJunctions) {
        const nodePassages = passages.filter((passage) => passage.pointKey === shape.pointKey);
        nodePassages.forEach((passage, nodeIndex) => {
          const junction = shape.dividerJunctions?.[nodeIndex];
          if (!junction) return;
          for (const segment of passage.wallSegments) {
            drawConnectorLine(
              junction, segment.center, this.splitPassageColor(settings, passage), segment.oneWayOut, settings.thickness, this.splitSurface.ink(),
              settings.join === "miter" ? "butt" : "round",
            );

            // Patch the seam between this angled split ray and the ordinary corridor continuing
            // beyond the hex face. Both strokes are butt-cut at `segment.center`; the two-ray
            // miter patch closes the resulting corner without adding anything at the split's own
            // internal convergence point.
            if (settings.join !== "miter") continue;

            const faceDx = segment.v1.x - segment.v0.x, faceDy = segment.v1.y - segment.v0.y;
            let outward = { x: -faceDy, y: faceDx };
            const fromTileCenter = {
              x: segment.center.x - passage.center.x,
              y: segment.center.y - passage.center.y,
            };
            if (outward.x * fromTileCenter.x + outward.y * fromTileCenter.y < 0) {
              outward = { x: -outward.x, y: -outward.y };
            }
            const rays: JunctionRay[] = [
              { dir: { x: junction.x - segment.center.x, y: junction.y - segment.center.y }, width: settings.thickness },
              { dir: outward, width: settings.thickness },
            ];
            const inward = {
              x: passage.center.x - segment.center.x,
              y: passage.center.y - segment.center.y,
            };
            const inwardWedge = selectInwardJunctionWedge(rays, inward);
            if (inwardWedge) {
              const wedge = inwardWedge;
              this.splitSurface.ink().moveTo(segment.center.x + wedge.points[0].x, segment.center.y + wedge.points[0].y);
              for (let i = 1; i < wedge.points.length; i++) {
                this.splitSurface.ink().lineTo(segment.center.x + wedge.points[i].x, segment.center.y + wedge.points[i].y);
              }
              this.splitSurface.ink().closePath().fill(this.splitPassageColor(settings, passage));
            }
          }
        });
      } else if (shape.kind === "bridge") {
        this.drawBridgeSpecialShape(settings, shape, cfg, clipViewAt, drawConnectorLine, throughDrawnForPoint);
        continue;
      } else {
        if (diagonalRibbonDrawnForPoint.has(shape.pointKey)) continue;
        diagonalRibbonDrawnForPoint.add(shape.pointKey);

        const throughLine = shape.throughLine;
        const match = (p: { x: number; y: number }, q: { x: number; y: number }) => this.drawSplitPassagesThroughLineMatch(p, q);
        const isThroughPassage = (p: SplitPassage) =>
          !!throughLine && p.connectors.length === 1 &&
          ((match(p.connectors[0].from, throughLine[0]) && match(p.connectors[0].to, throughLine[1])) ||
            (match(p.connectors[0].from, throughLine[1]) && match(p.connectors[0].to, throughLine[0])));
        const nodePassages = this.orderSpecialDiagonalPassages(
          passages.filter((p) => p.pointKey === shape.pointKey && !isThroughPassage(p)),
          shape.topNodeIndex,
        );
        const sharpRibbon = settings.join === "miter";

        const gridInset = 0.5 / (this.viewport.scale || 1);
        const gapWidth = Math.min(settings.thickness + 2 * settings.splitGapWidth, TILE_SIZE - 2 * gridInset);
        const cellVertices = this.splitCellVertices(shape.pointKey, cfg, nodePassages.flatMap((passage) => passage.connectors.flatMap((connector) => [
          connector.from,
          connector.to,
          { x: (connector.from.x + connector.to.x) / 2, y: (connector.from.y + connector.to.y) / 2 },
        ])));

        for (const passage of nodePassages) {
          const { clipView, gapView } = clipViewAt();
          const bowFrac = shape.topNodeIndex !== undefined && passage.nodeIndex === shape.topNodeIndex
            ? Math.min(1, settings.splitDiagonalBowAmount * 0.6)
            : settings.splitDiagonalBowAmount;

          for (const connector of passage.connectors) {
            const mx = (connector.from.x + connector.to.x) / 2, my = (connector.from.y + connector.to.y) / 2;
            const fromFaceDir = this.faceDirectionAt(passage, connector.from);
            const toFaceDir = this.faceDirectionAt(passage, connector.to);

            const drawGap = settings.splitGapWidth > 0 && !sharpRibbon &&
              (shape.topNodeIndex === undefined || passage.nodeIndex === shape.topNodeIndex);
            if (drawGap) {
              const { gapFrom, gapTo, clampedGapWidth } = computeDiagonalGapPatchGeometry(connector.from, connector.to, fromFaceDir, toFaceDir, gridInset, gapWidth, cellVertices, bowFrac);
              if (clampedGapWidth > 1e-7) {
                drawDiagonalConnectorRibbon(gapView, gapFrom, gapTo, fromFaceDir, toFaceDir, clampedGapWidth, settings.background, bowFrac, sharpRibbon);
              }
            }

            drawDiagonalConnectorRibbon(clipView, connector.from, connector.to, fromFaceDir, toFaceDir, settings.thickness, this.splitPassageColor(settings, passage), bowFrac, sharpRibbon);

            if (connector.oneWayOut === undefined) continue;
            const ddx = connector.to.x - connector.from.x, ddy = connector.to.y - connector.from.y;
            const dlen = Math.hypot(ddx, ddy) || 1;
            const dir = connector.oneWayOut ? 1 : -1;
            drawOneWayChevronRow(clipView, mx, my, (ddx / dlen) * dir, (ddy / dlen) * dir, settings.oneWayCount, oneWayLengthPx, settings.oneWayGap, oneWayStyle);
          }
        }

        if (throughLine && !throughDrawnForPoint.has(shape.pointKey)) {
          throughDrawnForPoint.add(shape.pointKey);
          const [throughFrom, throughTo] = throughLine;
          const { clipView: throughClipView, gapView: throughGapView } = clipViewAt();

          if (settings.splitGapWidth > 0 && settings.join !== "miter") {
            const tx = throughTo.x - throughFrom.x, ty = throughTo.y - throughFrom.y;
            const tlen = Math.hypot(tx, ty) || 1;
            const ux = tx / tlen, uy = ty / tlen;
            const cx = (throughFrom.x + throughTo.x) / 2, cy = (throughFrom.y + throughTo.y) / 2;
            const half = Math.min((tlen / 2) * 0.9, TILE_SIZE / 2 - gridInset);
            const gapFrom = { x: cx - ux * half, y: cy - uy * half };
            const gapTo = { x: cx + ux * half, y: cy + uy * half };
            throughGapView
              .moveTo(gapFrom.x, gapFrom.y)
              .lineTo(gapTo.x, gapTo.y)
              .stroke({ width: gapWidth, color: settings.background, cap: "butt", join: settings.join });
          }

          drawConnectorLine(throughFrom, throughTo, this.splitFaceColor(settings, throughFrom), undefined, settings.thickness, throughClipView, this.bridgeLineCap(settings));
        }
      }
    }
  }

  /** Highlights the currently hovered export warning's flagged cell(s) — see
   *  `ExportWarningHighlight`'s own doc comment for the draw mechanics, shared with
   *  `VectorByWallsRenderer`'s own copy of this method. */
  private renderWarningHighlight(state: ReturnType<typeof useMazeStore.getState>): void {
    const { hoveredExportWarningKey, hoveredTeleportNodeIds, hoveredTeleportCells } = state;
    if (!hoveredExportWarningKey) {
      if (hoveredTeleportNodeIds || hoveredTeleportCells) {
        const activeFloorIndex = Math.max(state.floors.findIndex((f) => f.id === state.activeFloorId), 0);
        const { nodes } = selectFloorScopedMaze(
          state.nodes, state.edges, state.floors, state.activeFloorId, null, null,
        );
        this.warningHighlight.renderNodes(
          hoveredTeleportNodeIds, nodes, state.activeFieldConfig, state.vectorByCorridorsSettings,
          2 / (this.viewport.scale || 1),
          (hoveredTeleportCells ?? []).filter((cell) => cell.floorIndex === activeFloorIndex).map((cell): [number, number] => [cell.x, cell.y]),
        );
      } else {
        this.warningHighlight.render(null, [], [], state.activeFieldConfig, state.vectorByCorridorsSettings);
      }
      return;
    }
    const rawEndpoints = resolveEffectiveEndpoints(state);
    // Same floor-scoping as `renderAll` (GitHub issue #348) — the warning computation must see
    // exactly the drawn floor's own nodes/edges, or a hovered warning's `nodes`/`edges` could
    // reference an id that isn't actually rendered.
    const { nodes } = selectFloorScopedMaze(
      state.nodes, state.edges, state.floors, state.activeFloorId, rawEndpoints.start, rawEndpoints.finish,
    );
    const warnings = [...computeVectorByCorridorsWarningsAcrossFloors(
      state.nodes, state.edges, state.floors, state.activeFieldConfig, state.vectorByCorridorsSettings,
      rawEndpoints.start, rawEndpoints.finish, floorIdsWithCut(state.floors, state.activeFieldConfig, state.floorTopology, state.pngExportSettings.cuts),
      hasAnyGlue(state.floorTopology), { scenario: state.scenario, splitPoints: state.postEditDraftSplitPoints },
    ), ...computeTopologyWarnings(state, state.vectorByCorridorsSettings, rawEndpoints)];
    const oneWayBoundaryWidth = state.vectorByCorridorsSettings.oneWayWidth * state.vectorByCorridorsSettings.thickness + state.vectorByCorridorsSettings.oneWayThickness;
    this.warningHighlight.render(hoveredExportWarningKey, warnings, nodes, state.activeFieldConfig, state.vectorByCorridorsSettings, 2 / (this.viewport.scale || 1), oneWayBoundaryWidth, true);
  }

  destroy(): void {
    window.removeEventListener(LABEL_FONT_LOADED_EVENT, this.rerenderLoadedFont);
    this.unsubscribe?.();
    this.glueTabRenderer.destroy();
    this.backgroundGrid.destroy();
    this.corridorTiles.destroy();
    this.corridors.destroy();
    this.splitSurface.destroy();
    this.splitLinesHolder.destroy();
    this.backdrop.destroy();
    this.inkFilter.destroy();
    this.materialFilter.destroy();
    this.ink.destroy();
    this.material.destroy();
    this.top.destroy();
    this.corridorsContainer.destroy();
    for (const g of this.splitClipScratch) g.destroy();
    this.splitShapesLayer.destroy();
    this.teleports.destroy();
    this.teleportContainer.destroy();
    this.markers.destroy();
    this.scenarioConditions.destroy();
    this.scenarioNodeEvents.destroy();
    this.markersContainer.destroy();
    this.scenarioContainer.destroy();
    this.markerWiden.destroy();
    this.markerWidenContainer.destroy();
    this.verticalConnections.destroy();
    this.verticalContainer.destroy();
    this.markerIndex.destroy();
    this.navigationPreview = null;
    this.navigation.destroy();
    this.seamCopies.destroy();
    for (const { mask } of this.seamTrimMasks) mask.destroy();
    this.floorLabel.destroy();
    this.markerIndexGapContainer.destroy();
    this.markerIndexBodyContainer.destroy();
    this.floorLabelContainer.destroy();
    this.coordinateWarning.destroy();
    this.warningHighlight.destroy();
    this.warningHighlightContainer.destroy();
  }
}

export { buildTeleportWidenMarkers, buildVerticalWidenMarkers, computeDiagonalGapPatchGeometry } from "./vectorByCorridorsGeometry";
