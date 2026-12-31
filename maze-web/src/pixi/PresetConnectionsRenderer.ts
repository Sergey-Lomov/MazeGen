import { CoordinateWarningHighlight } from "./CoordinateWarningHighlight";
import { Container, Graphics } from "pixi.js";
import { useMazeStore } from "../store/mazeStore";
import type { FieldConfig } from "../fieldConfig";
import { presetViewShown, scenarioEditedComponentId } from "../store/scenarioMazeView";
import { placementPatch } from "../scenario/scenarioPlacement";
import { placePresetScenarioEvents, scenarioWaypointMarkers, withScenarioPassages } from "./presetScenarioEvents";
import { type EditorScenarioEvents } from "./editorScenarioEvents";
import type { ScenarioNodeEventMarker } from "../domain/selectors/mazeSelectors/scenarioNodeEvents";
import { ui } from "../styles/theme";
import { hexToNumber } from "../styles/palette";

import type { PresetTeleportEntry } from "../domain/fieldEditUtils";
import type { TeleportEdge } from "../domain/renderers/types";
import { SeamArrowLayer } from "./seamArrowSync";
import { selectSeamPairs } from "./selectors/seamHop";
import { moveOneWayEdge, presetConnectionsOnLevel, recordOnLevel, mapOnLevel, setOnLevel, lockedNodesWithMovedLock } from "../domain/fieldEditUtils";
import type { FieldEdge } from "../domain/fieldEditUtils";
import { makeProjection } from "../domain/tessellationProjection";
import { CellFillRenderer } from "./renderers/CellFillRenderer";
import { RegionHighlightRenderer } from "./renderers/RegionHighlightRenderer";
import { WallRenderer } from "./renderers/WallRenderer";
import { EditorMarkerScene } from "./EditorMarkerScene";
import { selectPresetFocusedPoint } from "../store/focusedPointSelectors";
import { LockRenderer } from "./renderers/LockRenderer";
import { OriginRenderer } from "./renderers/OriginRenderer";
import { GenSourceRenderer } from "./renderers/GenSourceRenderer";
import { GridRenderer } from "./renderers/GridRenderer";
import { EdgeHighlightRenderer } from "./renderers/EdgeHighlightRenderer";
import { NodeEdgeHighlightRenderer } from "./renderers/NodeEdgeHighlightRenderer";
import { drawTeleportPreview } from "./renderers/teleportPreviewGlyph";
import { SplitJunctionRenderer, collectSplitWallPaths } from "./renderers/SplitJunctionRenderer";
import { buildPresetTeleportEdges, buildPresetVerticalMarkers, buildPresetTeleportBadgeBlockedCells } from "./presetConnectionsGeometry";
import {
  buildPresetWallGroups,
  buildPresetNodePositions,
  buildPresetSplitHostKeys,
  buildLocks,
  buildHoverEdgeHighlight,
  buildPresetSplitPassages,
  buildLinkHoverHighlight,
  presetEndpointScreenPos,
} from "./selectors/presetSelectors";
import { presetEndpoint, withoutLevel, type PresetEndpoint } from "../domain/presetEndpoint";
import { canvas } from "../domain/colorTokens";
import { WALL_THICKNESS } from "../domain/renderConstants";
import { DEFAULT_MAZE_RENDER_STYLE } from "../domain/defaultMazeRenderStyle";
import { drawCellBoundaryHighlight, oneWayIndicatorSpan, WALL_HIGHLIGHT_SPAN } from "./renderers/wallUtils";
import { getCellHighlightInset, SPLIT_PANEL_TARGET_FRAME } from "./cellHighlightGeometry";
import { BaseFieldRenderer } from "./BaseFieldRenderer";
import { BackgroundImageHost, backgroundImageChanged } from "./BackgroundImageLayer";
import { activeFloorLevel } from "../store/storeHelpers";
import { isPresetLockTool } from "../store/storeTypes";
import { presetStartOf, presetFinishOf } from "../store/presetMarkers";

import { hasFixedCell } from "../scenario/scenarioWaypoints";
/** The violet frame of the scenario component being edited: its padding around a marker and its line width, px. */
const SCENARIO_FRAME_PAD = 4;
const SCENARIO_FRAME_WIDTH = 2;

type MazeState = ReturnType<typeof useMazeStore.getState>;

export class PresetConnectionsRenderer extends BaseFieldRenderer {
  private readonly root: Container;

