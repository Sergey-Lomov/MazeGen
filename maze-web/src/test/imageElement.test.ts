import { describe, expect, it } from "vitest";
import { IMAGE_TYPE_ID, defaultImageData, imagePlacement, validateImageData } from "../composition/imageData";
import { draggedHandleId, moveShapeHandle, shapeHandles, shapeHit, translateShape } from "../composition/shapeEdit";
import { shapeBox } from "../composition/shapeData";
import { resolveElementType } from "../composition/elementTypes";
import { COMPOSITION_ELEMENT_DISPLAYS } from "../pixi/imageExport/compositionElementDisplays";

const image = { ...defaultImageData(1, "a.png"), x: 10, y: 20, width: 100, height: 50 };

describe("image element (#1113)", () => {
  it("is registered with a display and needs an init", () => {
    expect(resolveElementType(IMAGE_TYPE_ID)?.needsInit).toBe(true);
    expect(COMPOSITION_ELEMENT_DISPLAYS[IMAGE_TYPE_ID]).toBeDefined();
  });

  it("reads data leniently", () => {
    const d = validateImageData({ x: 5, width: -1, fit: "bogus", url: 3 }, "d");
    expect(d.x).toBe(5);
    expect(d.width).toBeGreaterThan(0);
    expect(d.fit).toBe("fit");
    expect(d.url).toBe("");
    expect(() => validateImageData(null, "d")).toThrow();
  });

  it("places the picture per fit mode", () => {
    const natural = { width: 200, height: 200 };
    expect(imagePlacement({ ...image, fit: "stretch" }, natural)).toEqual({ x: 10, y: 20, width: 100, height: 50 });
    expect(imagePlacement({ ...image, fit: "fit" }, natural)).toEqual({ x: 35, y: 20, width: 50, height: 50 });
    expect(imagePlacement({ ...image, fit: "fill" }, natural)).toEqual({ x: 10, y: -5, width: 100, height: 100 });
  });

  it("has the rectangle's handles, moves and resizes", () => {
    expect(shapeHandles(IMAGE_TYPE_ID, image)).toHaveLength(4);
    const resized = moveShapeHandle(IMAGE_TYPE_ID, image, "corner2", { x: 210, y: 120 }) as typeof image;
    expect(resized).toMatchObject({ x: 10, y: 20, width: 200, height: 100, url: "a.png" });
    expect(draggedHandleId(IMAGE_TYPE_ID, image, "corner2", { x: 0, y: 0 })).toBe("corner0");
    expect(translateShape(IMAGE_TYPE_ID, image, 5, 5)).toMatchObject({ x: 15, y: 25 });
    expect(shapeHit(IMAGE_TYPE_ID, image, { x: 50, y: 40 }, 1)).toBe(true);
    expect(shapeHit(IMAGE_TYPE_ID, image, { x: 500, y: 40 }, 1)).toBe(false);
    expect(shapeBox(IMAGE_TYPE_ID, image)).toEqual({ minX: 10, minY: 20, maxX: 110, maxY: 70 });
  });
});
