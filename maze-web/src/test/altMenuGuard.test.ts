import { afterEach, describe, expect, it } from "vitest";
import { installAltMenuGuard } from "../keyboard/altMenuGuard";

describe("installAltMenuGuard (GitHub issue #1120)", () => {
  let remove: (() => void) | null = null;
  afterEach(() => remove?.());

  const press = (type: "keydown" | "keyup", code: string, target: EventTarget = window) => {
    const e = new KeyboardEvent(type, { code, bubbles: true, cancelable: true });
    target.dispatchEvent(e);
    return e.defaultPrevented;
  };

  it("cancels the press and the release of Alt, but no other key", () => {
    remove = installAltMenuGuard();
    expect(press("keydown", "AltLeft")).toBe(true);
    expect(press("keyup", "AltRight")).toBe(true);
    expect(press("keydown", "KeyA")).toBe(false);
  });

  it("leaves Alt alone in a text field and after it is removed", () => {
    remove = installAltMenuGuard();
    const input = document.body.appendChild(document.createElement("input"));
    expect(press("keyup", "AltLeft", input)).toBe(false);
    input.remove();
    remove();
    expect(press("keyup", "AltLeft")).toBe(false);
    remove = null;
  });
});
