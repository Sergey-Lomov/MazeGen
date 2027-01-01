import { describe, it, expect, vi, beforeEach } from "vitest";
import { useMazeStore } from "../store/mazeStore";
import { seedPostEdit, resetPostEditStore, node } from "./postEditSliceKit";
import { buildPostEditPointEntitiesAt, buildPostEditSideEntitiesAt } from "../store/slices/postEditBaselineBuilders";
import type { PostEditScenarioKind } from "../scenario/scenarioPostEdit";
import { postEditCommandLabel } from "../domain/postEditCommandLabels";
import { affectedIndicesForDelete, groupKeyOf, isGroupHead } from "../domain/postEditLifelines";
import { NO_VARIABLE } from "../scenario/scenarioModel";
import { settingsUseVariable, postEditVariableUsage, hoverOfPostEditComponents } from "../scenario/scenarioPostEdit";

vi.mock("../wasm/mazeService", async (importActual) =>
  (await import("./postEditSliceMocks")).mazeServiceMock(await importActual<typeof import("../wasm/mazeService")>()));
vi.mock("../wasm/wasmLoader", async (importActual) =>
  (await import("./postEditSliceMocks")).wasmLoaderMock(await importActual<typeof import("../wasm/wasmLoader")>()));

beforeEach(resetPostEditStore);

const cell = (x: number, y: number) => ({ target: "cell" as const, cell: { x, y, level: 0 } });
const side = (from: [number, number], to: [number, number]) => ({
  target: "passage" as const, from: { x: from[0], y: from[1], level: 0 }, to: { x: to[0], y: to[1], level: 0 },
});
const store = () => useMazeStore.getState();

/** Adds a new component of `kind` through the place prompt, as the tool does. */
function addAt(position: ReturnType<typeof cell> | ReturnType<typeof side>, kind: PostEditScenarioKind) {
  store().openPostEditScenarioPlacePrompt(position);
  store().choosePostEditScenarioKind(kind);
}

describe("mazeStore post-edit scenario component actions (GitHub issue #1177)", () => {
  it("adds a new component through the prompt, configures, moves and removes it", () => {
    seedPostEdit();
    addAt(cell(0, 0), "node_event");
    expect(store().postEditScenarioPlacePrompt).toBeNull();
    const added = store().postEditDraftScenarioComponents;
    expect(added.map((c) => [c.id, c.kind])).toEqual([["sc1", "node_event"]]);
    expect(store().postEditCommands).toMatchObject([{ kind: "addScenarioComponent", id: "sc1", to: { target: "cell" } }]);

    store().configurePostEditScenarioComponent("sc1", { ...added[0].settings, name: "Renamed" });
    expect(store().postEditCommands.at(-1)).toMatchObject({ kind: "configureScenarioComponent", id: "sc1", to: { name: "Renamed" } });
    expect(store().postEditDraftScenarioComponents[0].settings.name).toBe("Renamed");

    store().movePostEditScenarioComponent("sc1", cell(1, 0));
    expect(store().postEditCommands.at(-1)).toMatchObject({ kind: "moveScenarioComponent", id: "sc1" });

    store().removePostEditScenarioComponent("sc1");
    expect(store().postEditDraftScenarioComponents).toEqual([]);
    expect(store().postEditCommands.at(-1)).toMatchObject({ kind: "removeScenarioComponent", id: "sc1" });
  });

  it("numbers new components past the ones already in the log, and refuses a kind that does not fit the click", () => {
    seedPostEdit();
    addAt(cell(0, 0), "node_event");
    addAt(cell(1, 0), "node_event");
    expect(store().postEditDraftScenarioComponents.map((c) => c.id)).toEqual(["sc1", "sc2"]);
    const count = store().postEditCommands.length;
    addAt(cell(0, 0), "passage_event");
    expect(store().postEditCommands).toHaveLength(count);
  });

  it("ignores a move to the same position, a move to another target, a no-op configure and an unknown component", () => {
    seedPostEdit();
    addAt(cell(0, 0), "node_event");
    const count = store().postEditCommands.length;
    store().movePostEditScenarioComponent("sc1", cell(0, 0));
    store().movePostEditScenarioComponent("sc1", side([0, 0], [1, 0]));
    store().configurePostEditScenarioComponent("sc1", store().postEditDraftScenarioComponents[0].settings);
    store().removePostEditScenarioComponent("missing");
    expect(store().postEditCommands).toHaveLength(count);
  });

  it("adds, renames and removes a variable, and removing it removes the components that read it", () => {
    seedPostEdit();
    const id = store().addPostEditScenarioVariable();
    expect(id).toBe(0);
    expect(store().postEditDraftScenarioVariables.map((v) => v.id)).toEqual([0]);
    store().patchPostEditScenarioVariable(0, { name: "Coins" });
    expect(store().postEditDraftScenarioVariables[0].name).toBe("Coins");
    expect(store().addPostEditScenarioVariable()).toBe(1);
    store().patchPostEditScenarioVariable(1, { name: "Coins" });
    expect(store().postEditDraftScenarioVariables[1].name).not.toBe("Coins");

    addAt(cell(0, 0), "node_event");
    const component = store().postEditDraftScenarioComponents[0];
    store().configurePostEditScenarioComponent(component.id, { ...component.settings, event: { variable: 0, delta: 1, apply: "every_visit" } });
    store().removePostEditScenarioVariable(0);
    expect(store().postEditDraftScenarioVariables.map((v) => v.id)).toEqual([1]);
    expect(store().postEditDraftScenarioComponents).toEqual([]);
  });
});

