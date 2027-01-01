import type { FeatureId } from "./tessellationTypes";
import type { MazeStore } from "./storeTypes";
import { mirrorWanted } from "./mirrorWanted";
import { resolveInitialExportMode } from "./slices/imageExportDefaults";
import type { PanelCloseReason, PanelDisplay, PanelEntryOf, PanelKind, PanelLifetime, PanelSeed } from "./sidePanelTypes";

/** What the store knows about a kind of panel (GitHub issue #1116). Pure data and store actions, no
 *  React: the components of a kind live in `components/panelViews.ts`, so the store never imports UI. */
export interface PanelBehavior<K extends PanelKind = PanelKind> {
  /** Whether several entries of this kind can be in one stack at once (told apart by `params`). A kind
   *  that edits one shared draft is single: opening it with other params closes the existing entry first. */
  multiple: boolean;
  lifetime: PanelLifetime;
  display: PanelDisplay;
  /** A mode over the canvas (a pick): Escape ends it before it cancels a tool picked on the canvas. */
  escapeFirst?: boolean;
  /** Whether the entry still points at something that exists; a stale entry removes itself. */
  isValid?: (entry: PanelEntryOf<K>, store: MazeStore) => boolean;
  /** Asked only for a user-initiated cancel: true when closing would drop unapplied changes. */
  needsConfirm?: (entry: PanelEntryOf<K>, store: MazeStore) => boolean;
  /** The "Done" of the entry: commits its work; `false` keeps the entry open. */
  finish?: (entry: PanelEntryOf<K>, store: MazeStore) => boolean;
  /** Cleanup after the entry left the stack, for any reason. It never commits. */
  onClosed?: (entry: PanelEntryOf<K>, reason: PanelCloseReason, store: MazeStore) => void;
}

const durable = (over: Partial<PanelBehavior> = {}): PanelBehavior => ({ multiple: false, lifetime: "durable", display: "normal", ...over });
/** A panel whose working state lives only in its opener's component (a pick callback): it cannot be rebuilt on
 *  return, so it ends when its feature is left. Every other panel keeps its state in the store and is restored. */
const tool = (over: Partial<PanelBehavior> = {}): PanelBehavior => durable({ lifetime: "tool", ...over });

type Registry = { [K in PanelKind]: PanelBehavior<K> };

