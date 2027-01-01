import { DEFAULT_SCENARIO_PICTOGRAM, type ScenarioPictogram } from "../domain/scenarioPictograms";
import type { ZoneOverrideTarget } from "../store/zonesTypes";
import { WHOLE_MAZE_TARGET } from "../domain/wholeMazeZone";

/** Scenario map (GitHub issue #1158): a directed graph of scenario components. Pure model, no store or UI. */

export type ScenarioComponentKind = "start" | "finish" | "node_event" | "passage_event" | "passage_condition";

export const SCENARIO_COMPONENT_KINDS: readonly ScenarioComponentKind[] = ["start", "finish", "node_event", "passage_event", "passage_condition"];

/** A maze cell by its exact coordinates; `level` is the floor index (0 is the bottom floor). */
export interface ScenarioCell {
  x: number;
  y: number;
  level: number;
  /** The split slot of the node in the cell (GitHub issue #1172); absent addresses the original node. */
  slot?: number;
}

/** The kind of link a passage is: a plain passage between neighbors is not confused with a teleport between the same cells. */
export type ScenarioPassageKind = "basic" | "teleport" | "vertical_passage" | "elevator";

export const SCENARIO_PASSAGE_KINDS: readonly ScenarioPassageKind[] = ["basic", "teleport", "vertical_passage", "elevator"];

export type ScenarioEventApply = "every_visit" | "first_visit";

export const SCENARIO_EVENT_APPLIES: readonly ScenarioEventApply[] = ["every_visit", "first_visit"];

/** What an event does to a scenario variable: adds `delta` to it each visit or on the first one only. */
export interface ScenarioEventSettings {
  variable: number;
  delta: number;
  apply: ScenarioEventApply;
}

export type ScenarioCompareOp = "lt" | "le" | "gt" | "ge" | "eq" | "ne";

export const SCENARIO_COMPARE_OPS: readonly ScenarioCompareOp[] = ["lt", "le", "gt", "ge", "eq", "ne"];

/** A condition on the scenario variables, a tree like the core's `Condition`: an empty `all` is true, an empty `any` is false. */
export type ScenarioCondition =
  | { type: "compare"; variable: number; op: ScenarioCompareOp; value: number }
  | { type: "all" | "any"; children: ScenarioCondition[] }
  | { type: "not"; child: ScenarioCondition };

export interface ScenarioComponent {
  id: string;
  kind: ScenarioComponentKind;
  name: string;
  /** Card center on the map canvas, in map pixels. */
  x: number;
  y: number;
  /** Scenario variables the component uses (`ScenarioVariable.id`); absent for none (GitHub issue #1162). */
  variableIds?: number[];
  /** Node event, passage event and passage condition: no fixed position, the scenario stage chooses one at generation (GitHub issue #1164). */
  unplaced?: boolean;
  /** Unplaced component: the one zone or group it may land in, the automatic "Whole maze" zone by default; always set while `unplaced` (GitHub issues #1165, #1178). Exact coordinates and a zone exclude each other. */
  zone?: ZoneOverrideTarget;
  /** Node event: the cell it is placed in. */
  cell?: ScenarioCell;
  /** Passage event and passage condition: the directed passage `from` to `to`, and its link type. */
  from?: ScenarioCell;
  to?: ScenarioCell;
  passageKind?: ScenarioPassageKind;
  /** Unplaced passage component: the kinds the stage may choose among; absent means just `passageKind` (GitHub issue #1169). */
  passageKinds?: ScenarioPassageKind[];
  /** Unplaced passage component: a one-way passage may be chosen too; off means two-way passages only (GitHub issue #1169). */
  oneWay?: boolean;
  /** Node event and passage event. */
  event?: ScenarioEventSettings;
  /** Passage condition (the restriction). */
  condition?: ScenarioCondition;
}

/** A scenario variable defined on the map (GitHub issue #1162). `id` is the id the core knows it by. */
export interface ScenarioVariable {
  id: number;
  name: string;
  initial: number;
  icon: ScenarioPictogram;
}

/** The fields of a component that the settings panel edits. */
export type ScenarioComponentSettingsPatch = Partial<Pick<ScenarioComponent, "unplaced" | "zone" | "cell" | "from" | "to" | "passageKind" | "passageKinds" | "oneWay" | "event" | "condition">>;

