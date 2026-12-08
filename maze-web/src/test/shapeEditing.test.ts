import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resolveElementType } from "../composition/elementTypes";
import {
  CIRCLE_TYPE_ID, CURVE_TYPE_ID, LINE_TYPE_ID, POLYGON_TYPE_ID, RECTANGLE_TYPE_ID, REGULAR_POLYGON_TYPE_ID, SHAPE_TYPE_IDS,
  defaultLineData, shapeBox, validatePolygonData, validateRectangleData, validateRegularPolygonData,
  type LineData, type PolygonData, type RectangleData, type ShapeData,
} from "../composition/shapeData";
import { TEXT_TYPE_ID, defaultTextData, textFrameCorners, type TextData } from "../composition/textData";
import { MAZE_AREA_TYPE_ID, type MazeAreaData } from "../composition/mazeAreaData";
import {
  draggedHandleId, handleAligned, insertShapePoint, moveShapeHandle, removeShapePoint, shapeGuide, shapeHandleGuides, shapeHandles, shapeHit, translateShape,
} from "../composition/shapeEdit";
import { pathInMode } from "../domain/renderers/connectorPathEdit";
import { useMazeStore } from "../store/mazeStore";

const { CompositionShapeController, selectedEditableShape } = await import("../pixi/imageExport/CompositionShapeController");
const { elementFrame } = await import("../pixi/imageExport/compositionBounds");

beforeEach(() => useMazeStore.setState({ autoCompositions: false, compositionListOnTop: true } as never));
afterEach(() => useMazeStore.setState({ compositionListOnTop: false } as never));

/** A test builder: the line data in `mode`, a curve with smooth controls made by the shared path helper. */
function setLineMode(d: LineData, mode: LineData["mode"]): LineData {
  const { controls: _controls, ...rest } = d;
  const path = pathInMode({ mode: d.mode, nodes: d.nodes, ...(d.controls && { controls: d.controls }) }, mode);
  return { ...rest, mode, nodes: path.nodes, ...(path.controls && { controls: path.controls }) };
}

