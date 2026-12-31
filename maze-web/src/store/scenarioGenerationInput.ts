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

/** `id:index` of every exact cell of a placed component that is not in the field of its floor (index 0 is the cell or the passage's `from`, 1 its `to`);
 *  a stable string for a store selector (GitHub issue #1166). */
export function outsideFieldCellsKey(state: MazeStore): string {
  const exists = cellExistsChecker(resolveFieldAtOf(state));
  const outside: string[] = [];
  for (const c of state.scenarioComponents) {
    if (c.unplaced === true) continue;
    const cells = c.cell ? [c.cell] : c.from && c.to ? [c.from, c.to] : [];
    cells.forEach((cell, i) => {
      if (!exists([cell.x, cell.y], cell.level === 0 ? undefined : cell.level)) outside.push(`${c.id}:${i}`);
    });
  }
  return outside.join(",");
}
