export * from "./postEditTypes";
export * from "./tessellationTypes";
export * from "./imageExportTypes";
export * from "./qcRuleTypes";
export * from "./presetConnectionsTypes";
export * from "./debugArenaTypes";
export * from "./generationTypes";
export * from "./postEditFullTypes";
export * from "./floorsTypes";
export * from "./topologyTypes";
export * from "./zonesTypes";
export * from "./coordinateWarningTypes";

import type { TessellationState, FloorFieldsState, TessellationActions, FloorFieldsActions } from "./tessellationTypes";
import type { PresetConnectionsState, PresetConnectionsActions } from "./presetConnectionsTypes";
import type { GenerationState, GenerationActions } from "./generationTypes";
import type { AnalyticsOverlayState, PostEditState, AnalyticsOverlayActions, PostEditActions } from "./postEditFullTypes";
import type { ImageExportState, ImageExportActions } from "./imageExportTypes";
import type { FloorsState, RootActions, FloorsActions } from "./floorsTypes";
import type { TopologyState, TopologyActions } from "./topologyTypes";
import type { ZonesState, ZonesActions } from "./zonesTypes";
import type { ScenarioState, ScenarioActions } from "./scenarioTypes";
import type { CoordinateWarningState, CoordinateWarningActions } from "./coordinateWarningTypes";
import type { CompositionState, CompositionActions } from "../composition/compositionTypes";
import type { SidePanelState, SidePanelActions } from "./sidePanelTypes";

export type MazeState = TessellationState & FloorFieldsState & PresetConnectionsState & GenerationState & AnalyticsOverlayState & PostEditState & ImageExportState & FloorsState & TopologyState & ZonesState & CoordinateWarningState & CompositionState & SidePanelState & ScenarioState;
export type MazeActions = RootActions & TessellationActions & FloorFieldsActions & PresetConnectionsActions & GenerationActions & AnalyticsOverlayActions & PostEditActions & ImageExportActions & FloorsActions & TopologyActions & ZonesActions & CoordinateWarningActions & CompositionActions & SidePanelActions & ScenarioActions;
export type MazeStore = MazeState & MazeActions;