  private readonly gridContainer: Container;
  private readonly seamArrowContainer: Container;
  private readonly floorContainer: Container;
  private readonly backgroundImageContainer: Container;
  private readonly invalidPassagesContainer: Container;
  private readonly undecidedWallsContainer: Container;
  private readonly presetWallsContainer: Container;
  private readonly splitJunctionContainer: Container;
  private readonly teleportContainer: Container;
  private readonly verticalContainer: Container;
  private readonly locksContainer: Container;
  private readonly markersContainer: Container;
  private readonly originContainer: Container;
  private readonly genSourceContainer: Container;
  private readonly hoverContainer: Container;
  private readonly cellHoverContainer: Container;
  private readonly splitPanelTargetContainer: Container;
  private readonly teleportPreviewContainer: Container;
  private readonly linkHoverContainer: Container;
  private readonly boundaryHover: Graphics;

  private readonly grid: GridRenderer;
  private readonly seamLayer: SeamArrowLayer;
  private readonly floor: CellFillRenderer;
  private readonly backgroundImage: BackgroundImageHost;
  private readonly invalidPassages: WallRenderer;
  private readonly undecidedWalls: WallRenderer;
  private readonly presetWalls: WallRenderer;
  private readonly splitJunctions: SplitJunctionRenderer;
  /** The teleports of the last draw and their edges, in the same order. */
  private drawnTeleports: PresetTeleportEntry[] = [];
  private drawnTeleportEdges: readonly TeleportEdge[] = [];
  /** Teleports, vertical passages/elevators and the scenario components (GitHub issue #357, #1172): own instance per `maze-web/CLAUDE.md`'s feature-renderer
   *  ownership rule (never shared across features/layers). */
  private readonly markerScene: EditorMarkerScene;
  private readonly locks: LockRenderer;
  private readonly origin: OriginRenderer;
  private readonly genSource: GenSourceRenderer;
  private readonly hover: EdgeHighlightRenderer;
  private readonly cellHover: CellFillRenderer;
  private readonly splitPanelTarget: CellFillRenderer;
  private readonly teleportPreview: Graphics;
  /** Highlights the link a "Manage split nodes" panel bubble is currently hovered (GitHub issue
   *  #237) — mirrors `PostEditRenderer`'s own `linkHover`, driven by `presetHoveredLink`. Same
   *  `NodeEdgeHighlightRenderer` primitive `DebugRefHighlightOverlay` uses for its edge-ref
   *  highlight. */
  private readonly linkHover: NodeEdgeHighlightRenderer;
  private readonly entityHighlightContainer: Container;
  private readonly coordinateWarningContainer: Container;
  private readonly scenarioEventsContainer: Container;
  /** The violet frame of the scenario component being edited (GitHub issue #1166). */
  private readonly scenarioEditedFrame: Graphics;
  private readonly scenarioEditedCell: CellFillRenderer;
  private readonly coordinateWarning: CoordinateWarningHighlight;
  private readonly entityHighlight: RegionHighlightRenderer;

