import type { PostEditCommand } from "../store/postEditCommandTypes";
import type { PostEditScenarioComponent } from "../scenario/scenarioPostEdit";

/** The names of the scenario components along a command log (GitHub issue #1177), for the Changes panel: `nameAt` is the name the component of
 *  the command at each index carried at that command (from the baseline, then the add and configure commands before it), `namesOf` every name a
 *  component id ever carried, so a search by name finds the rows of the component as a search by its id does. */
export function scenarioNamesOf(
  commands: readonly PostEditCommand[],
  baseline: readonly PostEditScenarioComponent[],
): { nameAt: Map<number, string>; namesOf: Map<string, Set<string>> } {
  const current = new Map<string, string>();
  const namesOf = new Map<string, Set<string>>();
  const remember = (id: string, name: string) => {
    current.set(id, name);
    namesOf.set(id, (namesOf.get(id) ?? new Set<string>()).add(name));
  };
  baseline.forEach((c) => remember(c.id, c.settings.name));
  const nameAt = new Map<number, string>();
  commands.forEach((c, index) => {
    if (c.kind === "addScenarioComponent") remember(c.id, c.component.settings.name);
    else if (c.kind === "configureScenarioComponent") remember(c.id, c.to.name);
    if (c.kind === "addScenarioComponent" || c.kind === "configureScenarioComponent" || c.kind === "moveScenarioComponent" || c.kind === "removeScenarioComponent") {
      const name = current.get(c.id);
      if (name !== undefined) nameAt.set(index, name);
    }
  });
  return { nameAt, namesOf };
}
