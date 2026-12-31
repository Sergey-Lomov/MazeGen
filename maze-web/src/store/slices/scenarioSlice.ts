import { buildResetDownstreamState } from "../storeHelpers";
import type { StateCreator } from "zustand";
import type { MazeStore } from "../storeTypes";
import { topEntryOfKind } from "../sidePanelSelectors";
import type { ScenarioState, ScenarioActions } from "../scenarioTypes";
import * as m from "~/paraglide/messages";
import { notifyDuplicateRouteConstraint } from "../../notifications/scenarioNotifications";
import { scenarioVariableKey, withVariablePictogram, withoutVariableOverrides } from "../scenarioNodeEventStyle";
import type { ScenarioPictogram } from "../../domain/scenarioPictograms";
import { SCENARIO_KIND_UI } from "../../scenario/scenarioKindUi";
import { placementPatch } from "../../scenario/scenarioPlacement";
import {
  canAddComponent, canRemoveComponent, defaultScenarioMap, indexedComponentName, indexedVariableName, variableNameProblem, withComponentAdded, withComponentPatched,
  withComponentRemoved, hasRouteConstraintBetween, withRouteConstraintAdded, withRouteConstraintRemoved, withVariableAdded, withVariablePatched, withVariableRemoved, type ScenarioMap,
} from "../../scenario/scenarioModel";

/** Resting value of the scenario map's selection and tool; loading a project resets them. */
export const scenarioTransientUi = {
  scenarioSelection: null,
  scenarioRouteConstraintSource: null,
  scenarioTool: null,
  scenarioSnap: true,
  scenarioRemovalRequest: null,
  scenarioRouteConstraintRemovalRequest: null,
  scenarioEditConfirmation: null,
  scenarioVariableEditBase: null,
  scenarioComponentEditBase: null,
  scenarioRefitTick: 0,
  scenarioZoomResetTick: 0,
  scenarioView: { zoom: 1, panX: 0, panY: 0 },
  scenarioSelectedVariable: null,
} satisfies Partial<ScenarioState>;

/** The scenario map saved with the project (GitHub issue #1158); the values of a new project and of a file without a map. */
export function scenarioProjectState(map: ScenarioMap = defaultScenarioMap((kind) => SCENARIO_KIND_UI[kind].label())) {
  return {
    scenarioComponents: map.components,
    scenarioRouteConstraints: map.routeConstraints,
    nextScenarioComponentNumber: map.nextComponentNumber,
    nextScenarioRouteConstraintNumber: map.nextRouteConstraintNumber,
    scenarioVariables: map.variables,
    nextScenarioVariableId: map.nextVariableId,
  } satisfies Partial<ScenarioState>;
}

export function scenarioMapOf(s: ScenarioState): ScenarioMap {
  return {
    components: s.scenarioComponents,
    routeConstraints: s.scenarioRouteConstraints,
    variables: s.scenarioVariables,
    nextComponentNumber: s.nextScenarioComponentNumber,
    nextRouteConstraintNumber: s.nextScenarioRouteConstraintNumber,
    nextVariableId: s.nextScenarioVariableId,
  };
}

/** The transient references (selection, route constraint source) left pointing at a component or a route constraint `map` no longer has are dropped. */
function withoutDanglingReferences(s: ScenarioState, map: ScenarioMap): Pick<ScenarioState, "scenarioSelection" | "scenarioRouteConstraintSource"> {
  const components = new Set(map.components.map((c) => c.id));
  const constraints = new Set(map.routeConstraints.map((c) => c.id));
  const sel = s.scenarioSelection;
  const gone = sel !== null && !(sel.kind === "component" ? components : constraints).has(sel.id);
  return {
    scenarioSelection: gone ? null : sel,
    scenarioRouteConstraintSource: s.scenarioRouteConstraintSource !== null && !components.has(s.scenarioRouteConstraintSource) ? null : s.scenarioRouteConstraintSource,
  };
}

/** The icon of a scenario variable reaches the renderer through its override of the marker symbol (GitHub issue #1162): an icon sets the override, no icon
 *  removes it. The override stays an ordinary one afterwards (the user can change or remove it in the rendering settings). */
function syncVariableIconOverride(get: () => MazeStore, id: number, icon: ScenarioPictogram): void {
  get().patchVectorByWallsScenarioNodeEvents({ variableOverrides: withVariablePictogram(get().vectorByWallsSettings.scenarioNodeEvents.variableOverrides, id, icon) });
  // Vector by corridors keeps its own overrides (GitHub issue #1174): the icon reaches it the same way.
  get().patchVectorByCorridorsScenarioNodeEvents({ variableOverrides: withVariablePictogram(get().vectorByCorridorsSettings.scenarioNodeEvents.variableOverrides, id, icon) });
}

