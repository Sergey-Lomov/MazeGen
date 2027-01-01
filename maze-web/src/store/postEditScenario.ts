import type { ScenarioConfig } from "../wasm/types";
import { scenarioWithComponents } from "../scenario/scenarioPostEdit";
import type { MazeStore } from "./storeTypes";
import type { PostEditDragOverride } from "./postEditFullTypes";

type Source = Pick<MazeStore, "scenario" | "postEditBaseline" | "postEditDraftScenarioComponents" | "postEditDraftScenarioVariables">;

let last: { scenario: ScenarioConfig | null; components: unknown; variables: unknown; result: ScenarioConfig | null } | null = null;

/** The scenario of the maze with the post-edit changes of the components and variables applied (GitHub issue #1177): what the post-edit view, the
 *  analytics view and the exports draw. The generated `scenario` itself, as the generation view shows it, stays as it came from the core. While
 *  post-edit has not touched a component or a variable the generated scenario is returned as it is. */
export function postEditScenarioOf(state: Source, drag?: PostEditDragOverride | null): ScenarioConfig | null {
  // A component carried over the maze is drawn at the pointer; the move is written on the drop.
  if (drag?.kind === "scenarioComponent" && state.scenario && state.postEditBaseline) {
    const inMaze = state.postEditDraftScenarioComponents.map((c) => (c.id === drag.id ? { ...c, position: drag.position } : c));
    return scenarioWithComponents(state.scenario, inMaze, state.postEditDraftScenarioVariables);
  }
  const baseline = state.postEditBaseline?.derived;
  if (!state.scenario || !baseline
    || (state.postEditDraftScenarioComponents === baseline.scenarioComponents && state.postEditDraftScenarioVariables === baseline.scenarioVariables)) return state.scenario;
  if (last && last.scenario === state.scenario && last.components === state.postEditDraftScenarioComponents && last.variables === state.postEditDraftScenarioVariables) return last.result;
  const result = scenarioWithComponents(state.scenario, state.postEditDraftScenarioComponents, state.postEditDraftScenarioVariables);
  last = { scenario: state.scenario, components: state.postEditDraftScenarioComponents, variables: state.postEditDraftScenarioVariables, result };
  return result;
}