  constructor(container: Container) {
    super();
    this.root = container;

    this.gridContainer           = new Container();
    this.seamArrowContainer = new Container();
    this.floorContainer          = new Container();
    this.backgroundImageContainer = new Container();
    this.invalidPassagesContainer = new Container();
    this.undecidedWallsContainer = new Container();
    this.presetWallsContainer    = new Container();
    this.splitJunctionContainer  = new Container();
    this.teleportContainer       = new Container();
    this.verticalContainer       = new Container();
    this.locksContainer          = new Container();
    this.markersContainer        = new Container();
    this.originContainer         = new Container();
    this.genSourceContainer      = new Container();
    this.hoverContainer          = new Container();
    this.cellHoverContainer      = new Container();
    this.splitPanelTargetContainer = new Container();
    this.teleportPreviewContainer = new Container();
    this.linkHoverContainer      = new Container();
    this.entityHighlightContainer = new Container();
    this.coordinateWarningContainer = new Container();
    this.scenarioEventsContainer = new Container();

    this.root.addChild(this.backgroundImageContainer);
    this.root.addChild(this.gridContainer);
    this.root.addChild(this.floorContainer);
    // Below every other layer of the maze, so seam connectors never cover teleport connectors (GitHub issue #919).
    this.root.addChild(this.seamArrowContainer);
    this.root.addChild(this.invalidPassagesContainer);
    this.root.addChild(this.undecidedWallsContainer);
    this.root.addChild(this.presetWallsContainer);
    this.root.addChild(this.locksContainer);
    this.root.addChild(this.splitJunctionContainer);
    this.root.addChild(this.teleportContainer);
    this.root.addChild(this.verticalContainer);
    this.root.addChild(this.markersContainer);
    this.root.addChild(this.scenarioEventsContainer);
    this.root.addChild(this.originContainer);
    this.root.addChild(this.genSourceContainer);
    // Where the old isolated/orphan/invalid highlight layers were: above the markers, below the hover layers.
    this.root.addChild(this.coordinateWarningContainer);
    this.root.addChild(this.hoverContainer);
    this.root.addChild(this.cellHoverContainer);
    // The outline stays above the grid; its external geometry keeps it clear of the walls and
    // split result it identifies (GitHub issue #1078).
    this.root.addChild(this.splitPanelTargetContainer);
    this.root.addChild(this.teleportPreviewContainer);
    this.root.addChild(this.linkHoverContainer);
    this.root.addChild(this.entityHighlightContainer);

    this.grid           = new GridRenderer(this.gridContainer, "preset connections");
    this.seamLayer = new SeamArrowLayer(this.seamArrowContainer);
    this.floor          = new CellFillRenderer(this.floorContainer);
    this.backgroundImage = new BackgroundImageHost({
      image: this.backgroundImageContainer,
      floor: this.floorContainer,
      grid: this.gridContainer,
      layerAnchor: this.invalidPassagesContainer,
    });
    this.invalidPassages = new WallRenderer(this.invalidPassagesContainer);
    this.undecidedWalls = new WallRenderer(this.undecidedWallsContainer);
    this.presetWalls    = new WallRenderer(this.presetWallsContainer);
    this.splitJunctions = new SplitJunctionRenderer(this.splitJunctionContainer);
    this.locks          = new LockRenderer(this.locksContainer);
    this.origin         = new OriginRenderer(this.originContainer);
    this.genSource      = new GenSourceRenderer(this.genSourceContainer);
    this.hover          = new EdgeHighlightRenderer(this.hoverContainer);
    this.cellHover      = new CellFillRenderer(this.cellHoverContainer);
    this.splitPanelTarget = new CellFillRenderer(this.splitPanelTargetContainer);
    this.teleportPreview = new Graphics();
    this.teleportPreviewContainer.addChild(this.teleportPreview);
    this.linkHover      = new NodeEdgeHighlightRenderer(this.linkHoverContainer);
    this.boundaryHover = new Graphics();
    this.linkHoverContainer.addChild(this.boundaryHover);
    this.entityHighlight = new RegionHighlightRenderer(this.entityHighlightContainer);
    this.markerScene = new EditorMarkerScene({ teleports: this.teleportContainer, verticals: this.verticalContainer, waypoints: this.markersContainer, events: this.scenarioEventsContainer });
    this.scenarioEditedCell = new CellFillRenderer(this.scenarioEventsContainer);
    this.scenarioEditedFrame = new Graphics();
    this.scenarioEventsContainer.addChild(this.scenarioEditedFrame);
    this.coordinateWarning = new CoordinateWarningHighlight(this.coordinateWarningContainer, (state) => this.isCardOpen(state));

    this.root.visible = false;

    this.subscribeToStore();
  }

  /** Its own card, or the scenario map while it shows the maze (GitHub issue #1166). */
  protected isCardOpen(state: MazeState): boolean {
    return presetViewShown(state);
  }

  protected getActiveConfig(state: MazeState) {
    return state.floorFields[state.activeFloorId].fieldConfig;
  }

  protected setRootVisible(visible: boolean): void {
    this.root.visible = visible;
  }

  onViewportChanged(x: number, y: number, w: number, h: number, scale: number): void {
    this.updateViewport(x, y, w, h, scale);
    if (this.root.visible && this.cfg) {
      const state = useMazeStore.getState();
      const level = activeFloorLevel(state);
      this.grid.render({ viewport: this.viewport }, this.cfg);
      this.redrawOrigin(state.showPresetOrigin);
      this.redrawGenSource(
        (state.presetGenSource && (state.presetGenSource.level ?? 0) === (level ?? 0)) ? state.presetGenSource : null,
        level,
      );
    }
  }

  /** `danger` (mirrors PostEditRenderer's own `updateHover`, GitHub issue #327) swaps the
   * highlight to `canvas.fieldEditor.danger` (red) instead of the ordinary hover color — signals
   * a destructive tool the same way the Control section's red buttons do; used by the `clear`
   * tool (GitHub issue #340). */
  updateHover(edge: FieldEdge | null, danger = false): void {
    if (!this.cfg) return;
    const highlights = buildHoverEdgeHighlight(edge, this.cfg, danger ? canvas.fieldEditor.danger : undefined);
    this.hover.render({ highlights });
  }

