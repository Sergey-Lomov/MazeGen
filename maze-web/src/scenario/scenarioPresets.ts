import type {
  ConditionDto, ConditionNodeDto, NodeEventsRequestDto, PassageConditionRequestDto, PassageEventsRequestDto, PresetConnection, PresetElevatorDto,
  PresetEndpointDto, PresetVerticalPassageDto, ScenarioComponentsConfig, ScenarioConfig, ScenarioEventDto, WaypointRequestDto,
} from "../wasm/types";
import { presetEndpointKey, presetEndpointToDto } from "../domain/presetEndpoint";
import { endpointOfCell } from "./scenarioWaypoints";
import type { ZoneOverrideTarget } from "../store/zonesTypes";
import type { ScenarioZoneResolution } from "../domain/scenarioZones";
import { NO_VARIABLE, collectConditionVariables } from "./scenarioModel";
import type {
  ScenarioCell, ScenarioComponent, ScenarioCondition, ScenarioEventSettings, ScenarioPassageKind, ScenarioVariable,
} from "./scenarioModel";

/** What a scenario component asks generation to place (GitHub issues #1160, #1164). Every event or restriction component makes exactly one.
 *  An unplaced component has no position: the scenario stage chooses one. */
export type ScenarioPreset =
  | { componentId: string; kind: "waypoint"; waypoint: "start" | "finish"; cell?: ScenarioCell; zone?: ZoneOverrideTarget }
  | { componentId: string; kind: "node_event"; cell?: ScenarioCell; zone?: ZoneOverrideTarget; event: ScenarioEventSettings }
  | { componentId: string; kind: "passage"; from?: ScenarioCell; to?: ScenarioCell; zone?: ZoneOverrideTarget; passageKind: ScenarioPassageKind; passageKinds?: ScenarioPassageKind[]; oneWay?: boolean; event?: ScenarioEventSettings; condition?: ScenarioCondition };

/** A preset that generation skips; `outside_field` also covers a position on the outer wall, which holds no cell, `no_variable` has no variable chosen yet, `unknown_variable` names a removed one, `zone_deleted` names a zone or group that no longer exists (GitHub issue #1165). */
export interface ScenarioPresetWarning {
  componentId: string;
  code: "outside_field" | "no_variable" | "unknown_variable" | "zone_deleted";
}

export interface ScenarioGenerationInput {
  /** The scenario to send (its variables); `undefined` while there are none. */
  scenario: ScenarioConfig | undefined;
  /** The components the scenario stage places; `undefined` while no preset is valid. */
  components: ScenarioComponentsConfig | undefined;
  /** Where the start and the finish go (GitHub issue #1172); `undefined` leaves it to the stage, anywhere. */
  start: WaypointRequestDto | undefined;
  finish: WaypointRequestDto | undefined;
  /** Links the passage presets force: they are created before generation and always exist. */
  connections: PresetConnection[];
  verticalPassages: PresetVerticalPassageDto[];
  elevators: PresetElevatorDto[];
  warnings: ScenarioPresetWarning[];
  /** The components behind each entry of `components`, in the order of its lists (GitHub issue #1177): the scenario stage reports where it
   *  put an entry by its index, and an entry holds several components when they name one position. */
  sources: ScenarioEntrySources;
}

/** The ids of the components behind every entry of `ScenarioComponentsConfig`, by kind and entry index; the debug log names a placement by them (GitHub issue #1178). */
export interface ScenarioEntrySources {
  start?: string;
  finish?: string;
  nodeEvents: string[][];
  passageEvents: string[][];
  passageConditions: string[][];
}

/** What an unplaced passage component lets the stage choose among: its kinds (the first is the wire `kind`) and whether a one-way passage counts (GitHub issue #1169). */
function randomPassage(c: ScenarioComponent): { passageKinds: ScenarioPassageKind[]; oneWay: boolean } {
  return { passageKinds: c.passageKinds ?? (c.passageKind ? [c.passageKind] : []), oneWay: c.oneWay === true };
}

/** The preset of a component, or `null` for a component that has no settings yet (a file of an older version). */
export function scenarioPresetOf(c: ScenarioComponent): ScenarioPreset | null {
  const free = c.unplaced === true;
  switch (c.kind) {
    case "start":
    case "finish":
      return free || c.cell ? { componentId: c.id, kind: "waypoint", waypoint: c.kind, cell: free ? undefined : c.cell, zone: free ? c.zone : undefined } : null;
    case "node_event":
      return (free || c.cell) && c.event ? { componentId: c.id, kind: "node_event", cell: free ? undefined : c.cell, zone: free ? c.zone : undefined, event: c.event } : null;
    case "passage_event":
      return (free || (c.from && c.to)) && c.passageKind && c.event ? { componentId: c.id, kind: "passage", from: free ? undefined : c.from, to: free ? undefined : c.to, zone: free ? c.zone : undefined, passageKind: c.passageKind, ...(free ? randomPassage(c) : {}), event: c.event } : null;
    case "passage_condition":
      return (free || (c.from && c.to)) && c.passageKind && c.condition ? { componentId: c.id, kind: "passage", from: free ? undefined : c.from, to: free ? undefined : c.to, zone: free ? c.zone : undefined, passageKind: c.passageKind, ...(free ? randomPassage(c) : {}), condition: c.condition } : null;
    default:
      return null;
  }
}

