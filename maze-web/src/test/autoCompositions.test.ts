import { beforeEach, describe, expect, it } from "vitest";
import { useMazeStore } from "../store/mazeStore";
import { defaultCompositionState, compositionTransientUi } from "../store/slices/compositionSlice";
import { wholeFloorOf } from "../composition/floorCompositions";
import { TEXT_TYPE } from "../composition/elementTypes";
import { editingCompositionElementId } from "./panelKit";

const store = () => useMazeStore.getState();

describe("auto compositions (GitHub issue #1106)", () => {
  beforeEach(() => {
    const first = store().floors[0];
    useMazeStore.setState({ ...defaultCompositionState([first]), ...compositionTransientUi, openCard: "compositions", panelStacks: {} });
  });

  it("is on for a new project with one composition per floor", () => {
    expect(store().autoCompositions).toBe(true);
    expect(store().compositions.map((c) => wholeFloorOf(c))).toEqual(store().floors.map((f) => f.id));
  });

  it("follows added, renamed and removed floors, keeping the ids of the compositions that stay", () => {
    const keptId = store().compositions[0].id;
    store().addFloor();
    expect(store().compositions).toHaveLength(2);
    expect(store().compositions.map((c) => wholeFloorOf(c))).toEqual(store().floors.map((f) => f.id));
    const [first, second] = store().floors;
    store().renameFloor(second.id, "Cellar");
    expect(store().compositions[1].name).toBe("Cellar");
    expect(store().compositions[1].elements[1].name).toBe("Cellar");
    store().removeFloor(first.id);
    expect(store().compositions).toHaveLength(1);
    expect(store().compositions[0].id).not.toBe(keptId);
    expect(store().activeCompositionId).toBe(store().compositions[0].id);
  });

  it("refuses every edit of compositions and elements while on", () => {
    const before = store().compositions;
    const id = before[0].elements[1].id;
    store().addComposition();
    store().addCompositionElement(TEXT_TYPE.id);
    store().renameComposition(before[0].id, "X");
    store().renameCompositionElement(id, "X");
    store().setCompositionElementVisible(id, false);
    store().setCompositionElementLocked(id, true);
    store().removeCompositionElement(id);
    store().duplicateComposition(before[0].id);
    store().removeComposition(before[0].id);
    store().startCompositionElementEdit(id);
    expect(store().compositions).toBe(before);
    expect(editingCompositionElementId()).toBeNull();
  });

  it("keeps the grid element's data editable while on, and survives the sync", () => {
    const grid = store().compositions[0].elements[0];
    store().startCompositionElementEdit(grid.id);
    expect(editingCompositionElementId()).toBe(grid.id);
    store().updateCompositionElementData(grid.id, { offset: { x: 6, y: 8 } });
    expect(store().compositions[0].elements[0].data).toEqual({ offset: { x: 6, y: 8 } });
    store().updateAutoCompositions();
    expect(store().compositions[0].elements[0].data).toEqual({ offset: { x: 6, y: 8 } });
    store().removeCompositionElement(grid.id);
    expect(store().compositions[0].elements).toHaveLength(2);
  });

  it("gives a composition the user creates no grid element", () => {
    store().setAutoCompositions(false);
    store().addComposition();
    expect(store().compositions.at(-1)!.elements).toEqual([]);
  });

  it("allows edits once off, and turning on replaces the compositions with the floors' ones", () => {
    store().setAutoCompositions(false);
    store().addComposition();
    store().addCompositionElement(TEXT_TYPE.id);
    expect(store().compositions).toHaveLength(2);
    store().setAutoCompositions(true);
    expect(store().compositions).toHaveLength(store().floors.length);
    expect(store().compositions.every((c) => wholeFloorOf(c) !== null)).toBe(true);
    expect(store().selectedCompositionElementId).toBeNull();
  });

  it("resets to the default composition only while off", () => {
    store().resetCompositions();
    expect(store().autoCompositions).toBe(true);
    store().setAutoCompositions(false);
    store().addFloor();
    store().addComposition();
    store().resetCompositions();
    expect(store().compositions.map((c) => wholeFloorOf(c))).toEqual(store().floors.map((f) => f.id));
    expect(store().autoCompositions).toBe(false);
  });
});
