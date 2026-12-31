import { afterEach, describe, expect, it, vi } from "vitest";
import { claimHotkeys } from "../keyboard/hotkeyClaims";

function press(target: EventTarget, type: "keydown" | "keyup", init: KeyboardEventInit = { code: "KeyP" }): KeyboardEvent {
  const event = new KeyboardEvent(type, { bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(event);
  return event;
}

describe("claimHotkeys", () => {
  const releases: Array<() => void> = [];
  afterEach(() => {
    while (releases.length) releases.pop()!();
    document.body.innerHTML = "";
  });

  function claim(onDown: (e: KeyboardEvent) => boolean, onUp = vi.fn()) {
    releases.push(claimHotkeys({ onDown, onUp }));
    return onUp;
  }

  it("keeps a consumed press, its repeats and its release away from the focused control", () => {
    const slider = document.createElement("input");
    slider.type = "range";
    document.body.append(slider);
    const seen = vi.fn();
    slider.addEventListener("keydown", seen);
    slider.addEventListener("keyup", seen);
    const onDown = vi.fn(() => true);
    const onUp = claim(onDown);

    const down = press(slider, "keydown");
    press(slider, "keydown", { code: "KeyP", repeat: true });
    const up = press(slider, "keyup");

    expect(seen).not.toHaveBeenCalled();
    expect(down.defaultPrevented).toBe(true);
    expect(up.defaultPrevented).toBe(true);
    expect(onDown).toHaveBeenCalledTimes(1);
    expect(onUp).toHaveBeenCalledTimes(1);
  });

  it("takes the focus off the control, as the browser would show a focus ring on it", () => {
    const slider = document.createElement("input");
    slider.type = "range";
    document.body.append(slider);
    slider.focus();
    claim(() => true);

    press(slider, "keydown");

    expect(document.activeElement).toBe(document.body);
  });

  it("does not offer presses while the focus is inside a modal dialog", () => {
    const dialog = document.createElement("div");
    dialog.setAttribute("aria-modal", "true");
    const slider = document.createElement("input");
    slider.type = "range";
    dialog.append(slider);
    document.body.append(dialog);
    slider.focus();
    const onDown = vi.fn(() => true);
    claim(onDown);

    const down = press(slider, "keydown");

    expect(onDown).not.toHaveBeenCalled();
    expect(down.defaultPrevented).toBe(false);
    expect(document.activeElement).toBe(slider);
  });

  it("keeps the focus on the control for an unclaimed press", () => {
    const slider = document.createElement("input");
    slider.type = "range";
    document.body.append(slider);
    slider.focus();
    claim(() => false);

    press(slider, "keydown");

    expect(document.activeElement).toBe(slider);
  });

  it("lets an unclaimed press through", () => {
    const button = document.createElement("button");
    document.body.append(button);
    const seen = vi.fn();
    button.addEventListener("keydown", seen);
    claim(() => false);

    press(button, "keydown");

    expect(seen).toHaveBeenCalledTimes(1);
  });

  it("does not offer presses typed into a text field", () => {
    const input = document.createElement("input");
    input.type = "text";
    document.body.append(input);
    const onDown = vi.fn(() => true);
    claim(onDown);

    press(input, "keydown");

    expect(onDown).not.toHaveBeenCalled();
  });

  it("asks the newest claim first and stops at the first one that consumes", () => {
    const older = vi.fn(() => true);
    const newer = vi.fn(() => true);
    claim(older);
    claim(newer);

    press(document.body, "keydown");

    expect(newer).toHaveBeenCalledTimes(1);
    expect(older).not.toHaveBeenCalled();
  });

  it("reports the release when the claim is dropped while its key is still held", () => {
    const onUp = vi.fn();
    const release = claimHotkeys({ onDown: () => true, onUp });
    press(document.body, "keydown");

    release();

    expect(onUp).toHaveBeenCalledTimes(1);
  });

  it("reports held keys as released when the window loses focus", () => {
    const onUp = claim(() => true);
    press(document.body, "keydown");

    window.dispatchEvent(new Event("blur"));
    const up = press(document.body, "keyup");

    expect(onUp).toHaveBeenCalledTimes(1);
    expect(up.defaultPrevented).toBe(false);
  });

  it("ignores the release of a key it did not consume", () => {
    const onUp = claim(() => false);
    const up = press(document.body, "keyup");

    expect(onUp).not.toHaveBeenCalled();
    expect(up.defaultPrevented).toBe(false);
  });
});