describe("scenario components by cell and by side (GitHub issue #1177)", () => {
  function placeBoth() {
    seedPostEdit();
    addAt(cell(0, 0), "node_event");
    addAt(side([0, 0], [1, 0]), "passage_event");
    return store;
  }

  it("a cell lists its node events only, a side lists the passage events and restrictions on it in either direction", () => {
    placeBoth();
    expect(buildPostEditPointEntitiesAt(store(), [0, 0], 0).filter((e) => e.kind === "scenario_component").map((e) => e.id)).toEqual(["sc1"]);
    expect(buildPostEditPointEntitiesAt(store(), [1, 0], 0).filter((e) => e.kind === "scenario_component")).toEqual([]);
    expect(buildPostEditSideEntitiesAt(store(), [0, 0], [1, 0], 0).map((e) => e.id)).toEqual(["sc2"]);
    expect(buildPostEditSideEntitiesAt(store(), [1, 0], [0, 0], 0).map((e) => e.id)).toEqual(["sc2"]);
  });

  it("the side pick acts on a single element at once and asks which of several", () => {
    placeBoth();
    store().requestPostEditSidePick([0, 0], [1, 0], 0, "move");
    expect(store().postEditMoveRequest).toMatchObject({ kind: "scenario_component", id: "sc2" });
    expect(store().postEditEntityPickPrompt).toBeNull();

    store().takePostEditMoveRequest();
    addAt(side([0, 0], [1, 0]), "passage_condition");
    store().requestPostEditSidePick([0, 0], [1, 0], 0, "move");
    expect(store().postEditEntityPickPrompt).toEqual({ point: [0, 0], level: 0, purpose: "move", side: [1, 0] });
  });
});

describe("settings session of a scenario component (GitHub issue #1177)", () => {
  it("closing the panel by cancel drops the new component and every change made in it", () => {
    seedPostEdit();
    addAt(cell(0, 0), "node_event");
    const c = store().postEditDraftScenarioComponents[0];
    store().configurePostEditScenarioComponent("sc1", { ...c.settings, name: "A" });
    store().configurePostEditScenarioComponent("sc1", { ...c.settings, name: "B" });
    store().endPostEditScenarioComponentEdit("cancel");
    expect(store().postEditCommands).toEqual([]);
    expect(store().postEditDraftScenarioComponents).toEqual([]);
  });

  it("confirming a new component folds all changes into its add record", () => {
    seedPostEdit();
    addAt(cell(0, 0), "node_event");
    const c = store().postEditDraftScenarioComponents[0];
    store().configurePostEditScenarioComponent("sc1", { ...c.settings, name: "A" });
    store().configurePostEditScenarioComponent("sc1", { ...c.settings, name: "B" });
    store().endPostEditScenarioComponentEdit("done");
    expect(store().postEditCommands).toMatchObject([{ kind: "addScenarioComponent", id: "sc1", component: { settings: { name: "B" } } }]);
    expect(store().postEditDraftScenarioComponents[0].settings.name).toBe("B");
  });

  it("an existing component: confirm gives one configure record, cancel restores the log", () => {
    seedPostEdit();
    addAt(cell(0, 0), "node_event");
    store().endPostEditScenarioComponentEdit("done");
    const logBefore = store().postEditCommands;
    const c = store().postEditDraftScenarioComponents[0];

    store().openPostEditScenarioComponentPanel("sc1");
    store().configurePostEditScenarioComponent("sc1", { ...c.settings, name: "A" });
    store().configurePostEditScenarioComponent("sc1", { ...c.settings, name: "B" });
    store().endPostEditScenarioComponentEdit("done");
    expect(store().postEditCommands).toHaveLength(logBefore.length + 1);
    expect(store().postEditCommands.at(-1)).toMatchObject({ kind: "configureScenarioComponent", from: { name: c.settings.name }, to: { name: "B" } });

    const afterConfirm = store().postEditCommands;
    store().openPostEditScenarioComponentPanel("sc1");
    store().configurePostEditScenarioComponent("sc1", { ...c.settings, name: "C" });
    store().endPostEditScenarioComponentEdit("cancel");
    expect(store().postEditCommands).toEqual(afterConfirm);
  });
});

