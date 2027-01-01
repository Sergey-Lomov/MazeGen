import { Application, Container, Rectangle } from "pixi.js";
import { GenerationRenderer } from "./GenerationRenderer";
import { TessellationRenderer } from "./TessellationRenderer";
import { AnalyticsRenderer } from "./AnalyticsRenderer";
import { FieldEditorOverlay } from "./FieldEditorOverlay";
import { SeamHoverTracker } from "./SeamHoverTracker";
import { FieldEditController } from "./FieldEditController";
import { cellsInActiveField, fieldToolsActive, zoneEditActive } from "../store/fieldEditTarget";
import { EMPTY_FIELD_SIZE_READOUT, type FieldSizeReadout } from "./fieldSizeReadout";
import { PrimitivePreviewOverlay } from "./PrimitivePreviewOverlay";
import { ZonesRenderer, ZoneHoverOverlay } from "./ZonesRenderer";
import { PresetConnectionsRenderer } from "./PresetConnectionsRenderer";
import { PresetConnectionsController } from "./PresetConnectionsController";
import { ScenarioPositionController } from "./ScenarioPositionController";
import { scenarioMazeShown } from "../store/scenarioMazeView";
import { PostEditRenderer } from "./PostEditRenderer";
import { PostEditController } from "./PostEditController";
import { ImageExportRenderer } from "./imageExport/ImageExportRenderer";
import { RenderingRenderer } from "./rendering/RenderingRenderer";
import { ExportFrameOverlay } from "./imageExport/ExportFrameOverlay";
import { PngExporter } from "./imageExport/PngExporter";
import { fitFieldViewport } from "./FieldEditorOverlay";
import { fitBoundsViewport, fitMazeViewport } from "./viewportFit";
import { SharedViewKeeper } from "./sharedViewKeeper";
import { shownPaperLayoutBox } from "./paperLayoutGeometry";
import { NO_MARGIN, resolveActiveCutPlan } from "./imageExport/exportContent";
import { makeProjection } from "../domain/tessellationProjection";
import type { TessellationProjection } from "../domain/tessellationProjection";
import { useMazeStore } from "../store/mazeStore";
import { compositionActive, compositionEditing } from "../composition/elementTypes";
import { compositionBounds } from "./imageExport/compositionBounds";
import { backgroundImageEditMode, isFloorLabelDragActive, isTeleportConnectorEditActive } from "./sceneTypes";
import type { ViewportListener, PointerHandler } from "./sceneTypes";
import { SceneInteraction } from "./SceneInteraction";
import { CanvasMirror, mirrorRegionColumns } from "./imageExport/CanvasMirror";
import { BackgroundImageController } from "./BackgroundImageController";
import { FloorLabelDragController } from "./imageExport/FloorLabelDragController";
import { CompositionShapeController, selectedEditableShape } from "./imageExport/CompositionShapeController";
import { prepareCompositionClick } from "./imageExport/compositionClick";
import { setCompositionPlacementMargin } from "./imageExport/compositionPlacement";
import { CutLineDragController, hasManualCutLine } from "./imageExport/CutLineDragController";
import { TeleportConnectorEditController } from "./imageExport/TeleportConnectorEditController";
import { CutLinesOverlay } from "./imageExport/CutLinesOverlay";
import { CreaseExportOverlay } from "./imageExport/CreaseExportOverlay";
import { TopologyWarningHighlight } from "./imageExport/TopologyWarningHighlight";
import { RenderScheduler } from "./renderScheduler";
import { watchDevicePixelRatio } from "./devicePixelRatioWatcher";
import type { HoverInfo, HoverProvider } from "./hoverTypes";
import { DefaultHoverProvider } from "./hoverProviders";
import type { FeatureId, PngExportSettings } from "../store/storeTypes";
import type { FieldPrimitive } from "../store/tessellationTypes";
import type { FieldConfig } from "../fieldConfig";
import { setCanvasLabelView } from "./renderers/canvasLabelResolution";
import { getCellCenter } from "../domain/tessellationGeometry";

type ConfigResolver = (st: ReturnType<typeof useMazeStore.getState>) => FieldConfig;

export const TESSELLATION_CONFIG_BY_CARD: Record<FeatureId, ConfigResolver> = {
  basic_config: (st) => st.previewFieldConfig,
  field_setup: (st) => st.floorFields[st.activeFloorId].fieldConfig,
  zones: (st) => st.floorFields[st.activeFloorId].fieldConfig,
  preset_connections: (st) => st.floorFields[st.activeFloorId].fieldConfig,
  quality: (st) => st.floorFields[st.activeFloorId].fieldConfig,
  generation: (st) => st.activeFieldConfig,
  post_edit: (st) => st.activeFieldConfig,
  analytics: (st) => st.activeFieldConfig,
  rendering: (st) => st.activeFieldConfig,
  compositions: (st) => st.activeFieldConfig,
  image_export: (st) => st.activeFieldConfig,
  // The scenario map shows the preset view of the active floor while it shows the maze (GitHub issue #1166).
  scenario_map: (st) => st.floorFields[st.activeFloorId].fieldConfig,
};

export function shouldCancelFieldEditGesture(args: {
  openChanged: boolean;
  floorChanged: boolean;
  modeChanged: boolean;
  primitiveChanged: boolean;
  operationChanged: boolean;
  configChanged: boolean;
  fieldPointsChanged: boolean;
  fieldEditMode: "default" | "custom";
  fieldPrimitive: FieldPrimitive;
}): boolean {
  const liveFieldGestureUpdate = args.fieldEditMode === "custom"
    && args.fieldPrimitive === "point"
    && args.fieldPointsChanged;
  return args.openChanged
    || args.floorChanged
    || args.modeChanged
    || args.primitiveChanged
    || args.operationChanged
    || (args.configChanged && !liveFieldGestureUpdate);
}

