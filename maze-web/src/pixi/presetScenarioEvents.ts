import type { NodeDto } from "../wasm/types";
import type { ScenarioComponent } from "../scenario/scenarioModel";
import { NO_VARIABLE } from "../scenario/scenarioModel";
import type { ScenarioNodeEvent } from "../domain/selectors/mazeSelectors/scenarioNodeEvents";
import type { ScenarioVariableOverride } from "../store/imageExportTypes";
import { canvas } from "../domain/colorTokens";
import { placeEditorScenarioConditions, placeResolvedEditorScenarioEvents, type EditorScenarioEvents } from "./editorScenarioEvents";
import { conditionEventInput } from "./imageExport/scenarioConditionData";
import type { ScenarioPassageCondition } from "../domain/selectors/mazeSelectors/scenarioPassageConditions";
import { presetEndpoint, withoutLevel, type PresetEndpoint } from "../domain/presetEndpoint";
import { waypointMarkerOf } from "../scenario/scenarioWaypoints";
import { buildPresetMarkers } from "./selectors/presetSelectors";
import type { MarkerData } from "../domain/renderers/types";
import { presetEdgeKey } from "../domain/presetSplitResolve";
import type { PresetConnectionEntry } from "../domain/fieldEditUtils";
import type { FieldConfig } from "../fieldConfig";
import type { TeleportEdge, VerticalConnectionMarker, WallEdge } from "../domain/renderers/types";

/** The scenario events of the placed components on one floor, as the preset view draws them (GitHub issue #1166): node events on their cells and the
 *  events of basic passages on their sides, with the placement and look of the other feature views. A component without a fixed position draws
 *  nothing. Teleports, vertical passages and elevators draw no event, like in the generated views. */
export function presetScenarioEventsOf(components: readonly ScenarioComponent[], level: number): ScenarioNodeEvent[] {
  const nodeIds = new Map<string, number>();
  const idOf = (x: number, y: number) => {
    const key = `${x},${y}`;
    return nodeIds.get(key) ?? nodeIds.set(key, nodeIds.size).get(key)!;
  };
  const events: ScenarioNodeEvent[] = [];
  for (const c of components) {
    if (c.unplaced === true) continue;
    if (!c.event) continue;
    const repeatable = c.event.apply === "every_visit";
    const base = { variable: c.event.variable, delta: c.event.delta, repeatable, source: c.id };
    if (c.kind === "node_event" && c.cell && c.cell.level === level) {
      events.push({ ...base, nodeId: idOf(c.cell.x, c.cell.y) });
    } else if (c.kind === "passage_event" && c.passageKind === "basic" && c.from && c.to && c.from.level === level && c.to.level === level) {
      events.push({ ...base, nodeId: idOf(c.to.x, c.to.y), fromNode: idOf(c.from.x, c.from.y) });
    }
  }
  return events;
}

/** The conditions of the basic passages of the components on one floor (GitHub issue #1173), on synthetic nodes (one per cell) of their own. A component without a fixed position,
 *  or with no condition chosen yet, draws nothing. */
export function presetScenarioConditionsOf(components: readonly ScenarioComponent[], level: number): { conditions: ScenarioPassageCondition[]; nodeById: Map<number, NodeDto> } {
  const ids = new Map<string, number>();
  const nodeById = new Map<number, NodeDto>();
  const idOf = (x: number, y: number): number => {
    const key = `${x},${y}`;
    let id = ids.get(key);
    if (id === undefined) {
      id = ids.size;
      ids.set(key, id);
      nodeById.set(id, { id, x, y, i: 0, level });
    }
    return id;
  };
  const conditions: ScenarioPassageCondition[] = [];
  for (const c of components) {
    if (c.unplaced === true || c.kind !== "passage_condition" || !c.condition || c.passageKind !== "basic" || !c.from || !c.to) continue;
    if (c.from.level !== level || c.to.level !== level) continue;
    conditions.push({ fromNode: idOf(c.from.x, c.from.y), nodeId: idOf(c.to.x, c.to.y), condition: c.condition });
  }
  return { conditions, nodeById };
}

/** A start or finish being dragged on the canvas (`presetDragOverride`'s `marker` variant): drawn at the pointer until the drop writes the component. */
export interface WaypointDragOverride {
  marker: "start" | "finish";
  point: [number, number];
}

/** The start and finish components of the floor as markers (GitHub issue #1172): a waypoint is drawn from its component like the other scenario
 *  components, not from preset state. A waypoint without a fixed cell, or on another floor, draws nothing. */