describe("scenario component change labels (GitHub issue #1177)", () => {
  it("titles by kind, coordinates and a warning for settings that cannot be applied", () => {
    seedPostEdit();
    addAt(side([0, 0], [1, 0]), "passage_condition");
    const c = store().postEditDraftScenarioComponents[0];
    store().configurePostEditScenarioComponent("sc1", { ...c.settings, condition: { type: "compare", variable: NO_VARIABLE, op: "ge", value: 1 } });
    const label = postEditCommandLabel(store().postEditCommands.at(-1)!, new Map(), false);
    expect(label.action).toMatch(/passage condition/i);
    expect(label.bubbles).toHaveLength(2);
    expect(label.showArrow).toBe(true);
    expect(label.rowHighlight).toMatchObject({ kind: "link", highlightStyle: "one_way" });
    expect(label.warning).toBeTruthy();
    const cellLabel = postEditCommandLabel({ kind: "removeScenarioComponent", id: "sc9", componentKind: "node_event", from: cell(1, 1) }, new Map(), false);
    expect(cellLabel.action).toMatch(/node event/i);
    expect(cellLabel.bubbles).toHaveLength(1);
    expect(cellLabel.warning).toBeUndefined();
  });
});

describe("moving a passage element onto a wall (GitHub issue #1177)", () => {
  it("opens the wall with its own command, then moves the element into the new passage", () => {
    seedPostEdit({ nodes: [node(0, 0, 0), node(1, 1, 0), node(2, 2, 0)], edges: [{ from: 0, to: 1, kind: "basic" }] });
    addAt(side([0, 0], [1, 0]), "passage_event");
    const before = store().postEditCommands.length;
    store().movePostEditScenarioComponent("sc1", side([1, 0], [2, 0]));
    const added = store().postEditCommands.slice(before);
    expect(added.map((c) => c.kind)).toEqual(["setEdgePair", "moveScenarioComponent"]);
    expect(added[0]).toMatchObject({ aToB: { kind: "basic" }, bToA: { kind: "basic" } });
    // The opening is a related change of the move: both carry the same group key, the move heads it.
    expect(groupKeyOf(added[0])).toBeDefined();
    expect(groupKeyOf(added[1])).toBe(groupKeyOf(added[0]));
    expect(isGroupHead(added[1])).toBe(true);
    expect(isGroupHead(added[0])).toBe(false);
    // Deleting the move takes the opening with it.
    const moveIndex = store().postEditCommands.length - 1;
    expect(affectedIndicesForDelete(store().postEditCommands, moveIndex)).toEqual(new Set([moveIndex - 1, moveIndex]));
    expect(store().postEditDraftScenarioComponents.map((c) => c.id)).toEqual(["sc1"]);
  });
});

describe("place tool choices (GitHub issue #1177)", () => {
  it("adding an element over a wall opens the wall first, and a marker is placed once", () => {
    seedPostEdit({ edges: [] });
    store().openPostEditScenarioPlacePrompt(side([0, 0], [1, 0]));
    store().choosePostEditScenarioKind("passage_event");
    expect(store().postEditCommands.map((c) => c.kind)).toEqual(["setEdgePair", "addScenarioComponent"]);
    const [opening, add] = store().postEditCommands;
    expect(groupKeyOf(opening)).toBe(groupKeyOf(add));
    expect(isGroupHead(add)).toBe(true);
    store().endPostEditScenarioComponentEdit("cancel");
    expect(store().postEditCommands).toEqual([]);

    store().openPostEditScenarioPlacePrompt(cell(1, 0));
    store().choosePostEditMarker("finish");
    expect(store().postEditDerived?.meta.finish).not.toBeNull();
    const count = store().postEditCommands.length;
    store().openPostEditScenarioPlacePrompt(cell(0, 0));
    store().choosePostEditMarker("finish");
    expect(store().postEditCommands).toHaveLength(count);
  });
});