  /** Highlights a single cell (not a wall/edge) — used while the `manage_split_nodes` tool is
   * active, since that tool targets a whole point rather than one of its faces (mirrors
   * PostEditRenderer's `updateCellHover` — GitHub issue #231). `danger` — see `updateHover`'s doc
   * comment. */
  updateCellHover(cell: [number, number] | null, danger = false): void {
    this.updateCellsHover(cell ? [cell] : [], danger);
  }

  /** Highlights several cells at once (the two ends of a teleport being picked, GitHub issue #1166). */
  updateCellsHover(cells: [number, number][], danger = false): void {
    if (!this.cfg) return;
    this.cellHover.render({ cells, color: danger ? canvas.fieldEditor.danger : canvas.fieldEditor.hover, alpha: 0.35 }, this.cfg);
  }

  /** The connectors drawn on the active floor with the teleport each belongs to (GitHub issue #1166). The drawn edges are the entries of the
   *  floor in order, so an edge's position in them is its teleport's. */
  getTeleportConnectorHits(): { teleport: PresetTeleportEntry; points: readonly number[] }[] {
    const hits: { teleport: PresetTeleportEntry; points: readonly number[] }[] = [];
    for (const path of this.markerScene.getConnectorPaths()) {
      const teleport = this.drawnTeleports[this.drawnTeleportEdges.indexOf(path.edge)];
      if (teleport) hits.push({ teleport, points: path.points });
    }
    return hits;
  }

  /** Renders the pending teleport's fixed endpoint marker + a connector line to the cursor, so the
   * two-click placement gesture reads as "one end is already fixed, aim the other". Shared look with
   * post-edit via `drawTeleportPreview`. */
  updateTeleportPreview(pendingFrom: [number, number] | null, cursorViewportX: number, cursorViewportY: number): void {
    this.teleportPreview.clear();
    if (!this.cfg || !pendingFrom) return;

    const proj = makeProjection(this.cfg);
    const { x: px, y: py } = proj.gridToScreen(pendingFrom[0], pendingFrom[1]);
    drawTeleportPreview(this.teleportPreview, px, py, cursorViewportX, cursorViewportY);
  }

  protected onStoreChange(state: MazeState, prev: MazeState): void {
    const field = state.floorFields[state.activeFloorId];
    const prevField = prev.floorFields[prev.activeFloorId];
    const fieldChanged = field.fieldPoints !== prevField.fieldPoints || field.fieldEditMode !== prevField.fieldEditMode;
    if (fieldChanged) {
      this.rebuildCellCache(state);
    }

    if (
      backgroundImageChanged(state, prev) ||
      fieldChanged ||
      state.activeFloorId !== prev.activeFloorId ||
      state.presetConnections !== prev.presetConnections ||
      state.scenarioComponents !== prev.scenarioComponents ||
      state.scenarioVariables !== prev.scenarioVariables ||
      state.vectorByWallsSettings.scenarioNodeEvents.variableOverrides !== prev.vectorByWallsSettings.scenarioNodeEvents.variableOverrides ||
      state.presetGenSource !== prev.presetGenSource ||
      state.lockedNodes !== prev.lockedNodes ||
      state.autoLockedNodes !== prev.autoLockedNodes ||
      state.showPresetLocks !== prev.showPresetLocks ||
      state.presetTeleports !== prev.presetTeleports ||
      state.presetVerticalPassages !== prev.presetVerticalPassages ||
      state.presetElevators !== prev.presetElevators ||
      state.presetSplitPoints !== prev.presetSplitPoints ||
      state.presetActiveSplitNode !== prev.presetActiveSplitNode ||
      state.panelStacks !== prev.panelStacks ||
      state.presetConnectionsTool !== prev.presetConnectionsTool ||
      state.presetDragOverride !== prev.presetDragOverride
    ) {
      this.redrawAll(state);
      return;
    }

    if (state.showPresetOrigin !== prev.showPresetOrigin) {
      this.redrawOrigin(state.showPresetOrigin);
    }

    if (state.presetHoveredLink !== prev.presetHoveredLink) {
      this.redrawLinkHover(state);
    }
    if (state.presetHoveredEntity !== prev.presetHoveredEntity || state.presetHoveredEntityMode !== prev.presetHoveredEntityMode) this.redrawEntityHighlight(state);

    if (
      state.presetConnectionsTool !== prev.presetConnectionsTool
      || state.presetTeleportPendingFrom !== prev.presetTeleportPendingFrom
    ) {
      if (!state.presetTeleportPendingFrom) this.teleportPreview.clear();
      // Leaving manage_split_nodes (or switching to it) invalidates whatever cell-hover state
      // was left over from the other tool's own hover handling — the controller recomputes it
      // on the next pointer move, but a stale highlight shouldn't linger until then.
      if (state.presetConnectionsTool !== prev.presetConnectionsTool) this.updateCellHover(null);
    }
  }

