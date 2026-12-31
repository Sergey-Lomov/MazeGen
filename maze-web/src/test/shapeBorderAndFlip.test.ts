import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  RECTANGLE_TYPE_ID, borderOffset, offsetOutline, shapeBox, validateRectangleData,
  type RectangleData,
} from "../composition/shapeData";
import { draggedHandleId, moveShapeHandle } from "../composition/shapeEdit";
import { useMazeStore } from "../store/mazeStore";

const { CompositionShapeController } = await import("../pixi/imageExport/CompositionShapeController");

const square = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }];

beforeEach(() => useMazeStore.setState({ openCard: "compositions", compositionTool: null, autoCompositions: false } as never));
afterEach(() => useMazeStore.setState({ openCard: "generation" } as never));

describe("shape border position (GitHub issue #1102)", () => {
  it("defaults to the centre and reads leniently", () => {
    expect(validateRectangleData({}, "d").borderPosition).toBe("center");
    expect(validateRectangleData({ borderPosition: "outside" }, "d").borderPosition).toBe("outside");
    expect(validateRectangleData({ borderPosition: "sideways" }, "d").borderPosition).toBe("center");
  });

  it("moves the border's centre line out or in by half its width", () => {
    expect(borderOffset({ strokeWidth: 4, borderPosition: "center" })).toBe(0);
    expect(borderOffset({ strokeWidth: 4, borderPosition: "outside" })).toBe(2);
    expect(borderOffset({ strokeWidth: 4, borderPosition: "inside" })).toBe(-2);
  });

  it("offsets a polygon outward and inward whichever way it winds", () => {
    const out = offsetOutline(square, 1);
    expect(out[0]).toEqual({ x: -1, y: -1 });
    expect(out[2]).toEqual({ x: 11, y: 11 });
    const inner = offsetOutline([...square].reverse(), -1);
    expect(inner.map((p) => p.x).sort((a, b) => a - b)).toEqual([1, 1, 9, 9]);
    expect(offsetOutline(square, 0)).toEqual(square);
  });

  it("boxes a shape by where its border reaches", () => {
    const rect: RectangleData = { ...validateRectangleData({}, "d"), x: 0, y: 0, width: 10, height: 10, strokeWidth: 4 };
    expect(shapeBox(RECTANGLE_TYPE_ID, rect)).toEqual({ minX: -2, minY: -2, maxX: 12, maxY: 12 });
    expect(shapeBox(RECTANGLE_TYPE_ID, { ...rect, borderPosition: "outside" })).toEqual({ minX: -4, minY: -4, maxX: 14, maxY: 14 });
    expect(shapeBox(RECTANGLE_TYPE_ID, { ...rect, borderPosition: "inside" })).toEqual({ minX: 0, minY: 0, maxX: 10, maxY: 10 });
  });
});

describe("rectangle corner drag past the opposite side", () => {
  const rect = (): RectangleData => ({ ...validateRectangleData({}, "d"), x: 0, y: 0, width: 10, height: 10 });

  it("names the corner the pointer holds after it crossed the fixed corner", () => {
    expect(draggedHandleId(RECTANGLE_TYPE_ID, rect(), "corner2", { x: 20, y: 20 })).toBe("corner2");
    expect(draggedHandleId(RECTANGLE_TYPE_ID, rect(), "corner2", { x: -5, y: 20 })).toBe("corner3");
    expect(draggedHandleId(RECTANGLE_TYPE_ID, rect(), "corner2", { x: 20, y: -5 })).toBe("corner1");
    expect(draggedHandleId(RECTANGLE_TYPE_ID, rect(), "corner2", { x: -5, y: -5 })).toBe("corner0");
    expect(draggedHandleId("circle", rect(), "rim", { x: 0, y: 0 })).toBe("rim");
  });

  it("grows the other way when dragged through, keeping the opposite corner still", () => {
    useMazeStore.setState({
      openCard: "compositions",
      compositions: [{ id: "c", name: "C", elements: [{ id: "e", type: RECTANGLE_TYPE_ID, name: "R", visible: true, locked: false, rotation: 0, data: { ...rect(), width: 100, height: 100 } }] }],
      activeCompositionId: "c",
      selectedCompositionElementId: "e",
    } as never);
    const viewport = { x: 0, y: 0, scale: { x: 1, y: 1 } } as never;
    const controller = new CompositionShapeController(() => viewport, { start: () => {}, move: () => {}, end: () => {} });
    const data = () => useMazeStore.getState().compositions[0].elements[0].data as RectangleData;
    controller.onPointerDown(100, 100, 0);
    controller.onPointerMove(-30, 50);
    expect([data().x, data().y, data().width, data().height]).toEqual([-30, 0, 30, 50]);
    controller.onPointerMove(-60, -40);
    expect([data().x, data().y, data().width, data().height]).toEqual([-60, -40, 60, 40]);
    controller.onPointerMove(160, 120);
    expect([data().x, data().y, data().width, data().height]).toEqual([0, 0, 160, 120]);
    controller.onPointerUp();
  });

  it("matches moveShapeHandle for a drag that never crosses", () => {
    const moved = moveShapeHandle(RECTANGLE_TYPE_ID, rect(), "corner2", { x: 30, y: 20 }) as RectangleData;
    expect([moved.width, moved.height]).toEqual([30, 20]);
  });
});
