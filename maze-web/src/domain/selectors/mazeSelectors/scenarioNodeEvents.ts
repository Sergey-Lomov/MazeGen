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
  /** Set for an event of the passage `fromNode` -> `nodeId` (GitHub issue #1159): `nodeId` is then the passage's target. */
  fromNode?: number;
  /** The scenario component the event comes from (the preset view, GitHub issue #1166); carried to its marker. */
  source?: string;
}

/** What a passage event's marker needs besides its position: the callout it leads out of, and how much the side shrinks it. */
export interface ScenarioPassageMarker {
  /** The point of the passage's side the callout line ends at; absent for a marker on the side itself. */
  anchor?: [number, number];
  /** The shrink of the marker (fill, border, gap, icon) and of its labels (text and plates) by the side's length; `1` for a callout. */
  fit: { marker: number; labels: number };
  /** A callout was wanted but no free cell lay within the maximum length (the export warning). */
  noFreeCell: boolean;
  /** The unit direction of the passage's side, set for a marker on the side itself: markers sharing a side line up along it. */
  along?: [number, number];
}

/** An event placed on the field: one marker per event, never summed. `scale` is the marker layout's shrink factor. */
export interface ScenarioNodeEventMarker extends ScenarioNodeEvent {
  pos: [number, number];
  scale?: number;
  /** Set on the marker of a passage event (GitHub issue #1159). */
  passage?: ScenarioPassageMarker;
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

/** The ids of `nodes` by their point key (`x,y`, with `@level` above the ground floor), for `resolveScenarioEndpoint`. */
export function indexNodeIdsByPoint(nodes: readonly Pick<NodeDto, "id" | "x" | "y" | "level">[]): Map<string, number[]> {
  const out = new Map<string, number[]>();
  for (const n of nodes) {
    const level = n.level ?? 0;
    const key = level === 0 ? `${n.x},${n.y}` : `${n.x},${n.y}@${level}`;
    const list = out.get(key);
    if (list) list.push(n.id); else out.set(key, [n.id]);
  }
  return out;
}

/** The node and passage events of `scenario` as bare change descriptions, without resolving their nodes: what the settings panel needs to judge the labels. */
export function listScenarioEvents(scenario: ScenarioConfig | null | undefined): { variable: number; delta: number; repeatable: boolean }[] {
  const bare = (event: { var: number; delta: number; apply: string }) => ({ variable: event.var, delta: event.delta, repeatable: event.apply === "every_visit" });
  return [
    ...(scenario?.node_events ?? []).flatMap((entry) => entry.events.map(bare)),
    ...(scenario?.passage_events ?? []).filter((entry) => entry.kind === "basic").flatMap((entry) => entry.events.map(bare)),
  ];
}

/** Every node event of `scenario` on a node of `nodes` (the unscoped maze: events are resolved across all floors),
 *  in the order of the scenario, then the events of its basic passages (`fromNode` set; teleports and vertical passages draw nothing). */
export function resolveScenarioNodeEvents(
  scenario: ScenarioConfig | null | undefined,
  nodes: readonly Pick<NodeDto, "id" | "x" | "y" | "level">[],
  splitPoints: Readonly<Record<string, number[]>>,
): ScenarioNodeEvent[] {
  const nodeEvents = scenario?.node_events ?? [];
  const passageEvents = (scenario?.passage_events ?? []).filter((entry) => entry.kind === "basic");
  if (nodeEvents.length === 0 && passageEvents.length === 0) return [];
  const nodeIdsByPoint = indexNodeIdsByPoint(nodes);
  const resolveSplit = buildSplitNodeResolver(nodeIdsByPoint, splitPoints);
  const out: ScenarioNodeEvent[] = [];
  for (const entry of nodeEvents) {
    const nodeId = resolveScenarioEndpoint(entry.node, nodeIdsByPoint, resolveSplit);
    if (nodeId === undefined) continue;
    for (const event of entry.events) out.push({ nodeId, variable: event.var, delta: event.delta, repeatable: event.apply === "every_visit" });
  }
  for (const entry of passageEvents) {
    const fromNode = resolveScenarioEndpoint(entry.from, nodeIdsByPoint, resolveSplit);
    const nodeId = resolveScenarioEndpoint(entry.to, nodeIdsByPoint, resolveSplit);
    if (fromNode === undefined || nodeId === undefined) continue;
    for (const event of entry.events) out.push({ nodeId, fromNode, variable: event.var, delta: event.delta, repeatable: event.apply === "every_visit" });
  }
  return out;
}

/** The events on the nodes of the drawn floor as markers at their node positions (a split node at its own hub point, like the start/finish markers). */
export function buildScenarioNodeEventMarkers(
  events: readonly ScenarioNodeEvent[],
  nodeById: Map<number, NodeDto>,
  edges: EdgeDto[],
  cfg: FieldConfig,
  /** Where a node's markers sit instead of its own position (Vector by corridors: the point its corridor passes through, GitHub issue #1174). */
  anchors?: ReadonlyMap<number, { x: number; y: number }>,
): ScenarioNodeEventMarker[] {
  const onFloor = events.filter((event) => event.fromNode === undefined && nodeById.has(event.nodeId));
  if (onFloor.length === 0) return [];
  const directedPairs = edges.filter((e) => e.kind !== "teleport").map((e) => ({ from: e.from, to: e.to }));
  const nodePos = buildNodePositions(Array.from(nodeById.values()), cfg, directedPairs);
  const markers: ScenarioNodeEventMarker[] = [];
  for (const event of onFloor) {
    const c = anchors?.get(event.nodeId) ?? nodePos.get(event.nodeId);
    if (c) markers.push({ ...event, pos: [c.x, c.y] });
  }
  return markers;
}

export type ScenarioSign = "positive" | "negative";

/** The sign of a change; a zero change counts as positive. */
export const scenarioSign = (delta: number): ScenarioSign => (delta < 0 ? "negative" : "positive");

/** The variables whose events do not all have the same sign (zero counts as positive), over that variable's events in the whole maze (every floor): the ones whose sign has to be told. */
export function mixedSignVariables(events: readonly Pick<ScenarioNodeEvent, "variable" | "delta">[]): Set<number> {
  const first = new Map<number, ScenarioSign>();
  const mixed = new Set<number>();
  for (const event of events) {
    const sign = scenarioSign(event.delta);
    if ((first.get(event.variable) ?? first.set(event.variable, sign).get(event.variable)) !== sign) mixed.add(event.variable);
  }
  return mixed;
}

/** The repeatability label's text: a fixed symbol. */
export const SCENARIO_REPEAT_SYMBOL = "∞";

/** Whether the value text carries the sign: the switch is on and the value label is shown. */
export const scenarioSignInText = (value: { enabled: boolean; signInText: boolean }): boolean => value.enabled && value.signInText;

export interface ScenarioLabelOptions {
  /** The value text starts with the sign. */
  signInText: boolean;
  /** Write no "+" before a positive change. */
  hidePlus: boolean;
  /** Write no value when it is 1 (the sign aside). */
  hideOne: boolean;
  /** The value label is shown; off draws no value text and no sign in any form. */
  showValue: boolean;
  /** The repeatability label is shown. */
  showRepeat: boolean;
}

/** What one event marker shows besides its pictogram. */
export interface ScenarioMarkerLabels {
  /** The change as text ("+3", "3" without the sign in text, "+" alone when the value is hidden); `null` for no label. */
  value: string | null;
  /** The text tells the sign: it is written, or a missing "+" says positive ("Sign in text" on, value label shown). */
  signed: boolean;
  /** The repeatability symbol of a repeatable event; `null` for none. */
  repeat: string | null;
}

/** The labels of `event` under `options`. */
export function scenarioMarkerLabels(event: Pick<ScenarioNodeEvent, "variable" | "delta" | "repeatable">, options: ScenarioLabelOptions): ScenarioMarkerLabels {
  const sign = scenarioSign(event.delta);
  const signed = options.showValue && options.signInText;
  const signText = signed && (sign === "negative" || !options.hidePlus) ? (sign === "negative" ? "-" : "+") : "";
  const valueText = options.hideOne && Math.abs(event.delta) === 1 ? "" : String(Math.abs(event.delta));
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
  const labels = events.map((event) => scenarioMarkerLabels(event, options));
  const distinct = (texts: (string | null)[]): string[] => Array.from(new Set(texts.filter((text): text is string => text !== null)));
  return { value: distinct(labels.map((label) => label.value)), repeat: distinct(labels.map((label) => label.repeat)) };
}
