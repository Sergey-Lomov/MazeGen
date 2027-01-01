import { create } from "zustand";
import { notify } from "../notifications/notificationStore";
import { PROJECT_LOAD_SOURCE, PROJECT_LOAD_CODES } from "./projectLoadNotifications";
import { decodePoint, encodePoint } from "../domain/tessellationProjection";
import type { MazeStore, MazeState } from "./storeTypes";
import { guardPresetEdits } from "./presetEditGuard";
import { guardScenarioEdits } from "./scenarioEditGuard";
import { createTessellationSlice } from "./slices/tessellationSlice";
import { createFloorFieldSlice } from "./slices/floorFieldSlice";
import { createPresetConnectionsSlice } from "./slices/presetConnectionsSlice";
import { createGenerationSlice, generateWithSeedAsync } from "./slices/generationSlice";
import { elementsForTessellation } from "../domain/shapeTemplates";
import { createAnalyticsOverlaySlice } from "./slices/analyticsOverlaySlice";
import { createPostEditSlice } from "./slices/postEditSlice";
import { createImageExportSlice } from "./slices/imageExportSlice";
import { chooseFloorLabelModeOnce } from "./floorLabelModeChoice";
import { createFloorsSlice } from "./slices/floorsSlice";
import { createTopologySlice } from "./slices/topologySlice";
import { createZonesSlice, zoneCountersForRules } from "./slices/zonesSlice";
import { createCoordinateWarningSlice } from "./slices/coordinateWarningSlice";
import { createScenarioSlice, scenarioProjectState } from "./slices/scenarioSlice";
import { createSidePanelSlice } from "./slices/sidePanelSlice";
import { createCompositionSlice, defaultCompositionState } from "./slices/compositionSlice";
import { matchesAutoCompositions } from "../composition/floorCompositions";
import { TRANSIENT_UI_STATE } from "./transientUiState";
import { installTopologySync } from "./topologySync";
import { installAutoCompositionsSync } from "./autoCompositionsSync";
import { installScenarioIconSync } from "./scenarioIconSync";
import { installAutoZoneSync } from "./autoZoneSync";
import { installFieldClipboardSync } from "./fieldClipboardSync";
import { installTeleportConnectorPathSync, retainLiveTeleportConnectorPaths } from "./teleportConnectorPathSync";
import { installExportEditStateSync } from "./exportEditStateSync";
import { installPanelStaleSync } from "./panelStaleSync";
import { rulesFromFile } from "./slices/generationSliceHelpers";
import { buildPreviewState, buildResetMazeState, composeFieldConfig, deriveEditState, selectedShapeFor, recomputeAutoLock, hasGeneration } from "./storeHelpers";
import type { FloorFieldConfig } from "./storeTypes";
import { warmCartesianCache } from "../domain/cartesianCache";
import { resolveFieldConfig } from "../domain/tessellationCells";
import { replayPostEditCommandsFailClosed } from "../domain/postEditReplay";
import { derivedStateToLegacyFields as legacyFieldsFor, nextPostEditIdCounters, nextSplitSlotIdCounters } from "./slices/postEditSliceHelpers";

/** Identifies the newest project load so an older asynchronous load cannot hide its progress UI. */
let latestProjectLoadRequestId = 0;

export type {
  PostEditEdgeKind, PostEditTool, PostEditEdge, PostEditMeta, PostEditAnalytics,
  PostEditTeleportDirection, PostEditTeleportEntry, PostEditTeleportEndpointHit,
  PostEditVerticalPassageDirection, PostEditVerticalPassageEntry, PostEditVerticalPassageEndpointHit, PostEditElevatorEntry,
  PostEditElevatorEndpointHit, PostEditVerticalDragFailure,
  TessellationKind, HexOrientation, TriOrientation,
  BackgroundImageLayerMode,
  BackgroundAutoFillMode,
  FieldPrimitive, FieldOperation, FeatureId, RenderModeId, LinkIconVisibility, ZoneOverrideDisplay, ExportFormatId, MazeState,
  PngExportOutputMode, PngCanvasMode, PrintDensity, PaperSize, PaperOrientation, PrintAnchor,
  DigitalExportSettings, PrintExportSettings, PngExportSettings, FloorState,
} from "./storeTypes";

export { decodePoint };

