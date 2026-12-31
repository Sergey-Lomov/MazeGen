import { describe, expect, it } from "vitest";
import { areaFrameBox, areaFrameCorners, oppositeAreaCorner, resizedAreaFrame, MIN_AREA_FRAME_SIDE } from "../composition/mazeAreaFrame";
import { validateMazeAreaData } from "../composition/mazeAreaData";

const picture = { minX: 0, minY: 0, maxX: 100, maxY: 60 };
const data = { floorId: "f", area: null, offset: { x: 5, y: 7 } };

describe("maze area frame (GitHub issue #1104)", () => {
  it("is the picture's box without a frame size and sits on its centre with one", () => {
    expect(areaFrameBox(picture, undefined)).toEqual(picture);
    expect(areaFrameBox(picture, { width: 200, height: 100 })).toEqual({ minX: -50, minY: -20, maxX: 150, maxY: 80 });
  });

  it("names the corners clockwise from the top left and finds the opposite one", () => {
    expect(areaFrameCorners(picture).map((c) => c.id)).toEqual(["corner0", "corner1", "corner2", "corner3"]);
    expect(oppositeAreaCorner(picture, "corner0")).toEqual({ x: 100, y: 60 });
    expect(oppositeAreaCorner(picture, "corner3")).toEqual({ x: 100, y: 0 });
    expect(oppositeAreaCorner(picture, "nope")).toBeNull();
  });

  it("keeps the opposite corner and moves the offset by the shift of the frame's centre", () => {
    const frame = { minX: 5, minY: 7, maxX: 105, maxY: 67 };
    const next = resizedAreaFrame(data, frame, { x: 5, y: 7 }, { x: 205, y: 107 });
    expect(next.frame).toEqual({ width: 200, height: 100 });
    // The centre went from (55, 37) to (105, 57): the area follows it.
    expect(next.offset).toEqual({ x: 55, y: 27 });
  });

  it("clamps a side to the minimum, growing away from the fixed corner", () => {
    const frame = { minX: 5, minY: 7, maxX: 105, maxY: 67 };
    const next = resizedAreaFrame(data, frame, { x: 105, y: 67 }, { x: 105 - 1, y: -100 });
    expect(next.frame!.width).toBe(MIN_AREA_FRAME_SIDE);
    expect(next.frame!.height).toBe(167);
  });

  it("reads and validates the frame size", () => {
    expect(validateMazeAreaData({ ...data, frame: { width: 10, height: 20 } }, "d").frame).toEqual({ width: 10, height: 20 });
    expect(validateMazeAreaData(data, "d").frame).toBeUndefined();
    expect(() => validateMazeAreaData({ ...data, frame: { width: 0, height: 20 } }, "d")).toThrow();
  });
});

describe("maze area backdrop radius (GitHub issue #1122)", () => {
  const data = { floorId: "f", area: null, offset: { x: 0, y: 0 } };

  it("is optional, kept when valid and rejected when negative", () => {
    expect(validateMazeAreaData(data, "d").backdropRadius).toBeUndefined();
    expect(validateMazeAreaData({ ...data, backdropRadius: 2.5 }, "d").backdropRadius).toBe(2.5);
    expect(validateMazeAreaData({ ...data, backdropRadius: 0 }, "d").backdropRadius).toBe(0);
    expect(() => validateMazeAreaData({ ...data, backdropRadius: -1 }, "d")).toThrow();
  });
});
