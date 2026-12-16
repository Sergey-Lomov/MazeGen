import { describe, expect, it } from "vitest";
import { SharedViewKeeper } from "../pixi/sharedViewKeeper";

const view = (x: number, scale = 1) => ({ x, y: 0, scale });

describe("SharedViewKeeper", () => {
  it("hands back the last view seen outside the export, whatever the export did meanwhile", () => {
    const keeper = new SharedViewKeeper();
    keeper.onViewport(view(10, 2), false);
    keeper.enterExport();
    keeper.onViewport(view(99, 5), true);
    expect(keeper.leaveExport()).toEqual(view(10, 2));
  });

  it("ignores a stale export view reported after the card changed back but before leaving is handled", () => {
    const keeper = new SharedViewKeeper();
    keeper.onViewport(view(10), false);
    keeper.onViewport(view(99), true);
    keeper.onViewport(view(99), false);
    expect(keeper.leaveExport()).toEqual(view(10));
  });

  it("records the restored view reported after leaving was handled", () => {
    const keeper = new SharedViewKeeper();
    keeper.onViewport(view(10), false);
    keeper.onViewport(view(99), true);
    keeper.leaveExport();
    keeper.onViewport(view(10), false);
    keeper.onViewport(view(99), false);
    expect(keeper.leaveExport()).toEqual(view(99));
  });

  it("counts the export as on from enterExport even before any viewport change under it", () => {
    const keeper = new SharedViewKeeper();
    keeper.onViewport(view(10), false);
    keeper.enterExport();
    keeper.onViewport(view(99), false);
    expect(keeper.leaveExport()).toEqual(view(10));
  });

  it("has nothing to restore before any view was recorded", () => {
    expect(new SharedViewKeeper().leaveExport()).toBeNull();
  });
});
