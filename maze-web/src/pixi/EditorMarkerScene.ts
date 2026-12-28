import type { Container } from "pixi.js";
import type { FieldConfig as TessellationConfig } from "../fieldConfig";
import type { MarkerData, SplitPassage, TeleportEdge, VerticalConnectionMarker, WallEdge } from "../domain/renderers/types";
import type { MarkerLayoutResult } from "../domain/selectors/mazeSelectors/markerLayout";
import { ScenarioRenderer } from "./ScenarioRenderer";
import type { ConnectorEditPath } from "./renderers/teleportConnectorRouting";
import { TeleportRenderer } from "./renderers/TeleportRenderer";
import { DEFAULT_VERTICAL_STYLE, VerticalConnectionRenderer } from "./renderers/VerticalConnectionRenderer";
import { teleportAvoidanceOf, layoutEditorMarkersOnHosts } from "./editorMarkerLayout";
import type { EditorScenarioEvents } from "./editorScenarioEvents";

/** Everything an editor canvas puts on top of its maze, as the canvas knows it before the layout. Every kind of marker is a required key, so a canvas
 *  that has none of a kind says so (`[]`, `undefined`) instead of silently forgetting it; a new kind added here fails to compile in every canvas. */
export interface EditorMarkerSceneInput {
  cfg: TessellationConfig;
  /** The start and finish markers. */
  waypoints: MarkerData[];
  teleportEdges: TeleportEdge[];
  verticalMarkers: VerticalConnectionMarker[];
  /** The scenario's events; `undefined` for a canvas that draws none. */
  events: EditorScenarioEvents | undefined;
  /** The `hostKey` of every split node's position, so a marker on a split node is placed on the part it owns. */
  splitHostKeys: Set<string>;
  /** What connectors keep clear of besides the markers: the one-way wall indicators and the split junctions (`undefined` where the canvas has none). */
  oneWayWallEdges: WallEdge[] | undefined;
  splitPassages: SplitPassage[] | undefined;
  floorColor: number;
  /** Click on a cross-floor teleport badge switches the floor. */
  teleportNavigable: boolean;
  /** Click on a vertical marker switches the floor: for all of them, or per marker. */
  verticalInteractive: boolean | ((marker: VerticalConnectionMarker) => boolean);
}

/** The teleports, vertical connections and scenario components of an editor canvas (GitHub issue #1172): lays the markers of every kind out together,
 *  keeps the teleport connectors clear of all of them and draws them from that one layout, so no canvas can place or avoid a kind differently from
 *  the others. The canvas only gathers the input. */
export class EditorMarkerScene {
  private readonly teleports: TeleportRenderer;
  private readonly verticals: VerticalConnectionRenderer;
  private readonly scenario: ScenarioRenderer;

  /** `events` is left out by a canvas that draws no scenario events. */
  constructor(containers: { teleports: Container; verticals: Container; waypoints: Container; events?: Container | null }) {
    this.teleports = new TeleportRenderer(containers.teleports);
    this.verticals = new VerticalConnectionRenderer(containers.verticals);
    this.scenario = new ScenarioRenderer({ waypoints: containers.waypoints, events: containers.events });
  }

  /** Returns the layout, for the canvas's own overlays that follow the laid-out markers. */
  render(input: EditorMarkerSceneInput): MarkerLayoutResult {
    const layout = layoutEditorMarkersOnHosts({
      markers: input.waypoints,
      teleportEdges: input.teleportEdges,
      verticalMarkers: input.verticalMarkers,
      splitHostKeys: input.splitHostKeys,
      events: input.events,
    });
    this.teleports.render({
      edges: layout.teleportEdges,
      cfg: input.cfg,
      floorNavigable: input.teleportNavigable,
      waypoints: teleportAvoidanceOf(layout, { oneWayWallEdges: input.oneWayWallEdges, cfg: input.cfg, splitPassages: input.splitPassages }),
    });
    this.verticals.render({ markers: layout.verticalMarkers, style: DEFAULT_VERTICAL_STYLE, interactive: input.verticalInteractive });
    this.scenario.render({ waypoints: layout.markers, events: input.events, laidOutEvents: layout.eventMarkers, floorColor: input.floorColor });
    return layout;
  }

  clear(cfg?: TessellationConfig): void {
    this.teleports.render({ edges: [], cfg, waypoints: [] });
    this.verticals.render({ markers: [], style: DEFAULT_VERTICAL_STYLE });
    this.scenario.clear();
  }

  /** The drawn teleport connectors, for hit testing. */
  getConnectorPaths(): readonly ConnectorEditPath[] {
    return this.teleports.getConnectorPaths();
  }

  destroy(): void {
    this.teleports.destroy();
    this.verticals.destroy();
    this.scenario.destroy();
  }
}