export class MazeScene {
  private app: Application;
  private renderScheduler: RenderScheduler;
  private viewport: Container;
  private generationRenderer: GenerationRenderer;
  private tessellationRenderer: TessellationRenderer;
  private tessellationContainer: Container;
  private fieldEditorOverlay: FieldEditorOverlay;
  private fieldEditorOverlayContainer: Container;
  private fieldEditController: FieldEditController;
  private primitivePreviewOverlay: PrimitivePreviewOverlay;
  private primitivePreviewContainer: Container;
  private zonesRenderer: ZonesRenderer;
  private zonesContainer: Container;
  private zoneHoverContainer: Container;
  private zoneHoverOverlay: ZoneHoverOverlay;
  private presetConnectionsRenderer: PresetConnectionsRenderer;
  private presetConnectionsContainer: Container;
  private seamHoverTracker: SeamHoverTracker;
  private presetConnectionsController: PresetConnectionsController;
  private scenarioPositionController: ScenarioPositionController;
  private postEditRenderer: PostEditRenderer;
  private postEditContainer: Container;
  private postEditController: PostEditController;
  private analyticsRenderer: AnalyticsRenderer;
  private analyticsContainer: Container;
  private renderingRenderer: RenderingRenderer;
  private renderingContainer: Container;
  private imageExportRenderer: ImageExportRenderer;
  private imageExportContainer: Container;
  /** The selected composition shape's outline and handles: above every other layer of the canvas. */
  private compositionSelectionContainer: Container;
  private imageExportFrameContainer: Container;
  private exportFrameOverlay: ExportFrameOverlay;
  private pngExporter: PngExporter;
  private interaction: SceneInteraction;
  private backgroundImageController: BackgroundImageController;
  private floorLabelDragController: FloorLabelDragController;
  private compositionShapeController: CompositionShapeController;
  private cutLineDragController: CutLineDragController;
  private teleportConnectorEditController: TeleportConnectorEditController;
  private cutLinesOverlay: CutLinesOverlay;
  private creaseExportOverlay: CreaseExportOverlay;
  private topologyWarningHighlight: TopologyWarningHighlight;
  private cutLinesContainer: Container;
  private hoverProvider: DefaultHoverProvider;
  private hoverCallback: ((info: HoverInfo | null) => void) | null = null;
  private unsubscribeCompositionMaze: (() => void) | null = null;
  private viewportScaleCallback: ((scale: number) => void) | null = null;
  private lastSyncedViewport = { x: 0, y: 0, scale: 1 };
  private fieldSizeCallback: ((readout: FieldSizeReadout) => void) | null = null;
  private fieldSizeReadout: FieldSizeReadout = EMPTY_FIELD_SIZE_READOUT;
  private cachedProjection: { cfg: FieldConfig; projection: TessellationProjection } | null = null;

  // All containers that must stay in sync with viewport position/scale.
  private syncedLayers: Container[] = [];
  // All renderers/overlays that must be notified when the viewport changes.
  private viewportListeners: ViewportListener[] = [];

