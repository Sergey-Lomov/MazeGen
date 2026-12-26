import type { StateCreator } from "zustand";
import type { MazeStore } from "../storeTypes";
import type { ScenarioState, ScenarioActions } from "../scenarioTypes";
import { SCENARIO_KIND_UI } from "../../scenario/scenarioKindUi";
import {
  defaultScenarioMap, indexedComponentName, withComponentAdded, withComponentPatched, withComponentRemoved, withLinkAdded, withLinkRemoved,
  type ScenarioMap,
} from "../../scenario/scenarioModel";

/** Resting value of the scenario map's selection and tool; loading a project resets them. */
export const scenarioTransientUi = {
  scenarioSelection: null,
  scenarioLinkSource: null,
  scenarioTool: null,
  scenarioSnap: false,
} satisfies Partial<ScenarioState>;

/** The scenario map saved with the project (GitHub issue #1158); the values of a new project and of a file without a map. */
export function scenarioProjectState(map: ScenarioMap = defaultScenarioMap((kind) => SCENARIO_KIND_UI[kind].label())) {
  return {
    scenarioComponents: map.components,
    scenarioLinks: map.links,
    nextScenarioComponentNumber: map.nextComponentNumber,
    nextScenarioLinkNumber: map.nextLinkNumber,
  } satisfies Partial<ScenarioState>;
}

export function scenarioMapOf(s: ScenarioState): ScenarioMap {
  return { components: s.scenarioComponents, links: s.scenarioLinks, nextComponentNumber: s.nextScenarioComponentNumber, nextLinkNumber: s.nextScenarioLinkNumber };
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
  removeScenarioSelection: () => {
    const sel = get().scenarioSelection;
    if (!sel) return;
    if (sel.kind === "component") get().removeScenarioComponent(sel.id);
    else get().removeScenarioLink(sel.id);
  },
});