describe("shape canvas editing (GitHub issue #1102)", () => {
  const rect = (): RectangleData => ({ ...validateRectangleData({}, "d"), x: 0, y: 0, width: 10, height: 10 });

  it("lists the key points of every shape type", () => {
    const ids = (type: string) => shapeHandles(type, resolveElementType(type)!.createData(1) as ShapeData).map((h) => h.id);
    expect(ids(LINE_TYPE_ID)).toEqual(["p0", "p1"]);
    expect(ids(CIRCLE_TYPE_ID)).toEqual(["center", "rim"]);
    expect(ids(RECTANGLE_TYPE_ID)).toEqual(["corner0", "corner1", "corner2", "corner3"]);
    expect(ids(REGULAR_POLYGON_TYPE_ID)).toEqual(["center", "vertex"]);
    expect(ids(POLYGON_TYPE_ID)).toEqual(["vertex0", "vertex1", "vertex2"]);
  });

  it("has a guide line for every shape, open for a line", () => {
    for (const id of SHAPE_TYPE_IDS) {
      const guide = shapeGuide(id, resolveElementType(id)!.createData(1) as ShapeData)!;
      expect(guide.path.length).toBeGreaterThanOrEqual(2);
      expect(guide.closed).toBe(id !== LINE_TYPE_ID && id !== CURVE_TYPE_ID);
    }
  });

  it("has no frame for a shape", () => {
    const element = { id: "e", type: RECTANGLE_TYPE_ID, name: "R", visible: true, locked: false, data: rect() };
    expect(elementFrame(element, {} as never, () => ({}) as never)).toBeNull();
  });

  it("moves a rectangle corner against the opposite one and keeps a size", () => {
    const moved = moveShapeHandle(RECTANGLE_TYPE_ID, rect(), "corner2", { x: 30, y: 20 }) as RectangleData;
    expect([moved.x, moved.y, moved.width, moved.height]).toEqual([0, 0, 30, 20]);
    const flipped = moveShapeHandle(RECTANGLE_TYPE_ID, rect(), "corner2", { x: -5, y: -5 }) as RectangleData;
    expect([flipped.x, flipped.y, flipped.width, flipped.height]).toEqual([-5, -5, 5, 5]);
    const tiny = moveShapeHandle(RECTANGLE_TYPE_ID, rect(), "corner0", { x: 10, y: 10 }) as RectangleData;
    expect(tiny.width).toBe(1);
    expect(tiny.height).toBe(1);
  });

  it("sets a circle's radius and a regular polygon's radius and turn from the dragged point", () => {
    const circle = { ...(resolveElementType(CIRCLE_TYPE_ID)!.createData(1) as object), cx: 0, cy: 0, radius: 5 } as ShapeData;
    expect((moveShapeHandle(CIRCLE_TYPE_ID, circle, "rim", { x: 0, y: 7 }) as { radius: number }).radius).toBeCloseTo(7);
    const regular = { ...validateRegularPolygonData({}, "d"), cx: 0, cy: 0, radius: 5, rotation: 0 };
    const up = moveShapeHandle(REGULAR_POLYGON_TYPE_ID, regular, "vertex", { x: 0, y: -9 }) as { radius: number; rotation: number };
    expect(up.radius).toBeCloseTo(9);
    expect(up.rotation).toBeCloseTo(0);
    const right = moveShapeHandle(REGULAR_POLYGON_TYPE_ID, regular, "vertex", { x: 4, y: 0 }) as { radius: number; rotation: number };
    expect(right.rotation).toBeCloseTo(90);
    const moved = moveShapeHandle(REGULAR_POLYGON_TYPE_ID, regular, "center", { x: 3, y: 4 }) as { cx: number; cy: number };
    expect([moved.cx, moved.cy]).toEqual([3, 4]);
  });

  it("translates every shape type whole", () => {
    for (const id of SHAPE_TYPE_IDS) {
      const data = resolveElementType(id)!.createData(1) as ShapeData;
      const before = shapeBox(id, data)!;
      const after = shapeBox(id, translateShape(id, data, 5, -3))!;
      expect(after.minX).toBeCloseTo(before.minX + 5);
      expect(after.maxY).toBeCloseTo(before.maxY - 3);
    }
  });

  it("hits on a line or outline within the tolerance, and inside a closed shape", () => {
    const r = rect();
    expect(shapeHit(RECTANGLE_TYPE_ID, r, { x: 5, y: 5 }, 1)).toBe(true);
    expect(shapeHit(RECTANGLE_TYPE_ID, r, { x: 10.5, y: 5 }, 1)).toBe(true);
    expect(shapeHit(RECTANGLE_TYPE_ID, r, { x: 20, y: 5 }, 1)).toBe(false);
    const line: LineData = { ...defaultLineData(1), nodes: [[0, 0], [10, 0]] };
    expect(shapeHit(LINE_TYPE_ID, line, { x: 5, y: 0.5 }, 1)).toBe(true);
    expect(shapeHit(LINE_TYPE_ID, line, { x: 5, y: 3 }, 1)).toBe(false);
  });

  it("inserts a polygon vertex on the nearest edge and refuses to drop below three", () => {
    const tri: PolygonData = { ...validatePolygonData({}, "d"), points: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 5, y: 8 }] };
    const inserted = insertShapePoint(POLYGON_TYPE_ID, tri, { x: 5, y: 0.4 }, 1)!;
    const grown = inserted.data as PolygonData;
    expect(inserted.handleId).toBe("vertex1");
    expect(grown.points[1]).toEqual({ x: 5, y: 0 });
    expect(grown.points).toHaveLength(4);
    expect(insertShapePoint(POLYGON_TYPE_ID, tri, { x: 50, y: 50 }, 1)).toBeNull();
    expect(removeShapePoint(POLYGON_TYPE_ID, tri, "vertex0")).toBeNull();
    expect((removeShapePoint(POLYGON_TYPE_ID, grown, "vertex1") as PolygonData).points).toEqual(tri.points);
  });

  it("does not add or remove points of shapes that have a fixed set", () => {
    const r = rect();
    expect(insertShapePoint(RECTANGLE_TYPE_ID, r, { x: 5, y: 0 }, 1)).toBeNull();
    expect(removeShapePoint(RECTANGLE_TYPE_ID, r, "corner0")).toBeNull();
  });

  it("adds a node to a polyline on the nearest segment and removes an inner node, never an end", () => {
    const line: LineData = { ...defaultLineData(1), nodes: [[0, 0], [10, 0]] };
    const inserted = insertShapePoint(LINE_TYPE_ID, line, { x: 4, y: 0.3 }, 1)!;
    const grown = inserted.data as LineData;
    expect(inserted.handleId).toBe("p1");
    expect(grown.nodes).toEqual([[0, 0], [4, 0], [10, 0]]);
    expect(insertShapePoint(LINE_TYPE_ID, line, { x: 4, y: 5 }, 1)).toBeNull();
    expect((removeShapePoint(LINE_TYPE_ID, grown, "p1") as LineData).nodes).toEqual(line.nodes);
    expect(removeShapePoint(LINE_TYPE_ID, grown, "p0")).toBeNull();
    expect(removeShapePoint(LINE_TYPE_ID, grown, "p2")).toBeNull();
  });

  it("splits a curve in place, keeping its shape, and removes an anchor but never a control", () => {
    const curve = setLineMode({ ...defaultLineData(1), nodes: [[0, 0], [100, 0]] }, "curve");
    expect(shapeHandles(LINE_TYPE_ID, curve).map((h) => h.id)).toEqual(["p0", "p1", "p2", "p3"]);
    const inserted = insertShapePoint(LINE_TYPE_ID, curve, { x: 50, y: 0.2 }, 1)!;
    const split = inserted.data as LineData;
    expect(split.mode).toBe("curve");
    expect(split.nodes).toHaveLength(3);
    expect(inserted.handleId).toBe("p3");
    expect(shapeHandles(LINE_TYPE_ID, split)).toHaveLength(7);
    expect(removeShapePoint(LINE_TYPE_ID, split, "p1")).toBeNull();
    const merged = removeShapePoint(LINE_TYPE_ID, split, "p3") as LineData;
    expect(merged.mode).toBe("curve");
    expect(merged.nodes).toHaveLength(2);
  });

  it("moves a line node and, on a curve, a control with the opposite one mirrored on shift", () => {
    const poly: LineData = { ...defaultLineData(1), nodes: [[0, 0], [10, 0]] };
    expect((moveShapeHandle(LINE_TYPE_ID, poly, "p1", { x: 20, y: 5 }) as LineData).nodes).toEqual([[0, 0], [20, 5]]);
    const curve = setLineMode({ ...defaultLineData(1), nodes: [[0, 0], [10, 0], [20, 0]] }, "curve");
    const before = shapeHandles(LINE_TYPE_ID, curve);
    const anchor = before.find((h) => h.id === "p3")!;
    const moved = moveShapeHandle(LINE_TYPE_ID, curve, "p4", { x: anchor.x + 3, y: anchor.y + 6 }, { symmetric: true }) as LineData;
    const after = shapeHandles(LINE_TYPE_ID, moved);
    expect(after.find((h) => h.id === "p4")).toMatchObject({ x: anchor.x + 3, y: anchor.y + 6 });
    expect(after.find((h) => h.id === "p2")).toMatchObject({ x: anchor.x - 3, y: anchor.y - 6 });
    expect(after.find((h) => h.id === "p3")).toEqual(anchor);
  });

  it("draws control guides for a curve only, one per control, from its anchor", () => {
    const poly: LineData = { ...defaultLineData(1), nodes: [[0, 0], [10, 0], [20, 0]] };
    expect(shapeHandleGuides(LINE_TYPE_ID, poly)).toEqual([]);
    expect(shapeHandleGuides(CIRCLE_TYPE_ID, resolveElementType(CIRCLE_TYPE_ID)!.createData(1) as ShapeData)).toEqual([]);
    const curve = setLineMode(poly, "curve");
    const guides = shapeHandleGuides(LINE_TYPE_ID, curve);
    expect(guides).toHaveLength(4);
    const handles = shapeHandles(LINE_TYPE_ID, curve);
    for (const [anchor, control] of guides) {
      expect(handles.some((h) => h.x === anchor.x && h.y === anchor.y && !h.control)).toBe(true);
      expect(handles.some((h) => h.x === control.x && h.y === control.y && h.control)).toBe(true);
    }
  });

  it("edits a curve type with the same handles, guides and point operations as a line over the shared path code", () => {
    const curve = resolveElementType(CURVE_TYPE_ID)!.createData(1) as LineData;
    expect(curve.mode).toBe("curve");
    expect(shapeHandles(CURVE_TYPE_ID, curve)).toHaveLength(curve.nodes.length * 3 - 2);
    expect(shapeHandleGuides(CURVE_TYPE_ID, curve).length).toBeGreaterThan(0);
    expect(shapeGuide(CURVE_TYPE_ID, curve)!.closed).toBe(false);
    const inserted = insertShapePoint(CURVE_TYPE_ID, curve, shapeGuide(CURVE_TYPE_ID, curve)!.path[10], 1)!;
    expect((inserted.data as LineData).nodes).toHaveLength(curve.nodes.length + 1);
  });

  it("never reports a polyline handle as aligned", () => {
    const poly: LineData = { ...defaultLineData(1), nodes: [[0, 0], [10, 0], [20, 0]] };
    expect(handleAligned(LINE_TYPE_ID, poly, "p1")).toBe(false);
  });
});

