import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { ColorSwatch } from "../components/ColorSwatch";
import { colorWithAlphaBackground, colorWithAlphaLabel } from "../components/alphaSwatch";
import { ToolsSection } from "../components/ToolsSection";
import { loadRecentColors, __resetRecentColorsCacheForTests } from "../components/recentColorsStore";
import { alphaOf, readAlphas } from "../composition/colorAlpha";
import { defaultTextData, validateTextData } from "../composition/textData";
import { defaultWalkthroughData, validateWalkthroughData } from "../composition/walkthroughData";
import { defaultCircleData, defaultLineData, validateCircleData, validateLineData } from "../composition/shapeData";
import * as m from "~/paraglide/messages";

vi.mock("../wasm/mazeService", async (importActual) => ({
  getFieldPreset: (await importActual<typeof import("../wasm/mazeService")>()).getFieldPreset,
  getFieldCapabilities: (await importActual<typeof import("../wasm/mazeService")>()).getFieldCapabilities,
  translateFieldCells: (await importActual<typeof import("../wasm/mazeService")>()).translateFieldCells,
  reflectFieldCells: (await importActual<typeof import("../wasm/mazeService")>()).reflectFieldCells,
  getGeometrySnapshot: (await importActual<typeof import("../wasm/mazeService")>()).getGeometrySnapshot,
  getCellAt: (await importActual<typeof import("../wasm/mazeService")>()).getCellAt,
  getCellsInRegion: (await importActual<typeof import("../wasm/mazeService")>()).getCellsInRegion,
}));

const { drawTextPlate } = await import("../pixi/renderers/textPlate");
const { closedShapeDisplay, lineDisplay } = await import("../pixi/imageExport/shapeDisplays");

beforeEach(() => {
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => { cb(0); return 0; });
  vi.stubGlobal("cancelAnimationFrame", () => {});
});
afterEach(() => { vi.unstubAllGlobals(); });