  private unsubscribeRender: (() => void) | null = null;
  private unwatchDevicePixelRatio: (() => void) | null = null;
  private unsubscribeEditField: (() => void) | null = null;
  private unsubscribePreview: (() => void) | null = null;
  private unsubscribeExportFit: (() => void) | null = null;
  /** The viewport the last fit set, and whether the fit is still to be followed: from opening a card that fits (and from the auto-zoom
   *  button) until the user moves the view, a canvas resize (a side panel mounting) fits again. */
  private lastFit: { x: number; y: number; scale: number } | null = null;
  private fitFollowsResize = false;
  private canvasMirror!: CanvasMirror;
  private unsubscribeQualityOpen: (() => void) | null = null;
  private unsubscribeQualityRules: (() => void) | null = null;
  private qualityRulesConfirmTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(app: Application) {
    this.app = app;
    this.renderScheduler = new RenderScheduler(app);

    this.viewport = new Container();

    this.fieldEditorOverlayContainer = new Container();
    this.primitivePreviewContainer = new Container();
    this.zonesContainer = new Container();
    this.zoneHoverContainer = new Container();
    this.presetConnectionsContainer = new Container();
    this.postEditContainer = new Container();
    this.tessellationContainer = new Container();
    this.analyticsContainer = new Container();
    this.renderingContainer = new Container();
    this.imageExportContainer = new Container();
    this.compositionSelectionContainer = new Container();
    this.cutLinesContainer = new Container();
    // The print frame is a normal viewport layer. Ctrl-navigation is the sole exception: it leaves
    // this layer fixed while moving the canvas inside it (see syncLayersToViewport).
    this.imageExportFrameContainer = new Container();

    // The zones sit below the field editor's hover and tool previews, so the zone editor's
    // highlights and shapes read over the zones.
    this.syncedLayers = [
      this.zonesContainer,
      this.fieldEditorOverlayContainer,
      this.primitivePreviewContainer,
      this.presetConnectionsContainer,
      this.postEditContainer,
      this.tessellationContainer,
      this.analyticsContainer,
      this.renderingContainer,
      this.imageExportContainer,
      // The hover of a zone or group named in a settings row (GitHub issue #1038, #1040) reads over the export image too.
      this.zoneHoverContainer,
      this.cutLinesContainer,
      this.imageExportFrameContainer,
      this.compositionSelectionContainer,
    ];

    this.app.stage.addChild(this.viewport);
    for (const layer of this.syncedLayers) this.app.stage.addChild(layer);
    this.app.stage.addChild(this.imageExportFrameContainer);
    // Last, so the selected shape's outline and handles read over the export frame as well.
    this.app.stage.addChild(this.compositionSelectionContainer);

    const cx = app.screen.width / 2;
    const cy = app.screen.height / 2;
    this.viewport.x = cx;
    this.viewport.y = cy;
    for (const layer of this.syncedLayers) { layer.x = cx; layer.y = cy; }

    this.generationRenderer = new GenerationRenderer(this.viewport);
    this.tessellationRenderer = new TessellationRenderer(this.tessellationContainer);
    this.analyticsRenderer = new AnalyticsRenderer(this.analyticsContainer);
    this.renderingRenderer = new RenderingRenderer(this.renderingContainer);
    this.imageExportRenderer = new ImageExportRenderer(this.imageExportContainer, this.compositionSelectionContainer);
    this.exportFrameOverlay = new ExportFrameOverlay(
      this.imageExportFrameContainer,
      (x, y, scale, navigation) => this.setViewportTransform(x, y, scale, navigation),
      () => ({ width: this.app.screen.width, height: this.app.screen.height }),
      this.imageExportRenderer,
    );
    this.pngExporter = new PngExporter(this.app);

    this.fieldEditorOverlay = new FieldEditorOverlay(this.fieldEditorOverlayContainer);
    this.primitivePreviewOverlay = new PrimitivePreviewOverlay(this.primitivePreviewContainer);
    this.zonesRenderer = new ZonesRenderer(this.zonesContainer);
    this.zoneHoverOverlay = new ZoneHoverOverlay(this.zoneHoverContainer);
    this.presetConnectionsRenderer = new PresetConnectionsRenderer(this.presetConnectionsContainer);
    this.seamHoverTracker = new SeamHoverTracker(this.viewport, this.app.stage);
    this.postEditRenderer = new PostEditRenderer(this.postEditContainer);
    this.backgroundImageController = new BackgroundImageController(() => this.viewport);
    this.floorLabelDragController = new FloorLabelDragController(() => this.viewport);
    const activeModeMargin = () => this.activeModeMargin();
    this.compositionShapeController = new CompositionShapeController(() => this.viewport, {
      start: (x, y) => this.interaction.defaultPan.begin(x, y),
      move: (x, y) => this.interaction.defaultPan.move(x, y),
      end: () => this.interaction.defaultPan.end(),
    }, activeModeMargin);
    this.cutLineDragController = new CutLineDragController(() => this.viewport, {
      start: (x, y) => this.interaction.defaultPan.begin(x, y),
      move: (x, y) => this.interaction.defaultPan.move(x, y),
      end: () => this.interaction.defaultPan.end(),
    });
    this.teleportConnectorEditController = new TeleportConnectorEditController(
      () => this.viewport,
      // The paths come from the instance that is drawn: the other one is not kept current while its card is closed, so asking it would redraw it per call.
      () => {
        const { activeRenderMode: mode, openCard } = useMazeStore.getState();
        if (!mode) return [];
        return openCard === "rendering" ? this.renderingRenderer.getTeleportConnectorPaths(mode) : this.imageExportRenderer.getTeleportConnectorPaths(mode);
      },
      {
        start: (x, y) => this.interaction.defaultPan.begin(x, y),
        move: (x, y) => this.interaction.defaultPan.move(x, y),
        end: () => this.interaction.defaultPan.end(),
      },
      this.cutLinesContainer,
    );
    this.cutLinesOverlay = new CutLinesOverlay(this.cutLinesContainer);
    this.creaseExportOverlay = new CreaseExportOverlay(this.cutLinesContainer, () => this.renderingRenderer.cutPlan);

    // After the crease overlay, which draws the marks the highlight frames: above them, and unclipped by the cut region.
    this.topologyWarningHighlight = new TopologyWarningHighlight(this.cutLinesContainer, () => this.renderingRenderer.cutPlan);

    this.viewportListeners = [
      this.cutLinesOverlay,
      this.creaseExportOverlay,
      this.topologyWarningHighlight,
      this.teleportConnectorEditController,
      this.generationRenderer,
      this.fieldEditorOverlay,
      this.primitivePreviewOverlay,
      this.zonesRenderer,
      this.presetConnectionsRenderer,
      this.postEditRenderer,
      this.tessellationRenderer,
      this.analyticsRenderer,
      this.renderingRenderer,
      this.imageExportRenderer,
      this.exportFrameOverlay,
    ];

    this.presetConnectionsController = new PresetConnectionsController(
      () => this.viewport,
      this.presetConnectionsRenderer,
      (x, y) => { this.viewport.x = x; this.viewport.y = y; this.syncLayersToViewport(); },
    );
    this.scenarioPositionController = new ScenarioPositionController(
      () => this.viewport,
      this.presetConnectionsRenderer,
      (x, y) => { this.viewport.x = x; this.viewport.y = y; this.syncLayersToViewport(); },
    );
    this.postEditController = new PostEditController(
      () => this.viewport,
      this.postEditRenderer,
      (x, y) => { this.viewport.x = x; this.viewport.y = y; this.syncLayersToViewport(); },
    );

    this.hoverProvider = new DefaultHoverProvider(
      () => this.viewport,
      () => this.getProjectionFor(this.getActiveFieldConfig(useMazeStore.getState())),
    );

    this.canvasMirror = new CanvasMirror(this.app);
    setCompositionPlacementMargin(activeModeMargin);
    this.interaction = new SceneInteraction({
      app: this.app,
      mirrorClientX: (x) => this.canvasMirror.mirrorClientX(x),
      viewport: this.viewport,
      getFieldEditController: () => this.fieldEditController,
      fieldEditorOverlay: this.fieldEditorOverlay,
      getBackgroundImageCursor: (x, y) => this.backgroundImageController.getCursor(x, y),
      getController: (st) => this.getController(st),
      getHoverProvider: (st) => this.getHoverProvider(st),
      onHoverChanged: (info) => this.hoverCallback?.(info),
      onViewportChanged: (canvasOnly) => this.syncLayersToViewport(canvasOnly ? "canvas" : "layout"),
      onResetZoom: () => this.resetZoomToOne(),
      prepareCompositionClick: (x, y) => prepareCompositionClick(this.viewport, activeModeMargin, x, y),
    });

    this.fieldEditController = new FieldEditController(
      app.canvas,
      () => {
        const state = useMazeStore.getState();
        const cfg = state.floorFields[state.activeFloorId].fieldConfig;
        return makeProjection(cfg);
      },
      () => this.viewport,
      {
        startPan: (x, y) => this.interaction.defaultPan.begin(x, y),
        movePan: (x, y) => this.interaction.defaultPan.move(x, y),
        endPan: () => this.interaction.defaultPan.end(),
      },
      {
        onPreviewUpdate: (cells, btn, _kind, cfg, geometry, smoothedOutCells) => {
          this.primitivePreviewOverlay.update(cells, btn, cfg, geometry, smoothedOutCells);
        },
        onPreviewClear: () => {
          this.primitivePreviewOverlay.clear();
        },
        onSelectionMovePreview: (sourceCells, temporaryCells) => {
          this.fieldEditorOverlay.setSelectionMovePreview(sourceCells, temporaryCells);
        },
        onPrimitiveCommit: (cells, _btn) => {
          const store = useMazeStore.getState();
          if (zoneEditActive(store)) {
            if (_btn === 2) store.removeZoneCells(cells);
            else if (_btn === 0) store.addZoneCells(cellsInActiveField(store, cells));
            return;
          }
          if (_btn === 2) store.removeFieldPoints(cells);
          else if (_btn === 0) store.addFieldPoints(cells);
        },
        onSelectionMove: (cells, vector) => {
          const beforeState = useMazeStore.getState();
          if (zoneEditActive(beforeState)) return beforeState.moveZoneCells(cells, vector);
          const before = beforeState.floorFields[beforeState.activeFloorId].fieldPoints;
          beforeState.moveFieldPoints(cells, vector);
          const afterState = useMazeStore.getState();
          const fieldPointsChanged = afterState.floorFields[afterState.activeFloorId].fieldPoints !== before;
          const moveQueuedForConfirmation = afterState.fieldEditConfirmation !== null
            && afterState.fieldEditConfirmation !== beforeState.fieldEditConfirmation;
          return fieldPointsChanged || moveQueuedForConfirmation;
        },
        onSizeReadout: (readout) => {
          this.fieldSizeReadout = readout;
          this.fieldSizeCallback?.(readout);
        },
        onMirrorPreviewUpdate: (axis, polygon) => {
          this.fieldEditorOverlay.scheduleMirrorPreview(axis, polygon);
        },
      },
    );

    // Renderers react to store updates by editing Pixi objects, which the scheduler's render-group
    // hooks already pick up; this explicit request is the safety net for any update path they miss.
    this.unsubscribeRender = useMazeStore.subscribe(() => { this.renderScheduler.requestRender(); this.teleportConnectorEditController.requestRender(); });
    // The active floor's cut lines, creases and connector editing sit on its picture: hidden while a composition is drawn (GitHub issue #1099).
    const syncCompositionMaze = (state: ReturnType<typeof useMazeStore.getState>): void => { this.cutLinesContainer.visible = !compositionActive(state); };
    syncCompositionMaze(useMazeStore.getState());
    this.unsubscribeCompositionMaze = useMazeStore.subscribe(syncCompositionMaze);
    this.subscribeToEditField();
    this.subscribeToPreview();
    this.subscribeToExportFit();
    this.subscribeToQualityOpen();
    this.subscribeToQualityRulesReconfirm();
    this.unwatchDevicePixelRatio = watchDevicePixelRatio((dpr) => this.applyDevicePixelRatio(dpr));
    this.syncLayersToViewport();
  }