function endpointOf(cell: ScenarioCell): PresetEndpointDto {
  return presetEndpointToDto(endpointOfCell(cell));
}

function endpointKeyOf(cell: ScenarioCell): string {
  return presetEndpointKey(endpointOfCell(cell));
}

function presetCells(p: ScenarioPreset): ScenarioCell[] {
  if (p.kind === "node_event" || p.kind === "waypoint") return p.cell ? [p.cell] : [];
  return p.from && p.to ? [p.from, p.to] : [];
}

export function presetVariables(p: ScenarioPreset): number[] {
  const ids = new Set<number>();
  if (p.kind === "waypoint") return [];
  if (p.event) ids.add(p.event.variable);
  if (p.kind === "passage" && p.condition) collectConditionVariables(p.condition, ids);
  return [...ids];
}

function eventDto(e: ScenarioEventSettings): ScenarioEventDto {
  return { var: e.variable, delta: e.delta, apply: e.apply };
}

/** The tree as the flat wire form: children before their parent, the root last. */
export function conditionToDto(condition: ScenarioCondition): ConditionDto {
  const nodes: ConditionNodeDto[] = [];
  const emit = (c: ScenarioCondition): number => {
    let node: ConditionNodeDto;
    if (c.type === "compare") node = { type: "compare", var: c.variable, op: c.op, value: c.value };
    else if (c.type === "not") node = { type: "not", child: emit(c.child) };
    else node = { type: c.type, children: c.children.map(emit) };
    nodes.push(node);
    return nodes.length - 1;
  };
  const root = emit(condition);
  return { nodes, root };
}

/** Wire kind of a passage preset: a plain passage or a teleport, a vertical passage or an elevator. */
function passagePresets(p: Extract<ScenarioPreset, { kind: "passage" }>, into: Pick<ScenarioGenerationInput, "connections" | "verticalPassages" | "elevators">, seen: Set<string>) {
  if (!p.from || !p.to) return;
  const from = endpointOf(p.from);
  const to = endpointOf(p.to);
  // A passage is an unordered pair of nodes (GitHub issue #1167): naming it from either side plants one link, in the direction of the first component.
  const key = `${p.passageKind}|${[endpointKeyOf(p.from), endpointKeyOf(p.to)].sort().join("|")}`;
  if (seen.has(key)) return;
  seen.add(key);
  switch (p.passageKind) {
    case "basic": break; // the core opens an undefined side itself and keeps what the user decided (GitHub issue #1176)
    case "teleport": into.connections.push({ from, to, state: "teleport_forward" }); break;
    case "vertical_passage": into.verticalPassages.push({ from, to, one_way: "forward" }); break;
    case "elevator": into.elevators.push({ floors: [from, to] }); break;
  }
}

/** Turns the components into what `buildGenerateConfig` sends. `cellExists` tells whether a cell is in the field of its floor. A preset with a cell
 *  outside the field is skipped with a warning and generation goes on. Several presets in one position are fine: the events of one node (or passage)
 *  go into one entry in map order, the conditions of one passage are all required. A passage is named by an unordered pair of nodes: components
 *  naming it from either side share its entry. */
