import { describe, expect, it } from "vitest";
import { COMPACT_GAP_CELLS, packRectangles, packTriangles } from "../composition/compactLayout";
import { compactKindOf, compactProblem } from "../composition/compactComposition";
import { calculatePrintFieldConfig } from "../pixi/fieldPrintSizing";
import { fieldOf } from "./fieldConfigFixtures";

const GAP = COMPACT_GAP_CELLS;

/** Axis-aligned boxes of the packed faces, the turn applied. */
function boxesOf(boxes: { width: number; height: number }[], faces: { cx: number; cy: number; turn: number }[]) {
  return faces.map((f, i) => {
    const [w, h] = f.turn === 90 ? [boxes[i].height, boxes[i].width] : [boxes[i].width, boxes[i].height];
    return { minX: f.cx - w / 2, maxX: f.cx + w / 2, minY: f.cy - h / 2, maxY: f.cy + h / 2 };
  });
}

describe("packRectangles", () => {
  const cube = Array.from({ length: 6 }, () => ({ width: 10, height: 10 }));

  it("keeps the gap between every two faces and stays inside the reported size", () => {
    const packing = packRectangles(cube, GAP, 1);
    const placed = boxesOf(cube, packing.faces);
    for (const [i, a] of placed.entries()) {
      expect(a.minX).toBeGreaterThanOrEqual(-1e-9);
      expect(a.maxX).toBeLessThanOrEqual(packing.width + 1e-9);
      expect(a.maxY).toBeLessThanOrEqual(packing.height + 1e-9);
      for (const b of placed.slice(i + 1)) {
        const apartX = Math.max(b.minX - a.maxX, a.minX - b.maxX);
        const apartY = Math.max(b.minY - a.maxY, a.minY - b.maxY);
        expect(Math.max(apartX, apartY)).toBeGreaterThanOrEqual(GAP - 1e-9);
      }
    }
  });

  it("lies three by two on a landscape sheet and two by three on a portrait one", () => {
    const wide = packRectangles(cube, GAP, 1.5);
    const tall = packRectangles(cube, GAP, 1 / 1.5);
    expect(wide.width).toBe(3 * 10 + 2 * GAP);
    expect(wide.height).toBe(2 * 10 + GAP);
    expect(tall.width).toBe(2 * 10 + GAP);
    expect(tall.height).toBe(3 * 10 + 2 * GAP);
  });

  it("turns a long face a quarter when that makes the layout smaller", () => {
    const strips = [{ width: 20, height: 4 }, { width: 4, height: 20 }];
    const packing = packRectangles(strips, GAP, 1);
    expect(packing.faces.some((f) => f.turn === 90)).toBe(true);
    expect(packing.width * packing.height).toBeLessThanOrEqual((20 + GAP + 4) * 20);
  });
});

describe("packTriangles", () => {
  const faces = Array.from({ length: 8 }, () => ({ apexUp: true }));

  it("puts every triangle between two of the other orientation, with the gap kept between slanted sides", () => {
    const edge = 10;
    const packing = packTriangles(faces, edge, GAP, 1);
    const height = edge * Math.sqrt(3) / 2;
    // The pitch of neighbours in a row, and the rows' pitch, follow from the gap.
    const row = packing.faces.filter((f) => Math.abs(f.cy - packing.faces[0].cy) < 1e-9);
    if (row.length > 1) expect(row[1].cx - row[0].cx).toBeCloseTo(edge / 2 + GAP / (Math.sqrt(3) / 2));
    const ys = [...new Set(packing.faces.map((f) => f.cy))].sort((a, b) => a - b);
    if (ys.length > 1) expect(ys[1] - ys[0]).toBeCloseTo(height + GAP);
    expect(packing.width).toBeGreaterThan(0);
  });

  it("turns a triangle by 180 degrees only when its apex points the wrong way for its place", () => {
    // One row of three: the slots point up, down, up.
    const packing = packTriangles([{ apexUp: true }, { apexUp: true }, { apexUp: false }], 10, GAP, 1000);
    expect(packing.faces.map((f) => f.turn)).toEqual([0, 180, 180]);
  });

  it("takes less room than the same triangles laid out by their boxes", () => {
    const edge = 10;
    const packing = packTriangles(faces, edge, GAP, 1);
    const boxes = packRectangles(faces.map(() => ({ width: edge, height: edge * Math.sqrt(3) / 2 })), GAP, 1);
    expect(packing.width * packing.height).toBeLessThan(boxes.width * boxes.height);
  });
});

describe("compact kinds", () => {
  it("offers boxes and polyhedra with a horizontal base only", () => {
    expect(compactKindOf(fieldOf("square", { shape: "box", width: 3, height: 3, depth: 3, net: 0, mode: 0 }))).toBe("rectangles");
    expect(compactKindOf(fieldOf("tri", { shape: "icosahedron", side: 2, net: 0, mode: 1 }))).toBe("triangles");
    expect(compactKindOf({ ...fieldOf("tri", { shape: "icosahedron", side: 2, net: 0, mode: 1 }), orientation: "r90" })).toBeNull();
    expect(compactKindOf(fieldOf("square", { shape: "rect", cols: 3, rows: 3 }))).toBeNull();
  });

  it("reports no faces when fewer than two areas are there", () => {
    expect(compactProblem([])).toBe("no_faces");
  });
});

describe("print sizing with automatic face compaction", () => {
  const input = { paperSize: "a4" as const, customWidthMm: 210, customHeightMm: 297, orientation: "portrait" as const, cellSizeMm: 5, marginHMm: 5, marginVMm: 5 };

  it("sizes a box so that its packed faces fit the sheet, larger than the cross net would allow", () => {
    const config = fieldOf("square", { shape: "box", width: 2, height: 2, depth: 2, net: 0, mode: 0 });
    const compact = calculatePrintFieldConfig(config, { ...input, autoCompaction: true });
    expect(compact).not.toBeNull();
    expect(compact!.fieldWidthMm).toBeLessThanOrEqual(compact!.usableWidthMm + 1e-6);
    expect(compact!.fieldHeightMm).toBeLessThanOrEqual(compact!.usableHeightMm + 1e-6);
    expect((compact!.config.shape as { width: number }).width).toBeGreaterThan(2);
  });

  it("sizes a polyhedron by its packed triangles", () => {
    const config = fieldOf("tri", { shape: "icosahedron", side: 1, net: 0, mode: 1 });
    const result = calculatePrintFieldConfig(config, { ...input, autoCompaction: true });
    expect(result).not.toBeNull();
    expect(result!.fieldWidthMm).toBeLessThanOrEqual(result!.usableWidthMm + 1e-6);
    expect(result!.fieldHeightMm).toBeLessThanOrEqual(result!.usableHeightMm + 1e-6);
  });
});
