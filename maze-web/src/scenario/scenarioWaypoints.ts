import { WHOLE_MAZE_TARGET } from "../domain/wholeMazeZone";
import { presetEndpoint, type PresetEndpoint } from "../domain/presetEndpoint";
import type { ScenarioCell, ScenarioComponent, ScenarioComponentKind } from "./scenarioModel";

/** Start and finish as the preset view and post-edit see them (GitHub issue #1172): a marker is the cell of the component, when it has one. */

type WaypointKind = Extract<ScenarioComponentKind, "start" | "finish">;

/** The component of the waypoint kind; the map keeps exactly one of each for now. */
export function waypointComponentOf(components: readonly ScenarioComponent[], kind: WaypointKind): ScenarioComponent | undefined {
  return components.find((c) => c.kind === kind);
}

export function endpointOfCell(cell: ScenarioCell): PresetEndpoint {
  return presetEndpoint([cell.x, cell.y], cell.slot, cell.level === 0 ? undefined : cell.level);
}

export function cellOfPresetEndpoint(endpoint: PresetEndpoint): ScenarioCell {
  return { x: endpoint.point[0], y: endpoint.point[1], level: endpoint.level ?? 0, ...(endpoint.slotId !== undefined ? { slot: endpoint.slotId } : {}) };
}

/** Whether the component has a fixed position: placed, with a cell. */
export function hasFixedCell(c: ScenarioComponent): c is ScenarioComponent & { cell: ScenarioCell } {
  return c.unplaced !== true && c.cell !== undefined;
}

const markerCache = new WeakMap<ScenarioCell, PresetEndpoint>();

/** The marker of a waypoint: its cell as a preset endpoint, `null` while the component has no fixed position. The endpoint is cached per cell object,
 *  so a store selector over it keeps its reference while the cell does. */
export function waypointMarkerOf(components: readonly ScenarioComponent[], kind: WaypointKind): PresetEndpoint | null {
  const component = waypointComponentOf(components, kind);
  if (!component || !hasFixedCell(component)) return null;
  let marker = markerCache.get(component.cell);
  if (!marker) {
    marker = endpointOfCell(component.cell);
    markerCache.set(component.cell, marker);
  }
  return marker;
}

/** `components` with the waypoint set at `endpoint`, or without a position (anywhere in the whole maze) for `null`. */
export function withWaypointMarker(components: readonly ScenarioComponent[], kind: WaypointKind, endpoint: PresetEndpoint | null): ScenarioComponent[] {
  return components.map((c) => {
    if (c.kind !== kind) return c;
    const { cell: _cell, zone: _zone, unplaced: _unplaced, ...rest } = c;
    return endpoint === null ? { ...rest, unplaced: true, zone: WHOLE_MAZE_TARGET } : { ...rest, cell: cellOfPresetEndpoint(endpoint) };
  });
}

/** `components` with the markers given set (an endpoint) or cleared (`null`); `undefined` leaves a waypoint as it is. */
export function withWaypointMarkers(components: readonly ScenarioComponent[], markers: { start?: PresetEndpoint | null; finish?: PresetEndpoint | null }): ScenarioComponent[] {
  let out: ScenarioComponent[] = [...components];
  if (markers.start !== undefined) out = withWaypointMarker(out, "start", markers.start);
  if (markers.finish !== undefined) out = withWaypointMarker(out, "finish", markers.finish);
  return out;
}
