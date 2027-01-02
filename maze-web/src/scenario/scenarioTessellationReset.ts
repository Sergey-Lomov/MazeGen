import { WHOLE_MAZE_TARGET, isWholeMazeTarget } from "../domain/wholeMazeZone";
import type { ScenarioComponent } from "./scenarioModel";

/** What a tessellation change does to the scenario components: every exact position and every zone belongs to the old tessellation, so the
 *  components (a start and a finish too, GitHub issue #1172) move to the automatic "Whole maze" location. `lost` tells whether any component had
 *  a position or a zone to lose. */
export function withPositionsReset(components: readonly ScenarioComponent[]): { components: ScenarioComponent[]; lost: boolean } {
  let lost = false;
  const reset = components.map((c) => {
    const placed = c.unplaced !== true && (c.cell !== undefined || (c.from !== undefined && c.to !== undefined));
    if (!placed && c.zone !== undefined && isWholeMazeTarget(c.zone)) return c;
    lost = true;
    return { ...c, unplaced: true, zone: WHOLE_MAZE_TARGET, cell: undefined, from: undefined, to: undefined };
  });
  return { components: reset, lost };
}
