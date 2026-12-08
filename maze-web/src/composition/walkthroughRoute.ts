import type { MazeStore } from "../store/storeTypes";
import type { RouteInfoDto } from "../wasm/types";
import { floorView } from "../pixi/floorView";
import { walkthroughSteps, type WalkthroughLink, type WalkthroughNode, type WalkthroughStep } from "./walkthroughSteps";
import { walkthroughLayout, type WalkthroughData, type WalkthroughMode } from "./walkthroughData";

/** The route the Analytics card shows: the post-edit one while a post-edit snapshot exists, else the generated one. */
export function currentRouteInfo(state: Pick<MazeStore, "postEditAnalytics" | "routeInfo">): RouteInfoDto | null {
  return state.postEditAnalytics != null ? state.postEditAnalytics.routeInfo : state.routeInfo;
}

const cache = new WeakMap<object, WeakMap<object, Partial<Record<WalkthroughMode, WalkthroughStep[]>>>>();

/** The steps of the project's solution (start to finish) in a mode: empty while there is no route, and for a route with nothing to
 *  write down in that mode. Memoized per route, node list and mode; the store replaces the first two on every change. */
export function projectWalkthroughSteps(state: MazeStore, mode: WalkthroughMode): WalkthroughStep[] {
  const route = currentRouteInfo(state);
  if (!route) return [];
  let byNodes = cache.get(route);
  if (!byNodes) cache.set(route, (byNodes = new WeakMap()));
  let byMode = byNodes.get(state.nodes);
  if (!byMode) byNodes.set(state.nodes, (byMode = {}));
  const hit = byMode[mode];
  if (hit) return hit;
  const nodes = new Map<number, WalkthroughNode>(state.nodes.map((n) => [n.id, n]));
  const outgoing = new Map<number, number[]>();
  for (const e of state.edges) {
    const list = outgoing.get(e.from);
    if (list) list.push(e.to);
    else outgoing.set(e.from, [e.to]);
  }
  // Ways forward are distinct cells to move to: the way back, a sibling node of the same split tile and a doubled edge are no choice.
  const forwardChoices = (id: number, enteredFrom: number | null): number => {
    const cell = (n: WalkthroughNode) => `${n.level ?? 0}:${n.x}:${n.y}`;
    const here = nodes.get(id);
    const back = enteredFrom === null ? undefined : nodes.get(enteredFrom);
    const ways = new Set<string>();
    for (const to of outgoing.get(id) ?? []) {
      const n = nodes.get(to);
      if (!n || !here || cell(n) === cell(here) || (back && cell(n) === cell(back))) continue;
      ways.add(cell(n));
    }
    return ways.size;
  };
  // The connection kinds between two nodes, by `from>to`: a jump is two-way when the same kind runs back too.
  const kinds = new Map<string, Set<string>>();
  for (const e of state.edges) {
    if (e.kind === "basic") continue;
    const key = `${e.from}>${e.to}`;
    const set = kinds.get(key);
    if (set) set.add(e.kind);
    else kinds.set(key, new Set([e.kind]));
  }
  const linkOf = (from: number, to: number): WalkthroughLink | null => {
    const forward = kinds.get(`${from}>${to}`);
    if (!forward) return null;
    const back = kinds.get(`${to}>${from}`);
    if (forward.has("elevator")) return "elevator";
    if (forward.has("vertical_passage")) return back?.has("vertical_passage") ? "vertical_passage_two_way" : "vertical_passage_one_way";
    if (forward.has("teleport")) return back?.has("teleport") ? "teleport_two_way" : "teleport_one_way";
    return null;
  };
  const steps = walkthroughSteps({
    path: route.path,
    node: (id) => nodes.get(id),
    cfgOf: (level) => {
      const floor = state.floors[level];
      return floor ? floorView(state, floor.id)?.activeFieldConfig : undefined;
    },
    forwardChoices,
    linkOf,
    mode,
  });
  byMode[mode] = steps;
  return steps;
}

/** Whether the letters style can be drawn: every step of it is made on a square field (the letters are the four directions). */
export function lettersSupported(steps: readonly WalkthroughStep[]): boolean {
  return steps.every((s) => s.angle === null || s.direction !== null);
}

export type WalkthroughProblem = "no_route" | "letters_not_square" | "overflow" | "symbols_touch";

/** Why the walkthrough is not (fully) drawn, `null` when it is. `no_route`: no start/finish or no route between them;
 *  `letters_not_square`: letters on a field that is not square; `overflow`: the steps do not fit the frame;
 *  `symbols_touch`: cell icons whose line width and size reach the grid pitch, so neighbours may merge. */
export function walkthroughProblem(state: MazeStore, data: WalkthroughData): WalkthroughProblem | null {
  // A route of one node (start is the finish) has nothing to walk; a route with no decision in `minimal` mode is an empty sequence, not a missing route.
  if ((currentRouteInfo(state)?.path.length ?? 0) < 2) return "no_route";
  const steps = projectWalkthroughSteps(state, data.mode);
  if (data.style === "letters" && !lettersSupported(steps)) return "letters_not_square";
  if (!walkthroughLayout(data, steps.length).fits) return "overflow";
  return data.style === "icons" && data.lineWidth + data.symbolSize >= data.cellSize ? "symbols_touch" : null;
}
