import type { Container } from "pixi.js";
import type { MarkerData } from "../domain/renderers/types";
import type { ScenarioNodeEventMarker } from "../domain/selectors/mazeSelectors/scenarioNodeEvents";
import { EditorScenarioEventsLayer, type EditorScenarioEvents } from "./editorScenarioEvents";
import { WaypointsRenderer } from "./renderers/WaypointsRenderer";

/** What `ScenarioRenderer` draws: the output of the editor's marker layout (`layoutEditorMarkersOnHosts`), which stays the one place that places the markers of
 *  every feature together. */
export interface ScenarioRenderData {
  /** The start and finish markers of the layout (`MarkerLayoutResult.markers`). */
  waypoints: MarkerData[];
  /** The events before the layout, and their laid-out markers (`MarkerLayoutResult.eventMarkers`). */
  events?: EditorScenarioEvents;
  laidOutEvents?: readonly ScenarioNodeEventMarker[];
  floorColor: number;
}

/** Every scenario component of an editor canvas (GitHub issue #1172): the waypoints and the events, each in its own renderer and layer so the order
 *  among the other layers stays the editor's own. The conditions of passages join them here. Draws what the marker layout gave, places nothing. */
export class ScenarioRenderer {
  private readonly waypoints: WaypointsRenderer;
  private readonly events: EditorScenarioEventsLayer | null;

  /** `events` is left out by a canvas that draws no scenario events. */
  constructor(containers: { waypoints: Container; events?: Container | null }) {
    this.waypoints = new WaypointsRenderer(containers.waypoints);
    this.events = containers.events ? new EditorScenarioEventsLayer(containers.events) : null;
  }

  render(data: ScenarioRenderData): void {
    this.waypoints.render({ markers: data.waypoints });
    this.events?.draw(data.events, data.laidOutEvents ?? [], data.floorColor);
  }

  clear(): void {
    this.waypoints.render({ markers: [] });
    this.events?.clear();
  }

  destroy(): void {
    this.waypoints.destroy();
    this.events?.destroy();
  }
}
