import { useMazeStore } from "../store/mazeStore";
import type { PresetEndpoint } from "../domain/presetEndpoint";
import { withWaypointMarkers } from "../scenario/scenarioWaypoints";

/** Store patch placing the start/finish scenario components at the given endpoints (`null` unplaces, `undefined` keeps the current one). */
export function markersPatch(markers: { start?: PresetEndpoint | null; finish?: PresetEndpoint | null }) {
  return { scenarioComponents: withWaypointMarkers(useMazeStore.getState().scenarioComponents, markers) };
}