describe("variable records and removal groups (GitHub issue #1177)", () => {
  it("edits of a variable made in one panel session fold into its add record, then into one reconfigure", () => {
    seedPostEdit();
    const id = store().addPostEditScenarioVariable()!;
    store().patchPostEditScenarioVariable(id, { name: "Coins" });
    store().patchPostEditScenarioVariable(id, { initial: 5 });
    expect(store().postEditCommands).toMatchObject([{ kind: "addScenarioVariable", variable: { name: "Coins", initial: 5 } }]);
    store().endPostEditScenarioVariableEdit();

    store().patchPostEditScenarioVariable(id, { name: "Gold" });
    store().patchPostEditScenarioVariable(id, { initial: 7 });
    expect(store().postEditCommands).toMatchObject([{ kind: "addScenarioVariable" }, { kind: "patchScenarioVariable", from: { name: "Coins", initial: 5 }, to: { name: "Gold", initial: 7 } }]);
    store().patchPostEditScenarioVariable(id, { name: "Coins", initial: 5 });
    expect(store().postEditCommands).toHaveLength(1);
    store().endPostEditScenarioVariableEdit();
  });

  it("the cross of the edit panel takes the edits back, a new variable included; Confirm keeps one record", () => {
    seedPostEdit();
    store().endPostEditScenarioVariableEdit();
    const id = store().addPostEditScenarioVariable()!;
    store().editPostEditScenarioVariable(id);
    store().patchPostEditScenarioVariable(id, { name: "Coins" });
    store().endPostEditScenarioVariableEdit("cancel");
    expect(store().postEditCommands).toEqual([]);

    const kept = store().addPostEditScenarioVariable()!;
    store().patchPostEditScenarioVariable(kept, { name: "Gold" });
    store().endPostEditScenarioVariableEdit("done");
    store().editPostEditScenarioVariable(kept);
    store().patchPostEditScenarioVariable(kept, { initial: 9 });
    store().endPostEditScenarioVariableEdit("cancel");
    expect(store().postEditCommands).toMatchObject([{ kind: "addScenarioVariable", variable: { name: "Gold", initial: 0 } }]);
  });

  it("hovering a variable lights the elements that read it", () => {
    seedPostEdit();
    const v = store().addPostEditScenarioVariable()!;
    addAt(cell(0, 0), "node_event");
    addAt(side([0, 0], [1, 0]), "passage_event");
    store().configurePostEditScenarioComponent("sc1", { ...store().postEditDraftScenarioComponents[0].settings, event: { variable: v, delta: 1, apply: "every_visit" } });
    const users = store().postEditDraftScenarioComponents.filter((c) => settingsUseVariable(c.settings, v));
    expect(postEditVariableUsage(store().postEditDraftScenarioComponents, v)).toEqual({ total: 1, nodeEvents: 1, passageEvents: 0, passageConditions: 0 });
    expect(hoverOfPostEditComponents(users)).toMatchObject({ kind: "group", items: [{ kind: "point", point: [0, 0] }] });
    expect(hoverOfPostEditComponents([])).toBeNull();
  });

  it("removing a variable is one group: removed elements, cut conditions and the removal", () => {
    seedPostEdit();
    const v = store().addPostEditScenarioVariable()!;
    const w = store().addPostEditScenarioVariable()!;
    addAt(cell(0, 0), "node_event");
    store().configurePostEditScenarioComponent("sc1", { ...store().postEditDraftScenarioComponents[0].settings, event: { variable: v, delta: 1, apply: "every_visit" } });
    addAt(side([0, 0], [1, 0]), "passage_condition");
    const cond = store().postEditDraftScenarioComponents[1];
    store().configurePostEditScenarioComponent("sc2", { ...cond.settings, condition: { type: "all", children: [
      { type: "compare", variable: v, op: "ge", value: 1 }, { type: "compare", variable: w, op: "ge", value: 1 },
    ] } });
    const before = store().postEditCommands.length;
    store().removePostEditScenarioVariable(v);
    const added = store().postEditCommands.slice(before);
    expect(added.map((c) => c.kind)).toEqual(["removeScenarioComponent", "configureScenarioComponent", "removeScenarioVariable"]);
    expect(added.slice(0, 2).every((c) => (c as { group?: string }).group === `variable:${v}`)).toBe(true);
    expect(store().postEditDraftScenarioComponents.map((c) => c.id)).toEqual(["sc2"]);
    expect(store().postEditDraftScenarioComponents[0].settings.condition).toEqual({ type: "all", children: [{ type: "compare", variable: w, op: "ge", value: 1 }] });

    // Deleting the head takes the group; deleting the creation of c1 only shrinks it.
    const head = store().postEditCommands.length - 1;
    expect(affectedIndicesForDelete(store().postEditCommands, head)).toEqual(new Set([head - 2, head - 1, head]));
    const createC1 = store().postEditCommands.findIndex((c) => c.kind === "addScenarioComponent" && c.id === "sc1");
    const hit = affectedIndicesForDelete(store().postEditCommands, createC1)!;
    expect(hit.has(head)).toBe(false);
    expect(hit.has(head - 2)).toBe(true);
    expect(hit.has(head - 1)).toBe(false);
  });
});
