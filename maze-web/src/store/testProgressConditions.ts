import type { ConditionsConfig, VisitEffectDto } from "../wasm/types";
import { presetEndpointKey, presetEndpointToDto } from "../domain/presetEndpoint";

// Test set of progress variables (GitHub issue #1157) sent with every generation until the web has a conditions editor.
// Two variables, three node effects each, spread over the maze; the start, finish, generation source and split points are skipped.

const EFFECTS: readonly (readonly [number, VisitEffectDto["apply"]])[][] = [
  [[1, "every_visit"], [-1, "every_visit"], [1, "every_visit"]],
  [[1, "first_visit"], [-2, "first_visit"], [2, "first_visit"]],
];

/** Test variables with their effects on cells spread evenly over `levelFields` (every floor, in order), alternating between the variables.
 *  `excluded` holds `presetEndpointKey`s of the cells to leave alone. `undefined` when the maze has too few other cells. */
export function buildTestProgressConditions(levelFields: readonly (readonly [number, number][])[], excluded: ReadonlySet<string>): ConditionsConfig | undefined {
  const cells = levelFields.flatMap((points, level) => points.map((point) => ({ point, level: level === 0 ? undefined : level })))
    .filter((cell) => !excluded.has(presetEndpointKey(cell)));
  const total = EFFECTS.reduce((sum, list) => sum + list.length, 0);
  if (cells.length < total) return undefined;
  const node_effects = Array.from({ length: total }, (_, k) => {
    const variable = k % EFFECTS.length;
    const [delta, apply] = EFFECTS[variable][Math.floor(k / EFFECTS.length)];
    const cell = cells[Math.floor(((k + 0.5) * cells.length) / total)];
    return { node: presetEndpointToDto(cell), effects: [{ var: variable, delta, apply }] };
  });
  return { variables: EFFECTS.map((_, id) => ({ id, initial: 0 })), node_effects };
}
