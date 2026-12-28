import { describe, expect, it } from "vitest";
import { teleportAvoidanceOf } from "../pixi/editorMarkerLayout";

describe("teleportAvoidanceOf (GitHub issue #1172)", () => {
  it("keeps connectors clear of start, finish, vertical and scenario event markers alike", () => {
    const layout = {
      markers: [{ pos: [1, 1] }, { pos: [2, 2] }],
      verticalMarkers: [{ pos: [3, 3] }],
      eventMarkers: [{ pos: [4, 4] }, { pos: [5, 5] }],
    } as unknown as Parameters<typeof teleportAvoidanceOf>[0];
    expect(teleportAvoidanceOf(layout)).toEqual([[1, 1], [2, 2], [4, 4], [5, 5], [3, 3]]);
  });

  it("is empty for a canvas with nothing to avoid", () => {
    expect(teleportAvoidanceOf({ markers: [], verticalMarkers: [], eventMarkers: [] })).toEqual([]);
  });
});
