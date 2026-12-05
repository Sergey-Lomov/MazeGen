import { describe, expect, it } from "vitest";
import { isTypingTarget } from "../pixi/domUtils";

function input(type: string): HTMLInputElement {
  const el = document.createElement("input");
  el.type = type;
  return el;
}

describe("isTypingTarget", () => {
  it("treats text inputs and textareas as typing targets", () => {
    expect(isTypingTarget(input("text"))).toBe(true);
    expect(isTypingTarget(input("number"))).toBe(true);
    expect(isTypingTarget(document.createElement("textarea"))).toBe(true);
  });

  it("does not treat non-text inputs as typing targets", () => {
    for (const type of ["range", "checkbox", "radio", "file", "button", "color"]) {
      expect(isTypingTarget(input(type))).toBe(false);
    }
  });

  it("ignores non-element targets", () => {
    expect(isTypingTarget(null)).toBe(false);
    expect(isTypingTarget(document.createElement("div"))).toBeFalsy();
  });
});
