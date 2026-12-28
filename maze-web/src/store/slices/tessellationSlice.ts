import type { StateCreator } from "zustand";
import type { TessellationConfig } from "../../fieldConfig";
import { warmCartesianCache } from "../../domain/cartesianCache";
import { resolveFieldConfig } from "../../domain/tessellationCells";
import type { PresetConnectionEntry } from "../../domain/fieldEditUtils";
import type { NodeLockKind } from "../../wasm/types";
import type { MazeStore, TessellationState, TessellationActions, FloorFieldConfig } from "../storeTypes";
import { DEFAULT_HEX_ORI, DEFAULT_TRI_ORI } from "../storeTypes";
import { splitPatternsFor } from "../../domain/shapeTemplates";
import { qcForTessellation } from "./qcTessellationFilter";
import { buildPreviewConfig, buildPreviewState, debugStaleOf, tessellationOf, sameTessellationSettings, defaultTessellationOf, buildResetDownstreamState, defaultFloorFieldConfig, makeOrientationSetter } from "../storeHelpers";
import { computeMirrorPreview } from "../../domain/mirror";
import { decodePoint, encodePoint } from "../../domain/tessellationProjection";
import { zonesInitialState } from "./zonesSlice";
import { withPositionsReset } from "../../scenario/scenarioTessellationReset";
import { notifyScenarioPositionsLost } from "../../notifications/scenarioNotifications";

/** Field-editing modes and previews that never outlive the project they were opened in (GitHub issue #946). */
export const tessellationTransientUi = {
  showPrimitiveFrame: true,
  backgroundAutoFillPreview: null,
  smoothPrimitives: true,
  smoothInverted: false,
  mirrorSnapMode: "centers",
  mirrorScope: "one_side",
  mirrorAxisPoints: [],
  mirrorSourceSide: 1,
  mirrorPolygon: [],
  mirrorPolygonFinished: false,
  fieldOpError: null,
  fieldClipboard: null,
} satisfies Partial<TessellationState>;

