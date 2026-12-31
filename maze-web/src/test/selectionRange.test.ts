import { describe, expect, it } from "vitest";
import { nextSelection } from "../components/selectionRange";

const order = ["a", "b", "c", "d", "e"];
const none = { range: false, toggle: false };
const start = { ids: ["b"], anchor: "b" };

describe("nextSelection (file manager semantics)", () => {
  it("a plain click selects only the clicked item", () => {
    expect(nextSelection(order, { ids: ["a", "c"], anchor: "c" }, "d", none)).toEqual({ ids: ["d"], anchor: "d" });
  });
  it("ctrl toggles only the clicked item and moves the anchor", () => {
    const added = nextSelection(order, start, "d", { range: false, toggle: true });
    expect(added).toEqual({ ids: ["b", "d"], anchor: "d" });
    expect(nextSelection(order, added, "b", { range: false, toggle: true })).toEqual({ ids: ["d"], anchor: "b" });
  });
  it("shift selects from the anchor to the clicked item in either direction, keeping the anchor", () => {
    expect(nextSelection(order, start, "d", { range: true, toggle: false })).toEqual({ ids: ["b", "c", "d"], anchor: "b" });
    expect(nextSelection(order, { ids: ["d"], anchor: "d" }, "b", { range: true, toggle: false })).toEqual({ ids: ["b", "c", "d"], anchor: "d" });
  });
  it("ctrl+shift adds the range to the selection", () => {
    expect(nextSelection(order, { ids: ["a", "d"], anchor: "d" }, "e", { range: true, toggle: true }).ids).toEqual(["a", "d", "e"]);
  });
});
