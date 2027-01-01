import type { FieldConfig } from "../../fieldConfig";
import type { VectorByCorridorsSettings, VectorByWallsSettings } from "../../store/imageExportTypes";
import type { CorridorSegment } from "../../domain/selectors/mazeSelectors/corridors";
import { buildOneWayWallIndicatorPositions } from "../../domain/selectors/mazeSelectors/walls";
import type { WallEdge } from "../../domain/renderers/types";
import type { NavigationObstacle } from "../../domain/selectors/mazeSelectors/navigationMarkers";
import { chevronRowStep, oneWayIndicatorFrontReach, oneWayIndicatorRearReach, oneWayIndicatorSpan } from "../renderers/wallUtils";
import { buildOneWayStyle } from "./exportStyleBuilders";
import { edgeMarkerStyleOf, selectExportEdgeMarkers } from "./edgeMarkerExport";
import type { RenderModeId } from "../../store/imageExportTypes";
import { doorIndicatorOffset, doorOneWayShifts, nodePairKey } from "./scenarioConditionData";
import type { DoorOneWayClearance, DoorOneWayShift, ScenarioConditionDrawable } from "./scenarioConditionData";

/** Edge markers an edge navigation label (GitHub issue #1138) keeps clear of when its positioning is adaptive, as round footprints. */

/** The edge alignment marks of the active floor (a half mark counts as the whole circle of the mark size). */
export function alignmentMarkObstacles(state: Parameters<typeof selectExportEdgeMarkers>[0] & Parameters<typeof edgeMarkerStyleOf>[0], mode: RenderModeId): NavigationObstacle[] {
  const style = edgeMarkerStyleOf(state, mode);
  return selectExportEdgeMarkers(state, style).map((marker) => ({ x: marker.center[0], y: marker.center[1], r: style.size / 2 }));
}

/** "Vector by walls": every one-way wall indicator of the floor, centered on its wall segment. */
export function wallsOneWayObstacles(wallEdges: WallEdge[], cfg: FieldConfig, settings: VectorByWallsSettings): NavigationObstacle[] {
  const radius = oneWayIndicatorSpan(buildOneWayStyle(settings)) / 2;
  return buildOneWayWallIndicatorPositions(wallEdges, cfg).map(([x, y]) => ({ x, y, r: radius }));
}

/** "Vector by corridors": the extent (px) of a one-way door's single chevron of `length` and stroke `thickness` before (`front`, the tip) and behind (`rear`, the back) its center along the passage. */
export function corridorsDoorChevronExtent(length: number, thickness: number): { front: number; rear: number } {
  return { front: length + thickness / 2, rear: 0.6 * length + thickness / 2 };
}

/** "Vector by corridors": every one-way chevron row of the floor, centered on its corridor segment. The row is a round footprint of its
 *  half length, with the chevron's own stroke. A one-way door's single chevron (`doors`, by `nodePairKey`) stands where the renderer puts it: moved clear of the door's symbol. */
export function corridorsOneWayObstacles(segments: readonly CorridorSegment[], settings: VectorByCorridorsSettings, doors: ReadonlyMap<string, DoorOneWayClearance> = new Map()): NavigationObstacle[] {
  const length = settings.oneWayLength * settings.oneWayWidth * settings.thickness;
  const row = (settings.oneWayCount - 1) * chevronRowStep(length, settings.oneWayGap, settings.oneWayThickness);
  const radius = (row + length) / 2 + settings.oneWayThickness / 2;
  const obstacles: NavigationObstacle[] = [];
  const doorRadius = length / 2 + settings.oneWayThickness / 2;
  for (const seg of segments) {
    if (!seg.oneWayDir) continue;
    const door = doors.get(nodePairKey(seg.fromNode, seg.toNode));
    if (door) {
      const [dx, dy] = doorIndicatorOffset(door, corridorsDoorChevronExtent(length, settings.oneWayThickness));
      obstacles.push({ x: door.center[0] + dx, y: door.center[1] + dy, r: doorRadius });
      continue;
    }
    obstacles.push({ x: (seg.v0.x + seg.v1.x) / 2, y: (seg.v0.y + seg.v1.y) / 2, r: radius });
  }
  return obstacles;
}

/** "Vector by walls": the shifts of the one-way indicators of the doors (`doorOneWayShifts`) for the style's own indicator. */
export function wallsDoorOneWayShifts(drawables: readonly ScenarioConditionDrawable[], settings: VectorByWallsSettings): Map<string, DoorOneWayShift> {
  const style = buildOneWayStyle(settings);
  return doorOneWayShifts(drawables, settings.scenarioConditions.doorThickness, { front: oneWayIndicatorFrontReach(style), rear: oneWayIndicatorRearReach(style) }, false, true);
}
