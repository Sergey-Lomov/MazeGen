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
  nextComponentNumber: number;
  nextLinkNumber: number;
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
    nextComponentNumber: 3,
    nextLinkNumber: 2,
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