/** The component whose settings panel is open: the one the map shows as focused. */
export function openScenarioComponentId(s: MazeStore): string | null {
  return topEntryOfKind(s, "scenario-component", "scenario_map")?.params.componentId ?? null;
}

export const createScenarioSlice: StateCreator<MazeStore, [], [], ScenarioState & ScenarioActions> = (set, get) => ({
  ...scenarioProjectState(),
  ...scenarioTransientUi,

  addScenarioComponent: (kind, x, y) => {
    const before = scenarioMapOf(get());
    if (!canAddComponent(before, kind)) return;
    const { map, id } = withComponentAdded(before, kind, indexedComponentName(before, SCENARIO_KIND_UI[kind].label()), x, y);
    set(scenarioProjectState(map));
    // A new component is selected at once: its settings panel opens, and its cross removes it again.
    get().openScenarioComponentPanel(id, true);
  },
  removeScenarioComponent: (id) => set((s) => {
    const before = scenarioMapOf(s);
    const map = withComponentRemoved(before, id);
    if (map === before) return {};
    return { ...scenarioProjectState(map), ...withoutDanglingReferences(s, map) };
  }),
  renameScenarioComponent: (id, name) => {
    const trimmed = name.trim();
    if (trimmed === "") return;
    set((s) => scenarioProjectState(withComponentPatched(scenarioMapOf(s), id, { name: trimmed })));
  },
  patchScenarioComponentSettings: (id, patch) => set((s) => scenarioProjectState(withComponentPatched(scenarioMapOf(s), id, patch))),
  completeScenarioPositionPick: (position) => {
    const entry = topEntryOfKind(get(), "scenario-position-pick");
    if (!entry || entry.params.target !== position.target) return;
    get().patchScenarioComponentSettings(entry.params.componentId, { ...placementPatch(position), passageKinds: undefined, oneWay: undefined });
    get().closePanel(entry.uid, "done");
  },
  openScenarioComponentPanel: (id, isNew = false) => {
    const component = get().scenarioComponents.find((c) => c.id === id);
    const keepsBase = get().scenarioComponentEditBase?.component.id === id;
    get().selectScenario({ kind: "component", id });
    get().pushOrRetargetPanel("scenario-component", { componentId: id });
    // Set after the push: a panel it replaces ends first and clears the base. Reopening the component already being edited keeps the state it started from.
    if (component && !keepsBase) set({ scenarioComponentEditBase: { component, isNew } });
  },
  moveScenarioComponent: (id, x, y) => set((s) => scenarioProjectState(withComponentPatched(scenarioMapOf(s), id, { x, y }))),
  addScenarioRouteConstraint: (from, to) => set((s) => scenarioProjectState(withRouteConstraintAdded(scenarioMapOf(s), from, to))),
  removeScenarioRouteConstraint: (id) => set((s) => {
    const map = withRouteConstraintRemoved(scenarioMapOf(s), id);
    return { ...scenarioProjectState(map), ...withoutDanglingReferences(s, map) };
  }),
  selectScenario: (selection) => set({ scenarioSelection: selection }),
  setScenarioTool: (tool) => set({ scenarioTool: tool, scenarioRouteConstraintSource: null }),
  setScenarioSnap: (on) => set({ scenarioSnap: on }),
  pickScenarioRouteConstraintComponent: (id) => {
    const { scenarioRouteConstraintSource: source } = get();
    if (source === null) {
      set({ scenarioRouteConstraintSource: id });
      return;
    }
    if (source === id) {
      set({ scenarioRouteConstraintSource: null });
      return;
    }
    set({ scenarioRouteConstraintSource: null });
    if (hasRouteConstraintBetween(scenarioMapOf(get()), source, id)) notifyDuplicateRouteConstraint();
    else get().addScenarioRouteConstraint(source, id);
  },
  addScenarioVariable: () => {
    const before = scenarioMapOf(get());
    const { map, id } = withVariableAdded(before, indexedVariableName(before, m["scenario_map.variable_default_name"]()));
    set(scenarioProjectState(map));
    get().editScenarioVariable(id, true);
  },
  removeScenarioVariable: (id) => {
    // The rendering override of a removed variable would only linger: ids are never reused.
    const overrides = get().vectorByWallsSettings.scenarioNodeEvents.variableOverrides;
    if (scenarioVariableKey(id) in overrides) get().patchVectorByWallsScenarioNodeEvents({ variableOverrides: withoutVariableOverrides(overrides, id) });
    const corridorsOverrides = get().vectorByCorridorsSettings.scenarioNodeEvents.variableOverrides;
    if (scenarioVariableKey(id) in corridorsOverrides) get().patchVectorByCorridorsScenarioNodeEvents({ variableOverrides: withoutVariableOverrides(corridorsOverrides, id) });
    set((s) => {
      const map = withVariableRemoved(scenarioMapOf(s), id);
      return {
        ...scenarioProjectState(map),
        ...withoutDanglingReferences(s, map),
        scenarioSelectedVariable: s.scenarioSelectedVariable === id ? null : s.scenarioSelectedVariable,
      };
    });
  },
  selectScenarioVariable: (id) => set((s) => ({ scenarioSelectedVariable: id === s.scenarioSelectedVariable ? null : id })),
  editScenarioVariable: (id, isNew = false) => {
    const variable = get().scenarioVariables.find((v) => v.id === id);
    if (!variable) return;
    get().pushPanel("scenario-variable-edit", { variableId: id });
    // Set after the push: a panel it replaces ends first and clears the base.
    set({ scenarioVariableEditBase: { variable, isNew } });
  },
  patchScenarioVariable: (id, patch) => {
    const map = scenarioMapOf(get());
    const current = map.variables.find((v) => v.id === id);
    if (!current) return;
    if (patch.name !== undefined && variableNameProblem(map.variables, patch.name, id) !== null) return;
    set(scenarioProjectState(withVariablePatched(map, id, patch.name === undefined ? patch : { ...patch, name: patch.name.trim() })));
    if (patch.icon !== undefined && patch.icon !== current.icon) syncVariableIconOverride(get, id, patch.icon);
  },
  endScenarioVariableEdit: (reason) => {
    const base = get().scenarioVariableEditBase;
    set({ scenarioVariableEditBase: null });
    if (reason !== "cancel" || !base) return;
    const { variable, isNew } = base;
    if (isNew) get().removeScenarioVariable(variable.id);
    else get().patchScenarioVariable(variable.id, { name: variable.name, initial: variable.initial, icon: variable.icon });
  },
  endScenarioComponentEdit: (reason) => {
    const base = get().scenarioComponentEditBase;
    set({ scenarioComponentEditBase: null });
    if (reason !== "cancel" || !base) return;
    const { component, isNew } = base;
    if (isNew) get().removeScenarioComponent(component.id);
    else set((s) => ({ scenarioComponents: s.scenarioComponents.map((c) => (c.id === component.id ? component : c)) }));
  },
  requestRemoveScenarioComponent: (id) => {
    if (canRemoveComponent(scenarioMapOf(get()), id)) set({ scenarioRemovalRequest: id });
  },
  confirmRemoveScenarioComponent: () => {
    const id = get().scenarioRemovalRequest;
    set({ scenarioRemovalRequest: null });
    if (id !== null) get().removeScenarioComponent(id);
  },
  cancelRemoveScenarioComponent: () => set({ scenarioRemovalRequest: null }),
  confirmScenarioEdit: () => {
    const pending = get().scenarioEditConfirmation;
    if (!pending) return;
    set({ ...buildResetDownstreamState(), scenarioEditConfirmation: null });
    pending.run();
  },
  cancelScenarioEdit: () => set({ scenarioEditConfirmation: null }),
  requestScenarioZoomReset: () => set((s) => ({ scenarioZoomResetTick: s.scenarioZoomResetTick + 1 })),
  setScenarioView: (view) => set((s) => ({ scenarioView: typeof view === "function" ? view(s.scenarioView) : view })),
  requestScenarioRefit: () => set((s) => ({ scenarioRefitTick: s.scenarioRefitTick + 1 })),
  requestRemoveScenarioRouteConstraint: (id) => set({ scenarioRouteConstraintRemovalRequest: id }),
  confirmRemoveScenarioRouteConstraint: () => {
    const id = get().scenarioRouteConstraintRemovalRequest;
    set({ scenarioRouteConstraintRemovalRequest: null });
    if (id !== null) get().removeScenarioRouteConstraint(id);
  },
  cancelRemoveScenarioRouteConstraint: () => set({ scenarioRouteConstraintRemovalRequest: null }),
  removeScenarioSelection: () => {
    const sel = get().scenarioSelection;
    if (sel?.kind === "route_constraint") {
      get().requestRemoveScenarioRouteConstraint(sel.id);
      return;
    }
    const open = openScenarioComponentId(get());
    if (open !== null) get().requestRemoveScenarioComponent(open);
  },
});
