import type { PresetEndpointDto, ScenarioConfig, ScenarioStagePlacement } from "../wasm/types";
import { cellOfPresetEndpoint } from "./scenarioWaypoints";
import { buildScenarioGenerationInput, type ScenarioEntrySources } from "./scenarioPresets";
import {
  defaultComponentSettings, NO_VARIABLE,
  type ScenarioCell, type ScenarioComponent, type ScenarioCondition, type ScenarioEventSettings, type ScenarioPassageKind, type ScenarioVariable,
} from "./scenarioModel";
import { formatPostEditId } from "../domain/postEditIdFormat";
import { nodeEndpoint, splitEndpoint, type PostEditEndpoint } from "../domain/postEditEndpoint";
import type { NodeDto } from "../wasm/types";
import type { PostEditHoveredEntity } from "../domain/postEditEndpoint";

/** Scenario components in post-edit (GitHub issue #1177). A component of the maze is an element like a teleport: generation puts the scenario stage's
 *  result into the baseline (with ids of its own), post-edit adds, configures, moves and removes components, and the scenario map is no longer read
 *  after the generation. Its variables are the post-edit copy of the map's ones. */

/** Where a component stands in the maze: a cell for a node event, a passage (with its link type) for a passage event or restriction. */
export type PostEditScenarioPosition =
  | { target: "cell"; cell: ScenarioCell }
  | { target: "passage"; from: ScenarioCell; to: ScenarioCell; passageKind: ScenarioPassageKind };

/** The kinds post-edit has as components; start and finish are the markers of the maze and have their own tools. */
export type PostEditScenarioKind = "node_event" | "passage_event" | "passage_condition";

/** What the settings panel of a component edits. A node event and a passage event carry an `event`, a restriction a `condition`. */
export interface PostEditScenarioSettings {
  name: string;
  event?: ScenarioEventSettings;
  condition?: ScenarioCondition;
}

/** One component in the maze. */
export interface PostEditScenarioComponent {
  id: string;
  kind: PostEditScenarioKind;
  settings: PostEditScenarioSettings;
  position: PostEditScenarioPosition;
}

export function isPostEditScenarioKind(kind: ScenarioComponent["kind"]): kind is PostEditScenarioKind {
  return kind === "node_event" || kind === "passage_event" || kind === "passage_condition";
}

/** The kinds a click on `target` can add: node events for a cell; passage events and restrictions for a side. */
export function postEditKindsFor(target: "cell" | "passage"): readonly PostEditScenarioKind[] {
  return target === "cell" ? ["node_event"] : ["passage_event", "passage_condition"];
}

/** The settings a new component of `kind` starts from. */
export function defaultPostEditSettings(kind: PostEditScenarioKind, name: string): PostEditScenarioSettings {
  const defaults = defaultComponentSettings(kind);
  return { name, ...(defaults.event ? { event: defaults.event } : {}), ...(defaults.condition ? { condition: defaults.condition } : {}) };
}

/** The settings of a map component. */
export function settingsOfMapComponent(component: ScenarioComponent): PostEditScenarioSettings {
  const defaults = defaultComponentSettings(component.kind);
  const event = component.event ?? defaults.event;
  const condition = component.condition ?? defaults.condition;
  return { name: component.name, ...(event ? { event } : {}), ...(condition ? { condition } : {}) };
}

/** A component in the shape of the map's, so the helpers that read map components (the side and position checks, the generation request) take it as
 *  it is. The card position is meaningless here. */
export function asScenarioComponent(component: PostEditScenarioComponent): ScenarioComponent {
  const { position, settings } = component;
  return {
    id: component.id,
    kind: component.kind,
    name: settings.name,
    x: 0,
    y: 0,
    ...(settings.event ? { event: settings.event } : {}),
    ...(settings.condition ? { condition: settings.condition } : {}),
    ...(position.target === "cell" ? { cell: position.cell } : { from: position.from, to: position.to, passageKind: position.passageKind }),
  };
}

const cellOf = (endpoint: PresetEndpointDto): ScenarioCell => cellOfPresetEndpoint({ point: endpoint.point, slotId: endpoint.slot, level: endpoint.level });

/** Where the stage put each component, from its report, as post-edit components with ids of their own (`sc1`, `sc2`, ... in the order of the report).
 *  `sources` names the components of the map behind each entry the report counts by index; their settings are copied. A component the stage skipped
 *  is not in the maze. */
export function scenarioBaselineComponents(
  placements: readonly ScenarioStagePlacement[],
  sources: ScenarioEntrySources,
  components: readonly ScenarioComponent[],
): PostEditScenarioComponent[] {
  const byId = new Map(components.map((c) => [c.id, c]));
  const out = new Map<string, PostEditScenarioComponent>();
  const place = (ids: readonly string[] | undefined, placement: ScenarioStagePlacement) => {
    for (const mapId of ids ?? []) {
      const component = byId.get(mapId);
      if (!component || !isPostEditScenarioKind(component.kind) || out.has(mapId)) continue;
      let position: PostEditScenarioPosition | null = null;
      if (placement.kind === "node_event" && placement.node) {
        position = { target: "cell", cell: cellOf(placement.node) };
      } else if (placement.from && placement.to && component.kind !== "node_event") {
        position = { target: "passage", from: cellOf(placement.from), to: cellOf(placement.to), passageKind: placement.passage_kind ?? component.passageKind ?? "basic" };
      }
      if (!position) continue;
      out.set(mapId, { id: formatPostEditId("scenarioComponent", out.size + 1), kind: component.kind, settings: settingsOfMapComponent(component), position });
    }
  };
  for (const placement of placements) {
    if (placement.kind === "node_event") place(sources.nodeEvents[placement.index], placement);
    else if (placement.kind === "passage_event") place(sources.passageEvents[placement.index], placement);
    else if (placement.kind === "passage_condition") place(sources.passageConditions[placement.index], placement);
  }
  return [...out.values()];
}

