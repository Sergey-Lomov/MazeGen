import { describe, expect, it } from "vitest";
import { autoFloorCompositions, matchesAutoCompositions, wholeFloorOf } from "../composition/floorCompositions";
import { defaultCompositionState } from "../store/slices/compositionSlice";
import { MAZE_AREA_TYPE_ID } from "../composition/mazeAreaData";
import { GRID_TYPE_ID } from "../composition/gridData";

const floors = [{ id: "f1", title: "Ground" }, { id: "f2", title: "Attic" }];
const base = () => defaultCompositionState(floors);

describe("autoFloorCompositions", () => {
  it("makes one whole-floor composition per floor, numbered from the counters", () => {
    const s = base();
    expect(s.compositions.map((c) => [c.id, c.name, wholeFloorOf(c)])).toEqual([["composition_1", "Ground", "f1"], ["composition_2", "Attic", "f2"]]);
    expect(s.compositions.map((c) => c.elements.map((e) => e.id))).toEqual([["element_1", "element_2"], ["element_3", "element_4"]]);
    expect([s.nextCompositionNumber, s.nextElementNumber, s.activeCompositionId]).toEqual([3, 5, "composition_1"]);
  });

  it("puts a grid element under the floor's area in every composition it makes", () => {
    for (const c of base().compositions) {
      expect(c.elements.map((e) => e.type)).toEqual([GRID_TYPE_ID, MAZE_AREA_TYPE_ID]);
      expect(c.elements[0]).toMatchObject({ visible: true, locked: false, data: { offset: { x: 0, y: 0 } } });
    }
  });

  it("gives a composition that has only the area (made before the grid element) one, and keeps an edited grid", () => {
    const s = base();
    const legacy = { ...s, compositions: [{ ...s.compositions[0], elements: [s.compositions[0].elements[1]] }, s.compositions[1]] };
    expect(wholeFloorOf(legacy.compositions[0])).toBe("f1");
    expect(matchesAutoCompositions(legacy, floors)).toBe(false);
    const fixed = autoFloorCompositions(legacy, floors);
    expect(fixed.compositions[0].elements.map((e) => e.type)).toEqual([GRID_TYPE_ID, MAZE_AREA_TYPE_ID]);
    expect(fixed.compositions[0].elements[0].id).toBe("element_5");
    const moved = { ...s, compositions: [{ ...s.compositions[0], elements: [{ ...s.compositions[0].elements[0], data: { offset: { x: 3, y: 4 } } }, s.compositions[0].elements[1]] }, s.compositions[1]] };
    expect(autoFloorCompositions(moved, floors)).toBe(moved);
  });

  it("makes one area per enclosed part of a floor that has several, each at its place, and one whole area otherwise", () => {
    const withParts = [{ id: "f1", title: "Floor 1", parts: [{ index: 3, part: 1 }, { index: 5, part: 2 }] }, { id: "f2", title: "Attic", parts: [{ index: 0, part: 1 }] }];
    const s = autoFloorCompositions({ compositions: [], activeCompositionId: "", nextCompositionNumber: 1, nextElementNumber: 1 }, withParts);
    const [parted, single] = s.compositions;
    expect(parted.elements.map((e) => e.type)).toEqual([GRID_TYPE_ID, MAZE_AREA_TYPE_ID, MAZE_AREA_TYPE_ID]);
    expect(parted.elements.slice(1).map((e) => [e.name, (e.data as { area: number | null }).area, (e.data as { offset: unknown }).offset])).toEqual([
      ["Floor 1. Face 1", 3, { x: 0, y: 0 }], ["Floor 1. Face 2", 5, { x: 0, y: 0 }],
    ]);
    expect(single.elements.map((e) => (e.data as { area?: number | null }).area)).toEqual([undefined, null]);
    expect(autoFloorCompositions(s, withParts)).toBe(s);
    // The parts changed (the field was edited): the composition keeps its id and takes the new areas.
    const whole = autoFloorCompositions(s, [{ id: "f1", title: "Floor 1" }, withParts[1]]);
    expect(whole.compositions[0].id).toBe(parted.id);
    expect(whole.compositions[0].elements.map((e) => (e.data as { area?: number | null }).area)).toEqual([undefined, null]);
  });

  it("returns the same state when nothing changes, so matching is detected", () => {
    const s = base();
    expect(autoFloorCompositions(s, floors)).toBe(s);
    expect(matchesAutoCompositions(s, floors)).toBe(true);
  });

  it("keeps the ids of surviving floors on rename and reorder, and adds new ones after the counters", () => {
    const s = base();
    const next = autoFloorCompositions(s, [{ id: "f2", title: "Roof" }, { id: "f1", title: "Ground" }, { id: "f3", title: "Cellar" }]);
    expect(next.compositions.map((c) => [c.id, c.name])).toEqual([["composition_2", "Roof"], ["composition_1", "Ground"], ["composition_3", "Cellar"]]);
    expect(next.compositions[0].elements[1]).toMatchObject({ id: "element_4", name: "Roof" });
    expect(next.compositions[1]).toBe(s.compositions[0]);
    expect([next.nextCompositionNumber, next.nextElementNumber]).toEqual([4, 7]);
  });

  it("moves the active composition to the first one when its floor is gone", () => {
    const s = { ...base(), activeCompositionId: "composition_2" };
    expect(autoFloorCompositions(s, [floors[0]]).activeCompositionId).toBe("composition_1");
  });

  it("does not match user compositions, and replaces them", () => {
    const s = base();
    const custom = { ...s, compositions: [{ ...s.compositions[0], elements: [] }, s.compositions[1]] };
    expect(wholeFloorOf(custom.compositions[0])).toBeNull();
    expect(matchesAutoCompositions(custom, floors)).toBe(false);
    const fixed = autoFloorCompositions(custom, floors);
    expect(fixed.compositions.map((c) => wholeFloorOf(c))).toEqual(["f1", "f2"]);
    expect(fixed.compositions[1]).toBe(s.compositions[1]);
  });

  it("does not treat a part of a floor, or a moved area, as the whole floor", () => {
    const [c] = base().compositions;
    const el = c.elements[1];
    const withData = (data: object) => ({ ...c, elements: [{ ...el, type: MAZE_AREA_TYPE_ID, data }] });
    expect(wholeFloorOf(withData({ floorId: "f1", area: 0, offset: { x: 0, y: 0 } }))).toBeNull();
    expect(wholeFloorOf(withData({ floorId: "f1", area: null, offset: { x: 5, y: 0 } }))).toBeNull();
  });
});
