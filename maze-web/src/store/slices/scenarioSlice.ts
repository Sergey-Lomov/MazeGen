import type { StateCreator } from "zustand";
import type { MazeStore } from "../storeTypes";
import type { ScenarioState, ScenarioActions } from "../scenarioTypes";
import * as m from "~/paraglide/messages";
import { scenarioVariableKey, withVariablePictogram, withoutVariableOverrides } from "../scenarioNodeEventStyle";
import type { ScenarioPictogram } from "../../domain/scenarioPictograms";
import { SCENARIO_KIND_UI } from "../../scenario/scenarioKindUi";
import {
  defaultScenarioMap, indexedComponentName, indexedVariableName, variableNameProblem, withComponentAdded, withComponentPatched, withComponentRemoved,
  withLinkAdded, withLinkRemoved, withVariableAdded, withVariablePatched, withVariableRemoved, type ScenarioMap,
} from "../../scenario/scenarioModel";

/** Resting value of the scenario map's selection and tool; loading a project resets them. */
export const scenarioTransientUi = {
  scenarioSelection: null,
  scenarioLinkSource: null,
  scenarioTool: null,
  scenarioSnap: false,
  scenarioVariableDraft: null,
  scenarioSelectedVariable: null,
} satisfies Partial<ScenarioState>;

/** The scenario map saved with the project (GitHub issue #1158); the values of a new project and of a file without a map. */
export function scenarioProjectState(map: ScenarioMap = defaultScenarioMap((kind) => SCENARIO_KIND_UI[kind].label())) {
  return {
    scenarioComponents: map.components,
    scenarioLinks: map.links,
    nextScenarioComponentNumber: map.nextComponentNumber,
    nextScenarioLinkNumber: map.nextLinkNumber,
    scenarioVariables: map.variables,
    nextScenarioVariableId: map.nextVariableId,
  } satisfies Partial<ScenarioState>;
}

export function scenarioMapOf(s: ScenarioState): ScenarioMap {
  return {
    components: s.scenarioComponents,
    links: s.scenarioLinks,
    variables: s.scenarioVariables,
    nextComponentNumber: s.nextScenarioComponentNumber,
    nextLinkNumber: s.nextScenarioLinkNumber,
    nextVariableId: s.nextScenarioVariableId,
  };
}

/** The icon of a scenario variable reaches the renderer through its override of the marker symbol (GitHub issue #1162): an icon sets the override, no icon
 *  removes it. The override stays an ordinary one afterwards (the user can change or remove it in the rendering settings). */
function syncVariableIconOverride(get: () => MazeStore, id: number, icon: ScenarioPictogram): void {
  get().patchVectorByWallsScenarioNodeEvents({ variableOverrides: withVariablePictogram(get().vectorByWallsSettings.scenarioNodeEvents.variableOverrides, id, icon) });
}