  protected redrawAll(state: MazeState): void {
    if (!this.cfg) return;
    const cfg = this.cfg;
    const cells = this.cachedCells;
    const level = activeFloorLevel(state);
    // A live component drag (GitHub issue #1176) draws the component at the pointer; the move is written on the drop.
    const dragged = state.presetDragOverride?.kind === "scenarioComponent" ? state.presetDragOverride : null;
    const scenarioComponents = dragged
      ? state.scenarioComponents.map((c) => (c.id === dragged.id ? { ...c, ...placementPatch(dragged.position) } : c))
      : state.scenarioComponents;
    // A live one-way edge drag draws the edge on the face under the pointer.
    const edgeDrag = state.presetDragOverride?.kind === "oneWayEdge" ? state.presetDragOverride : null;
    const connections = edgeDrag ? moveOneWayEdge(state.presetConnections, edgeDrag.key, edgeDrag.target, state.defaultEdgeState, state.presetActiveSplitNode, level) : state.presetConnections;
    const presetConnections = withScenarioPassages(
      presetConnectionsOnLevel(connections, level), scenarioComponents, level ?? 0,
    );
    const presetSplitPoints = recordOnLevel(state.presetSplitPoints, level);
    const presetActiveSplitNode = recordOnLevel(state.presetActiveSplitNode, level);
    // A live lock drag (GitHub issue #748) shows the lock at the cursor's cell instead of its node.
    const lockOverride = state.presetDragOverride?.kind === "lock" ? state.presetDragOverride : null;
    const lockedNodes = mapOnLevel(lockOverride ? lockedNodesWithMovedLock(state.lockedNodes, lockOverride) : state.lockedNodes, level);
    const autoLockedNodes = setOnLevel(state.autoLockedNodes, level);
    // Live drag override (GitHub issue #566) — while a vertical-passage/elevator/teleport endpoint
    // drag is live, nothing is committed to the entry yet (see `presetDragOverride`'s own doc
    // comment), so the dragged marker's on-screen position is substituted here rather than read
    // from the committed entry.
    const override = state.presetDragOverride;
    const presetTeleports = state.presetTeleports
      .filter((t) => (t.from.level ?? 0) === (level ?? 0) || (t.to.level ?? 0) === (level ?? 0))
      .map((t) => {
        if (override?.kind !== "teleportEndpoint" || override.id !== t.id) return t;
        return { ...t, [override.end]: presetEndpoint(override.point, undefined, t[override.end].level) };
      });
    const presetVerticalPassages = state.presetVerticalPassages
      .filter((p) => (p.from.level ?? 0) === (level ?? 0) || (p.to.level ?? 0) === (level ?? 0))
      .map((p) => {
        if (override?.kind !== "verticalPassageEndpoint" || override.id !== p.id) return p;
        return { ...p, [override.end]: presetEndpoint(override.point, undefined, p[override.end].level) };
      });
    const presetElevators = state.presetElevators
      .filter((e) => e.floors.some((f) => (f.level ?? 0) === (level ?? 0)))
      .map((e) => {
        if (override?.kind !== "elevatorEndpoint" || override.id !== e.id) return e;
        return { ...e, floors: e.floors.map((f) => ((f.level ?? 0) === override.level ? presetEndpoint(override.point, undefined, f.level) : f)) };
      });
    // Markers must resolve against a level-less endpoint (GitHub issue #589) — see `withoutLevel`.
    // Live marker-drag override (GitHub issue #613) — while a start/finish marker drag is live,
    // nothing is committed to `presetStart`/`presetFinish` yet (see `presetDragOverride`'s own doc
    // comment), so the dragged marker's on-screen position is substituted here.
    const presetGenSource = override?.kind === "marker" && override.marker === "gen_source"
      ? presetEndpoint(override.point, undefined, level)
      : (state.presetGenSource && (state.presetGenSource.level ?? 0) === (level ?? 0)) ? state.presetGenSource : null;

    this.grid.render({ viewport: this.viewport }, cfg);
    this.floor.render({ cells, color: canvas.floor.default, alpha: 1 }, cfg);
    this.backgroundImage.render(state);

    const { undecided, preset, invalidPassages } = buildPresetWallGroups(cells, presetConnections, cfg, presetSplitPoints);
    this.invalidPassages.render({ edges: invalidPassages }, cfg);
    this.undecidedWalls.render({ edges: undecided }, cfg);

    const { passages: splitPassages, wallFaces, specialShapes } = buildPresetSplitPassages(presetSplitPoints, presetConnections, cfg, presetActiveSplitNode, cells);
    const { paths: extraWalls, noCapPoints } = collectSplitWallPaths(wallFaces, specialShapes);
    this.presetWalls.render({ edges: preset }, cfg, undefined, undefined, extraWalls, noCapPoints);

    this.splitJunctions.render({ passages: splitPassages, wallFaces, specialShapes });

    // One node-anchor map per redraw, shared by split markers and locks.
    const nodePositions = buildPresetNodePositions(cfg, presetSplitPoints, presetConnections);
    const forceShowLocks = isPresetLockTool(state.presetConnectionsTool);
    const lockEntries = state.showPresetLocks || forceShowLocks
      ? buildLocks(lockedNodes, autoLockedNodes, nodePositions, presetSplitPoints)
      : [];
    this.locks.render({ locks: lockEntries }, cfg);


    // Cross-floor teleport badge collision relocation (GitHub issue #480) — the same shared core the
    // generation/post-edit views use, fed the *maze-wide* (not active-floor-filtered) preset lists so
    // the relocation is floor-independent and a pair's two badges stay together across a floor switch.
    // Skipped entirely when no teleport actually spans two floors.
    const hasCrossFloorTeleport = state.presetTeleports.some((t) => (t.from.level ?? 0) !== (t.to.level ?? 0));
    let teleportSpread: Parameters<typeof buildPresetTeleportEdges>[4] | undefined;
    if (hasCrossFloorTeleport) {
      const splitPointsByLevel = new Map<number, [number, number][]>();
      for (const key of Object.keys(state.presetSplitPoints)) {
        const at = key.indexOf("@");
        const lvl = at === -1 ? 0 : Number(key.slice(at + 1));
        const [x, y] = (at === -1 ? key : key.slice(0, at)).split(",").map(Number);
        const list = splitPointsByLevel.get(lvl) ?? [];
        list.push([x, y]);
        splitPointsByLevel.set(lvl, list);
      }
      teleportSpread = {
        allTeleports: state.presetTeleports,
        blockedCellsByFloor: buildPresetTeleportBadgeBlockedCells(
          presetStartOf(state) ?? null,
          presetFinishOf(state) ?? null,
          splitPointsByLevel,
          state.presetVerticalPassages,
          state.presetElevators,
          state.presetTeleports,
        ),
        allowOutOfField: true,
      };
    }
    const presetVerticalMarkers = buildPresetVerticalMarkers(presetVerticalPassages, presetElevators, cfg, level, nodePositions);
    // Marker positioning layer (GitHub issue #735) — a split node (hub or slot) owns only part of its
    // cell, so its position is a split host.
    const teleportEdges = buildPresetTeleportEdges(presetTeleports, cfg, level, nodePositions, teleportSpread);
    // The scenario's events (GitHub issue #1166): the placed components of the floor, placed with the other markers in mind.
    const scenarioEvents = placePresetScenarioEvents(
      scenarioComponents, level ?? 0, { cfg, fieldCells: cells, teleportEdges, verticalMarkers: presetVerticalMarkers, wallEdges: preset },
      new Set(state.scenarioVariables.map((v) => v.id)), state.vectorByWallsSettings.scenarioNodeEvents.variableOverrides,
    );
    // The scenario map picks on this view (GitHub issue #1166): a click there chooses, it never switches the floor.
    const embedded = state.openCard !== "preset_connections";
    // Click-to-switch-floor (GitHub issue #341 follow-up): withheld while the clear tool is
    // active (its own click means "delete this connection", not "navigate") and, for a one-way
    // passage marker specifically (`filled === false`), while the one-way passage tool is active
    // too (that tool's own click on the marker cycles its direction instead).
    const layout = this.markerScene.render({
      cfg,
      waypoints: scenarioWaypointMarkers(
        state.scenarioComponents, level ?? 0, cfg, presetSplitPoints, presetConnections, nodePositions,
        override?.kind === "marker" && override.marker !== "gen_source" ? { marker: override.marker, point: override.point } : null,
      ),
      teleportEdges,
      verticalMarkers: presetVerticalMarkers,
      events: scenarioEvents,
      splitHostKeys: buildPresetSplitHostKeys(presetSplitPoints, nodePositions),
      // Preset connections have no one-way wall indicator concept, unlike a generated maze's own walls.
      oneWayWallEdges: undefined,
      splitPassages,
      floorColor: canvas.floor.default,
      teleportNavigable: !embedded && state.presetConnectionsTool !== "clear",
      verticalInteractive: (marker) =>
        !embedded &&
        state.presetConnectionsTool !== "clear" &&
        !(marker.filled === false && state.presetConnectionsTool === "vertical_passage_one_way"),
    });
    this.drawScenarioEditedFrame(state, cfg, scenarioEvents, layout.eventMarkers);
    this.drawnTeleports = presetTeleports;
    this.drawnTeleportEdges = layout.teleportEdges;

    this.redrawOrigin(state.showPresetOrigin);
    this.redrawGenSource(presetGenSource, level, nodePositions);    this.splitPanelTarget.render({
      cells: selectPresetFocusedPoint(state) ? [selectPresetFocusedPoint(state)!] : [],
      color: canvas.fieldEditor.panelTarget,
      alpha: 0,
      ...SPLIT_PANEL_TARGET_FRAME,
    }, cfg);

    this.hover.render({ highlights: [] });
    this.redrawLinkHover(state);
    this.redrawEntityHighlight(state);
  }