  /** Resolves the controller that owns pointer interaction for the current card, or null for default pan. */
  private getController(st: ReturnType<typeof useMazeStore.getState>): PointerHandler | null {
    if (isTeleportConnectorEditActive(st)) return this.teleportConnectorEditController;
    if (isFloorLabelDragActive(st)) return this.floorLabelDragController;
    if (selectedEditableShape(st) || (compositionEditing(st) && st.compositionTool !== null)) return this.compositionShapeController;
    if (hasManualCutLine(st)) return this.cutLineDragController;
    if (backgroundImageEditMode(st) !== null) {
      return this.backgroundImageController;
    }
    if (fieldToolsActive(st)) return this.fieldEditController;
    if (st.openCard === "preset_connections") return this.presetConnectionsController;
    if (scenarioMazeShown(st)) return this.scenarioPositionController;
    if (st.openCard === "post_edit") return this.postEditController;
    return null;
  }

  /** Which FieldConfig represents "the current field" for hover purposes, per open card.
   * NOT reused by refit() — refit()'s fieldCfg answers a different question (what to fit when the
   * maze view is NOT shown), which only partially overlaps with this table. */
  private getActiveFieldConfig(st: ReturnType<typeof useMazeStore.getState>): FieldConfig {
    return TESSELLATION_CONFIG_BY_CARD[st.openCard](st);
  }

  private getProjectionFor(cfg: FieldConfig): TessellationProjection {
    if (this.cachedProjection?.cfg !== cfg) {
      this.cachedProjection = { cfg, projection: makeProjection(cfg) };
    }
    return this.cachedProjection.projection;
  }

  /** Resolves the active hover provider for the current card. Currently every card uses the same
   * generic cell-lookup provider; a future per-feature override (e.g. edge hit-testing) would
   * branch on st.openCard here the same way getController() does. `st` is unused today — kept for
   * signature mirror with getController() and because that future branch will need it. */
  private getHoverProvider(st: ReturnType<typeof useMazeStore.getState>): HoverProvider {
    void st;
    return this.hoverProvider;
  }

  /** Supports exactly one listener — HoverInfoPanel. Calling this while a different listener is
   * already registered clears it (sends null) before attaching the new one, so no stale value
   * survives a hot-swap (e.g. React StrictMode double-invoke, or panel remount). Re-passing the
   * same callback instance is a no-op. */
  setHoverListener(cb: ((info: HoverInfo | null) => void) | null): void {
    if (cb === this.hoverCallback) return;
    this.hoverCallback?.(null);
    this.hoverCallback = cb;
  }

  /** Same one-listener contract as `setHoverListener` — HoverInfoPanel's viewport-scale readout,
   * fired from `syncLayersToViewport()` on every pan/zoom (not just hover-triggered pointer
   * moves), since a wheel-zoom without pointer movement wouldn't otherwise notify it. */
  setViewportScaleListener(cb: ((scale: number) => void) | null): void {
    if (cb === this.viewportScaleCallback) return;
    this.viewportScaleCallback = cb;
    this.viewportScaleCallback?.(this.viewport.scale.x);
  }