describe("opacity of composition colors (GitHub issue #1125)", () => {
  it("shows a translucent color split along the diagonal: without opacity top-left, as it is bottom-right", () => {
    expect(colorWithAlphaBackground(0x336699, 1)).toBe("#336699");
    const background = colorWithAlphaBackground(0x336699, 0.5);
    expect(background).toContain("to bottom right, #336699 50%, transparent 50%");
    expect(background).toContain("#33669980");
    expect(background).toContain("repeating-conic-gradient");
    expect(colorWithAlphaLabel(0x336699, 1)).toBe("#336699");
    expect(colorWithAlphaLabel(0x336699, 0.4)).toBe("#336699 · 40%");
    // Almost opaque is still not opaque: never "100%".
    expect(colorWithAlphaLabel(0x336699, 0.996)).toBe("#336699 · 99%");
  });

  it("records the applied opacity in the recent colors and sets it back when a recent color is picked", () => {
    __resetRecentColorsCacheForTests();
    const onPreview = vi.fn();
    render(<ColorSwatch color={0x336699} alpha={0.4} onChange={vi.fn()} onPreview={onPreview} />);
    fireEvent.click(screen.getByRole("button"));
    fireEvent.click(screen.getByText(m["common.apply"]()));
    expect(loadRecentColors()[0]).toEqual({ color: 0x336699, alpha: 0.4 });

    fireEvent.click(screen.getByRole("button"));
    fireEvent.change(alphaInput(), { target: { value: "90" } });
    fireEvent.blur(alphaInput());
    const recent = screen.getByTestId("color-picker-recent-colors").querySelector("button")!;
    expect(screen.getByText("#336699 · 40%")).toBeTruthy();
    fireEvent.click(recent);
    expect(alphaInput().value).toBe("40");
    expect(onPreview).toHaveBeenLastCalledWith(0x336699, 0.4);
  });

  const selectNamed = (name: string) => document.querySelector(`select[name="${name}"]`) as HTMLSelectElement;

  it("offers a transparency scale to the tools only in a picker with opacity, stepping the opacity of the base color", () => {
    const onPick = vi.fn();
    const { unmount } = render(<ToolsSection seedColor={0x336699} seedAlpha={0.5} workingColor={0x336699} workingAlpha={0.5} onPick={onPick} />);
    fireEvent.click(screen.getByText(m["color_picker.tools"]()));
    fireEvent.change(selectNamed(m["color_picker.tools.type_label"]()), { target: { value: "divergence" } });
    const scale = selectNamed(m["color_picker.tools.scale_label"]());
    expect([...scale.querySelectorAll("option")].map((o) => o.textContent)).toContain(m["color_picker.tools.scale.alpha"]());
    fireEvent.change(scale, { target: { value: "a" } });
    const swatches = screen.getByTestId("color-picker-divergence-swatches").querySelectorAll("button");
    // Step 10% from 50%: the plus row goes 60%, 70%, ...; the minus row 40%, 30%, ...
    fireEvent.click(swatches[0]);
    expect(onPick).toHaveBeenLastCalledWith(0x336699, 0.6);
    fireEvent.click(swatches[swatches.length - 1]);
    expect(onPick.mock.lastCall![0]).toBe(0x336699);
    expect(onPick.mock.lastCall![1]).toBeLessThan(0.5);
    unmount();

    render(<ToolsSection seedColor={0x336699} workingColor={0x336699} onPick={onPick} />);
    fireEvent.click(screen.getByText(m["color_picker.tools"]()));
    const plainScale = selectNamed(m["color_picker.tools.scale_label"]());
    expect([...plainScale.querySelectorAll("option")].map((o) => o.textContent)).not.toContain(m["color_picker.tools.scale.alpha"]());
  });

  it("reads only valid opacity fields, clamped, and leaves out what a file lacks", () => {
    expect(readAlphas({}, ["a", "b"])).toEqual({});
    expect(readAlphas({ a: 0.25, b: "x" }, ["a", "b"])).toEqual({ a: 0.25 });
    expect(readAlphas({ a: 2, b: -1 }, ["a", "b"])).toEqual({ a: 1, b: 0 });
    expect(readAlphas({ a: NaN }, ["a"])).toEqual({});
    expect(alphaOf(undefined)).toBe(1);
    expect(alphaOf(0)).toBe(0);
  });

  it("opens a saved element without opacity unchanged, and keeps opacity that is there", () => {
    const circle = defaultCircleData(1);
    expect(validateCircleData(circle, "d")).toEqual(circle);
    expect(validateCircleData({ ...circle, fillAlpha: 0.5, strokeAlpha: 0.25 }, "d")).toMatchObject({ fillAlpha: 0.5, strokeAlpha: 0.25 });
    const line = defaultLineData(1);
    expect(validateLineData(line, "d")).toEqual(line);
    expect(validateLineData({ ...line, endFillAlpha: 0.4 }, "d").endFillAlpha).toBe(0.4);
    const text = defaultTextData(1, "t");
    expect(validateTextData(text, "d")).toEqual(text);
    expect(validateTextData({ ...text, colorAlpha: 0.1, fillAlpha: 0.2, borderAlpha: 0.3 }, "d")).toMatchObject({ colorAlpha: 0.1, fillAlpha: 0.2, borderAlpha: 0.3 });
    const walkthrough = defaultWalkthroughData(1);
    expect(validateWalkthroughData(walkthrough, "d")).toEqual(walkthrough);
    expect(validateWalkthroughData({ ...walkthrough, colorAlpha: 0.6, otherColorAlpha: 0.7 }, "d")).toMatchObject({ colorAlpha: 0.6, otherColorAlpha: 0.7 });
  });

  const alphaInput = () => screen.getByLabelText(`${m["color_picker.channel.alpha"]()} value`) as HTMLInputElement;

  it("shows the picker's opacity row only for a color that has an opacity, and passes it as the second argument", () => {
    const onChange = vi.fn();
    const onPreview = vi.fn();
    const { unmount } = render(<ColorSwatch color={0x336699} alpha={0.5} onChange={onChange} onPreview={onPreview} />);
    fireEvent.click(screen.getByRole("button"));
    expect(alphaInput().value).toBe("50");
    fireEvent.change(alphaInput(), { target: { value: "20" } });
    fireEvent.blur(alphaInput());
    expect(onPreview).toHaveBeenLastCalledWith(0x336699, 0.2);
    fireEvent.click(screen.getByText(m["common.apply"]()));
    expect(onChange).toHaveBeenLastCalledWith(0x336699, 0.2);
    unmount();

    const plainChange = vi.fn();
    render(<ColorSwatch color={0x336699} onChange={plainChange} />);
    fireEvent.click(screen.getByRole("button"));
    expect(screen.queryByTestId("color-picker-alpha")).toBeNull();
  });

  it("restores the opening opacity with the color when the picker is cancelled", () => {
    const onChange = vi.fn();
    render(<ColorSwatch color={0x336699} alpha={0.5} onChange={onChange} />);
    fireEvent.click(screen.getByRole("button"));
    fireEvent.change(alphaInput(), { target: { value: "10" } });
    fireEvent.blur(alphaInput());
    expect(onChange).toHaveBeenLastCalledWith(0x336699, 0.1);
    fireEvent.click(screen.getByText(m["common.cancel"]()));
    expect(onChange).toHaveBeenLastCalledWith(0x336699, 0.5);
  });

  type Instruction = { action: string; data: { style: { alpha?: number; color?: number }; hole?: unknown } };
  const instructions = (g: { context: { instructions: unknown[] } }) => g.context.instructions as Instruction[];
  const plate = { ...defaultTextData(1, "t"), backgroundShape: "rectangle" as const, width: 100, height: 60, gap: 4, borderWidth: 3 };

  it("draws an opaque text plate as stacked layers and a translucent one as rings", () => {
    const opaque = instructions(drawTextPlate(plate, { x: 0, y: 0 }, 0xffffff)!);
    expect(opaque.map((i) => i.action)).toEqual(["fill", "fill", "fill"]);
    expect(opaque.map((i) => i.data.hole !== undefined)).toEqual([false, false, false]);

    // The gap and the border are rings (their inner shape is cut out); the fill is the body alone.
    const translucent = instructions(drawTextPlate({ ...plate, fillAlpha: 0.5, borderAlpha: 0.25 }, { x: 0, y: 0 }, 0xffffff)!);
    expect(translucent.map((i) => i.action)).toEqual(["fill", "fill", "fill"]);
    expect(translucent.map((i) => i.data.hole !== undefined)).toEqual([true, true, false]);
    expect(translucent.map((i) => i.data.style.alpha)).toEqual([1, 0.25, 0.5]);
  });

  it("keeps a translucent shape's fill and border from overlapping, and an opaque shape as it was", () => {
    const circle = { ...defaultCircleData(1), strokeWidth: 10, lineStyle: "solid" as const, borderPosition: "center" as const };
    const opaque = closedShapeDisplay("circle", circle);
    expect(opaque.getLocalBounds().width).toBeCloseTo(circle.radius * 2 + 10, 0);

    const fillBounds = (data: typeof circle) => {
      const g = closedShapeDisplay("circle", data);
      const fill = instructions(g).find((i) => i.action === "fill")!;
      return { fill, g };
    };
    expect(fillBounds(circle).fill.data.style.alpha).toBe(1);
    const translucent = fillBounds({ ...circle, fillAlpha: 0.5 });
    expect(translucent.fill.data.style.alpha).toBe(0.5);
    // The fill stops at the border's inner edge: half the width (5) inside the circle's outline.
    const pointsOf = (i: { data: unknown }) => (i.data as { path: { shapePath: { shapePrimitives: { shape: { points: number[] } }[] } } }).path.shapePath.shapePrimitives[0].shape.points;
    const radiusOf = (points: number[]) => Math.max(...points.filter((_, k) => k % 2 === 0).map((x) => Math.abs(x - circle.cx)));
    expect(radiusOf(pointsOf(translucent.fill))).toBeCloseTo(circle.radius - 5, 0);
    expect(radiusOf(pointsOf(fillBounds(circle).fill))).toBeCloseTo(circle.radius, 0);
  });

  it("gives a line's end decoration its own fill opacity and the stroke's", () => {
    const line = { ...defaultLineData(1), endEnd: { kind: "circle" as const, size: 40 }, strokeWidth: 4, endFillAlpha: 0.3, strokeAlpha: 0.6 };
    const g = lineDisplay(line);
    const alphas = instructions(g).map((i) => `${i.action}:${i.data.style.alpha}`);
    expect(alphas).toContain("stroke:0.6");
    expect(alphas).toContain("fill:0.3");
  });

  it("draws a translucent parallelogram plate as rings too", () => {
    const parallelogram = { ...plate, backgroundShape: "parallelogram" as const, skew: 10, fillAlpha: 0.5, borderAlpha: 0.25 };
    const rings = instructions(drawTextPlate(parallelogram, { x: 0, y: 0 }, 0xffffff)!);
    expect(rings.map((r) => r.data.hole !== undefined)).toEqual([true, true, false]);
    expect(rings.map((r) => r.data.style.alpha)).toEqual([1, 0.25, 0.5]);
  });

  it("insets a translucent arrow's fill from its stroke, and draws no fill for a border wider than the shape", () => {
    const area = (points: number[]) => Math.abs(points.reduce((sum, v, k) => (k % 2 === 0 ? sum + v * points[(k + 3) % points.length] - points[(k + 2) % points.length] * points[k + 1] : sum), 0)) / 2;
    const pointsOf = (i: { data: unknown }) => (i.data as { path: { shapePath: { shapePrimitives: { shape: { points: number[] } }[] } } }).path.shapePath.shapePrimitives[0].shape.points;
    const arrow = { ...defaultLineData(1), endEnd: { kind: "arrow" as const, size: 60 }, strokeWidth: 6, strokeAlpha: 0.5 };
    const list = instructions(lineDisplay(arrow));
    const fill = list.find((i) => i.action === "fill")!;
    const stroke = list.filter((i) => i.action === "stroke").pop()!;
    expect(area(pointsOf(fill))).toBeLessThan(area(pointsOf(stroke)));

    const thin = { ...defaultCircleData(1), radius: 10, strokeWidth: 60, lineStyle: "solid" as const, borderPosition: "center" as const, fillAlpha: 0.5 };
    expect(instructions(closedShapeDisplay("circle", thin)).some((i) => i.action === "fill")).toBe(false);
  });

  it("changes the opacity from the picker's slider, keeping the color", () => {
    const onPreview = vi.fn();
    render(<ColorSwatch color={0x336699} alpha={1} onChange={vi.fn()} onPreview={onPreview} />);
    fireEvent.click(screen.getByRole("button"));
    fireEvent.change(screen.getByRole("slider", { name: m["color_picker.channel.alpha"]() }), { target: { value: "30" } });
    expect(onPreview).toHaveBeenLastCalledWith(0x336699, 0.3);
  });
});
