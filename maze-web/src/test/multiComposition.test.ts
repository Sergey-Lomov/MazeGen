import { beforeEach, describe, expect, it } from "vitest";
import { useMazeStore } from "../store/mazeStore";
import { defaultCompositionState, compositionTransientUi } from "../store/slices/compositionSlice";
import { MAZE_AREA_TYPE_ID } from "../composition/mazeAreaData";
import { TEXT_TYPE } from "../composition/elementTypes";

const store = () => useMazeStore.getState();
const ids = () => store().compositions.map((c) => c.id);

describe("multiple compositions (GitHub issue #1105)", () => {
  beforeEach(() => {
    useMazeStore.setState({ ...defaultCompositionState(), ...compositionTransientUi });
  });

  it("adds an empty composition and makes it active", () => {
    store().addComposition();
    expect(ids()).toEqual(["composition_1", "composition_2"]);
    expect(store().activeCompositionId).toBe("composition_2");
    expect(store().nextCompositionNumber).toBe(3);
  });

  it("renames with trimming and ignores a blank name", () => {
    store().renameComposition("composition_1", "  Cover  ");
    expect(store().compositions[0].name).toBe("Cover");
    store().renameComposition("composition_1", "   ");
    expect(store().compositions[0].name).toBe("Cover");
  });

  it("reorders with a clamped index", () => {
    store().addComposition();
    store().addComposition();
    store().moveComposition("composition_3", 0);
    expect(ids()).toEqual(["composition_3", "composition_1", "composition_2"]);
    store().moveComposition("composition_3", 99);
    expect(ids()).toEqual(["composition_1", "composition_2", "composition_3"]);
  });

  it("never removes the last composition and moves the active one to a neighbour", () => {
    store().removeComposition("composition_1");
    expect(ids()).toEqual(["composition_1"]);
    store().addComposition();
    store().removeComposition("composition_2");
    expect(store().activeCompositionId).toBe("composition_1");
    store().addComposition();
    store().removeComposition("composition_1");
    expect(store().activeCompositionId).toBe("composition_3");
  });

  it("duplicates with every element under new ids, right after the original, and activates the copy", () => {
    store().addCompositionElement(TEXT_TYPE.id);
    store().addCompositionElement(TEXT_TYPE.id);
    store().addComposition();
    store().duplicateComposition("composition_1");
    expect(ids()).toEqual(["composition_1", "composition_3", "composition_2"]);
    const [original, copy] = store().compositions;
    expect(copy.elements.map((e) => e.type)).toEqual(original.elements.map((e) => e.type));
    const all = store().compositions.flatMap((c) => c.elements.map((e) => e.id));
    expect(new Set(all).size).toBe(all.length);
    expect(store().activeCompositionId).toBe("composition_3");
    expect(store().nextElementNumber).toBe(5);
  });

  it("switching drops the element selection", () => {
    store().addCompositionElement(TEXT_TYPE.id);
    store().addComposition();
    expect(store().selectedCompositionElementId).toBeNull();
    store().addCompositionElement(TEXT_TYPE.id);
    store().setActiveComposition("composition_1");
    expect(store().selectedCompositionElementId).toBeNull();
  });

  it("activating a composition shows the floor of its first maze area", () => {
    store().addFloor();
    const [first, second] = store().floors;
    useMazeStore.setState({ ...defaultCompositionState([first]), autoCompositions: false, ...compositionTransientUi });
    store().addComposition();
    store().addCompositionElement(MAZE_AREA_TYPE_ID, { data: { floorId: second.id, area: null, offset: { x: 0, y: 0 } } });
    store().setActiveComposition("composition_1");
    expect(store().activeFloorId).toBe(first.id);
    store().setActiveComposition("composition_2");
    expect(store().activeFloorId).toBe(second.id);
  });
});

describe("composition lock while an element is edited (GitHub issue #1105)", () => {
  beforeEach(() => {
    useMazeStore.setState({ ...defaultCompositionState(), ...compositionTransientUi });
    store().addCompositionElement(TEXT_TYPE.id);
    store().addComposition();
    store().setActiveComposition("composition_1");
    store().startCompositionElementEdit("element_1");
  });

  it("keeps the active composition while an edit is open", () => {
    store().setActiveComposition("composition_2");
    store().addComposition();
    store().duplicateComposition("composition_1");
    expect(store().nextCompositionNumber).toBe(3);
    store().removeComposition("composition_1");
    expect(store().activeCompositionId).toBe("composition_1");
    expect(ids()).toEqual(["composition_1", "composition_2"]);
  });

  it("still removes an inactive composition, and switches again once the edit ends", () => {
    store().removeComposition("composition_2");
    expect(ids()).toEqual(["composition_1"]);
    store().addComposition();
    expect(ids()).toEqual(["composition_1"]);
    store().endCompositionElementEdit();
    store().addComposition();
    store().setActiveComposition("composition_1");
    store().setActiveComposition("composition_3");
    expect(store().activeCompositionId).toBe("composition_3");
  });
});
