import type { ScenarioConfig, ScenarioEventDto } from "../wasm/types";
import { presetEndpointKey, presetEndpointToDto } from "../domain/presetEndpoint";

// Test set of scenario variables (GitHub issue #1157) sent with every generation until the web has a scenario editor.
// Two variables, three node events each, spread over the maze; the start, finish, generation source and split points are skipped.

const EVENTS: readonly (readonly [number, ScenarioEventDto["apply"]])[][] = [
  [[1, "every_visit"], [-1, "every_visit"], [1, "every_visit"]],
  [[1, "first_visit"], [-2, "first_visit"], [2, "first_visit"]],
];

/** Test variables with their events on cells spread evenly over `levelFields` (every floor, in order), alternating between the variables.
 *  `excluded` holds `presetEndpointKey`s of the cells to leave alone. `undefined` when the maze has too few other cells. */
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
