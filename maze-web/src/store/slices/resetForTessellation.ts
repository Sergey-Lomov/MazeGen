import type { TessellationConfig } from "../../fieldConfig";
import type { PresetConnectionEntry } from "../../domain/fieldEditUtils";
import type { NodeLockKind } from "../../wasm/types";
import type { MazeState } from "../storeTypes";
import { buildResetDownstreamState, tessellationOf } from "../storeHelpers";
import { elementsForTessellation, splitPatternsFor } from "../../domain/shapeTemplates";
import { cancelActiveGeneration } from "./generateConfigBuilder";
import { qcForTessellation } from "./qcTessellationFilter";
import { zonesInitialState, zoneCountersForRules } from "./zonesSlice";
import { presetConnectionsTransientUi } from "./presetConnectionsSlice";
import { withPositionsReset } from "../../scenario/scenarioTessellationReset";

/** Every path replacing the maze-wide tessellation must invalidate the same coordinates. */
export function resetForTessellation(state: MazeState, tessellation: TessellationConfig) {
  const scenario = withPositionsReset(state.scenarioComponents);
  const patch: Partial<MazeState> = {
    ...buildResetDownstreamState(),
    floorTopology: {}, floorCreases: {}, creaseDraft: null, creaseHover: null,
    backgroundAutoFillPreview: null,
    mirrorAxisPoints: [], mirrorPolygon: [], mirrorPolygonFinished: false,
    fieldHasSelection: false,
    pngExportSettings: {
      ...state.pngExportSettings,
      print: { ...state.pngExportSettings.print, scaleAutoFit: false },
    },
    ...presetConnectionsTransientUi,
    showPresetLocks: state.showPresetLocksBeforeLockTool ?? state.showPresetLocks,
    presetConnections: new Map<string, PresetConnectionEntry>(),
    lockedNodes: new Map<string, NodeLockKind>(),
    autoLockedNodes: new Set<string>(),
    presetGenSource: null,
    defaultEdgeState: "undefined",
    presetTeleports: [], _nextPresetTeleportId: 1,
    presetVerticalPassages: [], _nextPresetVerticalPassageId: 1,
    presetElevators: [], _nextPresetElevatorId: 1,
    presetSplitPoints: {}, presetSplitPointIds: {}, _nextPresetSplitPointId: 1,
    presetEntityOrder: [],
    presetsDirty: false,
    ...zonesInitialState,
    ...zoneCountersForRules(state.rules),
    scenarioComponents: scenario.components,
    elementsConfig: elementsForTessellation(state.elementsConfig, tessellation),
    splitPatterns: splitPatternsFor(state.splitPatterns, tessellation),
    ...qcForTessellation(state, tessellation, tessellationOf(state)),
  };
  // Retire the old worker before it can publish a result for the previous field.
  if (state.generationProgress !== null) cancelActiveGeneration();
  return { patch, positionsLost: scenario.lost };
}
