import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { Container } from "pixi.js";

const created: { mode: string; card: string | undefined; onViewportChanged: ReturnType<typeof vi.fn>; destroy: ReturnType<typeof vi.fn> }[] = [];
vi.mock("../pixi/imageExport/modeRendererFactory", () => ({
  createModeRenderer: vi.fn((mode: string, _container: unknown, _source: unknown, card?: string) => {
    const renderer = {
      mode, card,
      layers: { content: new Container(), overlay: new Container(), highlight: new Container() },
      setRenderPass: vi.fn(), onViewportChanged: vi.fn(), destroy: vi.fn(),
    };
    created.push(renderer);
    return renderer;
  }),
}));

const { RenderingRenderer } = await import("../pixi/rendering/RenderingRenderer");
const { useMazeStore } = await import("../store/mazeStore");
const { baseStoreState } = await import("./storeTestHelpers");

/** The Rendering card draws through its own mode renderer instances (GitHub issue #1121). */
describe("RenderingRenderer", () => {
  let container: Container;
  let renderer: InstanceType<typeof RenderingRenderer>;

  beforeEach(() => {
    created.length = 0;
    useMazeStore.setState({ ...baseStoreState(), openCard: "analytics", activeRenderMode: "vector_by_walls" });
    container = new Container();
    renderer = new RenderingRenderer(container);
  });

  afterEach(() => {
    renderer.destroy();
    container.destroy({ children: true });
  });

  it("builds no mode renderer while another card is open", () => {
    expect(created).toHaveLength(0);
  });

  it("builds the active mode's renderer for the rendering card, never reusing the export card", () => {
    useMazeStore.setState({ openCard: "rendering" });
    expect(created).toHaveLength(1);
    expect(created[0]).toMatchObject({ mode: "vector_by_walls", card: "rendering" });
  });

  it("builds one renderer per mode and reuses it when the card is reopened", () => {
    useMazeStore.setState({ openCard: "rendering" });
    useMazeStore.setState({ openCard: "analytics" });
    useMazeStore.setState({ openCard: "rendering" });
    expect(created).toHaveLength(1);
    useMazeStore.setState({ activeRenderMode: "vector_by_corridors" });
    expect(created.map((c) => c.mode)).toEqual(["vector_by_walls", "vector_by_corridors"]);
    expect(container.children.map((child) => child.visible)).toEqual([false, true]);
  });

  it("does not draw for the image export card", () => {
    useMazeStore.setState({ openCard: "image_export" });
    expect(created).toHaveLength(0);
  });

  it("forwards the viewport to the active renderer only while its card is open", () => {
    renderer.onViewportChanged(1, 2, 300, 200, 1.5);
    useMazeStore.setState({ openCard: "rendering" });
    expect(created[0].onViewportChanged).toHaveBeenLastCalledWith(1, 2, 300, 200, 1.5);
    renderer.onViewportChanged(5, 6, 300, 200, 2);
    expect(created[0].onViewportChanged).toHaveBeenLastCalledWith(5, 6, 300, 200, 2);
    created[0].onViewportChanged.mockClear();
    useMazeStore.setState({ openCard: "analytics" });
    renderer.onViewportChanged(7, 8, 300, 200, 2);
    expect(created[0].onViewportChanged).not.toHaveBeenCalled();
  });

  it("destroys its renderers", () => {
    useMazeStore.setState({ openCard: "rendering" });
    renderer.destroy();
    expect(created[0].destroy).toHaveBeenCalledTimes(1);
    renderer = new RenderingRenderer(container);
  });
});
