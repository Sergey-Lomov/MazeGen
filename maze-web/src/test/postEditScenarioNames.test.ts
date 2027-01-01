import { describe, it, expect } from "vitest";
import { scenarioNamesOf } from "../domain/postEditScenarioNames";
import type { PostEditCommand } from "../store/postEditCommandTypes";
import type { PostEditScenarioComponent, PostEditScenarioPosition } from "../scenario/scenarioPostEdit";

const at: PostEditScenarioPosition = { target: "cell", cell: { x: 0, y: 0, level: 0 } };
const settings = (name: string) => ({ name });

describe("scenarioNamesOf (GitHub issue #1177)", () => {
  it("tracks the name of a component along the log and every name it carried", () => {
    const baseline: PostEditScenarioComponent[] = [{ id: "sc1", kind: "node_event", settings: settings("Old"), position: at }];
    const commands: PostEditCommand[] = [
      { kind: "moveScenarioComponent", id: "sc1", componentKind: "node_event", from: at, to: at },
      { kind: "configureScenarioComponent", id: "sc1", componentKind: "node_event", position: at, from: settings("Old"), to: settings("New") },
      { kind: "addScenarioComponent", id: "sc2", component: { kind: "node_event", settings: settings("Other") }, to: at },
      { kind: "removeScenarioComponent", id: "sc1", componentKind: "node_event", from: at },
    ];
    const { nameAt, namesOf } = scenarioNamesOf(commands, baseline);
    expect([0, 1, 2, 3].map((i) => nameAt.get(i))).toEqual(["Old", "New", "Other", "New"]);
    expect([...namesOf.get("sc1")!]).toEqual(["Old", "New"]);
    expect(namesOf.get("sc2")?.has("Other")).toBe(true);
  });
});
