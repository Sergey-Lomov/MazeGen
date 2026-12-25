import type { EdgeDto, NodeDto, ScenarioConfig, PresetEndpointDto } from "../../../wasm/types";
import type { FieldConfig } from "../../../fieldConfig";
import { buildNodePositions } from "../../splitNodeGeometry";
import { buildSplitNodeResolver } from "../../postEditEndpoint";

// Scenario variable event markers (GitHub issue #1157): the node events of the maze's scenario variables as
// markers on their nodes. The look and layout live elsewhere; this is the data and the label logic. See `Specs/scenario-node-events.md`.

/** One node event of the maze, resolved to a real node: the change of `variable` by `delta` when the node is entered. */
export interface ScenarioNodeEvent {
  nodeId: number;
  variable: number;
  delta: number;
  /** `every_visit` events repeat on each visit; `first_visit` ones apply once. */
  repeatable: boolean;
}

/** An event placed on the field: one marker per event, never summed. `scale` is the marker layout's shrink factor. */
export interface ScenarioNodeEventMarker extends ScenarioNodeEvent {
  pos: [number, number];
  scale?: number;
}

/** The node a preset endpoint addresses: the point's original node, or with a `slot` one of its split nodes. `undefined` when it is not in the maze. */
export function resolveScenarioEndpoint(
  ep: PresetEndpointDto,
  nodeIdsByPoint: ReadonlyMap<string, number[]>,
  resolveSplit: (point: [number, number], slotId: number, level?: number) => number | undefined,
): number | undefined {
  const level = ep.level === undefined || ep.level === 0 ? undefined : ep.level;
  if (ep.slot !== undefined) return resolveSplit(ep.point, ep.slot, level);
  return nodeIdsByPoint.get(level === undefined ? `${ep.point[0]},${ep.point[1]}` : `${ep.point[0]},${ep.point[1]}@${level}`)?.[0];
}

/** The node events of `scenario` as bare change descriptions, without resolving their nodes: what the settings panel needs to judge the labels. */
export function listScenarioNodeEvents(scenario: ScenarioConfig | null | undefined): { variable: number; delta: number; repeatable: boolean }[] {
  return (scenario?.node_events ?? []).flatMap((entry) => entry.events.map((event) => ({ variable: event.var, delta: event.delta, repeatable: event.apply === "every_visit" })));
}

/** Every node event of `scenario` on a node of `nodes` (the unscoped maze: events are resolved across all floors),
 *  in the order of the scenario. Passage events are not shown. */
export function resolveScenarioNodeEvents(
  scenario: ScenarioConfig | null | undefined,
  nodes: readonly Pick<NodeDto, "id" | "x" | "y" | "level">[],
  splitPoints: Readonly<Record<string, number[]>>,
): ScenarioNodeEvent[] {
  const nodeEvents = scenario?.node_events ?? [];
  if (nodeEvents.length === 0) return [];
  const nodeIdsByPoint = new Map<string, number[]>();
  for (const n of nodes) {
    const level = n.level ?? 0;
    const key = level === 0 ? `${n.x},${n.y}` : `${n.x},${n.y}@${level}`;
    const list = nodeIdsByPoint.get(key);
    if (list) list.push(n.id); else nodeIdsByPoint.set(key, [n.id]);
  }
  const resolveSplit = buildSplitNodeResolver(nodeIdsByPoint, splitPoints);
  const out: ScenarioNodeEvent[] = [];
  for (const entry of nodeEvents) {
    const nodeId = resolveScenarioEndpoint(entry.node, nodeIdsByPoint, resolveSplit);
    if (nodeId === undefined) continue;
    for (const event of entry.events) out.push({ nodeId, variable: event.var, delta: event.delta, repeatable: event.apply === "every_visit" });
  }
  return out;
}

/** The events on the nodes of the drawn floor as markers at their node positions (a split node at its own hub point, like the start/finish markers). */
export function buildScenarioNodeEventMarkers(
  events: readonly ScenarioNodeEvent[],
  nodeById: Map<number, NodeDto>,
  edges: EdgeDto[],
  cfg: FieldConfig,
): ScenarioNodeEventMarker[] {
  const onFloor = events.filter((event) => nodeById.has(event.nodeId));
  if (onFloor.length === 0) return [];
  const directedPairs = edges.filter((e) => e.kind !== "teleport").map((e) => ({ from: e.from, to: e.to }));
  const nodePos = buildNodePositions(Array.from(nodeById.values()), cfg, directedPairs);
  const markers: ScenarioNodeEventMarker[] = [];
  for (const event of onFloor) {
    const c = nodePos.get(event.nodeId);
    if (c) markers.push({ ...event, pos: [c.x, c.y] });
  }
  return markers;
}

export type ScenarioSign = "positive" | "negative";

/** The sign of a change; a zero change counts as positive. */
export const scenarioSign = (delta: number): ScenarioSign => (delta < 0 ? "negative" : "positive");

