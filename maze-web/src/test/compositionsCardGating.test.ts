import { describe, expect, it } from "vitest";
import { compositionActive, compositionEditing, floorPictureShown } from "../composition/elementTypes";
import { activeSelectedElementId } from "../composition/compositionSelection";
import { exportPictureCard, modeRendererCardOpen } from "../pixi/imageExport/modeRendererCard";
import type { FeatureId } from "../store/tessellationTypes";

const select = (openCard: FeatureId, compositionTool: string | null = null) => ({ openCard, selectedCompositionElementId: "e", compositionTool });

describe("the Compositions card (GitHub issue #1120)", () => {
  it("draws the composition on the Compositions and Image Export cards only, and edits it on the Compositions card alone", () => {
    expect(compositionActive({ openCard: "compositions" })).toBe(true);
    expect(compositionActive({ openCard: "image_export" })).toBe(true);
    expect(compositionActive({ openCard: "rendering" })).toBe(false);
    expect(compositionEditing({ openCard: "compositions" })).toBe(true);
    expect(compositionEditing({ openCard: "image_export" })).toBe(false);
  });

  it("keeps the selection dormant on the Image Export card, and active on the Compositions card even with an element tool picked", () => {
    expect(activeSelectedElementId(select("compositions"))).toBe("e");
    expect(activeSelectedElementId(select("image_export"))).toBeNull();
    expect(activeSelectedElementId(select("compositions", "text"))).toBe("e");
  });

  it("hides the active floor's own picture behind the composition on both cards", () => {
    const base = { compositions: [{ id: "c", name: "C", elements: [] }], activeCompositionId: "c" };
    expect(floorPictureShown({ ...base, openCard: "compositions" })).toBe(false);
    expect(floorPictureShown({ ...base, openCard: "image_export" })).toBe(false);
    expect(floorPictureShown({ ...base, openCard: "post_edit" })).toBe(true);
  });

  it("runs the export mode renderers on both cards, and the rendering ones on the Rendering card only", () => {
    expect(exportPictureCard("compositions")).toBe(true);
    expect(modeRendererCardOpen("compositions", "image_export")).toBe(true);
    expect(modeRendererCardOpen("image_export", "image_export")).toBe(true);
    expect(modeRendererCardOpen("compositions", "rendering")).toBe(false);
    expect(modeRendererCardOpen("rendering", "rendering")).toBe(true);
    expect(modeRendererCardOpen("analytics", "image_export")).toBe(false);
  });
});