  /** Frames the scenario component being edited, in the violet of the scenario map: the cell of a node event in the shape of the field's cell (as the
   *  cell of a split being edited), the marker of a passage event as a circle. */
  private drawScenarioEditedFrame(state: MazeState, cfg: FieldConfig, events: EditorScenarioEvents, laidOut: readonly ScenarioNodeEventMarker[]): void {
    const componentId = scenarioEditedComponentId(state);
    const color = hexToNumber(ui.topology.runA.text);
    const level = activeFloorLevel(state) ?? 0;
    const edited = state.scenarioComponents.find((c) => c.id === componentId);
    const cell = edited && hasFixedCell(edited) ? edited.cell : undefined;
    this.scenarioEditedCell.render({
      cells: cell && cell.level === level ? [[cell.x, cell.y]] : [], color, alpha: 0, ...SPLIT_PANEL_TARGET_FRAME,
    }, cfg);
    const frame = this.scenarioEditedFrame;
    frame.clear();
    if (componentId === null) return;
    laidOut.forEach((marker, i) => {
      const source = events.markers[i];
      if (source?.source !== componentId || source.fromNode === undefined) return;
      const reach = events.radius(source) * (marker.scale ?? 1) + SCENARIO_FRAME_PAD;
      frame.circle(marker.pos[0], marker.pos[1], reach).stroke({ width: SCENARIO_FRAME_WIDTH, color });
    });
  }

