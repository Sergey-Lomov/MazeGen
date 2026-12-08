import { describe, expect, it } from "vitest";
import { TEXT_TYPE, resolveElementType } from "../composition/elementTypes";
import { defaultTextData, textFrameCorners, validateTextData, type TextData } from "../composition/textData";
import { plateSkewPx } from "../pixi/textFit";

const { drawTextPlate, insetTextPlate, textPlateArea, textPlateAreaHalfExtents } = await import("../pixi/renderers/textPlate");
const { layoutText, fitFontSize, textFitsArea } = await import("../pixi/imageExport/textLayout");
const { compositionBounds } = await import("../pixi/imageExport/compositionBounds");

const base = (patch: Partial<TextData> = {}): TextData => ({ ...defaultTextData(1, "Hi"), x: 0, y: 0, width: 100, height: 60, fontSize: 10, ...patch });

describe("text element (GitHub issue #1101)", () => {
  it("is registered and its default data validates", () => {
    expect(resolveElementType("text")).toBe(TEXT_TYPE);
    const data = TEXT_TYPE.createData(1);
    expect(TEXT_TYPE.validateData(data, "d")).toEqual(data);
  });

  it("reads leniently: a missing or invalid field takes its default, a number out of range is clamped", () => {
    const ok = base();
    const fallback = defaultTextData(1, "");
    expect(() => validateTextData("text", "d")).toThrow("d");
    expect(validateTextData({}, "d")).toEqual(fallback);
    const read = (patch: Record<string, unknown>) => validateTextData({ ...ok, ...patch }, "d");
    expect(read({ width: 0 }).width).toBe(fallback.width);
    expect(read({ align: "justify" }).align).toBe(fallback.align);
    expect(read({ color: "red" }).color).toBe(fallback.color);
    expect(read({ font: { family: "", weight: 450 } }).font).toEqual(fallback.font);
    expect(read({ rotation: "1" }).rotation).toBe(fallback.rotation);
    expect(read({ fontSize: 5000 }).fontSize).toBe(200);
    expect(read({ fontSize: 1 }).fontSize).toBe(6);
    expect(read({ x: 7 }).x).toBe(7);
  });

  // Every character is 10 wide: a 100 wide frame holds 10 characters, a line is 12.5 high.
  const measure = (s: string) => s.length * 10;
  const lay = (patch: Partial<TextData>) => layoutText(base({ width: 100, height: 60, ...patch }), measure);

  it("aligns each line by its advance width inside the frame; a line's height depends only on its index", () => {
    const at = (align: TextData["align"]) => lay({ text: "a\n\nabc", align });
    // Frame centre is the origin: left edge -50, right edge +50.
    expect(at("top_left").map((p) => p.x)).toEqual([-50, -50, -50]);
    expect(at("top_right").map((p) => p.x)).toEqual([40, 50, 20]);
    expect(at("top_center").map((p) => p.x)).toEqual([-5, -0, -15]);
    const ys = at("top_left").map((p) => p.y);
    expect(ys[1] - ys[0]).toBeCloseTo(12.5);
    expect(ys[0]).toBeCloseTo(-30 + 12.5 / 2);
  });

  it("places the block of lines at the top, middle or bottom of the frame", () => {
    const first = (align: TextData["align"]) => lay({ text: "a\nb", align })[0].y;
    expect(first("top_left")).toBeCloseTo(-30 + 6.25);
    expect(first("center")).toBeCloseTo(-12.5 + 6.25);
    expect(first("bottom_right")).toBeCloseTo(30 - 25 + 6.25);
  });

  it("wraps at spaces by the frame's width and breaks a word longer than the frame", () => {
    expect(lay({ text: "aaaa bbbb cccc" }).map((p) => p.line)).toEqual(["aaaa bbbb", "cccc"]);
    expect(lay({ text: "x abcdefghijklmn" }).map((p) => p.line)).toEqual(["x", "abcdefghij", "klmn"]);
    expect(lay({ text: "aaaa bbbb\ncccc" }).map((p) => p.line)).toEqual(["aaaa bbbb", "cccc"]);
  });

  it("cuts what does not fit vertically and ends the last visible line with an ellipsis, within the width", () => {
    const lines = lay({ text: "aaaaaaaaaa\nbbbbbbbbbb\ncccccccccc", height: 25 }).map((p) => p.line);
    expect(lines).toEqual(["aaaaaaaaaa", "bbbbbbbbb…"]);
    expect(lines.every((l) => measure(l) <= 100)).toBe(true);
    // A frame lower than one line still holds one.
    expect(lay({ text: "a\nb", height: 5 }).map((p) => p.line)).toEqual(["a…"]);
  });

  it("keeps the text inside the plate less its margin, as the floor label does", () => {
    const area = (patch: Partial<TextData>) => textPlateAreaHalfExtents({ ...base(), ...patch }, 5);
    // 100 x 60 frame, margin 5: 45 x 25 half extents; no plate takes the frame as the plate.
    expect(area({ backgroundShape: "none" })).toEqual({ hw: 45, hh: 25 });
    expect(area({ backgroundShape: "rectangle" })).toEqual({ hw: 45, hh: 25 });
    // A parallelogram keeps the margin across its slanted sides: skew = 60 * tan(20) = 21.84 leans in by 21.84 * (1 - 5 / 60) at the
    // text rows, and the margin across a side is 5 / cos(slant) = 5 * sqrt(1 + (21.84 / 60) ^ 2).
    const skew = 60 * Math.tan((20 * Math.PI) / 180);
    expect(area({ backgroundShape: "parallelogram" }).hw).toBeCloseTo(50 - skew * (1 - 5 / 60) - 5 * Math.sqrt(1 + (skew / 60) ** 2));
    expect(area({ backgroundShape: "parallelogram", skew: 0 }).hw).toBeCloseTo(45);
    // A capsule (inner 90 x 50, arc radius 25) is narrowest for a block as high as itself, and reaches into its ends
    // by sqrt(r^2 - y^2) for a lower one.
    expect(area({ backgroundShape: "capsule" })).toEqual({ hw: 20, hh: 25 });
    const flat = textPlateArea({ ...base(), backgroundShape: "capsule" }, 5).halfWidthFor!;
    expect(flat(25)).toBeCloseTo(20);
    expect(flat(10)).toBeCloseTo(45 - 25 + Math.sqrt(25 * 25 - 10 * 10));
    expect(flat(0)).toBeCloseTo(45);
    expect(textPlateArea({ ...base(), backgroundShape: "rectangle" }, 5).halfWidthFor).toBeUndefined();
  });

  it("validates the plate and draws one only for a shape other than none", () => {
    const ok = base();
    expect(validateTextData({ ...ok, backgroundShape: "circle" }, "d").backgroundShape).toBe("none");
    expect(validateTextData({ ...ok, gap: -1 }, "d").gap).toBe(defaultTextData(1, "").gap);
    expect(drawTextPlate(ok, { x: 0, y: 0 }, 0xffffff)).toBeNull();
    expect(drawTextPlate({ ...ok, backgroundShape: "rectangle" }, { x: 0, y: 0 }, 0xffffff)).not.toBeNull();
  });

  it("rounds a capsule by half its height at draw time, so a resized plate stays a capsule", () => {
    const bounds = (patch: Partial<TextData>) => drawTextPlate({ ...base(), backgroundShape: "capsule", gap: 0, borderWidth: 0, ...patch }, { x: 0, y: 0 }, 0xffffff)!.getLocalBounds();
    for (const [width, height] of [[100, 60], [200, 30], [40, 40]]) {
      expect(bounds({ width, height, cornerRadius: 0 }).width).toBeCloseTo(width);
      expect(bounds({ width, height, cornerRadius: 0 }).height).toBeCloseTo(height);
    }
    // The rounding parameter has no effect on a capsule.
    expect(validateTextData({ ...base(), backgroundShape: "capsule" }, "d").backgroundShape).toBe("capsule");
  });

  it("slants a parallelogram by an angle that holds when the plate is resized", () => {
    expect(plateSkewPx(100, 50, 0)).toBe(0);
    expect(plateSkewPx(400, 50, 45)).toBeCloseTo(50);
    expect(plateSkewPx(400, 100, 45)).toBeCloseTo(100);
    // Never more than 40% of the width.
    expect(plateSkewPx(50, 100, 60)).toBe(20);
    expect(validateTextData({ ...base(), skew: -1 }, "d").skew).toBe(defaultTextData(1, "").skew);
    expect(validateTextData({ ...base(), skew: undefined }, "d").skew).toBe(defaultTextData(1, "").skew);
    expect(validateTextData({ ...base(), skew: 500 }, "d").skew).toBe(60);
  });

  it("lets a block that is flatter than the frame be wider, as a capsule's rounded ends allow", () => {
    // Every character is 10 wide, a line is 12.5 high. The frame is 40 wide at its narrowest and 50 high (4 lines).
    // A capital is 0.8 of the font size high, so a one-line block is 8 high: 4 from the middle.
    const bounds = { halfWidthFor: (blockHalfHeight: number) => 60 - blockHalfHeight * 2, capRatio: 0.8 };
    const text = "aaaa bbbb";
    expect(lay({ text, width: 40, height: 50 }).map((p) => p.line)).toEqual(["aaaa", "bbbb"]);
    // One line is 8 high (its ink): 104 wide, the whole text fits it.
    expect(layoutText(base({ text, width: 40, height: 50 }), measure, bounds).map((p) => p.line)).toEqual([text]);
    // Alignment uses the width the block got.
    expect(layoutText(base({ text: "aa", width: 40, height: 50, align: "top_left" }), measure, bounds)[0].x).toBeCloseTo(-52);
    expect(textFitsArea(text, 40, 50, 10, measure, bounds)).toBe(true);
    // A word wider than the narrowest width does not fit a plain frame of that width.
    expect(textFitsArea(text, 30, 50, 10, measure)).toBe(false);
    expect(textFitsArea(text, 30, 50, 10, measure, bounds)).toBe(true);
    expect(fitFontSize(text, 40, 50, (size) => (s) => s.length * size, 6, 200, bounds)!).toBeGreaterThan(fitFontSize(text, 40, 50, (size) => (s) => s.length * size, 6, 200)!);
  });

  it("keeps the border inside the frame by shrinking the fill; the gap stays outside", () => {
    const plate = base({ backgroundShape: "rectangle", gap: 4, borderWidth: 2 });
    expect(insetTextPlate(plate)).toMatchObject({ width: 96, height: 56 });
    expect(insetTextPlate({ ...plate, backgroundShape: "none" })).toMatchObject({ width: 100, height: 60 });
  });

  it("fits the largest font size at which the whole text fits, words unbroken", () => {
    // Every character is size wide and a line is size * 1.25 high.
    const measureAt = (size: number) => (s: string) => s.length * size;
    expect(textFitsArea("aaaa bbbb", 100, 30, 10, measureAt(10))).toBe(true);
    // A word wider than the area would be broken: no fit.
    expect(textFitsArea("aaaaaaaaaaaa", 100, 300, 10, measureAt(10))).toBe(false);
    // "aaaa bbbb" in 100 x 30: one line up to size 11 (9 chars * 11 = 99); two lines need 2 * 1.25 * size <= 30 -> size 12 fits as two lines
    // of 48 wide, but 13 * 4 = 52 still fits the width, so height decides: 2 * 1.25 * 13 = 32.5 > 30.
    expect(fitFontSize("aaaa bbbb", 100, 30, measureAt, 6, 200)).toBe(12);
    expect(fitFontSize("aaaa bbbb", 100, 30, measureAt, 6, 10)).toBe(10);
    expect(fitFontSize("aaaa bbbb", 1, 1, measureAt, 6, 200)).toBe(6);
    expect(fitFontSize("  ", 100, 30, measureAt, 6, 200)).toBeNull();
  });

  it("rotates the frame around its centre and bounds it by the corners", () => {
    const d = base({ x: 10, y: 20, width: 100, height: 40, rotation: 90 });
    const corners = textFrameCorners(d);
    expect(corners[0].x).toBeCloseTo(80);
    expect(corners[0].y).toBeCloseTo(-10);
    const state = { compositions: [{ id: "c", name: "c", elements: [{ id: "e", type: "text", name: "t", visible: true, locked: false, data: d }] }], activeCompositionId: "c" };
    const box = compositionBounds(state as never, () => ({ left: 0, right: 0, top: 0, bottom: 0 }))!;
    expect(box.minX).toBeCloseTo(40);
    expect(box.maxX).toBeCloseTo(80);
    expect(box.minY).toBeCloseTo(-10);
    expect(box.maxY).toBeCloseTo(90);
  });
});