export const createScenarioSlice: StateCreator<MazeStore, [], [], ScenarioState & ScenarioActions> = (set, get) => ({
  ...scenarioProjectState(),
  ...scenarioTransientUi,

  addScenarioComponent: (kind, x, y) => set((s) => {
    const before = scenarioMapOf(s);
    const { map, id } = withComponentAdded(before, kind, indexedComponentName(before, SCENARIO_KIND_UI[kind].label()), x, y);
    return { ...scenarioProjectState(map), scenarioSelection: { kind: "component", id } };
  }),
  removeScenarioComponent: (id) => set((s) => {
    const before = scenarioMapOf(s);
    const map = withComponentRemoved(before, id);
    if (map === before) return {};
    return {
      ...scenarioProjectState(map),
      scenarioSelection: s.scenarioSelection?.kind === "component" && s.scenarioSelection.id === id ? null : s.scenarioSelection,
      scenarioLinkSource: s.scenarioLinkSource === id ? null : s.scenarioLinkSource,
    };
  }),
  renameScenarioComponent: (id, name) => {
    const trimmed = name.trim();
    if (trimmed === "") return;
    set((s) => scenarioProjectState(withComponentPatched(scenarioMapOf(s), id, { name: trimmed })));
  },
  moveScenarioComponent: (id, x, y) => set((s) => scenarioProjectState(withComponentPatched(scenarioMapOf(s), id, { x, y }))),
  addScenarioLink: (from, to) => set((s) => scenarioProjectState(withLinkAdded(scenarioMapOf(s), from, to))),
  removeScenarioLink: (id) => set((s) => ({
    ...scenarioProjectState(withLinkRemoved(scenarioMapOf(s), id)),
    scenarioSelection: s.scenarioSelection?.kind === "link" && s.scenarioSelection.id === id ? null : s.scenarioSelection,
  })),
  selectScenario: (selection) => set({ scenarioSelection: selection }),
  setScenarioTool: (tool) => set({ scenarioTool: tool, scenarioLinkSource: null }),
  setScenarioSnap: (on) => set({ scenarioSnap: on }),
  pickScenarioLinkComponent: (id) => {
    const { scenarioLinkSource: source } = get();
    if (source === null) {
      set({ scenarioLinkSource: id, scenarioSelection: { kind: "component", id } });
      return;
    }
    if (source === id) {
      set({ scenarioLinkSource: null });
      return;
    }
    set((s) => ({ ...scenarioProjectState(withLinkAdded(scenarioMapOf(s), source, id)), scenarioLinkSource: null }));
  },
  addScenarioVariable: () => {
    const before = scenarioMapOf(get());
    const { map, id } = withVariableAdded(before, indexedVariableName(before, m["scenario_map.variable_default_name"]()));
    set(scenarioProjectState(map));
    get().editScenarioVariable(id);
  },
  removeScenarioVariable: (id) => {
    // The rendering override of a removed variable would only linger: ids are never reused.
    const overrides = get().vectorByWallsSettings.scenarioNodeEvents.variableOverrides;
    if (scenarioVariableKey(id) in overrides) get().patchVectorByWallsScenarioNodeEvents({ variableOverrides: withoutVariableOverrides(overrides, id) });
    set((s) => {
      const map = withVariableRemoved(scenarioMapOf(s), id);
      const alive = new Set(map.components.map((c) => c.id));
      return {
        ...scenarioProjectState(map),
        scenarioSelectedVariable: s.scenarioSelectedVariable === id ? null : s.scenarioSelectedVariable,
        scenarioVariableDraft: s.scenarioVariableDraft?.id === id ? null : s.scenarioVariableDraft,
        scenarioSelection: s.scenarioSelection?.kind === "component" && !alive.has(s.scenarioSelection.id) ? null : s.scenarioSelection,
        scenarioLinkSource: s.scenarioLinkSource !== null && !alive.has(s.scenarioLinkSource) ? null : s.scenarioLinkSource,
      };
    });
  },
  selectScenarioVariable: (id) => set((s) => ({ scenarioSelectedVariable: id === s.scenarioSelectedVariable ? null : id })),
  editScenarioVariable: (id) => {
    const variable = get().scenarioVariables.find((v) => v.id === id);
    if (!variable) return;
    set({ scenarioVariableDraft: { ...variable } });
    get().pushPanel("scenario-variable-edit", {});
  },
  patchScenarioVariableDraft: (patch) => set((s) => (s.scenarioVariableDraft ? { scenarioVariableDraft: { ...s.scenarioVariableDraft, ...patch } } : {})),
  commitScenarioVariableDraft: () => {
    const draft = get().scenarioVariableDraft;
    if (!draft) return false;
    const map = scenarioMapOf(get());
    if (variableNameProblem(map.variables, draft.name, draft.id) !== null) return false;
    const iconChanged = map.variables.find((v) => v.id === draft.id)?.icon !== draft.icon;
    set({ ...scenarioProjectState(withVariablePatched(map, draft.id, { name: draft.name.trim(), initial: draft.initial, icon: draft.icon })), scenarioVariableDraft: null });
    if (iconChanged) syncVariableIconOverride(get, draft.id, draft.icon);
    return true;
  },
  cancelScenarioVariableDraft: () => set({ scenarioVariableDraft: null }),
  removeScenarioSelection: () => {
    const sel = get().scenarioSelection;
    if (!sel) return;
    if (sel.kind === "component") get().removeScenarioComponent(sel.id);
    else get().removeScenarioLink(sel.id);
  },
});