  private redrawEntityHighlight(state: MazeState): void {
    if (!this.cfg) return;
    const activeLevel = activeFloorLevel(state) ?? 0;
    const cells = (state.presetHoveredEntity ?? [])
      .filter((endpoint) => (endpoint.level ?? 0) === activeLevel);
    this.entityHighlight.render({
      // Match post-edit's point-bubble highlight: only the cells on the active floor are drawn.
      // Preset endpoints are intentionally kept as endpoints in the store because their level is
      // needed when a multi-floor bubble is hovered.
      nodes: [], regionGroups: [],
      cells: cells.map((endpoint) => endpoint.point),
      color: canvas.fieldEditor.hover, width: WALL_THICKNESS * 2, alpha: 1, cfg: this.cfg, skipPerimeter: true,
      insetMode: state.presetHoveredEntityMode,
    });
  }

  private redrawLinkHover(state: MazeState): void {
    if (!this.cfg) return;
    const hovered = state.presetHoveredLink;
    this.boundaryHover.clear();
    if (!hovered || !hovered.highlightStyle || hovered.highlightStyle === "line") {
      this.linkHover.render(buildLinkHoverHighlight(hovered, this.cfg, selectSeamPairs(state)));
      return;
    }
    this.linkHover.render([]);
    const activeLevel = activeFloorLevel(state) ?? 0;
    const links = [hovered, ...(hovered.more ?? [])].filter((link) => (link.from.level ?? 0) === activeLevel && (link.to.level ?? 0) === activeLevel);
    for (const link of links) {
      if (!link.highlightStyle || link.highlightStyle === "line") continue;
      const color = link.color ?? (link.highlightStyle === "one_way" ? canvas.debug.refHighlight : canvas.fieldEditor.hover);
      const span = link.highlightStyle === "one_way"
        ? oneWayIndicatorSpan(DEFAULT_MAZE_RENDER_STYLE.oneWay)
        : WALL_HIGHLIGHT_SPAN;
      drawCellBoundaryHighlight(
        this.boundaryHover,
        link.from.point,
        link.to.point,
        this.cfg,
        color,
        0.25,
        WALL_THICKNESS,
        span,
        getCellHighlightInset(),
      );
    }
  }

