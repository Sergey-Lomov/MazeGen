import { describe, it, expect } from "vitest";
import { NavigationDeferral } from "../pixi/renderers/NavigationDeferral";

describe("NavigationDeferral (GitHub issue #1149)", () => {
  it("draws on the first render even during a drag", () => {
    const deferral = new NavigationDeferral();
    expect(deferral.begin(true)).toBe(false);
    expect(deferral.begin(true)).toBe(true);
  });

  it("defers while dragging and reports the release once drawn state is stale", () => {
    const deferral = new NavigationDeferral();
    deferral.begin(false);
    expect(deferral.released(false)).toBe(false);
    expect(deferral.begin(true)).toBe(true);
    expect(deferral.released(true)).toBe(false);
    expect(deferral.released(false)).toBe(true);
    expect(deferral.begin(false)).toBe(false);
    expect(deferral.released(false)).toBe(false);
  });
});
