import { describe, expect, it } from "vitest";
import { Graphics } from "pixi.js";
import { ELEMENT_TYPES, resolveElementType } from "../composition/elementTypes";
import {
  CIRCLE_TYPE_ID, LINE_TYPE_ID, POLYGON_TYPE_ID, RECTANGLE_TYPE_ID, REGULAR_POLYGON_TYPE_ID, SHAPE_TYPE_IDS,
  defaultLineData, lineGeometry, regularPolygonPoints, shapeBox, validatePolygonData, validateRegularPolygonData, validateRectangleData, validateCurveData, validateLineData,
  type LineData, type PolygonData, type RectangleData,
} from "../composition/shapeData";
import { traceDashedPath } from "../pixi/imageExport/dashedPath";

const { COMPOSITION_ELEMENT_DISPLAYS } = await import("../pixi/imageExport/compositionElementDisplays");
const { compositionBounds } = await import("../pixi/imageExport/compositionBounds");

describe("shape elements (GitHub issue #1102)", () => {
  it("registers every shape type with default data that validates to itself", () => {
    for (const id of SHAPE_TYPE_IDS) {
      const type = resolveElementType(id)!;
      expect(type).toBeTruthy();
      expect(ELEMENT_TYPES).toContain(type);
      const data = type.createData(1);
      expect(type.validateData(data, "d")).toEqual(data);
      expect(COMPOSITION_ELEMENT_DISPLAYS[id]).toBeTypeOf("function");
    }
  });

  it("reads leniently: invalid fields take defaults, numbers are clamped", () => {
    expect(() => validateRectangleData("x", "d")).toThrow("d");
    const fallback = validateRectangleData({}, "d");
    const read = (patch: Record<string, unknown>) => validateRectangleData({ ...fallback, ...patch }, "d");
    expect(read({ width: 0 }).width).toBe(fallback.width);
    expect(read({ lineStyle: "dotted" }).lineStyle).toBe("solid");
    expect("fillTransparency" in read({ fillTransparency: 0.5 })).toBe(false);
    expect(read({ strokeWidth: 1000 }).strokeWidth).toBe(50);
    expect(validateRegularPolygonData({ sides: 2 }, "d").sides).toBe(3);
    expect(validateRegularPolygonData({ sides: 4.6 }, "d").sides).toBe(5);
    expect(validateRegularPolygonData({ sides: 999 }, "d").sides).toBe(64);
    const line = validateLineData({}, "d");
    expect(validateLineData({ nodes: [[0, 0]] }, "d").nodes).toEqual(line.nodes);
    expect(validateLineData({ nodes: [[0, 0], [1, "a"]] }, "d").nodes).toEqual(line.nodes);
    expect(validateLineData({ nodes: [[0, 0], [5, 5], [9, 1]] }, "d").nodes).toHaveLength(3);
    expect(validateLineData({ mode: "zigzag" }, "d").mode).toBe("polyline");
    expect(validateLineData({ startEnd: { kind: "arrow", size: 9999 } }, "d").startEnd).toEqual({ kind: "arrow", size: 200 });
    expect(validateLineData({ endEnd: { kind: "star" } }, "d").endEnd.kind).toBe("none");
  });

  it("fixes a line's mode to straight and a curve's to curved whatever a file says", () => {
    expect(validateLineData({ mode: "curve", controls: [[1, 1], [2, 2]] }, "d")).not.toHaveProperty("controls");
    expect(validateLineData({ mode: "curve" }, "d").mode).toBe("polyline");
    expect(validateCurveData({ mode: "polyline" }, "d").mode).toBe("curve");
    const nodes = [[0, 0], [10, 0]];
    const controls = [[3, 4], [6, 4]];
    expect(validateCurveData({ nodes, controls }, "d").controls).toEqual(controls);
    expect(validateCurveData({ nodes, controls: [[1, 1]] }, "d")).not.toHaveProperty("controls");
  });

  it("keeps a polygon's points only while there are at least three valid ones", () => {
    const fallback = validatePolygonData({}, "d").points;
    const pts = [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 4 }, { x: 0, y: 4 }];
    expect(validatePolygonData({ points: pts }, "d").points).toEqual(pts);
    expect(validatePolygonData({ points: pts.slice(0, 2) }, "d").points).toEqual(fallback);
    expect(validatePolygonData({ points: [...pts, { x: "a", y: 1 }] }, "d").points).toEqual(fallback);
    expect(validatePolygonData({ points: "no" }, "d").points).toEqual(fallback);
  });

  it("draws a regular polygon from its centre, first vertex up, clockwise, turned by its rotation", () => {
    const [a, b, c, d] = regularPolygonPoints({ cx: 10, cy: 20, radius: 5, sides: 4, rotation: 0 });
    expect(a.x).toBeCloseTo(10);
    expect(a.y).toBeCloseTo(15);
    expect(b.x).toBeCloseTo(15);
    expect(b.y).toBeCloseTo(20);
    expect(c.y).toBeCloseTo(25);
    expect(d.x).toBeCloseTo(5);
    const [turned] = regularPolygonPoints({ cx: 0, cy: 0, radius: 5, sides: 4, rotation: 90 });
    expect(turned.x).toBeCloseTo(5);
    expect(turned.y).toBeCloseTo(0);
  });

  it("puts a line's arrow at its end with the shaft starting at the head's base", () => {
    const line: LineData = { ...defaultLineData(1), nodes: [[0, 0], [100, 0]], endEnd: { kind: "arrow", size: 20 } };
    const { shaft, decorations } = lineGeometry(line);
    expect(decorations).toHaveLength(1);
    const head = decorations[0] as { kind: "arrow"; tip: { x: number; y: number }; left: { x: number; y: number }; right: { x: number; y: number } };
    expect(head.tip).toEqual({ x: 100, y: 0 });
    expect(head.left.x).toBeCloseTo(80);
    expect(Math.abs(head.left.y)).toBeCloseTo(8);
    expect(head.right.y).toBeCloseTo(-head.left.y);
    expect(shaft[0]).toEqual({ x: 0, y: 0 });
    expect(shaft[shaft.length - 1].x).toBeCloseTo(80);
  });

  it("puts a line's circle on its start with the shaft starting at the rim, and none with no ends", () => {
    const circle: LineData = { ...defaultLineData(1), nodes: [[0, 0], [100, 0]], startEnd: { kind: "circle", size: 20 } };
    const { shaft, decorations } = lineGeometry(circle);
    expect(decorations).toEqual([{ kind: "circle", center: { x: 0, y: 0 }, radius: 10 }]);
    expect(shaft[0].x).toBeCloseTo(7);
    const thin = lineGeometry({ ...circle, strokeWidth: 25 });
    expect(thin.shaft[0].x).toBe(0);
    expect(lineGeometry({ ...defaultLineData(1), nodes: [[0, 0], [10, 0]] }).decorations).toEqual([]);
  });

  it("shrinks ends that are longer than the line and keeps the shaft empty then", () => {
    const line: LineData = { ...defaultLineData(1), nodes: [[0, 0], [10, 0]], startEnd: { kind: "arrow", size: 50 }, endEnd: { kind: "arrow", size: 50 } };
    expect(lineGeometry(line).shaft).toEqual([]);
  });

  it("samples a curve line through its nodes and follows every node of a polyline", () => {
    const poly: LineData = { ...defaultLineData(1), nodes: [[0, 0], [10, 0], [10, 10]] };
    expect(lineGeometry(poly).shaft).toEqual([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }]);
    const curve: LineData = { ...poly, mode: "curve" };
    const shaft = lineGeometry(curve).shaft;
    expect(shaft.length).toBeGreaterThan(3);
    expect(shaft[0]).toEqual({ x: 0, y: 0 });
    expect(shaft[shaft.length - 1].x).toBeCloseTo(10);
    expect(shaft[shaft.length - 1].y).toBeCloseTo(10);
  });

  it("boxes a shape by its geometry grown by half the stroke", () => {
    const rect: RectangleData = { ...validateRectangleData({}, "d"), x: 10, y: 20, width: 30, height: 40, strokeWidth: 4 };
    expect(shapeBox(RECTANGLE_TYPE_ID, rect)).toEqual({ minX: 8, minY: 18, maxX: 42, maxY: 62 });
    const circle = { ...resolveElementType(CIRCLE_TYPE_ID)!.createData(1) as object, cx: 0, cy: 0, radius: 10, strokeWidth: 2 };
    expect(shapeBox(CIRCLE_TYPE_ID, circle)).toEqual({ minX: -11, minY: -11, maxX: 11, maxY: 11 });
    const line: LineData = { ...defaultLineData(1), nodes: [[0, 0], [10, -10]], strokeWidth: 2 };
    expect(shapeBox(LINE_TYPE_ID, line)).toEqual({ minX: -1, minY: -11, maxX: 11, maxY: 1 });
    const headed: LineData = { ...line, endEnd: { kind: "circle", size: 20 } };
    expect(shapeBox(LINE_TYPE_ID, headed)!.maxX).toBe(21);
    const poly: PolygonData = { ...validatePolygonData({}, "d"), points: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 5, y: 8 }], strokeWidth: 0 };
    expect(shapeBox(POLYGON_TYPE_ID, poly)).toEqual({ minX: 0, minY: 0, maxX: 10, maxY: 8 });
    const regular = { ...validateRegularPolygonData({}, "d"), cx: 0, cy: 0, radius: 10, sides: 4, strokeWidth: 0 };
    const box = shapeBox(REGULAR_POLYGON_TYPE_ID, regular)!;
    expect(box.maxX).toBeCloseTo(10);
    expect(box.minY).toBeCloseTo(-10);
  });

  it("builds a display for every shape, solid and dashed", () => {
    for (const id of SHAPE_TYPE_IDS) {
      const data = resolveElementType(id)!.createData(1) as Record<string, unknown>;
      for (const lineStyle of ["solid", "dashed"]) {
        const display = COMPOSITION_ELEMENT_DISPLAYS[id]({ ...data, lineStyle });
        expect(display).toBeInstanceOf(Graphics);
        display.destroy();
      }
    }
  });

  it("builds a line display for every end kind, with fill colors, straight and curved", () => {
    for (const kind of ["none", "arrow", "circle"] as const) {
      for (const endFillColor of [0xffffff, 0xff0000]) {
        for (const mode of ["polyline", "curve"] as const) {
          const line: LineData = { ...defaultLineData(1), mode, endFillColor, nodes: [[0, 0], [50, 20], [100, 0]], startEnd: { kind, size: 12 }, endEnd: { kind, size: 12 } };
          const display = COMPOSITION_ELEMENT_DISPLAYS[LINE_TYPE_ID](line);
          expect(display).toBeInstanceOf(Graphics);
          display.destroy();
        }
      }
    }
  });

  it("includes shapes in the composition's bounds", () => {
    const rect: RectangleData = { ...validateRectangleData({}, "d"), x: 0, y: 0, width: 10, height: 10, strokeWidth: 0 };
    const state = {
      compositions: [{ id: "c", name: "C", elements: [{ id: "e", type: RECTANGLE_TYPE_ID, name: "R", visible: true, locked: false, data: rect }] }],
      activeCompositionId: "c",
    };
    expect(compositionBounds(state as never, () => ({ left: 0, right: 0, top: 0, bottom: 0 }) as never)).toEqual({ minX: 0, minY: 0, maxX: 10, maxY: 10 });
  });
});