  private redrawOrigin(show: boolean): void {
    if (!this.cfg) return;
    this.origin.render({ show }, this.cfg);
  }

  /** `nodePositions` resolves a source placed on a split-point node to that node's shape-aware
   *  anchor (GitHub issue #494), the same map/​resolver every start/finish marker uses; pass the
   *  shared map on a full redraw, omit it on a viewport-only redraw and one is built here (cheap —
   *  same as every marker/edge selector). `endpoint` is already level-filtered by the caller. */
  private redrawGenSource(
    endpoint: PresetEndpoint | null,
    level: number | undefined,
    nodePositions?: Map<string, { x: number; y: number }>,
  ): void {
    if (!this.cfg) return;
    if (!endpoint) {
      this.genSource.render({ sourceScreen: null });
      return;
    }
    const state = useMazeStore.getState();
    const positions = nodePositions ?? buildPresetNodePositions(
      this.cfg,
      recordOnLevel(state.presetSplitPoints, level),
      presetConnectionsOnLevel(state.presetConnections, level),
    );
    // `buildPresetNodePositions` keys split-point nodes without a `level` suffix, so match markers:
    // resolve against a level-less copy of the endpoint (it's already known to be on this floor).
    const [x, y] = presetEndpointScreenPos(withoutLevel(endpoint), this.cfg, positions);
    this.genSource.render({ sourceScreen: { x, y } });
  }

  protected clearAll(): void {
    if (!this.cfg) return;
    const cfg = this.cfg;
    this.grid.render({ viewport: { x: 0, y: 0, w: 0, h: 0, scale: 1 } }, cfg);
    this.floor.render({ cells: [], color: canvas.floor.default, alpha: 1 }, cfg);
    this.invalidPassages.render({ edges: [] }, cfg);
    this.undecidedWalls.render({ edges: [] }, cfg);
    this.presetWalls.render({ edges: [] }, cfg);
    this.splitJunctions.render({ passages: [], wallFaces: [] });
    this.locks.render({ locks: [] }, cfg);
    this.markerScene.clear(cfg);
    this.origin.render({ show: false }, cfg);
    this.genSource.render({ sourceScreen: null });
    this.hover.render({ highlights: [] });
    this.cellHover.render({ cells: [], color: canvas.fieldEditor.hover, alpha: 0.35 }, cfg);
    this.splitPanelTarget.render({ cells: [], color: canvas.fieldEditor.panelTarget, alpha: 0, ...SPLIT_PANEL_TARGET_FRAME }, cfg);
    this.linkHover.clear();
    this.boundaryHover.clear();
    this.entityHighlight.clear();
    this.teleportPreview.clear();
  }

  protected destroyChildren(): void {
    this.scenarioEditedCell.destroy();
    this.scenarioEventsContainer.destroy();
    this.seamLayer.destroy();
    this.seamArrowContainer.destroy();
    this.grid.destroy();
    this.backgroundImage.destroy();
    this.floor.destroy();
    this.invalidPassages.destroy();
    this.undecidedWalls.destroy();
    this.presetWalls.destroy();
    this.splitJunctions.destroy();
    this.locks.destroy();
    this.markerScene.destroy();
    this.origin.destroy();
    this.genSource.destroy();
    this.hover.destroy();
    this.cellHover.destroy();
    this.splitPanelTarget.destroy();
    this.linkHover.destroy();
    this.boundaryHover.destroy();
    this.entityHighlight.destroy();
    this.teleportPreview.destroy();
    this.gridContainer.destroy();
    this.backgroundImageContainer.destroy();
    this.floorContainer.destroy();
    this.invalidPassagesContainer.destroy();
    this.undecidedWallsContainer.destroy();
    this.presetWallsContainer.destroy();
    this.splitJunctionContainer.destroy();
    this.teleportContainer.destroy();
    this.verticalContainer.destroy();
    this.locksContainer.destroy();
    this.markersContainer.destroy();
    this.originContainer.destroy();
    this.genSourceContainer.destroy();
    this.hoverContainer.destroy();
    this.cellHoverContainer.destroy();
    this.splitPanelTargetContainer.destroy();
    this.teleportPreviewContainer.destroy();
    this.linkHoverContainer.destroy();
    this.entityHighlightContainer.destroy();
    this.coordinateWarning.destroy();
    this.coordinateWarningContainer.destroy();
  }
}

export { buildPresetTeleportEdges, buildPresetVerticalMarkers, buildPresetTeleportBadgeBlockedCells } from "./presetConnectionsGeometry";