/** The variable of an event or a comparison that the user has not chosen yet: the preset is skipped with a warning until a variable is picked. */
export const NO_VARIABLE = -1;

export function defaultScenarioCondition(): ScenarioCondition {
  return { type: "compare", variable: NO_VARIABLE, op: "ge", value: 1 };
}

/** The settings a new component of `kind` starts with; a start and a finish only have a cell (GitHub issue #1172). */
export function defaultComponentSettings(kind: ScenarioComponentKind): ScenarioComponentSettingsPatch {
  const event: ScenarioEventSettings = { variable: NO_VARIABLE, delta: 1, apply: "first_visit" };
  const passage = { from: { x: 0, y: 0, level: 0 }, to: { x: 1, y: 0, level: 0 }, passageKind: "basic" as const };
  switch (kind) {
    case "start":
    case "finish": return { cell: { x: 0, y: 0, level: 0 } };
    case "node_event": return { cell: { x: 0, y: 0, level: 0 }, event };
    case "passage_event": return { ...passage, event };
    case "passage_condition": return { ...passage, condition: defaultScenarioCondition() };
    default: return {};
  }
}

/** Whether another component of `kind` may be added: the map supports one start and one finish for now (several are a separate issue). */
export function canAddComponent(map: ScenarioMap, kind: ScenarioComponentKind): boolean {
  return !isWaypointKind(kind) || componentCountOfKind(map, kind) === 0;
}

/** A directed route constraint: the player can get from `from` to `to` in the maze. */
export interface ScenarioRouteConstraint {
  id: string;
  from: string;
  to: string;
}

export interface ScenarioMap {
  components: ScenarioComponent[];
  routeConstraints: ScenarioRouteConstraint[];
  variables: ScenarioVariable[];
  nextComponentNumber: number;
  nextRouteConstraintNumber: number;
  /** Next variable id; an id given out once is not given out again. */
  nextVariableId: number;
}

/** Start and finish: the waypoints, of which the map keeps exactly one each for now. */
export function isWaypointKind(kind: ScenarioComponentKind): boolean {
  return kind === "start" || kind === "finish";
}

/** "Start 1", "Passage event 2": the type label with the smallest number no component of the map carries yet. */
export function indexedComponentName(map: ScenarioMap, label: string): string {
  const taken = new Set(map.components.map((c) => c.name));
  let n = 1;
  while (taken.has(`${label} ${n}`)) n++;
  return `${label} ${n}`;
}

/** The ids of the map are type-prefixed strings like the ones of post-edit (`domain/postEditIdFormat.ts`): a component is `sc12`, a route constraint `r3`. */
export const COMPONENT_ID_PREFIX = "sc";
export const ROUTE_CONSTRAINT_ID_PREFIX = "r";

/** Where the start and the finish of a new map stand before the canvas is known; the canvas moves such a pair to its center on first show. */
export const DEFAULT_WAYPOINT_POSITIONS = { start: { x: 130, y: 120 }, finish: { x: 450, y: 120 } } as const;

/** True while the map is the untouched default: its start and finish stand where `defaultScenarioMap` put them and nothing else exists. */
export function isDefaultWaypointLayout(map: ScenarioMap): boolean {
  const [start, finish] = map.components;
  return map.components.length === 2 && start?.kind === "start" && finish?.kind === "finish"
    && start.x === DEFAULT_WAYPOINT_POSITIONS.start.x && start.y === DEFAULT_WAYPOINT_POSITIONS.start.y
    && finish.x === DEFAULT_WAYPOINT_POSITIONS.finish.x && finish.y === DEFAULT_WAYPOINT_POSITIONS.finish.y;
}

/** A new project's map: one start and one finish, so the map never has zero of either. `labelOf` gives the type label the names are made of. */
export function defaultScenarioMap(labelOf: (kind: ScenarioComponentKind) => string = (kind) => (kind === "start" ? "Start" : "Finish")): ScenarioMap {
  return {
    components: [
      { id: "sc1", kind: "start", name: `${labelOf("start")} 1`, x: DEFAULT_WAYPOINT_POSITIONS.start.x, y: DEFAULT_WAYPOINT_POSITIONS.start.y, unplaced: true, zone: WHOLE_MAZE_TARGET, cell: { x: 0, y: 0, level: 0 } },
      { id: "sc2", kind: "finish", name: `${labelOf("finish")} 1`, x: DEFAULT_WAYPOINT_POSITIONS.finish.x, y: DEFAULT_WAYPOINT_POSITIONS.finish.y, unplaced: true, zone: WHOLE_MAZE_TARGET, cell: { x: 0, y: 0, level: 0 } },
    ],
    // The way from the start to the finish exists from the beginning.
    routeConstraints: [{ id: "r1", from: "sc1", to: "sc2" }],
    variables: [],
    nextComponentNumber: 3,
    nextRouteConstraintNumber: 2,
    nextVariableId: 0,
  };
}