  /** Same one-listener contract — HoverInfoPanel's field-editor selection / stretched-shape size
   * readout (GitHub issue #863). */
  setFieldSizeListener(cb: ((readout: FieldSizeReadout) => void) | null): void {
    if (cb === this.fieldSizeCallback) return;
    this.fieldSizeCallback?.(EMPTY_FIELD_SIZE_READOUT);
    this.fieldSizeCallback = cb;
    this.fieldSizeCallback?.(this.fieldSizeReadout);
  }

  /** Resets the current viewport transform back to a 1:1 scale while keeping the same world point
   * under the screen center. */
  resetZoomToOne(): void {
   const currentScale = this.viewport.scale.x;
   if (!Number.isFinite(currentScale) || currentScale === 0 || Math.abs(currentScale - 1) < 1e-9) return;
   const cx = this.app.screen.width / 2;
   const cy = this.app.screen.height / 2;
   this.viewport.x = cx + (this.viewport.x - cx) / currentScale;
   this.viewport.y = cy + (this.viewport.y - cy) / currentScale;
   this.viewport.scale.set(1);
   this.syncLayersToViewport();
  }

  /** Keeps the view shared by every card but Image Export while the export has its own. */
  private readonly sharedViewKeeper = new SharedViewKeeper();

  /** The Image Export card opens with the same fit as the auto-zoom button (`refit`), the view of the other cards is restored on leaving it. */
  private subscribeToExportFit(): void {
    let prevCard = useMazeStore.getState().openCard;
    this.unsubscribeExportFit = useMazeStore.subscribe((state) => {
      if (state.openCard === prevCard) return;
      const leftExport = isExportCard(prevCard);
      prevCard = state.openCard;
      if (fitsOnOpen(state.openCard)) {
        // The export has a view of its own: the one every other card shares is kept aside and comes back on leaving it.
        this.sharedViewKeeper.enterExport();
        this.refit();
        return;
      }
      this.fitFollowsResize = false;
      if (leftExport) {
        const shared = this.sharedViewKeeper.leaveExport();
        if (shared) this.setViewportTransform(shared.x, shared.y, shared.scale);
      }
    });
  }

  private subscribeToPreview(): void {
    let prevPreview = useMazeStore.getState().previewFieldConfig;
    let prevCard = useMazeStore.getState().openCard;
    this.unsubscribePreview = useMazeStore.subscribe((state) => {
      const previewChanged = state.previewFieldConfig !== prevPreview;
      const openChanged = state.openCard !== prevCard;
      prevPreview = state.previewFieldConfig;
      prevCard = state.openCard;
      if (previewChanged || openChanged) {
        this.syncLayersToViewport();
      }
    });
  }

  private subscribeToQualityOpen(): void {
    let prevCard = useMazeStore.getState().openCard;
    this.unsubscribeQualityOpen = useMazeStore.subscribe((state) => {
      if (state.openCard !== prevCard) {
        const wasQuality = prevCard === "quality";
        const isQuality = state.openCard === "quality";
        prevCard = state.openCard;
        if (isQuality) this.renderScheduler.setSuspended(true);
        else if (wasQuality) this.renderScheduler.setSuspended(false);
      }
    });
  }

  /** Keeps post-edit's QC report/analytics in sync with the active ruleset (GitHub issue #111) —
   * editing checks/strategies/stages in the Quality panel while a maze is loaded otherwise leaves
   * `postEditAnalytics` stale, still reflecting whatever ruleset was active at the last confirm.
   * Debounces a `confirmPostEdit()` (~300ms, same interval `PostEditController.scheduleConfirm`
   * uses for edge edits) on every `rules`/`stages` change, and flushes immediately — bypassing the
   * debounce — the moment the user leaves the Quality panel, so the report is never left stale
   * once the panel that could have caused the staleness closes. `confirmPostEdit` itself is a
   * no-op before the first generation (`postEditDraftEdges === null`), so no extra guard is needed
   * here for that case. */
  private subscribeToQualityRulesReconfirm(): void {
    let prevRules = useMazeStore.getState().rules;
    let prevStages = useMazeStore.getState().stages;
    let prevCard = useMazeStore.getState().openCard;
    this.unsubscribeQualityRules = useMazeStore.subscribe((state) => {
      const rulesChanged = state.rules !== prevRules || state.stages !== prevStages;
      prevRules = state.rules;
      prevStages = state.stages;
      const wasQuality = prevCard === "quality";
      const leftQuality = wasQuality && state.openCard !== "quality";
      prevCard = state.openCard;

      if (leftQuality) {
        if (this.qualityRulesConfirmTimer !== null) {
          clearTimeout(this.qualityRulesConfirmTimer);
          this.qualityRulesConfirmTimer = null;
        }
        void useMazeStore.getState().confirmPostEdit();
        return;
      }
      if (rulesChanged && state.openCard === "quality") {
        if (this.qualityRulesConfirmTimer !== null) clearTimeout(this.qualityRulesConfirmTimer);
        this.qualityRulesConfirmTimer = setTimeout(() => {
          this.qualityRulesConfirmTimer = null;
          void useMazeStore.getState().confirmPostEdit();
        }, 300);
      }
    });
  }

