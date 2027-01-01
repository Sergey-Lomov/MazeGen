import type { Zone } from "../wasm/mazeService";
import type { ZoneGroup, ZoneOverrideTarget } from "../store/zonesTypes";
import { isWholeMazeTarget } from "./wholeMazeZone";

export { WHOLE_MAZE_ZONE_ID, WHOLE_MAZE_TARGET, isWholeMazeTarget } from "./wholeMazeZone";

/** Where a scenario component without exact coordinates may be placed (GitHub issue #1165): `all` is the whole maze zone, `deleted` means the zone
 *  or group the component names no longer exists, otherwise the cells (`[floor, x, y]`) of the zone, or of the zones of the group. */
export type ScenarioZoneResolution = "all" | "deleted" | [number, number, number][];

/** Whether the zone or group exists. The whole maze always does. */
export function zoneTargetExists(target: ZoneOverrideTarget, zones: readonly Zone[], groups: readonly ZoneGroup[]): boolean {
  if (isWholeMazeTarget(target)) return true;
  return target.kind === "zone" ? zones.some((z) => z.id === target.id) : groups.some((g) => g.id === target.id);
}

/** What a zone reaches. The whole maze is `all`: the core places anywhere without being sent every cell of the maze. */
export function resolveScenarioZone(target: ZoneOverrideTarget, zones: readonly Zone[], groups: readonly ZoneGroup[]): ScenarioZoneResolution {
  if (isWholeMazeTarget(target)) return "all";
  if (!zoneTargetExists(target, zones, groups)) return "deleted";
  const ids = target.kind === "zone" ? [target.id] : groups.find((g) => g.id === target.id)?.zoneIds ?? [];
  const byId = new Map(zones.map((z) => [z.id, z]));
  const seen = new Set<string>();
  const cells: [number, number, number][] = [];
  for (const id of ids) {
    for (const [f, x, y] of byId.get(id)?.cells ?? []) {
      const key = `${f},${x},${y}`;
      if (seen.has(key)) continue;
      seen.add(key);
      cells.push([f, x, y]);
    }
  }
  return cells;
}