describe("default composition", () => {
  it("a new project holds a grid element and the whole first floor, named after it", async () => {
    const { useMazeStore } = await import("../store/mazeStore");
    const initial = useMazeStore.getInitialState();
    const floor = initial.floors[0];
    const elements = initial.compositions[0].elements;
    expect(elements).toHaveLength(2);
    expect(elements[0]).toMatchObject({ type: "grid", visible: true, locked: false, data: { offset: { x: 0, y: 0 } } });
    expect(elements[1]).toMatchObject({ type: "maze_area", name: floor.title, visible: true, locked: false, data: { floorId: floor.id, area: null, offset: { x: 0, y: 0 } } });
    expect(initial.nextElementNumber).toBe(3);
  });
});

describe("updateCompositionElementData", () => {
  it("replaces validated data, and ignores refused data and locked elements", async () => {
    const { useMazeStore } = await import("../store/mazeStore");
    const { defaultCompositionState } = await import("../store/slices/compositionSlice");
    useMazeStore.setState({ ...defaultCompositionState() });
    const store = () => useMazeStore.getState();
    store().addCompositionElement("text");
    const id = store().compositions[0].elements[0].id;
    const data = () => store().compositions[0].elements[0].data as TextData;
    const before = data();
    store().updateCompositionElementData(id, { ...before, text: "New" });
    expect(data().text).toBe("New");
    expect(data()).not.toBe(before);
    store().updateCompositionElementData(id, { ...data(), color: "red" });
    expect(data().color).toBe(before.color);
    store().setCompositionElementLocked(id, true);
    store().updateCompositionElementData(id, { ...data(), text: "Locked" });
    expect(data().text).toBe("New");
  });
});

describe("default text color", () => {
  it("is the default wall color", async () => {
    const { DEFAULT_MAZE_RENDER_STYLE } = await import("../domain/defaultMazeRenderStyle");
    expect(parseInt(defaultTextData(1, "T").color.slice(1), 16)).toBe(DEFAULT_MAZE_RENDER_STYLE.wall.color);
  });
});
