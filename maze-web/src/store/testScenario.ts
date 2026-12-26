import type { EdgeDto, NodeDto, PassageEventsDto, ScenarioConfig, ScenarioEventDto } from "../wasm/types";
import type { ScenarioVariable } from "../scenario/scenarioModel";
import { presetEndpointKey, presetEndpointToDto } from "../domain/presetEndpoint";

// Test set of scenario variables (GitHub issue #1157) sent with every generation until the web has a scenario editor.
// Two variables, three node events each, spread over the maze; the start, finish, generation source and split points are skipped.
// Plus passage events (GitHub issue #1159): two on one passage and one on another, to try the callouts. A passage must exist for core to take its events,
// so they are added to the generated maze's scenario (`withTestPassageEvents`), not sent with the generation.

const EVENTS: readonly (readonly [number, ScenarioEventDto["apply"]])[][] = [
  [[1, "every_visit"], [-1, "every_visit"], [1, "every_visit"]],
  [[1, "first_visit"], [-2, "first_visit"], [2, "first_visit"]],
];

/** Passage events: where among the free cells (0..1) the passage starts, and its events as `[variable, delta, apply]`. */
const PASSAGES: readonly (readonly [number, readonly (readonly [number, number, ScenarioEventDto["apply"]])[]])[] = [
  [0.25, [[0, 1, "every_visit"], [1, -1, "first_visit"]]],
  [0.75, [[1, 2, "every_visit"]]],
];

/** The scenario of the variables defined on the scenario map (GitHub issue #1162): the variables alone, as predefined ones, even when no component uses them yet.
 *  `undefined` while none is defined, so the test set below applies. */
export function buildDefinedScenario(variables: readonly ScenarioVariable[]): ScenarioConfig | undefined {
  if (variables.length === 0) return undefined;
  return { variables: variables.map((v) => ({ id: v.id, initial: v.initial })) };
}

/** Test variables with their events on cells spread evenly over `levelFields` (every floor, in order), alternating between the variables.
 *  `excluded` holds `presetEndpointKey`s of the cells to leave alone. `undefined` when the maze has too few other cells.
 */
export function buildTestScenario(levelFields: readonly (readonly [number, number][])[], excluded: ReadonlySet<string>): ScenarioConfig | undefined {
  const cells = levelFields.flatMap((points, level) => points.map((point) => ({ point, level: level === 0 ? undefined : level })))
    .filter((cell) => !excluded.has(presetEndpointKey(cell)));
  const total = EVENTS.reduce((sum, list) => sum + list.length, 0);
  if (cells.length < total) return undefined;
  const node_events = Array.from({ length: total }, (_, k) => {
    const variable = k % EVENTS.length;
    const [delta, apply] = EVENTS[variable][Math.floor(k / EVENTS.length)];
    const cell = cells[Math.floor(((k + 0.5) * cells.length) / total)];
    return { node: presetEndpointToDto(cell), events: [{ var: variable, delta, apply }] };
  });
  return { variables: EVENTS.map((_, id) => ({ id, initial: 0 })), node_events };
}

/** `scenario` with the test passage events put on basic passages of the generated maze: the first (two events) and the last (one) of the passages between nodes
 *  that are alone at their point, at `PASSAGES`' places among them. Unchanged for a scenario without variables or a maze without such passages. */
export function withTestPassageEvents(scenario: ScenarioConfig | null | undefined, nodes: readonly NodeDto[], edges: readonly EdgeDto[]): ScenarioConfig | null | undefined {
  // Only the test set (it has node events) gets the test passage events: they name the test variables.
  if (!scenario?.variables || scenario.variables.length < EVENTS.length || !scenario.node_events?.length) return scenario;
  const nodeById = new Map(nodes.map((node) => [node.id, node]));
  const perPoint = new Map<string, number>();
  for (const node of nodes) perPoint.set(`${node.x},${node.y},${node.level ?? 0}`, (perPoint.get(`${node.x},${node.y},${node.level ?? 0}`) ?? 0) + 1);
  const endpoint = (id: number) => {
    const node = nodeById.get(id);
    if (!node || perPoint.get(`${node.x},${node.y},${node.level ?? 0}`) !== 1) return undefined;
    return presetEndpointToDto({ point: [node.x, node.y], level: node.level || undefined });
  };
  const passages = edges.filter((edge) => edge.kind === "basic" && endpoint(edge.from) && endpoint(edge.to));
  if (passages.length < PASSAGES.length) return scenario;
  const used = new Set<number>();
  const passage_events = PASSAGES.map(([at, list]): PassageEventsDto => {
    let index = Math.min(passages.length - 1, Math.floor(at * passages.length));
    while (used.has(index)) index = (index + 1) % passages.length;
    used.add(index);
    const edge = passages[index];
    return { from: endpoint(edge.from)!, to: endpoint(edge.to)!, kind: "basic", events: list.map(([variable, delta, apply]) => ({ var: variable, delta, apply })) };
  });
  return { ...scenario, passage_events };
}