/** The scenario of the maze after post-edit: the variables of the maze and the events and restrictions of the components where they stand now. Built
 *  like the scenario a generation sends, so the markers and plates draw from it the same way. */
export function scenarioWithComponents(base: ScenarioConfig | null, inMaze: readonly PostEditScenarioComponent[], variables: readonly ScenarioVariable[]): ScenarioConfig | null {
  if (!base) return null;
  const input = buildScenarioGenerationInput(inMaze.map(asScenarioComponent), () => true, variables);
  const requested = input.components;
  return {
    ...base,
    variables: variables.map((v) => ({ id: v.id, initial: v.initial })),
    node_events: (requested?.node_events ?? []).flatMap((e) => (e.node ? [{ node: e.node, events: e.events }] : [])),
    passage_events: (requested?.passage_events ?? []).flatMap((e) => (e.from && e.to ? [{ from: e.from, to: e.to, kind: e.kind, events: e.events }] : [])),
    passage_conditions: (requested?.passage_conditions ?? []).flatMap((e) => (e.from && e.to ? [{ from: e.from, to: e.to, kind: e.kind, condition: e.condition }] : [])),
  };
}

/** The variables a condition reads, in the order of the tree. */
function conditionVariableIds(condition: ScenarioCondition): number[] {
  if (condition.type === "compare") return [condition.variable];
  if (condition.type === "not") return conditionVariableIds(condition.child);
  return condition.children.flatMap(conditionVariableIds);
}

/** Whether the event or the restriction of the settings reads variable `id`. */
/** The components of post-edit that read variable `id`, counted as the variables list counts them on the scenario map. */
export function postEditVariableUsage(components: readonly PostEditScenarioComponent[], id: number): { total: number; nodeEvents: number; passageEvents: number; passageConditions: number } {
  const users = components.filter((c) => settingsUseVariable(c.settings, id));
  const count = (kind: PostEditScenarioKind) => users.filter((c) => c.kind === kind).length;
  return { total: users.length, nodeEvents: count("node_event"), passageEvents: count("passage_event"), passageConditions: count("passage_condition") };
}

/** What the maze lights for `components` (a variable hovered in the list): a cell as a point, a passage as the rectangle of its side. */
export function hoverOfPostEditComponents(components: readonly PostEditScenarioComponent[]): PostEditHoveredEntity | null {
  const items: PostEditHoveredEntity[] = components.map((c) => {
    const at = (cell: ScenarioCell) => ({ point: [cell.x, cell.y] as [number, number], level: cell.level });
    return c.position.target === "cell"
      ? { kind: "point", ...at(c.position.cell) }
      : { kind: "link", from: at(c.position.from), to: at(c.position.to), highlightStyle: "one_way" };
  });
  return items.length === 0 ? null : { kind: "group", items };
}

export function settingsUseVariable(settings: PostEditScenarioSettings, id: number): boolean {
  return settings.event?.variable === id || (settings.condition !== undefined && conditionVariableIds(settings.condition).includes(id));
}

/** Whether the settings can be given to the generation: an event or a restriction that reads a variable not chosen yet is skipped, so its
 *  element is not in the maze. */
export function postEditSettingsApplicable(settings: PostEditScenarioSettings): boolean {
  if (settings.event?.variable === NO_VARIABLE) return false;
  return settings.condition === undefined || !conditionVariableIds(settings.condition).includes(NO_VARIABLE);
}

/** `settings` without what reads variable `id`: an event on it leaves nothing (`null`, the element goes), a restriction loses the checks of it and the
 *  groups they leave empty (`null` when nothing is left). Other settings come back as they are. */
export function settingsWithoutVariable(settings: PostEditScenarioSettings, id: number): PostEditScenarioSettings | null {
  if (!settingsUseVariable(settings, id)) return settings;
  if (settings.event?.variable === id) return null;
  const condition = settings.condition === undefined ? undefined : conditionWithout(settings.condition, id);
  return condition === null ? null : { ...settings, ...(condition === undefined ? {} : { condition }) };
}

function conditionWithout(condition: ScenarioCondition, id: number): ScenarioCondition | null {
  if (condition.type === "compare") return condition.variable === id ? null : condition;
  if (condition.type === "not") {
    const child = conditionWithout(condition.child, id);
    return child === null ? null : { ...condition, child };
  }
  const children = condition.children.map((c) => conditionWithout(c, id)).filter((c): c is ScenarioCondition => c !== null);
  return children.length === 0 && condition.children.length > 0 ? null : { ...condition, children };
}

/** "Node event 1", "Node event 2": the label with the smallest number no component in the maze carries yet. */
export function indexedPostEditComponentName(components: readonly PostEditScenarioComponent[], label: string): string {
  const taken = new Set(components.map((c) => c.settings.name));
  let n = 1;
  while (taken.has(`${label} ${n}`)) n++;
  return `${label} ${n}`;
}

/** The post-edit endpoint of a scenario cell: its split slot, else the original node of the point (any node of it when none is original). */
export function endpointOfScenarioCell(nodes: readonly NodeDto[], cell: ScenarioCell): PostEditEndpoint | null {
  if (cell.slot !== undefined) return splitEndpoint([cell.x, cell.y], cell.slot, cell.level === 0 ? undefined : cell.level);
  const node = nodes.find((n) => n.x === cell.x && n.y === cell.y && (n.level ?? 0) === cell.level && n.i === 0)
    ?? nodes.find((n) => n.x === cell.x && n.y === cell.y && (n.level ?? 0) === cell.level);
  return node ? nodeEndpoint(node.id) : null;
}