export const createTessellationSlice: StateCreator<MazeStore, [], [], TessellationState & TessellationActions> = (set) => ({
  seed: 42,
  tessellationKind: "square",
  tessellationParams: {},
  hexOrientation: DEFAULT_HEX_ORI,
  triOrientation: DEFAULT_TRI_ORI,
  tessellationConfirmed: false,
  previewKind: "square",
  previewParams: {},
  previewHexOrientation: DEFAULT_HEX_ORI,
  previewTriOrientation: DEFAULT_TRI_ORI,
  previewFieldConfig: buildPreviewConfig(defaultTessellationOf("square"), DEFAULT_HEX_ORI, DEFAULT_TRI_ORI),
  activeFieldConfig: resolveFieldConfig(buildPreviewConfig(defaultTessellationOf("square"), DEFAULT_HEX_ORI, DEFAULT_TRI_ORI)),
  showFieldOverlay: true,
  showFieldOrigin: true,
  showPaperLayout: false,
  showBackgroundImage: false,
  backgroundImage: null,
  backgroundImageManualPositioning: false,
  backgroundImageCropping: false,
  ...tessellationTransientUi,
  fieldHasSelection: false,

  setSeed: (seed) => set({ seed, error: null, seedAttachedToHistory: false }),

  setPreviewKind: (kind) => set((state) => {
    const preview = buildPreviewState(defaultTessellationOf(kind), state.previewHexOrientation, state.previewTriOrientation);
    return { previewKind: kind, previewParams: preview.previewParams, previewFieldConfig: preview.previewFieldConfig };
  }),

  setPreviewParams: (params) => set((state) => ({
    previewParams: params,
    previewFieldConfig: buildPreviewConfig({ kind: state.previewKind, params }, state.previewHexOrientation, state.previewTriOrientation),
  })),

  setPreviewHexOrientation: (orientation) => set((state) => ({
    previewHexOrientation: orientation,
    previewFieldConfig: buildPreviewState({ kind: state.previewKind, params: state.previewParams }, orientation, state.previewTriOrientation).previewFieldConfig,
  })),

  setPreviewTriOrientation: (orientation) => set((state) => ({
    previewTriOrientation: orientation,
    previewFieldConfig: buildPreviewState({ kind: state.previewKind, params: state.previewParams }, state.previewHexOrientation, orientation).previewFieldConfig,
  })),

  syncPreviewToConfirmed: () => set((state) =>
    buildPreviewState(tessellationOf(state), state.hexOrientation, state.triOrientation)
  ),

  confirmTessellation: () => {
    let scenarioPositionsLost = false;
    set((state) => {
      const tessellation: TessellationConfig = { kind: state.previewKind, params: state.previewParams };
      const hexOrientation = state.previewHexOrientation;
      const triOrientation = state.previewTriOrientation;
      // Any settings change (kind, params, orientation) discards the maze, presets included.
      const clearMaze = !sameTessellationSettings(
        { tessellation, hexOrientation, triOrientation },
        { tessellation: tessellationOf(state), hexOrientation: state.hexOrientation, triOrientation: state.triOrientation },
      );
      const freshField = defaultFloorFieldConfig(tessellation, hexOrientation, triOrientation);
      const scenarioReset = withPositionsReset(state.scenarioComponents, (kind) => (kind === "start" ? state.presetStart : state.presetFinish) !== null);
      if (clearMaze) scenarioPositionsLost = scenarioReset.lost;
      // Re-confirming unchanged settings keeps every floor's field as it is.
      const unchanged = !clearMaze;
      const activeField = unchanged ? state.floorFields[state.activeFloorId] ?? freshField : freshField;
      warmCartesianCache(activeField.fieldConfig, clearMaze ? null : state.floorTopology[state.activeFloorId] ?? null);
      // Kind/orientation are maze-wide (Specs/field-editor.md) — every floor's own field config is
      // rebuilt against the newly confirmed kind, same as a single-floor maze always did.
      const floorFields: Record<string, FloorFieldConfig> = {};
      for (const floorId of Object.keys(state.floorFields)) {
        floorFields[floorId] = unchanged ? state.floorFields[floorId] : freshField;
      }
      return {
        tessellationKind: tessellation.kind,
        tessellationParams: tessellation.params,
        hexOrientation,
        triOrientation,
        tessellationConfirmed: true,
        ...buildPreviewState(tessellation, hexOrientation, triOrientation),
        floorFields,
        ...(clearMaze ? { floorTopology: {}, floorCreases: {}, creaseDraft: null, creaseHover: null } : {}),
        backgroundAutoFillPreview: null,
        mirrorAxisPoints: [],
        mirrorPolygon: [],
        mirrorPolygonFinished: false,
        ...(clearMaze ? {
          ...buildResetDownstreamState(),
          pngExportSettings: {
            ...state.pngExportSettings,
            print: { ...state.pngExportSettings.print, scaleAutoFit: false },
          },
          error: null,
          presetConnections: new Map<string, PresetConnectionEntry>(),
          lockedNodes: new Map<string, NodeLockKind>(),
          autoLockedNodes: new Set<string>(),
          presetStart: null,
          presetFinish: null,
          presetGenSource: null,
          defaultEdgeState: "undefined" as const,
          presetTeleports: [],
          presetTeleportPendingFrom: null,
          _nextPresetTeleportId: 1,
          presetVerticalPassages: [],
          presetVerticalPassagePending: null,
          _nextPresetVerticalPassageId: 1,
          presetElevators: [],
          presetElevatorPending: null,
          _nextPresetElevatorId: 1,
          presetSplitPointIds: {},
          _nextPresetSplitPointId: 1,
          presetEntityOrder: [],
          debugArena: null, debugStep: 0, debugStale: false,
          // A split point (GitHub issue #221/#231) is a geometric-point-shaped concept — its slotIds
          // are meaningless once the tessellation kind changes and every point coordinate means
          // something else entirely. Left uncleared, a stale entry kept the split-node dot on the
          // canvas with none of its connections (all cleared above, since they live in
          // presetConnections/postEditDraftEdges).
          presetSplitPoints: {},
          presetActiveSplitNode: {},
          presetSplitTargetPrompt: null,
          presetEntityDeletePrompt: null,
          presetEntityPickPrompt: null,
          presetMoveRequest: null,
          presetConnectionSettingsPrompt: null,
          presetLockSettingsPrompt: null,
          postEditDraftSplitPoints: {},
          postEditActiveSplitNode: {},
          // Zone cell coordinates belong to the old tessellation, so neither saved manual zones
          // nor an in-progress zone edit can survive a tessellation change.
          ...zonesInitialState,
          // Positions and zones of the scenario components belong to the old tessellation too (GitHub issue #1166).
          scenarioComponents: scenarioReset.components,
        } : { debugStale: debugStaleOf(state) }),
        // A split pattern belongs to a shape template, not a tessellation (GitHub issue #758): it
        // survives any tessellation config change (kind or params) only when the new config provides
        // its template. Both filters return the same references when nothing is dropped.
        splitPatterns: splitPatternsFor(state.splitPatterns, freshField.fieldConfig.tessellation),
        ...qcForTessellation(state, freshField.fieldConfig.tessellation),
        presetsDirty: false,
        mazeDirty: false,
        postEditDirty: false,
      };
    });
    if (scenarioPositionsLost) notifyScenarioPositionsLost();
  },

  setTessellationKind: (kind) => set((state) => {
    if (kind === state.tessellationKind) return {};
    const tessellation = defaultTessellationOf(kind);
    const freshField = defaultFloorFieldConfig(tessellation, state.hexOrientation, state.triOrientation);
    // Kind is maze-wide — every floor's per-kind field config is meaningless once it changes
    // (same rationale confirmTessellation's kind-change branch already applies).
    const floorFields: Record<string, FloorFieldConfig> = {};
    for (const floorId of Object.keys(state.floorFields)) floorFields[floorId] = freshField;
    return {
      tessellationKind: kind,
      tessellationParams: tessellation.params,
      floorFields,
      floorTopology: {},
      floorCreases: {},
      creaseDraft: null,
      creaseHover: null,
      backgroundAutoFillPreview: null,
      mirrorAxisPoints: [],
      mirrorPolygon: [],
      mirrorPolygonFinished: false,
      pngExportSettings: {
        ...state.pngExportSettings,
        print: { ...state.pngExportSettings.print, scaleAutoFit: false },
      },
      ...buildResetDownstreamState(),
      error: null,
      debugArena: null, debugStep: 0, debugStale: false,
      presetTeleports: [],
      presetTeleportPendingFrom: null,
      _nextPresetTeleportId: 1,
      presetVerticalPassages: [],
      presetVerticalPassagePending: null,
      _nextPresetVerticalPassageId: 1,
      presetElevators: [],
      presetElevatorPending: null,
      _nextPresetElevatorId: 1,
      presetSplitPointIds: {},
      _nextPresetSplitPointId: 1,
      presetEntityOrder: [],
      // This direct kind switch also invalidates every manual zone coordinate.
      ...zonesInitialState,
      splitPatterns: splitPatternsFor(state.splitPatterns, freshField.fieldConfig.tessellation),
      ...qcForTessellation(state, freshField.fieldConfig.tessellation),
    };
  }),

  setHexOrientation: (orientation) => set(makeOrientationSetter("hex", "hexOrientation")(orientation)),
  setTriOrientation: (orientation) => set(makeOrientationSetter("tri", "triOrientation")(orientation)),

  setShowFieldOverlay: (show) => set({ showFieldOverlay: show }),
  setShowFieldOrigin: (show) => set({ showFieldOrigin: show }),
  setShowPrimitiveFrame: (show) => set({ showPrimitiveFrame: show }),
  setShowPaperLayout: (show) => set({ showPaperLayout: show }),
  setShowBackgroundImage: (show) => set({ showBackgroundImage: show }),
  setBackgroundImage: (image) => set({ backgroundImage: image, showBackgroundImage: true }),
  setBackgroundImageLayer: (layer) => set((state) => state.backgroundImage === null ? {} : {
    backgroundImage: { ...state.backgroundImage, layer },
  }),
  setBackgroundImageOpacity: (opacity) => set((state) => state.backgroundImage === null ? {} : {
    backgroundImage: { ...state.backgroundImage, opacity: Math.min(1, Math.max(0, opacity)) },
  }),
  setBackgroundImageManualPositioning: (enabled) => set(enabled
    ? { backgroundImageManualPositioning: true, backgroundImageCropping: false }
    : { backgroundImageManualPositioning: false }),
  setBackgroundImageCropping: (enabled) => set(enabled
    ? { backgroundImageCropping: true, backgroundImageManualPositioning: false }
    : { backgroundImageCropping: false }),
  setBackgroundImageTransform: (transform) => set((state) => state.backgroundImage === null ? {} : {
    backgroundImage: { ...state.backgroundImage, ...transform },
  }),
  setBackgroundAutoFillPreview: (points) => set({ backgroundAutoFillPreview: points }),
  setSmoothPrimitives: (smooth) => set((state) => {
    if (smooth === state.smoothPrimitives) return {};
    const field = state.floorFields[state.activeFloorId];
    if (field.fieldEditMode === "custom") return { smoothPrimitives: smooth };
    return {
      smoothPrimitives: smooth,
      activeFieldConfig: resolveFieldConfig(field.fieldConfig, smooth),
      ...buildResetDownstreamState(),
      debugStale: debugStaleOf(state),
    };
  }),
  setSmoothInverted: (inverted) => set({ smoothInverted: inverted }),
  setFieldOpError: (error) => set({ fieldOpError: error }),
  setFieldClipboard: (cells) => set({ fieldClipboard: cells }),
  setFieldHasSelection: (has) => set((state) => state.fieldHasSelection === has ? {} : { fieldHasSelection: has }),
  setMirrorSnapMode: (mode) => set({ mirrorSnapMode: mode }),
  setMirrorScope: (scope) => set({ mirrorScope: scope }),
  setMirrorAxisPoints: (points) => set((state) => {
    if (points.length !== 2 || (points[0].x === points[1].x && points[0].y === points[1].y)) {
      return { mirrorAxisPoints: points, fieldOpError: null };
    }
    const field = state.floorFields[state.activeFloorId];
    const preview = computeMirrorPreview(
      field.fieldPoints,
      field.fieldConfig,
      { scope: "everything", sourceSide: state.mirrorSourceSide, axis: [points[0], points[1]], polygon: [] },
      encodePoint,
      decodePoint,
    );
    return { mirrorAxisPoints: points, fieldOpError: preview.error };
  }),
  setMirrorSourceSide: (side) => set({ mirrorSourceSide: side }),
  setMirrorPolygon: (points) => set({ mirrorPolygon: points }),
  finishMirrorPolygon: () => set((state) => state.mirrorPolygon.length >= 3 ? { mirrorPolygonFinished: true } : {}),
  resetMirrorPolygon: () => set({ mirrorPolygon: [], mirrorPolygonFinished: false }),
  resetMirrorAxis: () => set({ mirrorAxisPoints: [], fieldOpError: null }),
});