  private subscribeToEditField(): void {
    const initial = useMazeStore.getState();
    let prevCard = initial.openCard;
    let prevFloorId = initial.activeFloorId;
    let prevMode = initial.floorFields[initial.activeFloorId].fieldEditMode;
    let prevPrimitive = initial.floorFields[initial.activeFloorId].fieldPrimitive;
    let prevOperation = initial.floorFields[initial.activeFloorId].fieldOperation;
    let prevFieldPoints = initial.floorFields[initial.activeFloorId].fieldPoints;
    let prevConfig = initial.floorFields[initial.activeFloorId].fieldConfig;
    let prevFrameVisible = initial.showPrimitiveFrame;
    this.primitivePreviewOverlay.setFrameVisible(initial.showPrimitiveFrame);
    this.unsubscribeEditField = useMazeStore.subscribe((state) => {
      const field = state.floorFields[state.activeFloorId];
      const isFieldSetup = state.openCard === "field_setup";
      const openChanged = state.openCard !== prevCard;
      const floorChanged = state.activeFloorId !== prevFloorId;
      const modeChanged = field.fieldEditMode !== prevMode;
      const primitiveChanged = field.fieldPrimitive !== prevPrimitive;
      const operationChanged = field.fieldOperation !== prevOperation;
      const fieldPointsChanged = field.fieldPoints !== prevFieldPoints;
      const configChanged = field.fieldConfig !== prevConfig;
      const frameVisibilityChanged = state.showPrimitiveFrame !== prevFrameVisible;
      prevCard = state.openCard;
      prevFloorId = state.activeFloorId;
      prevMode = field.fieldEditMode;
      prevPrimitive = field.fieldPrimitive;
      prevOperation = field.fieldOperation;
      prevFieldPoints = field.fieldPoints;
      prevConfig = field.fieldConfig;
      prevFrameVisible = state.showPrimitiveFrame;
      if (frameVisibilityChanged) this.primitivePreviewOverlay.setFrameVisible(state.showPrimitiveFrame);
      let selectionMoveCommitted = false;
      if ((modeChanged || primitiveChanged || operationChanged) && this.fieldEditController.hasSelectionPreview()) {
        selectionMoveCommitted = this.fieldEditController.commitPendingSelectionMove();
      }
      if (!selectionMoveCommitted && shouldCancelFieldEditGesture({
        openChanged,
        floorChanged,
        modeChanged,
        primitiveChanged,
        operationChanged,
        configChanged,
        fieldPointsChanged,
        fieldEditMode: field.fieldEditMode,
        fieldPrimitive: field.fieldPrimitive,
      })) {
        this.fieldEditController.cancelPointerGesture();
        this.primitivePreviewOverlay.clear();
        this.fieldEditorOverlay.updateHover(null, field.fieldConfig);
      }
      if (!isFieldSetup) {
        return;
      }
      if (openChanged) return;
    });
  }

  private syncLayersToViewport(navigation?: "layout" | "canvas"): void {
    for (const layer of this.syncedLayers) {
      // Ctrl/Cmd navigation intentionally moves only the maze canvas within the print sheet.
      if (navigation === "canvas" && layer === this.imageExportFrameContainer) continue;
      if (navigation === "layout" && layer === this.imageExportFrameContainer) {
        const ratio = this.viewport.scale.x / this.lastSyncedViewport.scale;
        layer.x = this.viewport.x - this.lastSyncedViewport.x * ratio + layer.x * ratio;
        layer.y = this.viewport.y - this.lastSyncedViewport.y * ratio + layer.y * ratio;
        layer.scale.set(layer.scale.x * ratio);
        this.exportFrameOverlay.setFrameViewport(layer.x, layer.y, layer.scale.x);
        continue;
      }
      layer.x = this.viewport.x;
      layer.y = this.viewport.y;
      layer.scale.x = this.viewport.scale.x;
      layer.scale.y = this.viewport.scale.y;
      if (layer === this.imageExportFrameContainer) this.exportFrameOverlay.setFrameViewport(layer.x, layer.y, layer.scale.x);
    }
    this.lastSyncedViewport = { x: this.viewport.x, y: this.viewport.y, scale: this.viewport.scale.x };
    this.sharedViewKeeper.onViewport(this.lastSyncedViewport, isExportCard(useMazeStore.getState().openCard));
    // The user moved the view: it is theirs now, a resize no longer fits it again.
    const fit = this.lastFit;
    if (this.fitFollowsResize && fit && (fit.x !== this.viewport.x || fit.y !== this.viewport.y || fit.scale !== this.viewport.scale.x)) this.fitFollowsResize = false;
    for (const listener of this.viewportListeners) {
      const args = [
        this.viewport.x,
        this.viewport.y,
        this.app.screen.width,
        this.app.screen.height,
        this.viewport.scale.x,
      ] as const;
      if (navigation === undefined) listener.onViewportChanged(...args);
      else listener.onViewportChanged(...args, navigation);
    }
    setCanvasLabelView(this.app.stage, this.viewport.scale.x, this.app.screen.width, this.app.screen.height);
    this.viewportScaleCallback?.(this.viewport.scale.x);
    this.renderScheduler.requestRender();
  }

  exportPng(settings: PngExportSettings): Promise<Blob | null> {
    return this.pngExporter.export(settings);
  }

  /** The export sheet's box in world units (`ExportFrameOverlay.getSheetWorldBox`), for the composition grid. */
  getSheetWorldBox(): { minX: number; minY: number; maxX: number; maxY: number } | null {
    return this.exportFrameOverlay.getSheetWorldBox();
  }

  getViewportScale(): number {
    return this.viewport.scale.x;
  }

  /** The live on-screen Pixi canvas element (GitHub issue #507's eyedropper) — used only to
   *  resolve its screen rect. Its own WebGL buffer isn't `preserveDrawingBuffer`, so pixels are
   *  always read back through `extract.pixels()` (`sampleColorAt` / `sampleRegionAt`), never via
   *  a raw `drawImage` of the element. */
  get canvas(): HTMLCanvasElement {
    return this.app.canvas;
  }

  /** Converts client (viewport) coordinates to the canvas's own physical-pixel space (canvas rect
   *  + device pixel ratio, same conversion `SceneInteraction`'s wheel handler applies). Returns
   *  `null` for a point outside the canvas. */
  private clientToCanvasPx(clientX: number, clientY: number): { px: number; py: number } | null {
    const rect = this.app.canvas.getBoundingClientRect();
    if (clientX < rect.left || clientX >= rect.right || clientY < rect.top || clientY >= rect.bottom) return null;
    return {
      px: Math.floor((this.canvasMirror.mirrorClientX(clientX) - rect.left) * (this.app.canvas.width / rect.width)),
      py: Math.floor((clientY - rect.top) * (this.app.canvas.height / rect.height)),
    };
  }

