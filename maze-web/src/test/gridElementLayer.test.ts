import { describe, expect, it } from "vitest";
import { Container } from "pixi.js";
import { useMazeStore } from "../store/mazeStore";
import { defaultCompositionState, compositionTransientUi } from "../store/slices/compositionSlice";
import { CompositionLayer } from "../pixi/imageExport/CompositionLayer";

describe("grid element on the composition layer (GitHub issue #1104)", () => {
  it("draws the element and builds it again when the tessellation changes", () => {
    useMazeStore.setState({ ...defaultCompositionState(), ...compositionTransientUi, openCard: "image_export" });
    const parent = new Container();
    const layer = new CompositionLayer(parent, () => ({ left: 0, top: 0, right: 0, bottom: 0 }));
    layer.onViewportChanged(0, 0, 400, 300, 1);
    useMazeStore.getState().addCompositionElement("grid");
    const root = parent.children[0];
    expect(root.children).toHaveLength(1);
    const first = root.children[0];
    useMazeStore.setState({ activeFieldConfig: { ...useMazeStore.getState().activeFieldConfig } });
    expect(root.children).toHaveLength(1);
    expect(root.children[0]).not.toBe(first);
    layer.destroy();
  });
});
