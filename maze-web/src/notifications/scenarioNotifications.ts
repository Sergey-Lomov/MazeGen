import { registerNotificationCode } from "./notificationRegistry";
import { notify } from "./notificationStore";
import * as m from "~/paraglide/messages";

export const ROUTE_CONSTRAINT_DUPLICATE = "scenario_map.route_constraint_duplicate";

registerNotificationCode(ROUTE_CONSTRAINT_DUPLICATE, { severity: "warning", message: () => m[ROUTE_CONSTRAINT_DUPLICATE]() });

/** A route constraint was refused: the two components already have one, in either direction (GitHub issue #1158). */
export function notifyDuplicateRouteConstraint(): void {
  notify({ source: "scenario_map", code: ROUTE_CONSTRAINT_DUPLICATE });
}

export const TELEPORT_PICK_AMBIGUOUS = "scenario_map.teleport_pick_ambiguous";

registerNotificationCode(TELEPORT_PICK_AMBIGUOUS, { severity: "warning", message: () => m[TELEPORT_PICK_AMBIGUOUS]() });

/** A click on a teleport entrance named several teleports (GitHub issue #1166): the other end or a connector tells which one. */
export function notifyAmbiguousTeleportPick(): void {
  notify({ source: "scenario_map", code: TELEPORT_PICK_AMBIGUOUS });
}

export const SCENARIO_POSITIONS_LOST = "scenario_map.positions_lost";

registerNotificationCode(SCENARIO_POSITIONS_LOST, { severity: "warning", message: () => m[SCENARIO_POSITIONS_LOST]() });

/** A tessellation change dropped the positions or zones of scenario components (GitHub issue #1166). */
export function notifyScenarioPositionsLost(): void {
  notify({ source: "scenario_map", code: SCENARIO_POSITIONS_LOST });
}
