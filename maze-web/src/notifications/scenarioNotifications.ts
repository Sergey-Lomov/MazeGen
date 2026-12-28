import { registerNotificationCode } from "./notificationRegistry";
import { notify } from "./notificationStore";
import * as m from "~/paraglide/messages";

export const ROUTE_CONSTRAINT_DUPLICATE = "scenario_map.route_constraint_duplicate";

registerNotificationCode(ROUTE_CONSTRAINT_DUPLICATE, { severity: "warning", message: () => m[ROUTE_CONSTRAINT_DUPLICATE]() });

/** A route constraint was refused: the two components already have one, in either direction (GitHub issue #1158). */
export function notifyDuplicateRouteConstraint(): void {
  notify({ source: "scenario_map", code: ROUTE_CONSTRAINT_DUPLICATE });
}