export function buildScenarioGenerationInput(
  components: readonly ScenarioComponent[],
  cellExists: (cell: ScenarioCell) => boolean,
  variables: readonly ScenarioVariable[] = [],
  /** What the zone of an unplaced component reaches. */
  zoneOf: (target: ZoneOverrideTarget) => ScenarioZoneResolution = () => "all",
): ScenarioGenerationInput {
  const out: ScenarioGenerationInput = { scenario: undefined, components: undefined, start: undefined, finish: undefined, connections: [], verticalPassages: [], elevators: [], warnings: [], sources: { nodeEvents: [], passageEvents: [], passageConditions: [] } };
  const nodeEvents = new Map<string, NodeEventsRequestDto>();
  const passageEvents = new Map<string, PassageEventsRequestDto>();
  const passageConditions = new Map<string, { entry: Omit<PassageConditionRequestDto, "condition">; conditions: ScenarioCondition[] }>();
  const free = { nodeEvents: [] as NodeEventsRequestDto[], passageEvents: [] as PassageEventsRequestDto[], passageConditions: [] as PassageConditionRequestDto[] };
  // The components behind the fixed entries (keyed like the maps) and the free ones (in the order of `free`).
  const fixedIds = { nodeEvents: new Map<string, string[]>(), passageEvents: new Map<string, string[]>(), passageConditions: new Map<string, string[]>() };
  const freeIds = { nodeEvents: [] as string[], passageEvents: [] as string[], passageConditions: [] as string[] };
  const joinId = (ids: Map<string, string[]>, key: string, id: string) => ids.set(key, [...(ids.get(key) ?? []), id]);
  const defined = new Set(variables.map((v) => v.id));
  const seenPassages = new Set<string>();
  for (const component of components) {
    const p = scenarioPresetOf(component);
    if (!p) continue;
    // Every problem of a component is reported, a component with two of them has two warnings (GitHub issue #1166).
    const problems: ScenarioPresetWarning["code"][] = [];
    if (!presetCells(p).every(cellExists)) problems.push("outside_field");
    const named = presetVariables(p);
    if (named.includes(NO_VARIABLE)) problems.push("no_variable");
    if (!named.filter((id) => id !== NO_VARIABLE).every((id) => defined.has(id))) problems.push("unknown_variable");
    // An unplaced component always has a zone (GitHub issue #1178); without one the preset is not valid.
    const zone = presetCells(p).length ? "all" : p.zone ? zoneOf(p.zone) : "deleted";
    if (zone === "deleted") problems.push("zone_deleted");
    if (problems.length > 0 || zone === "deleted") {
      for (const code of problems) out.warnings.push({ componentId: component.id, code });
      continue;
    }
    const zoneCells = zone === "all" ? {} : { zone_cells: zone };
    if (p.kind === "waypoint") {
      out.sources[p.waypoint] ??= p.componentId;
      // A start or finish without a position or zone is left to the stage, anywhere: no request.
      out[p.waypoint] = p.cell ? { node: endpointOf(p.cell) } : "zone_cells" in zoneCells ? zoneCells : undefined;
      continue;
    }
    if (p.kind === "node_event") {
      if (!p.cell) {
        free.nodeEvents.push({ ...zoneCells, events: [eventDto(p.event)] });
        freeIds.nodeEvents.push(p.componentId);
        continue;
      }
      const key = endpointKeyOf(p.cell);
      const entry = nodeEvents.get(key) ?? { node: endpointOf(p.cell), events: [] };
      entry.events.push(eventDto(p.event));
      nodeEvents.set(key, entry);
      joinId(fixedIds.nodeEvents, key, p.componentId);
      continue;
    }
    if (!p.from || !p.to) {
      const random = { kind: p.passageKinds?.[0] ?? p.passageKind, kinds: p.passageKinds ?? [p.passageKind], one_way: p.oneWay === true };
      if (p.event) {
        free.passageEvents.push({ ...zoneCells, ...random, events: [eventDto(p.event)] });
        freeIds.passageEvents.push(p.componentId);
      }
      if (p.condition) {
        free.passageConditions.push({ ...zoneCells, ...random, condition: conditionToDto(p.condition) });
        freeIds.passageConditions.push(p.componentId);
      }
      continue;
    }
    passagePresets(p, out, seenPassages);
    // A passage is its unordered pair of nodes plus kind (GitHub issue #1167): both directions of a two-way passage share one entry.
    const key = `${p.passageKind}|${[endpointKeyOf(p.from), endpointKeyOf(p.to)].sort().join("|")}`;
    if (p.event) {
      const entry = passageEvents.get(key) ?? { from: endpointOf(p.from), to: endpointOf(p.to), kind: p.passageKind, events: [] };
      entry.events.push(eventDto(p.event));
      passageEvents.set(key, entry);
      joinId(fixedIds.passageEvents, key, p.componentId);
    }
    if (p.condition) {
      const entry = passageConditions.get(key) ?? { entry: { from: endpointOf(p.from), to: endpointOf(p.to), kind: p.passageKind }, conditions: [] };
      entry.conditions.push(p.condition);
      passageConditions.set(key, entry);
      joinId(fixedIds.passageConditions, key, p.componentId);
    }
  }
  if (variables.length > 0) out.scenario = { variables: variables.map((v) => ({ id: v.id, initial: v.initial })) };
  out.sources = {
    ...out.sources,
    nodeEvents: [...nodeEvents.keys()].map((k) => fixedIds.nodeEvents.get(k) ?? []).concat(freeIds.nodeEvents.map((id) => [id])),
    passageEvents: [...passageEvents.keys()].map((k) => fixedIds.passageEvents.get(k) ?? []).concat(freeIds.passageEvents.map((id) => [id])),
    passageConditions: [...passageConditions.keys()].map((k) => fixedIds.passageConditions.get(k) ?? []).concat(freeIds.passageConditions.map((id) => [id])),
  };
  const fixedCount = nodeEvents.size + passageEvents.size + passageConditions.size;
  if (!out.start && !out.finish && fixedCount + free.nodeEvents.length + free.passageEvents.length + free.passageConditions.length === 0) return out;
  out.components = {
    ...(out.start ? { start: out.start } : {}),
    ...(out.finish ? { finish: out.finish } : {}),
    node_events: [...nodeEvents.values(), ...free.nodeEvents],
    passage_events: [...passageEvents.values(), ...free.passageEvents],
    passage_conditions: [
      ...[...passageConditions.values()].map(({ entry, conditions }) => ({
        ...entry,
        condition: conditionToDto(conditions.length === 1 ? conditions[0] : { type: "all", children: conditions }),
      })),
      ...free.passageConditions,
    ],
  };
  return out;
}
