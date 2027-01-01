import { Container } from "pixi.js";
import { describe, expect, it, vi } from "vitest";
import { warmCartesianCache } from "../domain/cartesianCache";
import { MazeAreaDisplay } from "../pixi/imageExport/MazeAreaDisplay";
import { CreaseExportOverlay } from "../pixi/imageExport/CreaseExportOverlay";
import { CutLinesOverlay } from "../pixi/imageExport/CutLinesOverlay";
import { floorGroupCuts, NO_MARGIN } from "../pixi/imageExport/exportContent";
import { RenderingRenderer } from "../pixi/rendering/RenderingRenderer";
import { useMazeStore } from "../store/mazeStore";
import { presetCreasesOf, presetTopologyOf } from "../store/presetTopology";
import { getFieldPreset } from "../wasm/mazeService";
import { fieldOf } from "./fieldConfigFixtures";
import { baseFloorFieldConfig, baseStoreState, TEST_FLOOR_ID as floor } from "./storeTestHelpers";

// Keep the real Pixi transforms and masks. Only the maze artwork is replaced.
let margin = NO_MARGIN;
const copies = new Set<Record<"content" | "overlay" | "highlight", Container>>();
vi.mock("../pixi/imageExport/modeRendererFactory", () => ({
  createModeRenderer: () => {
    const layers = { content: new Container(), overlay: new Container(), highlight: new Container() };
    copies.add(layers);
    return {
      layers,
      getRequiredExportMargin: () => margin,
      onViewportChanged: vi.fn(),
      prepareForExport: vi.fn(),
      setRenderPass: (pass: string) => { if (pass === "backdrop") copies.delete(layers); },
      destroy: () => copies.delete(layers),
    };
  },
}));

describe("icosahedron preview", () => {
  it.each(["vector_by_walls", "vector_by_corridors"] as const)("transfers %s layers consistently across previews", async (mode) => {
    const params = { side: 2, net: 0, mode: 0 } as const;
    const cfg = fieldOf("tri", { shape: "icosahedron", ...params });
    const topology = presetTopologyOf(cfg)!;
    const creases = presetCreasesOf(cfg)!;
    expect(creases).toHaveLength(19);
    const previous = useMazeStore.getState();
    useMazeStore.setState({
      ...baseStoreState(), openCard: "rendering", activeRenderMode: mode, activeFieldConfig: cfg,
      floorFields: { [floor]: baseFloorFieldConfig({ fieldConfig: cfg, selectedShape: "icosahedron" }) },
      floorTopology: { [floor]: topology }, floorCreases: { [floor]: creases },
      nodes: getFieldPreset(cfg.tessellation, "icosahedron", params).map(([x, y], id) => ({ id, x, y, i: 0 })),
    });
    warmCartesianCache(cfg, topology);
    const guides = new Container();
    const picture = new Container();
    const rendering = new RenderingRenderer(picture);
    const cuts = new CutLinesOverlay(guides);
    const folds = new CreaseExportOverlay(guides, () => rendering.cutPlan);
    const hasLines = () => guides.getLocalBounds().height > 0;
    try {
      cuts.onViewportChanged(500, 500, 1000, 1000, 1);
      const available = floorGroupCuts({ cfg, topology }).filter((c) => c.ok);
      expect(available).toHaveLength(1);
      const state = useMazeStore.getState();
      const setCreases = mode === "vector_by_walls" ? state.setVectorByWallsCreases : state.setVectorByCorridorsCreases;
      const showCuts = mode === "vector_by_walls" ? state.setVectorByWallsShowCutLines : state.setVectorByCorridorsShowCutLines;
      expect(hasLines()).toBe(false);
      setCreases({ showCreases: true });
      await Promise.resolve();
      expect(hasLines()).toBe(true);
      setCreases({ showCreases: false });
      await Promise.resolve();
      expect(hasLines()).toBe(false);
      state.setCutLine(floor, available[0].group, { mode: "auto", offset: 0 });
      await Promise.resolve();
      expect(hasLines()).toBe(true);
      showCuts(false);
      await Promise.resolve();
      expect(hasLines()).toBe(false);
      // Turning off the guides must preserve every shifted layer and its clip.
      const before = rendering.cutPlan!;
      // Edges can change the measured margin even when the nodes and cuts are unchanged.
      margin = { left: 10, right: 10, top: 10, bottom: 10 };
      useMazeStore.setState({ edges: [...state.edges] });
      await Promise.resolve();
      expect(rendering.cutPlan!.bounds).not.toEqual(before.bounds);
      const offsets = rendering.cutPlan!.offsets;
      expect(offsets.length).toBeGreaterThan(1);
      const checkCopies = (dx: number, dy: number) => {
        expect(copies.size).toBe(offsets.length);
        for (const layer of ["content", "overlay", "highlight"] as const) {
          const positions = Array.from(copies, (copy) => {
            const { x, y } = copy[layer].getGlobalPosition();
            return [x, y];
          });
          expect(positions).toEqual(offsets.map(([x, y]) => [x + dx, y + dy]));
        }
      };
      checkCopies(0, 0);
      const base = rendering.getModeRenderer(mode)!.layers.content;
      const clipped = () => {
        for (let ancestor = base.parent; ancestor; ancestor = ancestor.parent) {
          if (ancestor.mask) return true;
        }
        return false;
      };
      expect(clipped()).toBe(true);
      state.setCutLine(floor, available[0].group, null);
      await Promise.resolve();
      expect(clipped()).toBe(false);
      expect(copies.size).toBe(1);
      expect(base.getGlobalPosition()).toMatchObject({ x: 0, y: 0 });

      // A fresh area must use the same offsets immediately, before the first PNG frame.
      useMazeStore.setState({ openCard: "compositions" });
      copies.delete(rendering.getModeRenderer(mode)!.layers);
      state.setCutLine(floor, available[0].group, { mode: "auto", offset: 0 });
      setCreases({ showCreases: true });
      const area = new MazeAreaDisplay({ floorId: floor, area: null, offset: { x: 23, y: -15 } });
      try {
        checkCopies(23, -15);
        useMazeStore.setState({ openCard: "image_export" });
        await Promise.resolve();
        area.prepareForExport();
        checkCopies(23, -15);
      } finally {
        area.destroy();
      }
    } finally {
      rendering.destroy();
      picture.destroy();
      folds.destroy();
      cuts.destroy();
      guides.destroy();
      useMazeStore.setState(previous, true);
      margin = NO_MARGIN;
      copies.clear();
    }
  });
});