export function componentCountOfKind(map: ScenarioMap, kind: ScenarioComponentKind): number {
  return map.components.filter((c) => c.kind === kind).length;
}

/** The last start and the last finish cannot be removed. */
export function canRemoveComponent(map: ScenarioMap, id: string): boolean {
  const component = map.components.find((c) => c.id === id);
  if (!component) return false;
  return !isWaypointKind(component.kind) || componentCountOfKind(map, component.kind) > 1;
}

export function withComponentAdded(map: ScenarioMap, kind: ScenarioComponentKind, name: string, x: number, y: number): { map: ScenarioMap; id: string } {
  const id = `${COMPONENT_ID_PREFIX}${map.nextComponentNumber}`;
  return {
    id,
    map: { ...map, components: [...map.components, { id, kind, name, x, y, ...defaultComponentSettings(kind), unplaced: true, zone: WHOLE_MAZE_TARGET }], nextComponentNumber: map.nextComponentNumber + 1 },
  };
}

/** Removes the component with its route constraints; the last start or finish stays. */
export function withComponentRemoved(map: ScenarioMap, id: string): ScenarioMap {
  if (!canRemoveComponent(map, id)) return map;
  return {
    ...map,
    components: map.components.filter((c) => c.id !== id),
    routeConstraints: map.routeConstraints.filter((c) => c.from !== id && c.to !== id),
  };
}

export function withComponentPatched(map: ScenarioMap, id: string, patch: Partial<Pick<ScenarioComponent, "name" | "x" | "y">> & ScenarioComponentSettingsPatch): ScenarioMap {
  if (!map.components.some((c) => c.id === id)) return map;
  return { ...map, components: map.components.map((c) => (c.id === id ? withUsedVariables({ ...c, ...patch }, patch) : c)) };
}

/** Adds the variables a condition names to `into`, in tree order. */
export function collectConditionVariables(condition: ScenarioCondition, into: Set<number>): Set<number> {
  if (condition.type === "compare") into.add(condition.variable);
  else if (condition.type === "not") collectConditionVariables(condition.child, into);
  else for (const child of condition.children) collectConditionVariables(child, into);
  return into;
}

/** The variables a condition names, in tree order, without repeats and without the "not chosen yet" placeholder. */
export function conditionVariableList(condition: ScenarioCondition): number[] {
  const ids = collectConditionVariables(condition, new Set());
  ids.delete(NO_VARIABLE);
  return [...ids];
}

/** `component` with `variableIds` set to `ids` (sorted); none leaves the field out. */
function withVariableIds(component: ScenarioComponent, ids: readonly number[]): ScenarioComponent {
  const { variableIds: _previous, ...rest } = component;
  return ids.length > 0 ? { ...rest, variableIds: [...ids].sort((a, b) => a - b) } : rest;
}

/** The pictogram a card shows before its name: the icon of the variable an event uses, of the one variable a restriction compares (a lock
 *  when it compares none or several); `null` for a component with none (start and finish draw their marker instead) or a variable without an icon. */
export function componentPictogram(component: ScenarioComponent, variables: readonly ScenarioVariable[]): ScenarioPictogram | null {
  const iconOf = (id: number) => variables.find((v) => v.id === id)?.icon ?? null;
  const shown = (icon: ScenarioPictogram | null) => (icon === null || icon === "none" ? null : icon);
  if (component.kind === "node_event" || component.kind === "passage_event") return component.event ? shown(iconOf(component.event.variable)) : null;
  if (component.kind !== "passage_condition") return null;
  const used = component.condition ? conditionVariableList(component.condition) : [];
  return used.length === 1 ? shown(iconOf(used[0])) : "lock";
}

