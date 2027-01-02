import type { ZoneOverrideTarget } from "../store/zonesTypes";

/** The automatic "Whole maze" zone (`autoZoneIdOf("maze")`, the first automatic id). Kept apart from `autoZones.ts`, which pulls in the localized
 *  messages, so the scenario model stays importable from workers. */
export const WHOLE_MAZE_ZONE_ID = 2 ** 30;

/** The zone every unplaced scenario component starts in (GitHub issue #1178): there is no "no zone", the whole maze is a zone like the others. */
export const WHOLE_MAZE_TARGET: ZoneOverrideTarget = { kind: "zone", id: WHOLE_MAZE_ZONE_ID };

export const isWholeMazeTarget = (target: ZoneOverrideTarget): boolean => target.kind === "zone" && target.id === WHOLE_MAZE_ZONE_ID;
