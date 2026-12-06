import { describe, expect, it } from "vitest";
import { autoFloorCompositions, matchesAutoCompositions, wholeFloorOf } from "../composition/floorCompositions";
import { defaultCompositionState } from "../store/slices/compositionSlice";
import { MAZE_AREA_TYPE_ID } from "../composition/mazeAreaData";

const floors = [{ id: "f1", title: "Ground" }, { id: "f2", title: "Attic" }];
const base = () => defaultCompositionState(floors);

describe("autoFloorCompositions", () => {
  it("makes one whole-floor composition per floor, numbered from the counters", () => {
    const s = base();
    expect(s.compositions.map((c) => [c.id, c.name, wholeFloorOf(c)])).toEqual([["composition_1", "Ground", "f1"], ["composition_2", "Attic", "f2"]]);
    expect(s.compositions.map((c) => c.elements[0].id)).toEqual(["element_1", "element_2"]);
    expect([s.nextCompositionNumber, s.nextElementNumber, s.activeCompositionId]).toEqual([3, 3, "composition_1"]);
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
    expect(next.compositions[0].elements[0]).toMatchObject({ id: "element_2", name: "Roof" });
    expect(next.compositions[1]).toBe(s.compositions[0]);
    expect([next.nextCompositionNumber, next.nextElementNumber]).toEqual([4, 4]);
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
    const el = c.elements[0];
    const withData = (data: object) => ({ ...c, elements: [{ ...el, type: MAZE_AREA_TYPE_ID, data }] });
    expect(wholeFloorOf(withData({ floorId: "f1", area: 0, offset: { x: 0, y: 0 } }))).toBeNull();
    expect(wholeFloorOf(withData({ floorId: "f1", area: null, offset: { x: 5, y: 0 } }))).toBeNull();
  });
});
