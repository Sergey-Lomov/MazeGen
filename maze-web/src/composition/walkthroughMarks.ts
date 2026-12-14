import type { MazeStore } from "../store/storeTypes";
import type { NavigationSettings } from "../store/imageExportTypes";
import { effectiveNavigation, type NavigationLabel } from "../domain/selectors/mazeSelectors/navigationMarkers";
import type { WalkthroughData } from "./walkthroughData";
import { computeNavigationLabelsAcrossFloors } from "../pixi/selectors/exportWarnings";
import { hasAnyGlue } from "../pixi/selectors/colorFieldRegistry";
import { resolveEffectiveEndpoints } from "../pixi/imageExport/exportStyleBuilders";
import { currentRouteInfo } from "./currentRoute";

/** How a walkthrough is written down: `symbols` is a table of one symbol per step (arrows, letters, cell icons, or marks drawn as the
 *  renderer draws them), `text` is one string of the steps' texts with a separator between, wrapped in the frame. The string is used
 *  by the navigation marks of a text marking only (GitHub issue #1141). */
export type WalkthroughRepresentation = "symbols" | "text";

/** What the walkthrough by marks draws (GitHub issue #1141): the navigation marks of the active render mode that lie on the route,
 *  in route order. `none` while the renderer has no navigation marks set. */
export interface WalkthroughMarks {
  /** The renderer's navigation mode: node marks (the node to go to) or edge marks (the side of a fork to take). */
  navigation: NavigationSettings["mode"];
  style: NavigationSettings;
  /** The gap ring of a mark is drawn in the floor color. */
  floorColor: number;
  steps: NavigationLabel[];
  representation: WalkthroughRepresentation;
}

/** The text of the walkthrough as a string: the marks' texts one after another, `separator` between. */
export function walkthroughMarksText(marks: Pick<WalkthroughMarks, "steps">, d: Pick<WalkthroughData, "separator">): string {
  return marks.steps.map((step) => step.text).join(d.separator);
}

/** The representation of the walkthrough `d`: the string for navigation by marks with a text marking, else the table of symbols. */
export function walkthroughRepresentation(d: Pick<WalkthroughData, "orientation">, marks: Pick<WalkthroughMarks, "representation"> | null): WalkthroughRepresentation {
  return d.orientation === "marks" && marks ? marks.representation : "symbols";
}

/** The marks of the route in node navigation: the mark of every node the route moves to (the start is left, not entered), for the
 *  nodes that carry one (coverage "forks" marks forks only). */
export function nodeMarkSteps(path: readonly number[], labels: readonly NavigationLabel[]): NavigationLabel[] {
  const byNode = new Map(labels.map((label) => [label.nodeId, label]));
  return path.slice(1).flatMap((id) => byNode.get(id) ?? []);
}

/** The marks of the route in edge navigation: at every fork the route leaves, the mark of the side it leaves through (a corridor
 *  by its first node, a hop by the node it leads to). A node that is no fork, or a side with no label (a unique marker ignored), adds nothing. */
export function edgeMarkSteps(path: readonly number[], labels: readonly NavigationLabel[]): NavigationLabel[] {
  const sides = new Map<number, { byNext: Map<number, NavigationLabel>; hops: NavigationLabel[] }>();
  for (const label of labels) {
    let entry = sides.get(label.nodeId);
    if (!entry) sides.set(label.nodeId, (entry = { byNext: new Map(), hops: [] }));
    if (label.hop) entry.hops.push(label);
    else if (label.hostNodes && label.hostNodes.length > 1) entry.byNext.set(label.hostNodes[1].nodeId, label);
  }
  const steps: NavigationLabel[] = [];
  for (let k = 0; k + 1 < path.length; k++) {
    const entry = sides.get(path[k]);
    if (!entry) continue;
    // An elevator's hops to the other floors share one label, carried by the first of them.
    const label = entry.byNext.get(path[k + 1]) ?? entry.hops.find((hop) => hop.hopTo === path[k + 1]) ?? (entry.hops.length > 0 && isHopTarget(labels, path[k], path[k + 1]) ? entry.hops[0] : undefined);
    if (label) steps.push(label);
  }
  return steps;
}

/** Whether the move from `from` to `to` can only be a hop: no basic side of `from` starts at `to`. */
function isHopTarget(labels: readonly NavigationLabel[], from: number, to: number): boolean {
  return !labels.some((label) => label.nodeId === from && !label.hop && label.hostNodes?.[1]?.nodeId === to);
}

let last: { inputs: readonly unknown[]; value: WalkthroughMarks | null } | null = null;

/** The walkthrough's marks for the route of the project in the active render mode. `null` while there is no route. Memoized per
 *  route, maze and render settings. */
export function projectWalkthroughMarks(state: MazeStore): WalkthroughMarks | null {
  const route = currentRouteInfo(state);
  if (!route) return null;
  const walls = (state.activeRenderMode ?? "vector_by_walls") === "vector_by_walls";
  const settings = walls ? state.vectorByWallsSettings : state.vectorByCorridorsSettings;
  const inputs = [route, state.nodes, state.edges, state.floors, state.activeFieldConfig, state.floorTopology, state.start, state.finish, state.postEditMeta, state.postEditDraftSplitPoints, walls, settings];
  if (last && last.inputs.length === inputs.length && last.inputs.every((value, i) => value === inputs[i])) return last.value;
  const style = settings.navigation;
  let steps: NavigationLabel[] = [];
  if (style.mode !== "none") {
    const { start, finish } = resolveEffectiveEndpoints(state);
    const labels = computeNavigationLabelsAcrossFloors(walls ? "walls" : "corridors", state.nodes, state.edges, state.floors, state.activeFieldConfig, settings, start, finish, hasAnyGlue(state.floorTopology));
    steps = style.mode === "edge" ? edgeMarkSteps(route.path, labels) : nodeMarkSteps(route.path, labels);
  }
  const textual = style.mode !== "none" && !["color", "symbol"].includes(effectiveNavigation(style).marking);
  const value: WalkthroughMarks = { navigation: style.mode, style, representation: textual ? "text" : "symbols", floorColor: "floorColor" in settings ? settings.floorColor : settings.color, steps };
  last = { inputs, value };
  return value;
}
