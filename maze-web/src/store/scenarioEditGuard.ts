import type { MazeStore } from "./storeTypes";
import type { ScenarioActions } from "./scenarioTypes";
import { hasGeneration } from "./storeHelpers";

/** A scenario edit held back until the user confirms that it discards the generation and post-edit (GitHub issue #1160).
 *  `run` replays the original, unguarded action call. */
export interface PendingScenarioEdit {
  run: () => void;
}

type ScenarioActionName = Extract<keyof ScenarioActions, string>;

/** Every action that changes what the scenario asks of generation. Cards moving, renaming, selection, tools, snap and the view change
 *  nothing generation depends on, so they pass. The removals ask their own confirmation first and are guarded when it is given. */
export const GUARDED_SCENARIO_ACTIONS: ScenarioActionName[] = [
  "addScenarioComponent", "removeScenarioComponent", "patchScenarioComponentSettings",
  "addScenarioRouteConstraint", "removeScenarioRouteConstraint", "setScenarioWaypointMarker", "addScenarioVariable", "removeScenarioVariable",
  "patchScenarioVariable",
];

type Setter = (partial: Partial<MazeStore>) => void;

/** Wraps the scenario actions of `store` so that, while a generation or post-edit exists, they park in `scenarioEditConfirmation`
 *  instead of running. Mirrors the preset edit guard. */
export function guardScenarioEdits(store: MazeStore, set: Setter, get: () => MazeStore): MazeStore {
  const actions = store as unknown as Record<string, (...args: unknown[]) => unknown>;
  for (const name of GUARDED_SCENARIO_ACTIONS) {
    const original = actions[name];
    actions[name] = (...args: unknown[]) => {
      const state = get();
      if (!hasGeneration(state)) return original(...args);
      // A confirmation is already open: further edits wait for its answer rather than queueing.
      if (state.scenarioEditConfirmation !== null) return undefined;
      set({ scenarioEditConfirmation: { run: () => { original(...args); } } });
      return undefined;
    };
  }
  return store;
}
