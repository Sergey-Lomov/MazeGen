import type { ComponentType } from "react";
import type { PanelKind } from "../store/sidePanelTypes";
import { DetailedReportView } from "./features/DetailedReportPanel";
import { TopologyPanel } from "./features/TopologyPanel";
import { GlueEditorPanel } from "./features/GlueEditorPanel";
import { FloorsPanel } from "./features/FloorsPanel";
import { ZonesPanel } from "./features/ZonesPanel";
import { ZoneEditPanel } from "./features/ZoneEditPanel";
import { ZoneCombinePanel } from "./features/ZoneCombinePanel";
import { ZoneGroupsPanel, ZoneGroupEditPanel } from "./features/ZoneGroupsPanel";
import { ScenarioZoneTargetView } from "./features/ScenarioZoneRows";
import { ScenarioPositionPickView } from "./features/ScenarioPositionPickPanel";
import { PostEditScenarioComponentView, PostEditScenarioVariablesPanel, PostEditScenarioVariableEditPanel } from "./features/PostEditScenarioPanels";
import { ScenarioVariablesPanel, ScenarioVariableEditPanel } from "./features/ScenarioVariablesPanel";
import { PresetList } from "./features/PresetList";
import { PresetSplitNodesView } from "./features/PresetSplitNodesDialog";
import { PostEditChangesPanel } from "./features/PostEditChangesPanel";
import { ManageSplitNodesView } from "./features/ManageSplitNodesDialog";
import { VertexBasedSettingsPanel, ZoneOverrideTargetView } from "./features/VertexBasedSettingsPanel";
import { DebugPanel } from "./DebugPanel";
import { CompositionPanel } from "./features/CompositionPanel";
import { CompositionsPanel } from "./features/CompositionsPanel";
import { CompositionElementView } from "./features/CompositionElementEditPanel";
import { MirrorPanel } from "./features/MirrorPanel";
import { ScenarioComponentView } from "./features/ScenarioComponentPanel";
import { RenderModeView } from "./features/RenderModeView";
import { TeleportConnectorEditorPanel } from "./features/TeleportConnectorEditorPanel";
import { ExportZoneContextView } from "./features/ExportZoneOverrides";
import { ExportModeView } from "./features/ExportModeView";
import { ExportTopologyPanel } from "./features/ExportTopologyPanel";
import { BackgroundImageSettingsView } from "./BackgroundImageSettingsPanel";

/** The component of each kind of panel (GitHub issue #1116). A view takes no props: it reads its entry
 *  through `usePanelEntry` and its data from the store. The store-side behaviour of a kind lives in
 *  `store/panelBehavior.ts`, so the store never imports UI.
 *
 *  Built on first use, not at import: the features that render a `PanelHost` are imported by this very
 *  module, so reading their exports while the module loads would meet a half-initialised cycle. */
function buildViews(): Partial<Record<PanelKind, ComponentType>> {
  return {
    "analytics-detailed-report": DetailedReportView,
    topology: TopologyPanel,
    "topology-glue": GlueEditorPanel,
    floors: FloorsPanel,
    "background-image-settings": BackgroundImageSettingsView,
    "preset-list": PresetList,
    "preset-split-nodes": PresetSplitNodesView,
    "post-edit-changes": PostEditChangesPanel,
    "post-edit-scenario-component": PostEditScenarioComponentView,
    "post-edit-scenario-variables": PostEditScenarioVariablesPanel,
    "post-edit-scenario-variable-edit": PostEditScenarioVariableEditPanel,
    "post-edit-split-nodes": ManageSplitNodesView,
    "vertex-based-settings": VertexBasedSettingsPanel,
    "zone-override-target": ZoneOverrideTargetView,
    debug: DebugPanel,
    composition: CompositionPanel,
    compositions: CompositionsPanel,
    "composition-element": CompositionElementView,
    "image-export-render-mode": RenderModeView,
    "image-export-teleport-connectors": TeleportConnectorEditorPanel,
    "export-zone-context": ExportZoneContextView,
    "image-export-mode": ExportModeView,
    "image-export-topology": ExportTopologyPanel,
    mirror: MirrorPanel,
    "scenario-component": ScenarioComponentView,
    "scenario-zone-target": ScenarioZoneTargetView,
    "scenario-position-pick": ScenarioPositionPickView,
    zones: ZonesPanel,
    "zone-groups": ZoneGroupsPanel,
    "zone-edit": ZoneEditPanel,
    "zone-group-edit": ZoneGroupEditPanel,
    "zone-combine": ZoneCombinePanel,
    "scenario-variables": ScenarioVariablesPanel,
    "scenario-variable-edit": ScenarioVariableEditPanel,
  };
}

let views: Partial<Record<PanelKind, ComponentType>> | null = null;

export function panelView(kind: PanelKind): ComponentType | null {
  views ??= buildViews();
  return views[kind] ?? null;
}
