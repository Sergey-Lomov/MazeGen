import type { StoreApi } from "zustand";
import type { MazeStore } from "./storeTypes";
import type { ScenarioVariable } from "../scenario/scenarioModel";
import type { ScenarioVariableOverride } from "./imageExportTypes";
import { scenarioVariableKey, withVariablePictogram } from "./scenarioNodeEventStyle";

type Overrides = Record<string, ScenarioVariableOverride>;

/** The variables whose icons the rendering settings follow: the copy being edited while post-edit is open, else the scenario map's (GitHub issue #1177). */
export function iconSourceVariables(s: Pick<MazeStore, "postEditBaseline" | "postEditDraftScenarioVariables" | "scenarioVariables">): readonly ScenarioVariable[] {
  return s.postEditBaseline !== null ? s.postEditDraftScenarioVariables : s.scenarioVariables;
}

/** `overrides` with the marker symbol override of every variable set to its icon ("none" has no override), and the symbol overrides of variables that are gone dropped. */
export function withSyncedVariableIcons(overrides: Overrides, variables: readonly ScenarioVariable[]): Overrides {
  const known = new Set(variables.map((v) => scenarioVariableKey(v.id)));
  let next = overrides;
  for (const key of Object.keys(overrides)) {
    if (!known.has(key) && overrides[key].pictogram !== undefined) next = withVariablePictogram(next, Number(key), "none");
  }
  for (const v of variables) {
    const wanted = v.icon === "none" ? undefined : v.icon;
    if (next[scenarioVariableKey(v.id)]?.pictogram !== wanted) next = withVariablePictogram(next, v.id, v.icon);
  }
  return next;
}

/** Whether an icon override differs from the icon of its variable, that is, was set by hand. Turning the sync on would overwrite it. */
export function hasManualIconOverrides(overrides: Overrides, variables: readonly ScenarioVariable[]): boolean {
  return withSyncedVariableIcons(overrides, variables) !== overrides;
}

/** Keeps the marker symbol overrides of the scenario variables equal to their icons while `syncVariableIcons` is on, so every new variable appears with its own
 *  icon in the rendering (GitHub issue #1177). Runs when the variables change and when the switch goes on. */
export function installScenarioIconSync(store: StoreApi<MazeStore>): void {
  store.subscribe((state, prev) => {
    const events = state.vectorByWallsSettings.scenarioNodeEvents;
    if (!events.syncVariableIcons) return;
    const turnedOn = !prev.vectorByWallsSettings.scenarioNodeEvents.syncVariableIcons;
    const variablesChanged = state.scenarioVariables !== prev.scenarioVariables
      || state.postEditDraftScenarioVariables !== prev.postEditDraftScenarioVariables
      || state.postEditBaseline !== prev.postEditBaseline;
    if (!turnedOn && !variablesChanged) return;
    const next = withSyncedVariableIcons(events.variableOverrides, iconSourceVariables(state));
    if (next !== events.variableOverrides) state.patchVectorByWallsScenarioNodeEvents({ variableOverrides: next });
  });
}