export const useMazeStore = create<MazeStore>()((...a) => {
  const floorsSlice = createFloorsSlice(...a);
  return guardScenarioEdits(guardPresetEdits({
  ...createTessellationSlice(...a),
  ...createFloorFieldSlice(...a),
  ...createPresetConnectionsSlice(...a),
  ...createGenerationSlice(...a),
  ...createAnalyticsOverlaySlice(...a),
  ...createPostEditSlice(...a),
  ...createImageExportSlice(...a),
  ...floorsSlice,
  ...createTopologySlice(...a),
  ...createZonesSlice(...a),
  ...createCoordinateWarningSlice(...a),
  ...createCompositionSlice(...a),
  ...createScenarioSlice(...a),
  ...createSidePanelSlice(...a),
  // The first floor exists only now (its id is random), so the new project's composition is seeded here.
  ...defaultCompositionState(floorsSlice.floors),

  loadProject: async (file) => {
    const [set, get] = a;
    // The registry loads asynchronously on app start. Applying a file before it settles would skip
    // everything that needs `availableStrategies`, and the first registry load would then replace the
    // loaded quality rules with the defaults (GitHub issue #967). `loadRegistry` joins a load in
    // flight and starts a fresh one after a failure, so one call covers both waiting and retrying.
    if (!get().registryLoaded) await get().loadRegistry();
    if (!get().registryLoaded) {
      notify({ source: PROJECT_LOAD_SOURCE, code: PROJECT_LOAD_CODES.engineNotLoaded });
      return;
    }
    const targetOpenCard = file.ui.openCard;
    const { kind, params, hexOrientation, triOrientation } = file.tessellation;
    const tessellation = { kind, params };
    const previewState = buildPreviewState(tessellation, hexOrientation, triOrientation);

    // Build each floor's own FloorFieldConfig (GitHub issue #338) — mirrors deriveTessellationFromConfig's
    // per-config derivation, applied per floor instead of once maze-wide.
    const floorFields: Record<string, FloorFieldConfig> = {};
    for (const floor of file.floors.floors) {
      const ff = file.floorFields[floor.id];
      const fieldConfig = composeFieldConfig(tessellation, ff.shape, hexOrientation, triOrientation);
      const selectedShape = selectedShapeFor(fieldConfig);
      const freeFieldPoints = {
        square: new Set(ff.freeFieldPoints.square.map(([x, y]) => encodePoint(x, y))),
        hex: new Set(ff.freeFieldPoints.hex.map(([x, y]) => encodePoint(x, y))),
        tri: new Set(ff.freeFieldPoints.tri.map(([x, y]) => encodePoint(x, y))),
        cairo: new Set(ff.freeFieldPoints.cairo.map(([x, y]) => encodePoint(x, y))),
        square_octagon: new Set(ff.freeFieldPoints.square_octagon.map(([x, y]) => encodePoint(x, y))),
        brick: new Set(ff.freeFieldPoints.brick.map(([x, y]) => encodePoint(x, y))),
        trihexagonal: new Set(ff.freeFieldPoints.trihexagonal.map(([x, y]) => encodePoint(x, y))),
        snub_hexagonal: new Set(ff.freeFieldPoints.snub_hexagonal.map(([x, y]) => encodePoint(x, y))),
        rhombitrihexagonal: new Set(ff.freeFieldPoints.rhombitrihexagonal.map(([x, y]) => encodePoint(x, y))),
        truncated_hexagonal: new Set(ff.freeFieldPoints.truncated_hexagonal.map(([x, y]) => encodePoint(x, y))),
        truncated_trihexagonal: new Set(ff.freeFieldPoints.truncated_trihexagonal.map(([x, y]) => encodePoint(x, y))),
        elongated_triangular: new Set(ff.freeFieldPoints.elongated_triangular.map(([x, y]) => encodePoint(x, y))),
        snub_square: new Set(ff.freeFieldPoints.snub_square.map(([x, y]) => encodePoint(x, y))),
        curved_quadrilateral: new Set(ff.freeFieldPoints.curved_quadrilateral.map(([x, y]) => encodePoint(x, y))),
        radial: new Set(ff.freeFieldPoints.radial.map(([x, y]) => encodePoint(x, y))),
        voronoi: new Set(ff.freeFieldPoints.voronoi.map(([x, y]) => encodePoint(x, y))),
      };
      const { isEditingField, fieldPoints } = deriveEditState(kind, fieldConfig, freeFieldPoints);
      floorFields[floor.id] = {
        selectedShape,
        savedShapes: Object.fromEntries(ff.savedShapes.map((shape) => [shape.shape, shape])),
        fieldConfig,
        freeFieldPoints,
        isEditingField,
        fieldPoints,
        fieldEditMode: ff.fieldEditMode,
        fieldOperation: "add",
        fieldPrimitive: "point",
        fieldDirty: file.dirtyFlags.field,
      };
    }
    const activeFloorId = file.floors.activeFloorId;
    const activeField = floorFields[activeFloorId];
    const cfg = activeField.fieldConfig;

    // Recompute auto-locked nodes against the active floor's own field.
    const restoredPresetConnections = new Map(file.presets.connections);
    const restoredSplitPointIds = file.presets.splitPointIds ?? Object.keys(file.presets.splitPoints)
      .filter((key) => (file.presets.splitPoints[key] ?? []).length > 0)
      .sort()
      .reduce<Record<string, string>>((ids, key, index) => ({ ...ids, [key]: `s${index + 1}` }), {});
    const restoredSplitPointIdNumbers = Object.values(restoredSplitPointIds)
      .map((id) => Number(id.slice(1)))
      .filter(Number.isInteger);
    const autoLockedNodes = recomputeAutoLock({
      autoLock: file.presets.autoLock,
      activeFloorId,
      floors: file.floors.floors,
      floorFields,
      tessellationKind: kind,
      tessellationParams: params,
      hexOrientation,
      triOrientation,
      presetConnections: restoredPresetConnections,
      presetSplitPoints: file.presets.splitPoints,
      presetSplitPointIds: restoredSplitPointIds,
      _nextPresetSplitPointId: restoredSplitPointIdNumbers.length > 0 ? Math.max(...restoredSplitPointIdNumbers) + 1 : 1,
      presetEntityOrder: file.presets.entityOrder ?? [],
    } as MazeState);

    // Single atomic set of all non-maze state
    warmCartesianCache(cfg, file.floorTopology?.[activeFloorId] ?? null);
    const rules = rulesFromFile(file.quality.rules, get().availableStrategies);
    set({
      // tessellation
      tessellationKind: kind,
      tessellationParams: params,
      hexOrientation,
      triOrientation,
      floorFields,
      floorTopology: file.floorTopology ?? {},
      floorCreases: file.floorCreases ?? {},
      // Every UI mode, prompt, hover and open panel of the previous session ends here, before the
      // saved project's own UI state is restored below (GitHub issue #946).
      ...TRANSIENT_UI_STATE,
      // zones and groups are saved with the project (GitHub issue #1048); the reset above only clears their UI
      zones: (file.zones?.zones ?? []).filter((zone) => zone.kind !== "auto"),
      ...zoneCountersForRules(rules, file.zones?.nextZoneId, file.zones?.nextGroupId),
      zoneGroups: file.zones?.groups ?? [],
      zoneColorOverrides: Object.fromEntries(Object.entries(file.zones?.colorOverrides ?? {}).map(([id, color]) => [Number(id), color])),
      zoneOverrides: file.zones?.generationOverrides ?? [],
      nextZoneOverrideId: file.zones?.nextOverrideId ?? 1,
      exportZoneOverrides: file.zones?.exportOverrides ?? [],
      nextExportZoneOverrideId: file.zones?.nextExportOverrideId ?? 1,
      activeFieldConfig: resolveFieldConfig(cfg),
      tessellationConfirmed: true,
      ...previewState,
      // generation settings (seed used below for generate call)
      seed: file.generation.seed,
      randomSeed: file.generation.randomSeed,
      initialConfig: file.generation.initial,
      elementsConfig: elementsForTessellation(file.generation.elements, cfg.tessellation),
      splitPatternMode: file.generation.splitGeneration.patternMode,
      splitMaxNodes: file.generation.splitGeneration.maxSplitNodes,
      splitPatterns: file.generation.splitGeneration.patterns,
      qcExperiment: file.generation.qcExperiment,
      lastUsedQcExperiment: file.generation.qcExperiment,
      seedHistory: file.generation.seedHistory,
      seedHistoryIndex: file.generation.seedHistoryIndex,
      seedAttachedToHistory: file.generation.seedHistory.length > 0
        && file.generation.seedHistory[file.generation.seedHistoryIndex] === file.generation.seed,
      // quality
      rules,
      stages: file.quality.stages,
      repairMaxIterations: file.quality.repairMaxIterations,
      repairTimeBudgetSecs: file.quality.repairTimeBudgetSecs,
      // presets
      presetConnections: restoredPresetConnections,
      lockedNodes: new Map(file.presets.lockedNodes),
      defaultEdgeState: file.presets.defaultEdgeState,
      autoLock: file.presets.autoLock,
      autoLockedNodes,
      presetGenSource: file.presets.genSource,
      // `validate.ts` already resolves a missing field to "default" (never "random") for project
      // files predating GitHub issue #640, so opening an old project never silently changes its
      // reproducibility.
      generationSourceMode: file.presets.generationSourceMode,
      presetTeleports: file.presets.teleports,
      _nextPresetTeleportId: file.presets.teleports.length === 0
        ? 1
        : Math.max(...file.presets.teleports.map((t) => t.id)) + 1,
      presetVerticalPassages: file.presets.verticalPassages,
      _nextPresetVerticalPassageId: file.presets.verticalPassages.length === 0
        ? 1
        : Math.max(...file.presets.verticalPassages.map((p) => p.id)) + 1,
      presetElevators: file.presets.elevators,
      _nextPresetElevatorId: file.presets.elevators.length === 0
        ? 1
        : Math.max(...file.presets.elevators.map((e) => e.id)) + 1,
      presetSplitPoints: file.presets.splitPoints,
      // reset maze state — will be populated by generate below
      ...buildResetMazeState(),
      generationStatus: "idle" as const,
      generationProgress: null,
      postEditAutoConfirm: file.ui.postEditAutoConfirm,
      postEditDraftEdges: null,
      postEditDraftTeleports: [],
      _nextPostEditTeleportId: 1,
      postEditDraftMeta: null,
      postEditDraftSplitPoints: {},
      postEditEdges: null,
      postEditTeleportEdges: [],
      postEditMeta: null,
      postEditAnalytics: null,
      postEditRefreshError: null,
      postEditDirty: file.dirtyFlags.postEdit,
      presetsDirty: file.dirtyFlags.presets,
      mazeDirty: file.dirtyFlags.maze,
      _postEditRequestId: 0,
      showMaze: true,
      // analytics overlays
      showGridOverlay: file.analytics.showGridOverlay,
      showMazeOverlay: file.analytics.showMazeOverlay,
      showComponentsOverlay: file.analytics.showComponentsOverlay,
      showGraphOverlay: file.analytics.showGraphOverlay,
      showNavGraphOverlay: file.analytics.showNavGraphOverlay,
      showPureCyclesOverlay: file.analytics.showPureCyclesOverlay,
      showRouteOverlay: file.analytics.showRouteOverlay,
      showRegionClassesOverlay: file.analytics.showRegionClassesOverlay,
      analyticsSectionsExpanded: file.analytics.sectionsExpanded,
      // debug settings
      debugMode: file.debug.debugMode,
      debugAutoPlayDelay: file.debug.debugAutoPlayDelay,
      debugArena: null,
      debugStep: 0,
      debugStale: false,
      // ui
      showPresetOrigin: file.ui.showPresetOrigin,
      showPresetLocks: file.ui.showPresetLocks,
      showFieldOrigin: file.ui.showFieldOrigin,
      showPaperLayout: file.ui.showPaperLayout,
      showCompositionPaperLayout: file.ui.showCompositionPaperLayout,
      showBackgroundImage: file.showBackgroundImage ?? false,
      backgroundImage: file.backgroundImage === null || file.backgroundImage === undefined
        ? null
        : {
            ...file.backgroundImage,
            layer: file.backgroundImage.layer ?? "below_grid",
            opacity: file.backgroundImage.opacity ?? 0.5,
          },
      backgroundImageManualPositioning: file.backgroundImageManualPositioning ?? false,
      backgroundImageCropping: file.backgroundImageCropping ?? false,
      // Do not let a feature renderer draw the regenerated maze before the saved post-edit
      // commands have been restored and confirmed below. Switching to the requested card only
      // after that confirmation makes the first maze frame match the loaded project.
      openCard: "basic_config",
      error: null,
      // image export (GitHub issue #295) — buildResetMazeState() above resets these to their
      // defaults; restore the saved values on top.
      activeRenderMode: file.imageExport.activeRenderMode,
      vectorByWallsSettings: file.imageExport.vectorByWallsSettings,
      vectorByWallsSectionsExpanded: file.imageExport.vectorByWallsSectionsExpanded,
      showColorWarnings: file.imageExport.showColorWarnings,
      linkIconVisibility: file.imageExport.linkIconVisibility,
      showZoneOverrideButtons: file.imageExport.showZoneOverrideButtons,
      showZoneProblems: file.imageExport.showZoneProblems,
      zoneOverrideDisplay: file.imageExport.zoneOverrideDisplay,
      vectorByCorridorsSettings: file.imageExport.vectorByCorridorsSettings,
      vectorByCorridorsSectionsExpanded: file.imageExport.vectorByCorridorsSectionsExpanded,
      pngExportSettings: file.imageExport.pngExportSettings,
      floorLabelModeChosen: file.imageExport.floorLabelModeChosen,
      // export compositions (GitHub issue #1099)
      compositions: file.compositions.compositions,
      activeCompositionId: file.compositions.activeCompositionId,
      nextCompositionNumber: file.compositions.nextCompositionNumber,
      nextElementNumber: file.compositions.nextElementNumber,
      autoCompositions: file.compositions.autoCompositions ?? matchesAutoCompositions(file.compositions, file.floors.floors),
      // scenario map (GitHub issue #1158); a file without one gets the default map
      ...scenarioProjectState(file.scenarioMap),
      // floors
      floors: file.floors.floors,
      nextFloorNumber: file.floors.nextFloorNumber,
      activeFloorId,
    });
    // A project saved with Image Export open lands on it without a `setOpenCard` call.
    if (file.ui.openCard === "image_export") set(chooseFloorLabelModeOnce(get()));

    // Saved dirty flags take precedence over whatever generation (or its absence) left behind.
    const restoreDirtyFlags = () => set((state) => ({
      postEditDirty: file.dirtyFlags.postEdit,
      floorFields: Object.fromEntries(
        Object.entries(state.floorFields).map(([id, f]) => [id, { ...f, fieldDirty: file.dirtyFlags.field }]),
      ),
      presetsDirty: file.dirtyFlags.presets,
      mazeDirty: file.dirtyFlags.maze,
    }));

    // A project saved before any generation stays ungenerated (GitHub issue #932).
    if (!hasGeneration({ mazeDirty: file.dirtyFlags.maze, postEditDirty: file.dirtyFlags.postEdit })) {
      restoreDirtyFlags();
      set({ openCard: targetOpenCard });
      return;
    }

    // Regenerate the saved maze in the same worker-backed path as a user-initiated generation.
    // This keeps a large project load off the main thread and lets the shared
    // GenerationProgressOverlay provide the same feedback and cancellation affordance.
    // Its own post-edit fields (filled from the fresh generation snapshot) get overwritten below
    // if a saved postEdit exists, then confirmPostEdit recomputes analytics over the restored
    // state either way (see the final confirmPostEdit call below).
    const projectLoadRequestId = ++latestProjectLoadRequestId;
    set({ lastUsedSeed: file.generation.seed, projectLoadInProgress: true });
    try {
      await generateWithSeedAsync(file.generation.seed, get, set, file.generation.qcExperiment);

    // Only proceed with post-edit and analytics if generation succeeded
      if (get().generationStatus !== "done") {
        set({ openCard: targetOpenCard });
      return;
      }

    // After generation: if postEdit was saved, replay it over the freshly-built baseline
    // (GitHub issue #543) — fail-closed: if a single command doesn't resolve (corrupted file, or a
    // baseline that no longer matches because generation isn't actually deterministic for this
    // config), the *entire* section is rejected, high-water marks included, rather than partially
    // applying a corrupted log or restoring counters detached from the log they belong to (see
    // `ProjectFilePostEdit`'s own doc comment). Rejected: maze stays in the clean post-generation
    // state `generateWithSeed` above already produced, identical to `file.postEdit === null`.
    if (file.postEdit !== null) {
      const baseline = get().postEditBaseline;
      const derived = baseline !== null ? replayPostEditCommandsFailClosed(baseline, file.postEdit.commands) : undefined;
      if (baseline !== null && derived !== undefined) {
        // Load-time high-water-mark normalization (GitHub issue #564 second follow-up): a saved
        // counter is trusted only as a FLOOR, never verbatim — `nextPostEditIdCounters(derived)`
        // recomputes each category's minimum-safe next id from the just-replayed baseline+log state
        // itself (an id can be minted by the log past whatever the baseline alone occupied), and the
        // higher of the two wins. Guards against a hand-edited or stale file whose counter is lower
        // than an id the (successfully replayed) log already uses — replay only checks a command's
        // own resolvability, never cross-checks it against the file's separately-stored counters, so
        // a too-low saved counter would otherwise mint a colliding id on the very next edit.
        const minCounters = nextPostEditIdCounters(derived);
        // `_nextSplitSlotId` (GitHub issue #569, same floor reasoning as `minCounters` above): a
        // saved file predating this fix can carry an empty/incomplete `nextSplitSlotId` map for a
        // generation-baked split point that was never opened in the dialog before saving — merged
        // per-key against `nextSplitSlotIdCounters(derived.splitPoints)` so the floor always covers
        // every slot the replayed derived state actually has, not just what the file happened to
        // record.
        const minSplitSlotIds = nextSplitSlotIdCounters(derived.splitPoints);
        const nextSplitSlotId: Record<string, number> = { ...file.postEdit.nextSplitSlotId };
        for (const [key, minValue] of Object.entries(minSplitSlotIds)) {
          nextSplitSlotId[key] = Math.max(nextSplitSlotId[key] ?? 0, minValue);
        }
        set({
          postEditCommands: file.postEdit.commands,
          postEditDerived: derived,
          ...legacyFieldsFor(derived),
          // Ephemeral UI selection, never persisted — always starts fresh on load.
          postEditActiveSplitNode: {},
          postEditEdges: null,
          postEditMeta: null,
          postEditAnalytics: null,
          _nextPostEditTeleportId: Math.max(file.postEdit.nextTeleportId, minCounters._nextPostEditTeleportId),
          _nextPostEditVerticalPassageId: Math.max(file.postEdit.nextVerticalPassageId, minCounters._nextPostEditVerticalPassageId),
          _nextPostEditElevatorId: Math.max(file.postEdit.nextElevatorId, minCounters._nextPostEditElevatorId),
          _nextSplitSlotId: nextSplitSlotId,
          _nextPostEditSplitPointId: Math.max(file.postEdit.nextSplitPointId, minCounters._nextPostEditSplitPointId),
        });
      } else {
        console.error("Post-edit section rejected: command log doesn't resolve against the regenerated maze; discarding saved post-edit state.");
      }
    }

    // Restore dirty flags — generateWithSeed resets them, but saved values take precedence
    restoreDirtyFlags();

    // If debug mode: restore the saved step, clamped to the freshly (re)generated arena's range —
    // generateWithSeed above already set debugStep to the last step of the new run.
    if (file.debug.debugMode) {
      const maxStep = get().debugStep;
      set({ debugStep: Math.min(file.debug.debugStep, maxStep) });
    }

    // Confirm post-edit before revealing the saved feature card. This avoids an intermediate
    // frame of the freshly generated maze without its restored post-edit result.
    const confirmationRequestId = get()._postEditRequestId + 1;
    await get().confirmPostEdit();

    // A later load (or post-edit action) supersedes this confirmation. It owns the selected card,
    // so an older async load must not reveal its own saved card over the newer state.
      if (get()._postEditRequestId !== confirmationRequestId) {
      return;
      }
    // A saved post-edit teleport is absent from the regenerated baseline. Restore manual paths
    // only after the command log has been confirmed, otherwise the stale-path synchronizer drops
    // them before that teleport exists again (GitHub issue #955).
    const paths = retainLiveTeleportConnectorPaths(
      file.imageExport.vectorByWallsSettings.manualTeleportConnectorPaths ?? {},
      get().edges,
      get().nodes,
    );
    get().setManualTeleportConnectorPaths(paths);
      set({ openCard: targetOpenCard });
    } finally {
      if (projectLoadRequestId === latestProjectLoadRequestId) set({ projectLoadInProgress: false });
    }
  },
}, a[0], a[1]), a[0], a[1]);
});

installTopologySync(useMazeStore);
installAutoZoneSync(useMazeStore);
installFieldClipboardSync(useMazeStore);
installExportEditStateSync(useMazeStore);
installPanelStaleSync(useMazeStore);
installTeleportConnectorPathSync(useMazeStore);

installAutoCompositionsSync(useMazeStore);
installScenarioIconSync(useMazeStore);
