import type { MarkerData, TeleportEdge, VerticalConnectionMarker } from "../domain/renderers/types";
import { DEFAULT_VERTICAL_STYLE, verticalMarkerFootprint } from "./renderers/VerticalConnectionRenderer";
import { DEFAULT_MAZE_RENDER_STYLE } from "../domain/defaultMazeRenderStyle";
import {
  applyMarkerLayout, DEFAULT_MARKER_LAYOUT_MODE, DEFAULT_MARKER_SCALE, MARKER_LAYOUT_SPACING,
  type MarkerLayoutResult,
} from "../domain/selectors/mazeSelectors/markerLayout";
import type { EditorScenarioEvents } from "./editorScenarioEvents";
import { buildTeleportAvoidanceWaypoints } from "../domain/selectors/mazeSelectors";

/** Marker positioning layer (GitHub issue #735) for the editor canvases (`EditorMarkerScene`) — they expose no layout settings, so the default look
 *  applies: `DEFAULT_MARKER_LAYOUT_MODE` with `DEFAULT_MARKER_SCALE`, sized from the fixed editor teleport/vertical styles. The caller supplies the
 *  split-node host keys (`hostKey` of every split node's position; `buildSplitHostKeys` for a `NodeDto` graph). */
export function layoutEditorMarkersOnHosts(args: {
  markers: MarkerData[];
  teleportEdges: TeleportEdge[];
  verticalMarkers?: VerticalConnectionMarker[];
  splitHostKeys: Set<string>;
  events?: EditorScenarioEvents;
}): MarkerLayoutResult {
  const t = DEFAULT_MAZE_RENDER_STYLE.teleport;
  return applyMarkerLayout(
    {
      markers: args.markers,
      teleportEdges: args.teleportEdges,
      verticalMarkers: args.verticalMarkers ?? [],
      teleportRadius: t.size / 2 + t.borderWidth + t.edgeGapWidth,
      verticalRadius: (m) => verticalMarkerFootprint(DEFAULT_VERTICAL_STYLE, m),
      eventMarkers: args.events?.markers,
      eventRadius: args.events?.radius,
      splitHostKeys: args.splitHostKeys,
    },
    { mode: DEFAULT_MARKER_LAYOUT_MODE, spacing: MARKER_LAYOUT_SPACING, scale: DEFAULT_MARKER_SCALE },
  );
}

/** What a teleport connector keeps clear of, on an editor canvas and in an export (one place, so no canvas forgets a kind of marker): the laid-out start, finish, vertical connection and scenario event markers (of nodes and
 *  of passages), plus what only some canvases have: the one-way wall indicators (`oneWayWallEdges` with `cfg`) and the split junctions. */
export function teleportAvoidanceOf(
  layout: Pick<MarkerLayoutResult, "markers" | "verticalMarkers" | "eventMarkers">,
  extra: Omit<Parameters<typeof buildTeleportAvoidanceWaypoints>[0], "markers" | "verticalMarkers"> = {},
): [number, number][] {
  return buildTeleportAvoidanceWaypoints({
    markers: [...layout.markers, ...layout.eventMarkers],
    verticalMarkers: layout.verticalMarkers,
    ...extra,
  });
}