export function scenarioWaypointMarkers(
  components: readonly ScenarioComponent[],
  level: number,
  cfg: FieldConfig,
  presetSplitPoints: Record<string, number[]>,
  connections: Map<string, PresetConnectionEntry>,
  nodePositions: Map<string, { x: number; y: number }>,
  drag?: WaypointDragOverride | null,
): MarkerData[] {
  const endpointOf = (kind: "start" | "finish"): PresetEndpoint | null => {
    if (drag?.marker === kind) return withoutLevel(presetEndpoint(drag.point));
    const marker = waypointMarkerOf(components, kind);
    return marker && (marker.level ?? 0) === level ? withoutLevel(marker) : null;
  };
  return buildPresetMarkers(endpointOf("start"), endpointOf("finish"), cfg, presetSplitPoints, connections, nodePositions);
}

/** The synthetic nodes `presetScenarioEventsOf` refers to: one per cell, on `level`. */
function nodesOf(events: readonly ScenarioNodeEvent[], components: readonly ScenarioComponent[], level: number): Map<number, NodeDto> {
  const out = new Map<number, NodeDto>();
  const sourceOf = new Map(components.map((c) => [c.id, c]));
  for (const event of events) {
    const c = event.source ? sourceOf.get(event.source) : undefined;
    if (!c) continue;
    const ends = event.fromNode === undefined ? [[event.nodeId, c.cell]] as const : [[event.fromNode, c.from], [event.nodeId, c.to]] as const;
    for (const [id, cell] of ends) if (cell) out.set(id, { id, x: cell.x, y: cell.y, i: 0, level });
  }
  return out;
}

/** What the placement needs of the drawn floor: its field, and what the markers must keep clear of. */
interface PresetScenarioFloorArgs {
  cfg: FieldConfig;
  fieldCells: readonly (readonly [number, number])[];
  teleportEdges: readonly Pick<TeleportEdge, "from" | "to">[];
  verticalMarkers: readonly Pick<VerticalConnectionMarker, "pos">[];
  /** The wall edges of the floor: the one-way indicators among them are obstacles, so an event on a one-way side gets a callout. */
  wallEdges?: WallEdge[];
}

/** The look of an event of a variable that is not chosen (or no longer exists): a "?" in the warning color in place of the marker. */
export function markUndefinedVariables(events: EditorScenarioEvents, defined: ReadonlySet<number>): EditorScenarioEvents {
  const drawables = events.drawables.map((drawable) => {
    const variable = drawable.marker.variable;
    if (variable !== NO_VARIABLE && defined.has(variable)) return drawable;
    const warning = canvas.coordinateWarning.warning;
    return {
      ...drawable,
      style: { ...drawable.style, showBody: false, pictogram: "none" as const },
      borderBySign: false,
      labels: { ...drawable.labels, value: "?", repeat: null },
      valueLabel: { ...drawable.valueLabel, enabled: true, position: "center" as const, backgroundShape: "none" as const, textSize: drawable.style.size },
      colors: { ...drawable.colors, valueText: warning },
    };
  });
  return { ...events, drawables };
}

/** The events of the components on the floor placed on the field: resolved to synthetic nodes (one per cell), laid out by the shared placement. */
export function placePresetScenarioEvents(
  components: readonly ScenarioComponent[],
  level: number,
  args: PresetScenarioFloorArgs,
  definedVariables: ReadonlySet<number>,
  variableOverrides: Record<string, ScenarioVariableOverride> | undefined,
): EditorScenarioEvents {
  const events = presetScenarioEventsOf(components, level);
  const common = { edges: [], wallEdges: [] as WallEdge[], endpointNodes: [], variableOverrides, ...args };
  // The plates first: the events keep clear of them.
  const { conditions, nodeById: conditionNodes } = presetScenarioConditionsOf(components, level);
  const plates = placeEditorScenarioConditions({ ...common, nodeById: conditionNodes }, conditions);
  const placed = placeResolvedEditorScenarioEvents(events, { ...common, nodeById: nodesOf(events, components, level) }, plates ? conditionEventInput(plates.drawables) : {});
  return markUndefinedVariables({ ...placed, conditions: plates }, definedVariables);
}

/** The preset connections of a floor with the basic passages of the scenario components added as open passages (GitHub issue #1166): a passage with an
 *  event or a restriction is a passage, so the view draws no wall (not even a possible one) there, whether or not its variable is chosen yet. An edge the
 *  user decided already is left alone. */
export function withScenarioPassages(
  connections: Map<string, PresetConnectionEntry>,
  components: readonly ScenarioComponent[],
  level: number,
): Map<string, PresetConnectionEntry> {
  let out = connections;
  for (const c of components) {
    const isPassage = c.kind === "passage_event" ? !!c.event : c.kind === "passage_condition" ? !!c.condition : false;
    if (c.unplaced === true || !isPassage || c.passageKind !== "basic" || !c.from || !c.to) continue;
    if (c.from.level !== level || c.to.level !== level) continue;
    const from = presetEndpoint([c.from.x, c.from.y]);
    const to = presetEndpoint([c.to.x, c.to.y]);
    const key = presetEdgeKey(from, to);
    if (connections.has(key)) continue;
    if (out === connections) out = new Map(connections);
    out.set(key, { from, to, state: "passage", source: "default" });
  }
  return out;
}
