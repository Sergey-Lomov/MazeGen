import { describe, expect, it } from "vitest";
import { resizeCorner } from "../composition/cornerResize";
import { moveShapeHandle } from "../composition/shapeEdit";
import { resizedAreaFrame } from "../composition/mazeAreaFrame";

const axes = { u: { x: 1, y: 0 }, v: { x: 0, y: 1 } };

describe("corner resize keys (GitHub issue #1120)", () => {
  it("returns the drag untouched with no key held", () => {
    const fixed = { x: 0, y: 0 };
    const to = { x: 7, y: 3 };
    expect(resizeCorner(fixed, { x: 5, y: 5 }, to, axes, 2, {})).toEqual({ fixed, to });
  });

  it("keeps the proportions on Ctrl, growing to the larger side and keeping the signs", () => {
    const r = resizeCorner({ x: 0, y: 0 }, { x: 5, y: 5 }, { x: 10, y: -4 }, axes, 2, { proportional: true });
    expect(r.fixed).toEqual({ x: 0, y: 0 });
    expect(r.to.x).toBeCloseTo(10);
    expect(r.to.y).toBeCloseTo(-5);
  });

  it("grows about the centre on Shift: the opposite corner mirrors the dragged one", () => {
    const r = resizeCorner({ x: 0, y: 0 }, { x: 5, y: 5 }, { x: 8, y: 7 }, axes, 1, { symmetric: true });
    expect(r.to).toEqual({ x: 8, y: 7 });
    expect(r.fixed).toEqual({ x: 2, y: 3 });
  });

  it("makes a rectangle a square on Ctrl and resizes it about its centre on Shift", () => {
    const rect = { type: "rectangle", x: 0, y: 0, width: 10, height: 4 } as never;
    const square = moveShapeHandle("rectangle", rect, "corner2", { x: 20, y: 6 }, { proportional: true }) as { width: number; height: number };
    expect(square.width).toBeCloseTo(square.height);
    const sym = moveShapeHandle("rectangle", rect, "corner2", { x: 9, y: 5 }, { symmetric: true }) as { x: number; y: number; width: number; height: number };
    expect(sym).toMatchObject({ x: 1, y: -1, width: 8, height: 6 });
  });

  it("scales a maze area's frame by its corner with the keys applied", () => {
    const data = { floorId: "f", area: null, offset: { x: 0, y: 0 } } as never;
    const frame = { minX: 0, minY: 0, maxX: 20, maxY: 10 };
    const r = resizedAreaFrame(data, frame, { x: 0, y: 0 }, { x: 30, y: 10 }, { proportional: true }) as { frame: { width: number; height: number } };
    expect(r.frame.width / r.frame.height).toBeCloseTo(2);
    const s = resizedAreaFrame(data, frame, { x: 0, y: 0 }, { x: 14, y: 8 }, { symmetric: true }) as { frame: { width: number; height: number }; offset: { x: number; y: number } };
    expect(s.frame).toEqual({ width: 8, height: 6 });
    expect(s.offset).toEqual({ x: 0, y: 0 });
  });
});
