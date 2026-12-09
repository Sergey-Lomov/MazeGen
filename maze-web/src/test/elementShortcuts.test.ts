import { describe, expect, it } from "vitest";
import { ELEMENT_TYPES } from "../composition/elementTypes";
import { elementForShortcut, elementShortcut } from "../composition/elementShortcuts";

describe("element tool hotkeys (GitHub issue #1120)", () => {
  it("gives every element type its own key, and each key picks that type back", () => {
    const keys = ELEMENT_TYPES.map((t) => elementShortcut(t.id));
    expect(keys.every((k) => k !== undefined)).toBe(true);
    expect(new Set(keys).size).toBe(ELEMENT_TYPES.length);
    for (const type of ELEMENT_TYPES) {
      const key = elementShortcut(type.id)!;
      expect(elementForShortcut(/^\d$/.test(key) ? `Digit${key}` : `Key${key}`)).toBe(type.id);
    }
  });

  it("reads the numpad like the digit row and ignores other keys", () => {
    expect(elementForShortcut("Numpad1")).toBe("text");
    expect(elementForShortcut("KeyG")).toBe("grid");
    expect(elementForShortcut("Digit0")).toBeNull();
    expect(elementForShortcut("KeyZ")).toBeUndefined();
  });
});