/** Keeps `variableIds` (what the variables list counts and highlights) equal to the variables the event and the condition name, once either was patched. */
function withUsedVariables(component: ScenarioComponent, patch: ScenarioComponentSettingsPatch): ScenarioComponent {
  if (patch.event === undefined && patch.condition === undefined) return component;
  const ids = new Set<number>();
  if (component.event) ids.add(component.event.variable);
  if (component.condition) collectConditionVariables(component.condition, ids);
  ids.delete(NO_VARIABLE);
  return withVariableIds(component, [...ids]);
}

/** Whether `map` already constrains the route between the two components, in either direction. */
export function hasRouteConstraintBetween(map: ScenarioMap, a: string, b: string): boolean {
  return map.routeConstraints.some((c) => (c.from === a && c.to === b) || (c.from === b && c.to === a));
}

/** Adds a route constraint; a self one, one to an unknown component and one between components that already have one (in either direction) are ignored. */
export function withRouteConstraintAdded(map: ScenarioMap, from: string, to: string): ScenarioMap {
  if (from === to) return map;
  const known = (id: string) => map.components.some((c) => c.id === id);
  if (!known(from) || !known(to)) return map;
  if (hasRouteConstraintBetween(map, from, to)) return map;
  return {
    ...map,
    routeConstraints: [...map.routeConstraints, { id: `${ROUTE_CONSTRAINT_ID_PREFIX}${map.nextRouteConstraintNumber}`, from, to }],
    nextRouteConstraintNumber: map.nextRouteConstraintNumber + 1,
  };
}

export function withRouteConstraintRemoved(map: ScenarioMap, id: string): ScenarioMap {
  if (!map.routeConstraints.some((c) => c.id === id)) return map;
  return { ...map, routeConstraints: map.routeConstraints.filter((c) => c.id !== id) };
}

/** The components that use a variable, counted in total and by the kinds that can use one (GitHub issue #1162). */
export interface ScenarioVariableUsage {
  total: number;
  nodeEvents: number;
  passageEvents: number;
  passageConditions: number;
}

export function variableUsage(components: readonly ScenarioComponent[], id: number): ScenarioVariableUsage {
  const users = components.filter((c) => c.variableIds?.includes(id));
  const count = (kind: ScenarioComponentKind) => users.filter((c) => c.kind === kind).length;
  return { total: users.length, nodeEvents: count("node_event"), passageEvents: count("passage_event"), passageConditions: count("passage_condition") };
}

/** "Variable 1", "Variable 2": the label with the smallest number no variable of the map carries yet. */
export function indexedVariableName(map: ScenarioMap, label: string): string {
  const taken = new Set(map.variables.map((v) => v.name));
  let n = 1;
  while (taken.has(`${label} ${n}`)) n++;
  return `${label} ${n}`;
}

/** Why `name` cannot be the name of variable `exceptId` (`null` for a new one): empty, or taken by another variable. */
export function variableNameProblem(variables: readonly ScenarioVariable[], name: string, exceptId: number | null): "empty" | "duplicate" | null {
  const trimmed = name.trim();
  if (trimmed === "") return "empty";
  return variables.some((v) => v.id !== exceptId && v.name === trimmed) ? "duplicate" : null;
}

export function withVariableAdded(map: ScenarioMap, name: string): { map: ScenarioMap; id: number } {
  const id = map.nextVariableId;
  const variable: ScenarioVariable = { id, name, initial: 0, icon: DEFAULT_SCENARIO_PICTOGRAM };
  return { id, map: { ...map, variables: [...map.variables, variable], nextVariableId: id + 1 } };
}

export function withVariablePatched(map: ScenarioMap, id: number, patch: Partial<Omit<ScenarioVariable, "id">>): ScenarioMap {
  if (!map.variables.some((v) => v.id === id)) return map;
  return { ...map, variables: map.variables.map((v) => (v.id === id ? { ...v, ...patch } : v)) };
}

/** Removes the variable together with the components that use it (and their route constraints). */
export function withVariableRemoved(map: ScenarioMap, id: number): ScenarioMap {
  if (!map.variables.some((v) => v.id === id)) return map;
  let next: ScenarioMap = { ...map, variables: map.variables.filter((v) => v.id !== id) };
  for (const user of map.components.filter((c) => c.variableIds?.includes(id))) next = withComponentRemoved(next, user.id);
  // A user that could not be removed (the last start or finish) stays, without the variable.
  return { ...next, components: next.components.map((c) => (c.variableIds?.includes(id) ? withVariableIds(c, c.variableIds.filter((v) => v !== id)) : c)) };
}
