import type { NodeDto, EdgeDto } from "../../wasm/types";
import type { FieldConfig } from "../../fieldConfig";
import type { VectorByCorridorsSettings, VectorByWallsSettings } from "../../store/imageExportTypes";
import type { CorridorSegment } from "../../domain/selectors/mazeSelectors/corridors";
import { buildMazeWalls, buildOneWayWallIndicatorPositions } from "../../domain/selectors/mazeSelectors/walls";
import type { NavigationObstacle } from "../../domain/selectors/mazeSelectors/navigationMarkers";
import { chevronRowStep, oneWayIndicatorSpan } from "../renderers/wallUtils";
import { buildOneWayStyle } from "./exportStyleBuilders";
import { edgeMarkerStyleOf, selectExportEdgeMarkers } from "./edgeMarkerExport";
import type { RenderModeId } from "../../store/imageExportTypes";

/** Edge markers an edge navigation label (GitHub issue #1138) keeps clear of when its positioning is adaptive, as round footprints. */

/** The edge alignment marks of the active floor (a half mark counts as the whole circle of the mark size). */
export function alignmentMarkObstacles(state: Parameters<typeof selectExportEdgeMarkers>[0] & Parameters<typeof edgeMarkerStyleOf>[0], mode: RenderModeId): NavigationObstacle[] {
  const style = edgeMarkerStyleOf(state, mode);
  return selectExportEdgeMarkers(state, style).map((marker) => ({ x: marker.center[0], y: marker.center[1], r: style.size / 2 }));
}

/** "Vector by walls": every one-way wall indicator of the floor, centered on its wall segment. */
export function wallsOneWayObstacles(nodes: readonly NodeDto[], edges: readonly EdgeDto[], cfg: FieldConfig, settings: VectorByWallsSettings): NavigationObstacle[] {
  const radius = oneWayIndicatorSpan(buildOneWayStyle(settings)) / 2;
  return buildOneWayWallIndicatorPositions(buildMazeWalls([...nodes], [...edges], cfg), cfg).map(([x, y]) => ({ x, y, r: radius }));
}

/** "Vector by corridors": every one-way chevron row of the floor, centered on its corridor segment. The row is a round footprint of its
 *  half length, with the chevron's own stroke. */
export function corridorsOneWayObstacles(segments: readonly CorridorSegment[], settings: VectorByCorridorsSettings): NavigationObstacle[] {
  const length = settings.oneWayLength * settings.oneWayWidth * settings.thickness;
  const row = (settings.oneWayCount - 1) * chevronRowStep(length, settings.oneWayGap, settings.oneWayThickness);
  const radius = (row + length) / 2 + settings.oneWayThickness / 2;
  const obstacles: NavigationObstacle[] = [];
  for (const seg of segments) {
    if (!seg.oneWayDir) continue;
    obstacles.push({ x: (seg.v0.x + seg.v1.x) / 2, y: (seg.v0.y + seg.v1.y) / 2, r: radius });
  }
  return obstacles;
}