describe("CompositionShapeController", () => {
  const viewport = { x: 0, y: 0, scale: { x: 1, y: 1 } } as never;
  const pan = { start: () => {}, move: () => {}, end: () => {} };
  const setup = (type: string, data: unknown, patch: { locked?: boolean } = {}) => {
    useMazeStore.setState({
      openCard: "image_export",
      compositions: [{ id: "c", name: "C", elements: [{ id: "e", type, name: "S", visible: true, locked: patch.locked ?? false, data }] }],
      activeCompositionId: "c",
      selectedCompositionElementId: "e",
    } as never);
    return new CompositionShapeController(() => viewport, pan);
  };
  const dataOf = () => useMazeStore.getState().compositions[0].elements[0].data as Record<string, unknown>;
  const points = () => dataOf().points as { x: number; y: number }[];
  const polygon = (): PolygonData => ({ ...validatePolygonData({}, "d"), points: [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 50, y: 80 }] });

  it("drags a key point, then the whole shape by its body", () => {
    const controller = setup(RECTANGLE_TYPE_ID, { ...validateRectangleData({}, "d"), x: 0, y: 0, width: 100, height: 60 });
    controller.onPointerDown(100, 60, 0);
    controller.onPointerMove(150, 90);
    controller.onPointerUp();
    expect([dataOf().width, dataOf().height]).toEqual([150, 90]);
    controller.onPointerDown(75, 45, 0);
    controller.onPointerMove(85, 45);
    controller.onPointerUp();
    expect([dataOf().x, dataOf().y]).toEqual([10, 0]);
  });

  it("resizes a turned text by its corners along its own axes and moves it by its body (GitHub issue #1104)", () => {
    const text = { ...defaultTextData(1, "T"), x: 0, y: 0, width: 100, height: 40, rotation: 90 };
    // Turned 90 degrees clockwise about (50, 20): corner0 (top-left) lies at (70, -30), corner2 at (30, 70).
    expect(shapeHandles(TEXT_TYPE_ID, text).map((h) => [h.x, h.y])).toEqual([[70, -30], [70, 70], [30, 70], [30, -30]]);
    const resized = moveShapeHandle(TEXT_TYPE_ID, text, "corner0", { x: 70, y: -80 }) as TextData;
    expect(resized.width).toBeCloseTo(150);
    expect(resized.height).toBeCloseTo(40);
    expect(resized.rotation).toBe(90);
    // The opposite corner stays where it was.
    expect(textFrameCorners(resized)[2].x).toBeCloseTo(30);
    expect(textFrameCorners(resized)[2].y).toBeCloseTo(70);
    // Dragging through the opposite side grows the frame the other way and swaps the held corner.
    expect(draggedHandleId(TEXT_TYPE_ID, text, "corner0", { x: -10, y: 120 })).toBe("corner2");
    expect(shapeHit(TEXT_TYPE_ID, text, { x: 50, y: 20 }, 1)).toBe(true);
    expect(shapeHit(TEXT_TYPE_ID, text, { x: 95, y: 20 }, 1)).toBe(false);
    expect((translateShape(TEXT_TYPE_ID, text, 5, 7) as TextData).x).toBe(5);
  });

  it("moves a maze area by its offset with a press inside its box and has no key points", () => {
    const data = { floorId: "f", area: null, offset: { x: 0, y: 0 } };
    expect(shapeHandles(MAZE_AREA_TYPE_ID, data)).toEqual([]);
    expect((translateShape(MAZE_AREA_TYPE_ID, data, 3, 4) as MazeAreaData).offset).toEqual({ x: 3, y: 4 });
    setup(MAZE_AREA_TYPE_ID, data);
    expect(selectedEditableShape(useMazeStore.getState())).not.toBeNull();
  });

  it("pans on a press that misses the shape; a locked or unselected shape is not edited", () => {
    setup(RECTANGLE_TYPE_ID, validateRectangleData({}, "d"));
    const starts: number[] = [];
    const spying = new CompositionShapeController(() => viewport, { ...pan, start: () => starts.push(1) });
    spying.onPointerDown(900, 900, 0);
    expect(starts).toHaveLength(1);
    expect(selectedEditableShape(useMazeStore.getState())).not.toBeNull();
    setup(RECTANGLE_TYPE_ID, validateRectangleData({}, "d"), { locked: true });
    expect(selectedEditableShape(useMazeStore.getState())).toBeNull();
    useMazeStore.setState({ selectedCompositionElementId: null } as never);
    expect(selectedEditableShape(useMazeStore.getState())).toBeNull();
  });

  it("adds a polygon vertex by a double click on an edge and removes one by a double click on a vertex", () => {
    const controller = setup(POLYGON_TYPE_ID, polygon());
    controller.onPointerDown(50, 0, 0, false, 2);
    controller.onPointerMove(50, -20);
    controller.onPointerUp();
    expect(points()).toHaveLength(4);
    expect(points()[1]).toEqual({ x: 50, y: -20 });
    controller.onPointerDown(50, -20, 0, false, 2);
    controller.onPointerUp();
    expect(points()).toHaveLength(3);
    controller.onPointerDown(0, 0, 0, false, 2);
    controller.onPointerUp();
    expect(points()).toHaveLength(3);
  });

  it("adds a line node by a double click on a segment and removes it by a double click on the node", () => {
    const controller = setup(LINE_TYPE_ID, { ...defaultLineData(1), nodes: [[0, 0], [100, 0]] });
    const nodes = () => dataOf().nodes as number[][];
    controller.onPointerDown(50, 0, 0, false, 2);
    controller.onPointerMove(50, -20);
    controller.onPointerUp();
    expect(nodes()).toEqual([[0, 0], [50, -20], [100, 0]]);
    controller.onPointerDown(50, -20, 0, false, 2);
    controller.onPointerUp();
    expect(nodes()).toEqual([[0, 0], [100, 0]]);
    controller.onPointerDown(0, 0, 0, false, 2);
    controller.onPointerUp();
    expect(nodes()).toHaveLength(2);
  });

  it("drags a curve control with shift mirroring the opposite one", () => {
    const curve = setLineMode({ ...defaultLineData(1), nodes: [[0, 0], [100, 0], [200, 0]] }, "curve");
    const controller = setup(CURVE_TYPE_ID, curve);
    const handle = (id: string) => shapeHandles(LINE_TYPE_ID, dataOf() as unknown as LineData).find((h) => h.id === id)!;
    const anchor = handle("p3");
    const control = handle("p4");
    controller.onPointerDown(control.x, control.y, 0);
    controller.onPointerMove(anchor.x + 10, anchor.y + 20, 1, true, false, false, false);
    controller.onPointerUp();
    expect(handle("p4")).toMatchObject({ x: anchor.x + 10, y: anchor.y + 20 });
    expect(handle("p2")).toMatchObject({ x: anchor.x - 10, y: anchor.y - 20 });
  });

  it("counts two quick presses at one spot as a double click when the event reports no count", () => {
    const controller = setup(LINE_TYPE_ID, { ...defaultLineData(1), nodes: [[0, 0], [100, 0]] });
    const nodes = () => dataOf().nodes as number[][];
    controller.onPointerDown(50, 0, 0);
    controller.onPointerUp();
    controller.onPointerDown(51, 1, 0, false, 0);
    controller.onPointerUp();
    expect(nodes()).toHaveLength(3);
  });
});
