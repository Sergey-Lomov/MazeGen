import { describe, it, expect } from "vitest";
import { currentSidePanelOpenMode, openAsChild, withSidePanelMode } from "../store/sidePanelMode";

describe("side panel opening mode (GitHub issue #1111)", () => {
  it("is replace outside any scope", () => {
    expect(currentSidePanelOpenMode()).toBe("replace");
  });

  it("openAsChild scopes push to the call and returns its result", () => {
    expect(openAsChild(() => currentSidePanelOpenMode())).toBe("push");
    expect(currentSidePanelOpenMode()).toBe("replace");
  });

  it("nested scopes restore the enclosing mode", () => {
    withSidePanelMode("push", () => {
      withSidePanelMode("replace", () => expect(currentSidePanelOpenMode()).toBe("replace"));
      expect(currentSidePanelOpenMode()).toBe("push");
    });
    expect(currentSidePanelOpenMode()).toBe("replace");
  });

  it("restores the mode when the call throws", () => {
    expect(() => openAsChild(() => { throw new Error("boom"); })).toThrow("boom");
    expect(currentSidePanelOpenMode()).toBe("replace");
  });
});
