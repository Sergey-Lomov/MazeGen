import { cellExistsChecker } from "../domain/fieldValidity";
import { resolveScenarioZone } from "../domain/scenarioZones";
import { buildScenarioGenerationInput, type ScenarioGenerationInput } from "../scenario/scenarioPresets";
import { resolveFieldAtOf } from "./storeHelpers";
import type { MazeStore } from "./storeTypes";

/** What the scenario map asks generation to place (GitHub issue #1160), judged against the fields of the floors as they are now. */
export function scenarioGenerationInputOf(state: MazeStore): ScenarioGenerationInput {
  const exists = cellExistsChecker(resolveFieldAtOf(state));
  return buildScenarioGenerationInput(state.scenarioComponents, (cell) => exists([cell.x, cell.y], cell.level === 0 ? undefined : cell.level), state.scenarioVariables, (target) => resolveScenarioZone(target, state.zones, state.zoneGroups));
}

/** `id|code` of every skipped preset; a stable string for a store selector. */
export function scenarioWarningDetailKey(state: MazeStore): string {
  return scenarioGenerationInputOf(state).warnings.map((w) => `${w.componentId}|${w.code}`).join(",");
}

/** Names of the defined variables no component uses; a stable string for a store selector. */
export function unusedVariablesKey(state: MazeStore): string {
  return state.scenarioVariables.filter((v) => !state.scenarioComponents.some((c) => c.variableIds?.includes(v.id))).map((v) => v.name).join("\u0000");
}