/** What the labels of one variable's events can leave out because it is the same across them (the "Hide single sign" / "Hide single value" switches). */
export interface ScenarioVariablePlan {
  /** Every event of the variable has the same sign. */
  singleSign: boolean;
  /** Every event of the variable changes it by exactly 1 (the sign aside). */
  singleValue: boolean;
}

/** The plan of each variable, by variable id. The switches are common to all variables, but each variable is judged by its own events: one with only
 *  positive events loses its sign even when another variable has negative ones. */
export type ScenarioLabelPlan = ReadonlyMap<number, ScenarioVariablePlan>;

/** Whether the events of each variable share one sign / all change it by exactly 1. */
export function scenarioLabelPlan(events: readonly Pick<ScenarioNodeEvent, "variable" | "delta">[]): ScenarioLabelPlan {
  const byVariable = new Map<number, Pick<ScenarioNodeEvent, "variable" | "delta">[]>();
  for (const event of events) (byVariable.get(event.variable) ?? byVariable.set(event.variable, []).get(event.variable)!).push(event);
  return new Map(Array.from(byVariable, ([variable, list]) => [variable, {
    singleSign: list.every((e) => scenarioSign(e.delta) === scenarioSign(list[0].delta)),
    singleValue: list.every((e) => Math.abs(e.delta) === 1),
  }]));
}

/** The repeatability label's text: a fixed symbol. */
export const SCENARIO_REPEAT_SYMBOL = "∞";

/** Whether the value text carries the sign: the switch is on and the value label is shown. */
export const scenarioSignInText = (value: { enabled: boolean; signInText: boolean }): boolean => value.enabled && value.signInText;

export interface ScenarioLabelOptions {
  /** The value text starts with the sign. */
  signInText: boolean;
  hideSingleSign: boolean;
  hideSingleValue: boolean;
  /** The value label is shown; off draws no value text and no sign in any form. */
  showValue: boolean;
  /** The repeatability label is shown. */
  showRepeat: boolean;
}

const NO_SINGLES: ScenarioVariablePlan = { singleSign: false, singleValue: false };

/** What one event marker shows besides its pictogram. */
export interface ScenarioMarkerLabels {
  /** The change as text ("+3", "3" without the sign in text, "+" alone when the value is hidden); `null` for no label. */
  value: string | null;
  /** The value text starts with the sign. */
  signed: boolean;
  /** The repeatability symbol of a repeatable event; `null` for none. */
  repeat: string | null;
}

/** The labels of `event` under `options`, given what is single across the events of its variable (`plan`). */
export function scenarioMarkerLabels(event: Pick<ScenarioNodeEvent, "variable" | "delta" | "repeatable">, plan: ScenarioLabelPlan, options: ScenarioLabelOptions): ScenarioMarkerLabels {
  const sign = scenarioSign(event.delta);
  const single = plan.get(event.variable) ?? NO_SINGLES;
  const signShown = !(options.hideSingleSign && single.singleSign);
  const valueShown = !(options.hideSingleValue && single.singleValue);
  const signed = signShown && options.showValue && options.signInText;
  const signText = signed ? (sign === "negative" ? "-" : "+") : "";
  const valueText = valueShown ? String(Math.abs(event.delta)) : "";
  return {
    value: options.showValue ? `${signText}${valueText}` || null : null,
    signed,
    repeat: event.repeatable && options.showRepeat ? SCENARIO_REPEAT_SYMBOL : null,
  };
}

/** The point of the square of half side `half` around `center` (the marker an event label belongs to) that `anchor` names: a corner, the middle of a
 *  side, or the center. The label's own center is put there, so a "top left" label straddles the marker's top-left corner. */
export function anchoredBoxCenter(
  anchor: "top_left" | "top_center" | "top_right" | "center_left" | "center" | "center_right" | "bottom_left" | "bottom_center" | "bottom_right",
  center: readonly [number, number],
  half: number,
): [number, number] {
  const x = anchor.endsWith("_left") ? center[0] - half : anchor.endsWith("_right") ? center[0] + half : center[0];
  const y = anchor.startsWith("top_") ? center[1] - half : anchor.startsWith("bottom_") ? center[1] + half : center[1];
  return [x, y];
}

/** The distinct label texts the events draw under `options`, by label: what an auto-fit of a label's text size has to fit. */
export function scenarioLabelTexts(events: readonly Pick<ScenarioNodeEvent, "variable" | "delta" | "repeatable">[], options: ScenarioLabelOptions): { value: string[]; repeat: string[] } {
  const plan = scenarioLabelPlan(events);
  const labels = events.map((event) => scenarioMarkerLabels(event, plan, options));
  const distinct = (texts: (string | null)[]): string[] => Array.from(new Set(texts.filter((text): text is string => text !== null)));
  return { value: distinct(labels.map((label) => label.value)), repeat: distinct(labels.map((label) => label.repeat)) };
}
