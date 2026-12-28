import type { PresetEndpoint } from "../domain/presetEndpoint";
import type { ScenarioComponent } from "../scenario/scenarioModel";
import { waypointMarkerOf } from "../scenario/scenarioWaypoints";

/** The start and finish markers of the preset view (GitHub issue #1172): the cells of the start and finish scenario components. Stable references
 *  while the cell is, so they are fine as store selectors. */
type WithScenarioComponents = { scenarioComponents: readonly ScenarioComponent[] };

export function presetStartOf(state: WithScenarioComponents): PresetEndpoint | null {
  return waypointMarkerOf(state.scenarioComponents, "start");
}

export function presetFinishOf(state: WithScenarioComponents): PresetEndpoint | null {
  return waypointMarkerOf(state.scenarioComponents, "finish");
}