  /** Reads the rendered color at the given client (viewport) coordinates via
   *  `renderer.extract.pixels()` (GitHub issue #507's eyedropper) — samples the actual on-screen
   *  stage, not the maze model, so it picks up backgrounds, grid, and anything else drawn.
   *  Returns `null` for a point outside the canvas. Packed 24-bit RGB. */
  sampleColorAt(clientX: number, clientY: number): number | null {
    const canvasPx = this.clientToCanvasPx(clientX, clientY);
    if (!canvasPx) return null;
    const resolution = this.app.renderer.resolution;
    const unit = Math.max(1, 1 / resolution);
    const { pixels, width, height } = this.app.renderer.extract.pixels({
      target: this.app.stage,
      frame: new Rectangle(canvasPx.px / resolution, canvasPx.py / resolution, unit, unit),
    });
    if (width === 0 || height === 0) return null;
    return (pixels[0] << 16) | (pixels[1] << 8) | pixels[2];
  }

  /** Reads a square of raw RGBA pixels (canvas physical pixels) around the given client
   *  coordinates, for the eyedropper's magnified loupe (GitHub issue #507) — the loupe can't
   *  `drawImage` the live canvas directly (see `canvas` getter), so it reads the same way
   *  `sampleColorAt` does and paints the region itself. `radiusPx` is how many whole pixels to
   *  include on each side of the sampled pixel, so the region is always `2*radiusPx + 1` pixels
   *  wide/tall — an odd count with the sampled pixel exactly centered (an even-width region has no
   *  single center pixel, so a crosshair drawn at its middle would sit on the boundary between two
   *  pixels instead of inside one). Returns `null` for a point outside the canvas; the region is
   *  clamped to the canvas bounds, so it can come back smaller near an edge (off-center there, but
   *  edge pixels are rarely picked). */
  sampleRegionAt(clientX: number, clientY: number, radiusPx: number): { pixels: Uint8ClampedArray; width: number; height: number; centerX: number; centerY: number } | null {
    const canvasPx = this.clientToCanvasPx(clientX, clientY);
    if (!canvasPx) return null;
    const resolution = this.app.renderer.resolution;
    const left = Math.max(0, canvasPx.px - radiusPx);
    const top = Math.max(0, canvasPx.py - radiusPx);
    const right = Math.min(this.app.canvas.width, canvasPx.px + radiusPx + 1);
    const bottom = Math.min(this.app.canvas.height, canvasPx.py + radiusPx + 1);
    const w = right - left;
    const h = bottom - top;
    if (w <= 0 || h <= 0) return null;
    const { pixels, width, height } = this.app.renderer.extract.pixels({
      target: this.app.stage,
      frame: new Rectangle(left / resolution, top / resolution, w / resolution, h / resolution),
    });
    if (width === 0 || height === 0) return null;
    const region = { pixels, width, height, centerX: canvasPx.px - left, centerY: canvasPx.py - top };
    return this.canvasMirror.isMirrored() ? mirrorRegionColumns(region) : region;
  }

  /** Physical 1:1 request from the print settings panel (GitHub issue #476) — a pure viewport
   * command that centres and zooms the complete print layout to `targetScale`. It does not touch
   * print placement (`print.scale`/`anchor`/`offset`). */
  applyPrintPhysicalZoom(targetScale: number): void {
    this.exportFrameOverlay.applyViewportScaleAroundFrameCentre(targetScale);
  }

  /** Re-renders at the new display density after the window moves to a monitor with a different
   * device pixel ratio (or browser zoom changes) — `resolution` is otherwise fixed at app init, so
   * moving onto a Retina display would leave the canvas blurry, and moving off it would keep
   * rendering at 2x for nothing. The screen size in CSS pixels is unchanged; only the backing
   * buffer is resized. MSAA (`antialias`) is a WebGL context attribute and stays as chosen at init. */
  private applyDevicePixelRatio(dpr: number): void {
    if (dpr === this.app.renderer.resolution) return;
    this.app.renderer.resize(this.app.screen.width, this.app.screen.height, dpr);
    this.renderScheduler.requestRender();
  }

  /** Re-notifies every `viewportListeners` entry (and `ExportFrameOverlay`'s screen-space frame,
   * via `syncLayersToViewport`'s fresh `app.screen.width/height` read) with the current viewport
   * transform, without changing it — for a real canvas-size change (the DOM element itself
   * resized, e.g. a side panel opening/closing, DevTools toggling) that isn't already followed by
   * a pan/zoom/refit. Pixi's own `resizeTo` updates `app.screen` on such a resize, but it's driven
   * by its own internal `ResizeObserver` on the same element — independent of, and not ordered
   * relative to, the caller's own observer that triggers this method, so `app.screen` can still be
   * one tick stale here. `app.resize()` forces Pixi to resync `app.screen` to the canvas element's
   * actual current size synchronously before anything reads it. */
  notifyScreenResized(): void {
    this.app.resize();
    this.syncLayersToViewport();
    // A side panel mounting after the card opened changes the canvas size: the fit made at opening is made again for it.
    if (this.fitFollowsResize && fitsOnOpen(useMazeStore.getState().openCard)) {
      this.refit();
      return;
    }
    this.exportFrameOverlay.notifyExternalResize();
  }

  /** Directly sets the editor viewport's transform (used by `ExportFrameOverlay` to push
   * print-settings-panel edits — scale/offset/anchor — back onto the canvas, the inverse
   * direction of its own pan/zoom-to-settings sync). */
  setViewportTransform(x: number, y: number, scale: number, navigation?: "layout" | "canvas"): void {
    this.viewport.x = x;
    this.viewport.y = y;
    this.viewport.scale.set(scale);
    this.syncLayersToViewport(navigation);
  }

  /** Centers and scales the live canvas around one edited connector's authored polyline. */
  focusTeleportConnector(points: readonly [number, number][]): void {
    if (points.length < 2) return;
    const xs = points.map(([x]) => x), ys = points.map(([, y]) => y), pad = 30;
    const { x, y, scale } = fitBoundsViewport({ minX: Math.min(...xs) - pad, minY: Math.min(...ys) - pad, maxX: Math.max(...xs) + pad, maxY: Math.max(...ys) + pad }, this.app.screen.width, this.app.screen.height);
    this.setViewportTransform(x, y, scale);
  }