export const PANEL_BEHAVIOR: Registry = {
  topology: durable({
    isValid: (_entry, s) => s.floorFields[s.activeFloorId]?.fieldEditMode === "custom",
    onClosed: (_entry, _reason, s) => s.resetTopologyPanel(),
  }),
  // The glue editor is a draft of the topology slice; it ends when the draft does (confirmed, or the mode switched).
  "topology-glue": durable({
    isValid: (_entry, s) => s.topologyGlueEditor !== null,
    needsConfirm: () => true,
    onClosed: (_entry, _reason, s) => { s.closeTopologyGlueEditor(); s.setTopologySideHover(null); },
  }),
  floors: durable(),
  "background-image-settings": durable({ onClosed: (_entry, _reason, s) => s.setBackgroundAutoFillPreview(null) }),
  zones: durable({ onClosed: (_entry, _reason, s) => s.setHoveredZone(null) }),
  "zone-groups": durable({ onClosed: (_entry, _reason, s) => s.setHoveredZone(null) }),
  // The editors are drafts of the zones slice: they end when the draft does ("Done" commits it, any other way cancels it).
  "zone-edit": durable({
    isValid: (_entry, s) => s.zoneEditDraft !== null,
    needsConfirm: () => true,
    onClosed: (_entry, _reason, s) => { s.cancelZoneEdit(); s.setHoveredZone(null); },
  }),
  "zone-group-edit": durable({
    isValid: (_entry, s) => s.zoneGroupEditDraft !== null,
    needsConfirm: () => true,
    onClosed: (_entry, _reason, s) => { s.cancelZoneGroupEdit(); s.setHoveredZone(null); },
  }),
  "zone-combine": durable({
    isValid: (_entry, s) => s.zoneCombine !== null,
    onClosed: (_entry, _reason, s) => { s.cancelZoneCombine(); s.setHoveredZone(null); },
  }),
  // The variables list owns the map highlight of the picked variable; the editor changes its variable live and ends with it.
  "scenario-variables": durable({ onClosed: (_entry, _reason, s) => s.selectScenarioVariable(null) }),
  "scenario-variable-edit": durable({
    isValid: (entry, s) => s.scenarioVariables.some((v) => v.id === (entry as PanelEntryOf<"scenario-variable-edit">).params.variableId),
    // The edits are live; the cross takes them back, "Confirm" keeps them (GitHub issue #1166).
    onClosed: (_entry, reason, s) => s.endScenarioVariableEdit(reason),
  }),
  "preset-list": durable(),
  // The split-node panels belong to their edge tool: they end when it does, and with the geometry they were drawn for.
  "preset-split-nodes": durable({
    multiple: true,
    isValid: (_entry, s) => s.presetConnectionsTool === "manage_split_nodes",
    onClosed: (_entry, _reason, s) => { s.setPresetHoveredLink(null); s.setPresetHoveredEntity(null); },
  }),
  "vertex-based-settings": durable({ isValid: (_entry, s) => (s.initialConfig as { method?: string }).method === "custom_vertex_based" }),
  "zone-override-target": tool(),
  "scenario-zone-target": tool({
    escapeFirst: true,
    isValid: (entry, s) => s.scenarioComponents.some((c) => c.id === (entry as PanelEntryOf<"scenario-zone-target">).params.componentId),
  }),
  // Ends with the component, or once the component has nothing to pick. A random component can be picked too: the pick makes it exact.
  "scenario-position-pick": tool({
    escapeFirst: true,
    isValid: (entry, s) => {
      const { componentId, target } = (entry as PanelEntryOf<"scenario-position-pick">).params;
      const c = s.scenarioComponents.find((x) => x.id === componentId);
      if (!c) return false;
      return target === "cell" ? c.cell !== undefined : c.from !== undefined && c.to !== undefined;
    },
  }),
  debug: durable({ isValid: (_entry, s) => s.debugMode }),
  "post-edit-changes": durable(),
  // Post-edit scenario panels last while their component exists, and while post-edit has a baseline (GitHub issue #1177).
  "post-edit-scenario-component": durable({
    isValid: (entry, s) => s.postEditDraftScenarioComponents.some((c) => c.id === (entry as PanelEntryOf<"post-edit-scenario-component">).params.componentId),
    onClosed: (_entry, reason, s) => s.endPostEditScenarioComponentEdit(reason),
  }),
  // The list owns the map highlight of the hovered variable; the editor changes its variable live, the cross takes the edits back.
  "post-edit-scenario-variables": durable({ isValid: (_entry, s) => s.postEditBaseline !== null, onClosed: (_entry, _reason, s) => s.setPostEditHoveredEntity(null) }),
  "post-edit-scenario-variable-edit": durable({
    isValid: (entry, s) => s.postEditDraftScenarioVariables.some((v) => v.id === (entry as PanelEntryOf<"post-edit-scenario-variable-edit">).params.variableId),
    onClosed: (_entry, reason, s) => s.endPostEditScenarioVariableEdit(reason),
  }),
  "post-edit-split-nodes": durable({
    multiple: true,
    isValid: (_entry, s) => s.postEditTool === "manage_split_nodes" && s.postEditDraftEdges !== null,
    onClosed: (_entry, _reason, s) => s.setPostEditHoveredEntity(null),
  }),
  "image-export-render-mode": durable(),
  // The connector editor lasts while its canvas edit mode does; ending either one ends the other.
  "image-export-teleport-connectors": durable({
    isValid: (_entry, s) => s.teleportConnectorEdit !== null,
    onClosed: (_entry, _reason, s) => {
      s.finishTeleportConnectorEdit();
      s.setHoveredTeleportNodeIds(null);
      s.setHoveredTeleportCells(null);
    },
  }),
  "export-zone-context": tool(),
  // Closing the list ends the shape-preview key hold it may have started; the selection stays, it belongs to the card.
  composition: durable({ onClosed: (_entry, _reason, s) => s.setCompositionEditPreview(false) }),
  compositions: durable({ isValid: (_entry, s) => !s.autoCompositions }),
  // An element editor lasts while its element exists and is not locked in the active composition.
  "composition-element": durable({
    multiple: true,
    isValid: (entry, s) => {
      const { elementId } = (entry as PanelEntryOf<"composition-element">).params;
      const element = s.compositions.find((c) => c.id === s.activeCompositionId)?.elements.find((e) => e.id === elementId);
      return element !== undefined && !element.locked;
    },
    onClosed: (_entry, _reason, s) => s.setCompositionEditPreview(false),
  }),
  // A settings panel lasts while its component exists.
  "scenario-component": durable({
    isValid: (entry, s) => s.scenarioComponents.some((c) => c.id === (entry as PanelEntryOf<"scenario-component">).params.componentId),
    onClosed: (_entry, reason, s) => s.endScenarioComponentEdit(reason),
  }),
  "image-export-mode": durable(),
  "image-export-topology": durable({ onClosed: (_entry, _reason, s) => s.setTopologyHover(null) }),
  "analytics-detailed-report": durable(),
  // Closing the tool by hand picks the point primitive again; ending it by leaving the card keeps the primitive, so the panel returns with the tool.
  mirror: durable({
    isValid: (_entry, s) => mirrorWanted(s),
    onClosed: (_entry, reason, s) => {
      s.resetMirrorAxis();
      if (reason === "cancel" || reason === "done") s.setFieldPrimitive("point");
    },
  }),
};

/** The stack a feature gets on its first visit, a function of the state so it can pick the entry (the
 *  active render mode, the resolved export mode). Applied once: a stack the user emptied stays empty. */
export const INITIAL_PANELS: Partial<Record<FeatureId, (store: MazeStore) => PanelSeed[]>> = {
  preset_connections: () => [{ kind: "preset-list", params: {} }],
  post_edit: () => [{ kind: "post-edit-changes", params: {} }],
  compositions: () => [{ kind: "composition", params: {} }],
  rendering: (s) => (s.activeRenderMode === null ? [] : [{ kind: "image-export-render-mode", params: { mode: s.activeRenderMode } }]),
  // The mode panel opens with the card, for the mode the user most likely needs: print once print is set up (issue #1121).
  image_export: (s) => {
    const mode = resolveInitialExportMode(s.pngExportSettings, s.showPaperLayout);
    if (mode !== s.pngExportSettings.outputMode) s.setPngOutputMode(mode);
    return [{ kind: "image-export-mode", params: { mode } }];
  },
};
