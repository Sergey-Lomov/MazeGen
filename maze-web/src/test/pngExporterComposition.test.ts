import { describe, it, expect, vi, beforeEach } from "vitest";
import { fieldOf } from "./fieldConfigFixtures";

// PngExporter with a composition (GitHub issue #1126): pixi and the display factories are replaced by recording fakes,
// so the test checks what the exporter measures and draws, not pixels.

interface FakeNode {
  position: { x: number; y: number; set(x: number, y: number): void };
  pivot: { x: number; y: number; set(x: number, y: number): void };
  scale: { set(s: number): void };
  rotation: number;
  mask: unknown;
  children: FakeNode[];
  addChild(child: FakeNode): void;
  removeChild(child: FakeNode): void;
  destroy(): void;
}

const textures: { width: number; height: number }[] = [];
const rendered: { container: FakeNode; clearColor: unknown }[] = [];
const viewports: number[][] = [];
const displayCalls: string[] = [];

vi.mock("pixi.js", () => {
  const point = () => ({ x: 0, y: 0, set(x: number, y: number) { this.x = x; this.y = y; } });
  class Container implements FakeNode {
    position = point();
    pivot = point();
    scale = { set(_s: number) {} };
    rotation = 0;
    mask: unknown = null;
    children: FakeNode[] = [];
    addChild(child: FakeNode) { this.children.push(child); }
    removeChild(child: FakeNode) { this.children = this.children.filter((c) => c !== child); }
    destroy() {}
  }
  class Graphics extends Container {
    rect() { return this; }
    poly() { return this; }
    fill() { return this; }
    moveTo() { return this; }
    lineTo() { return this; }
    stroke() { return this; }
  }
  const RenderTexture = { create: (size: { width: number; height: number }) => { textures.push(size); return { destroy() {} }; } };
  return { Container, Graphics, RenderTexture };
});

vi.mock("../pixi/imageExport/modeRendererFactory", () => ({
  createModeRenderer: () => ({
    getRequiredExportMargin: () => ({ left: 5, right: 5, top: 5, bottom: 5 }),
    getBackgroundColor: () => 0xabcdef,
    hasOverlay: false,
    onViewportChanged: () => {},
    setRenderPass: () => {},
    destroy: () => {},
  }),
}));

vi.mock("../pixi/imageExport/compositionElementDisplays", async () => {
  const { Container } = await import("pixi.js");
  const display = () => Object.assign(new Container(), {
    prepareForExport: () => { displayCalls.push("prepareForExport"); },
    onViewportChanged: (...v: number[]) => { displayCalls.push("onViewportChanged"); viewports.push(v); },
  });
  return { COMPOSITION_ELEMENT_DISPLAYS: { rectangle: display, circle: display } };
});

const { PngExporter } = await import("../pixi/imageExport/PngExporter");
const { useMazeStore } = await import("../store/mazeStore");
const { DEFAULT_PNG_EXPORT_SETTINGS } = await import("../store/slices/imageExportSlice");
const { baseStoreState, TEST_FLOOR_ID } = await import("./storeTestHelpers");
const { defaultRectangleData } = await import("../composition/shapeData");
const { compositionBounds } = await import("../pixi/imageExport/compositionBounds");
const { computeDigitalExportFit } = await import("../domain/imageExport/exportFit");
const { NO_MARGIN } = await import("../pixi/imageExport/exportContent");

const field = fieldOf("square", { shape: "rect", cols: 6, rows: 5 });
const nodes = Array.from({ length: 30 }, (_, id) => ({ id, x: id % 6, y: Math.floor(id / 6), i: 0 }));

const element = (id: string, visible = true) => ({
  id, type: "rectangle", name: id, visible, locked: false, rotation: 0, data: defaultRectangleData(1),
});

function setState(elements: ReturnType<typeof element>[]) {
  const base = baseStoreState();
  useMazeStore.setState({
    ...base,
    activeFieldConfig: field,
    nodes,
    floorTopology: { [TEST_FLOOR_ID]: null },
    openCard: "image_export",
    activeRenderMode: "vector_by_walls",
    pngExportSettings: DEFAULT_PNG_EXPORT_SETTINGS,
    compositions: [{ id: "c1", name: "Composition 1", elements }],
    activeCompositionId: "c1",
  } as never);
}

const app = {
  renderer: {
    render: vi.fn((options: { container: FakeNode; clearColor?: unknown }) => { rendered.push({ container: options.container, clearColor: options.clearColor }); }),
    extract: { canvas: () => ({ convertToBlob: async () => new Blob(["png"], { type: "image/png" }) }) },
  },
};

beforeEach(() => {
  textures.length = 0;
  rendered.length = 0;
  viewports.length = 0;
  displayCalls.length = 0;
  app.renderer.render.mockClear();
});

describe("PngExporter composition", () => {
  it("sizes the sheet to the composition's bounds and draws every visible element once", async () => {
    setState([element("a"), element("hidden", false), element("b")]);
    const state = useMazeStore.getState();
    const box = compositionBounds(state, () => ({ left: 5, right: 5, top: 5, bottom: 5 }))!;
    const expected = computeDigitalExportFit(field, nodes, NO_MARGIN, DEFAULT_PNG_EXPORT_SETTINGS.digital, { box });

    expect(await new PngExporter(app as never).export(DEFAULT_PNG_EXPORT_SETTINGS)).not.toBeNull();

    expect(textures).toEqual([{ width: expected.width, height: expected.height }]);
    expect(rendered).toHaveLength(1);
    expect(rendered[0].clearColor).toBe(0x00000000);
    // One holder per visible element, over the whole frame under the export's screen transform.
    expect(rendered[0].container.children).toHaveLength(2);
    const screen = [expected.x, expected.y, expected.width, expected.height, expected.scale];
    expect(viewports).toEqual([screen, screen]);
  });

  it("prepares every element for the export before it gets the viewport", async () => {
    setState([element("a"), element("b")]);
    await new PngExporter(app as never).export(DEFAULT_PNG_EXPORT_SETTINGS);
    expect(displayCalls).toEqual(["prepareForExport", "onViewportChanged", "prepareForExport", "onViewportChanged"]);
  });

  it("turns a rotated element about the centre of its box, as the canvas does", async () => {
    setState([{ ...element("turned"), rotation: 90 }]);
    await new PngExporter(app as never).export(DEFAULT_PNG_EXPORT_SETTINGS);
    const holder = rendered[0].container.children[0];
    const data = defaultRectangleData(1);
    expect(holder.rotation).toBeCloseTo(Math.PI / 2);
    expect(holder.pivot.x).toBeCloseTo(data.x + data.width / 2);
    expect(holder.pivot.y).toBeCloseTo(data.y + data.height / 2);
    expect(holder.position).toMatchObject({ x: holder.pivot.x, y: holder.pivot.y });
  });

  it("has nothing to export while the composition draws nothing", async () => {
    setState([element("hidden", false)]);
    expect(await new PngExporter(app as never).export(DEFAULT_PNG_EXPORT_SETTINGS)).toBeNull();
    expect(textures).toHaveLength(0);
    expect(rendered).toHaveLength(0);
  });
});