  /** Centers the active floor's given cell at the fixed 250% editor zoom. */
  focusCell(point: readonly [number, number]): void {
    const state = useMazeStore.getState();
    const cfg = state.floorFields[state.activeFloorId].fieldConfig;
    const center = getCellCenter(point[0], point[1], cfg);
    const scale = 2.5;
    this.setViewportTransform(
      this.app.screen.width / 2 - scale * center.x,
      this.app.screen.height / 2 - scale * center.y,
      scale,
    );
  }

  /** The one fit of the view: the auto-zoom button, and opening the Image Export card. */
  refit(): void {
    this.app.resize();
    this.applyFit();
    this.lastFit = { x: this.viewport.x, y: this.viewport.y, scale: this.viewport.scale.x };
    this.fitFollowsResize = fitsOnOpen(useMazeStore.getState().openCard);
  }

  private activeModeMargin() {
    const { openCard, activeRenderMode } = useMazeStore.getState();
    const renderer = openCard === "rendering" ? this.renderingRenderer : this.imageExportRenderer;
    return (activeRenderMode && renderer.getModeRenderer(activeRenderMode)?.getRequiredExportMargin()) ?? NO_MARGIN;
  }

  private applyFit(): void {
    if (this.exportFrameOverlay.fitLayoutToScreen()) return;
    const { nodes, previewFieldConfig, openCard, floors, floorFields, activeFloorId } = useMazeStore.getState();
    const showsMaze = (openCard === "generation" || openCard === "post_edit" || openCard === "analytics" || openCard === "rendering" || openCard === "compositions" || openCard === "image_export") && nodes.length > 0;
    const activeFloorIndex = Math.max(floors.findIndex((f) => f.id === activeFloorId), 0);
    const state = useMazeStore.getState();
    const modeMargin = () => this.activeModeMargin();
    // The composition replaces the active floor's picture, so the fit follows all of its elements, not one floor or cut sheet.
    const compositionBox = compositionActive(state) ? compositionBounds(state, modeMargin) : null;
    const cutBounds = compositionBox ? undefined : resolveActiveCutPlan(state, modeMargin)?.bounds;
    // A shown paper layout is fitted whole, with the composition when there is one.
    const sheetBox = shownPaperLayoutBox(state);
    const layoutBox = sheetBox && compositionBox
      ? { minX: Math.min(sheetBox.minX, compositionBox.minX), minY: Math.min(sheetBox.minY, compositionBox.minY), maxX: Math.max(sheetBox.maxX, compositionBox.maxX), maxY: Math.max(sheetBox.maxY, compositionBox.maxY) }
      : sheetBox;
    // The digital export fits its future image's frame (content plus margin), not the bare maze, so the frame is fully visible.
    const digitalFrameBox = openCard === "image_export" && state.pngExportSettings.outputMode === "digital" ? this.exportFrameOverlay.getSheetWorldBox() : null;
    const { x, y, scale } = layoutBox
      ? fitBoundsViewport(layoutBox, this.app.screen.width, this.app.screen.height)
      : digitalFrameBox
      ? fitBoundsViewport(digitalFrameBox, this.app.screen.width, this.app.screen.height)
      : compositionBox
      ? fitBoundsViewport(compositionBox, this.app.screen.width, this.app.screen.height)
      : cutBounds
      ? fitBoundsViewport(cutBounds, this.app.screen.width, this.app.screen.height)
      : showsMaze
      ? fitMazeViewport(
        floors.map((f) => floorFields[f.id].fieldConfig),
        nodes,
        activeFloorIndex,
        this.app.screen.width,
        this.app.screen.height,
      )
      : fitFieldViewport(
        openCard === "basic_config" ? previewFieldConfig : floorFields[activeFloorId].fieldConfig,
        openCard === "basic_config" ? [previewFieldConfig] : floors.map((f) => floorFields[f.id].fieldConfig),
        this.app.screen.width,
        this.app.screen.height,
      );
    this.viewport.scale.set(scale);
    this.viewport.x = x;
    this.viewport.y = y;
    this.syncLayersToViewport();
  }

  destroy(): void {
    this.hoverCallback?.(null);
    this.unsubscribeRender?.();
    this.unwatchDevicePixelRatio?.();
    this.unsubscribeEditField?.();
    this.unsubscribePreview?.();
    this.unsubscribeExportFit?.();
    this.unsubscribeQualityOpen?.();
    this.unsubscribeQualityRules?.();
    this.unsubscribeCompositionMaze?.();
    if (this.qualityRulesConfirmTimer !== null) clearTimeout(this.qualityRulesConfirmTimer);
    this.generationRenderer.destroy();
    this.tessellationRenderer.destroy();
    this.analyticsRenderer.destroy();
    this.renderingRenderer.destroy();
    this.imageExportRenderer.destroy();
    this.exportFrameOverlay.destroy();
    this.cutLinesOverlay.destroy();
    this.creaseExportOverlay.destroy();
    this.topologyWarningHighlight.destroy();
    this.teleportConnectorEditController.destroy();
    this.fieldEditorOverlay.destroy();
    this.primitivePreviewOverlay.destroy();
    this.zonesRenderer.destroy();
    this.zoneHoverOverlay.destroy();
    this.presetConnectionsRenderer.destroy();
    this.seamHoverTracker.destroy();
    this.presetConnectionsController.destroy();
    this.postEditRenderer.destroy();
    this.postEditController.destroy();
    this.fieldEditController.destroy();
    this.interaction.destroy();
    this.canvasMirror.destroy();
    this.renderScheduler.destroy();
    this.app.destroy();
  }
}

/** The cards whose opening fits the view the way the auto-zoom button does. */
function fitsOnOpen(card: string | null): boolean {
  return isExportCard(card);
}

/** The card whose view is its own, apart from the one every other card shares. */
function isExportCard(card: string | null): boolean {
  return card === "image_export";
}
