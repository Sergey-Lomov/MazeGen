import { DEFAULT_SCENARIO_PICTOGRAM, type ScenarioPictogram } from "../domain/scenarioPictograms";

/** Scenario map (GitHub issue #1158): a directed graph of scenario components. Pure model, no store or UI. */

export type ScenarioComponentKind = "start" | "finish" | "node_event" | "passage_event" | "passage_condition";

export const SCENARIO_COMPONENT_KINDS: readonly ScenarioComponentKind[] = ["start", "finish", "node_event", "passage_event", "passage_condition"];

export interface ScenarioComponent {
  id: string;
  kind: ScenarioComponentKind;
  name: string;
  /** Card center on the map canvas, in map pixels. */
  x: number;
  y: number;
  /** Scenario variables the component uses (`ScenarioVariable.id`); absent for none (GitHub issue #1162). */
  variableIds?: number[];
}

/** A scenario variable defined on the map (GitHub issue #1162). `id` is the id the core knows it by. */
export interface ScenarioVariable {
  id: number;
  name: string;
  initial: number;
  icon: ScenarioPictogram;
}

/** A directed link: the player can get from `from` to `to` in the maze. */
export interface ScenarioLink {
  id: string;
  from: string;
  to: string;
}

export interface ScenarioMap {
  components: ScenarioComponent[];
  links: ScenarioLink[];
  variables: ScenarioVariable[];
  nextComponentNumber: number;
  nextLinkNumber: number;
  /** Next variable id; an id given out once is not given out again. */
  nextVariableId: number;
}

/** Start and finish: the waypoints, of which the map keeps at least one each. */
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

/** A new project's map: one start and one finish, so the map never has zero of either. `labelOf` gives the type label the names are made of. */
export function defaultScenarioMap(labelOf: (kind: ScenarioComponentKind) => string = (kind) => (kind === "start" ? "Start" : "Finish")): ScenarioMap {
  return {
    components: [
      { id: "scenario_component_1", kind: "start", name: `${labelOf("start")} 1`, x: 130, y: 120 },
      { id: "scenario_component_2", kind: "finish", name: `${labelOf("finish")} 1`, x: 450, y: 120 },
    ],
    // The way from the start to the finish exists from the beginning.
    links: [{ id: "scenario_link_1", from: "scenario_component_1", to: "scenario_component_2" }],
    variables: [],
    nextComponentNumber: 3,
    nextLinkNumber: 2,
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
  const id = `scenario_component_${map.nextComponentNumber}`;
  return {
    id,
    map: { ...map, components: [...map.components, { id, kind, name, x, y }], nextComponentNumber: map.nextComponentNumber + 1 },
  };
}

/** Removes the component with its links; the last start or finish stays. */
export function withComponentRemoved(map: ScenarioMap, id: string): ScenarioMap {
  if (!canRemoveComponent(map, id)) return map;
  return {
    ...map,
    components: map.components.filter((c) => c.id !== id),
    links: map.links.filter((l) => l.from !== id && l.to !== id),
  };
}

export function withComponentPatched(map: ScenarioMap, id: string, patch: Partial<Pick<ScenarioComponent, "name" | "x" | "y">>): ScenarioMap {
  if (!map.components.some((c) => c.id === id)) return map;
  return { ...map, components: map.components.map((c) => (c.id === id ? { ...c, ...patch } : c)) };
}

/** Adds a link; a self link, a link to an unknown component and a repeated one (same direction) are ignored. */
export function withLinkAdded(map: ScenarioMap, from: string, to: string): ScenarioMap {
  if (from === to) return map;
  const known = (id: string) => map.components.some((c) => c.id === id);
  if (!known(from) || !known(to)) return map;
  if (map.links.some((l) => l.from === from && l.to === to)) return map;
  return {
    ...map,
    links: [...map.links, { id: `scenario_link_${map.nextLinkNumber}`, from, to }],
    nextLinkNumber: map.nextLinkNumber + 1,
  };
}

export function withLinkRemoved(map: ScenarioMap, id: string): ScenarioMap {
  if (!map.links.some((l) => l.id === id)) return map;
  return { ...map, links: map.links.filter((l) => l.id !== id) };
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

function withoutVariableId(component: ScenarioComponent, id: number): ScenarioComponent {
  const { variableIds, ...rest } = component;
  const kept = (variableIds ?? []).filter((v) => v !== id);
  return kept.length > 0 ? { ...rest, variableIds: kept } : rest;
}

/** Removes the variable together with the components that use it (and their links). */
export function withVariableRemoved(map: ScenarioMap, id: number): ScenarioMap {
  if (!map.variables.some((v) => v.id === id)) return map;
  let next: ScenarioMap = { ...map, variables: map.variables.filter((v) => v.id !== id) };
  for (const user of map.components.filter((c) => c.variableIds?.includes(id))) next = withComponentRemoved(next, user.id);
  // A user that could not be removed (the last start or finish) stays, without the variable.
  return { ...next, components: next.components.map((c) => (c.variableIds?.includes(id) ? withoutVariableId(c, id) : c)) };
}
