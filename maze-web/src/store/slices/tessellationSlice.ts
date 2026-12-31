import type { StateCreator } from "zustand";
import type { TessellationConfig } from "../../fieldConfig";
import { warmCartesianCache } from "../../domain/cartesianCache";
import { resolveFieldConfig } from "../../domain/tessellationCells";
import type { MazeStore, TessellationState, TessellationActions, FloorFieldConfig } from "../storeTypes";
import { DEFAULT_HEX_ORI, DEFAULT_TRI_ORI } from "../storeTypes";
import { buildPreviewConfig, buildPreviewState, debugStaleOf, tessellationOf, sameTessellationSettings, defaultTessellationOf, buildResetDownstreamState, defaultFloorFieldConfig, makeOrientationSetter } from "../storeHelpers";
import { computeMirrorPreview } from "../../domain/mirror";
import { decodePoint, encodePoint } from "../../domain/tessellationProjection";
import { resetForTessellation } from "./resetForTessellation";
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

function newTessellationFields(
  state: MazeStore, tessellation: TessellationConfig,
  hex: MazeStore["hexOrientation"], tri: MazeStore["triOrientation"],
) {
  const fresh = defaultFloorFieldConfig(tessellation, hex, tri);
  warmCartesianCache(fresh.fieldConfig, null);
  const floorFields: Record<string, FloorFieldConfig> = {};
  for (const id of Object.keys(state.floorFields)) floorFields[id] = fresh;
  const reset = resetForTessellation(state, fresh.fieldConfig.tessellation);
  return { ...reset, patch: { ...reset.patch, floorFields, activeFieldConfig: resolveFieldConfig(fresh.fieldConfig, state.smoothPrimitives) } };
}

export const createTessellationSlice: StateCreator<MazeStore, [], [], TessellationState & TessellationActions> = (set, get) => ({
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
    const state = get();
    const tessellation = { kind: state.previewKind, params: state.previewParams };
    const hexOrientation = state.previewHexOrientation;
    const triOrientation = state.previewTriOrientation;
    const changed = !sameTessellationSettings(
      { tessellation, hexOrientation, triOrientation },
      { tessellation: tessellationOf(state), hexOrientation: state.hexOrientation, triOrientation: state.triOrientation },
    );
    const reset = changed ? newTessellationFields(state, tessellation, hexOrientation, triOrientation) : null;
    set({
      ...reset?.patch,
      tessellationKind: tessellation.kind,
      tessellationParams: tessellation.params,
      hexOrientation,
      triOrientation,
      tessellationConfirmed: true,
      ...buildPreviewState(tessellation, hexOrientation, triOrientation),
    });
    if (reset?.positionsLost) notifyScenarioPositionsLost();
  },

  setTessellationKind: (kind) => {
    const state = get();
    if (kind === state.tessellationKind) return;
    const tessellation = defaultTessellationOf(kind);
    const reset = newTessellationFields(state, tessellation, state.hexOrientation, state.triOrientation);
    set({
      ...reset.patch,
      tessellationKind: kind,
      tessellationParams: tessellation.params,
      ...buildPreviewState(tessellation, state.hexOrientation, state.triOrientation),
    });
    if (reset.positionsLost) notifyScenarioPositionsLost();
  },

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