describe("traceDashedPath", () => {
  const record = () => {
    const calls: string[] = [];
    const g = { moveTo: (x: number, y: number) => calls.push(`M${x},${y}`), lineTo: (x: number, y: number) => calls.push(`L${x},${y}`) };
    return { g: g as unknown as Graphics, calls };
  };

  it("alternates dashes and gaps along an open path", () => {
    const { g, calls } = record();
    traceDashedPath(g, [{ x: 0, y: 0 }, { x: 10, y: 0 }], false, 2, 1);
    expect(calls.slice(0, 5)).toEqual(["M0,0", "L2,0", "M3,0", "L5,0", "M6,0"]);
  });

  it("returns to the first point of a closed path and keeps the pattern running around corners", () => {
    const { g, calls } = record();
    traceDashedPath(g, [{ x: 0, y: 0 }, { x: 3, y: 0 }, { x: 3, y: 3 }], true, 2, 1);
    // First dash 0..2; gap 2..3 ends at the corner; next dash runs down the second side; the closing side is reached.
    expect(calls).toContain("L3,2");
    expect(calls.some((c) => c.endsWith(",0") && c.startsWith("L"))).toBe(true);
    const last = calls[calls.length - 1];
    expect(last === "L0,0" || last.startsWith("M")).toBe(true);
  });

  it("draws nothing for fewer than two points", () => {
    const { g, calls } = record();
    traceDashedPath(g, [{ x: 0, y: 0 }], true, 2, 1);
    expect(calls).toEqual([]);
  });
});
