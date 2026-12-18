import type { MazeStore } from "../store/storeTypes";
import type { RouteInfoDto } from "../wasm/types";

/** The route the Analytics card shows: the post-edit one while a post-edit snapshot exists, else the generated one. */
export function currentRouteInfo(state: Pick<MazeStore, "postEditAnalytics" | "routeInfo">): RouteInfoDto | null {
  return state.postEditAnalytics != null ? state.postEditAnalytics.routeInfo : state.routeInfo;
}
