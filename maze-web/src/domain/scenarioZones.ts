import type { Zone } from "../wasm/mazeService";
import type { ZoneGroup, ZoneOverrideTarget } from "../store/zonesTypes";
import { autoZoneIdOf } from "./autoZones";

/** Where a scenario component without exact coordinates may be placed (GitHub issue #1165): `all` is the whole maze, `deleted` means the zone
 *  or group the component names no longer exists, otherwise the cells (`[floor, x, y]`) of the zone, or of the zones of the group. */
export type ScenarioZoneResolution = "all" | "deleted" | [number, number, number][];

/** The automatic "Whole maze" zone, what a component with no zone of its own is placed in. */
export const WHOLE_MAZE_ZONE_ID = autoZoneIdOf("maze") as number;

/** The target a component is stored with: the whole maze is no target. */
export function scenarioZoneTarget(target: ZoneOverrideTarget): ZoneOverrideTarget | undefined {
  return target.kind === "zone" && target.id === WHOLE_MAZE_ZONE_ID ? undefined : target;
}

/** Whether the zone or group exists. */
export function zoneTargetExists(target: ZoneOverrideTarget, zones: readonly Zone[], groups: readonly ZoneGroup[]): boolean {
  return target.kind === "zone" ? zones.some((z) => z.id === target.id) : groups.some((g) => g.id === target.id);
}

export function resolveScenarioZone(target: ZoneOverrideTarget | undefined, zones: readonly Zone[], groups: readonly ZoneGroup[]): ScenarioZoneResolution {
  if (target === undefined || (target.kind === "zone" && target.id === WHOLE_MAZE_ZONE_ID && zoneTargetExists(target, zones, groups))) return "all";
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
