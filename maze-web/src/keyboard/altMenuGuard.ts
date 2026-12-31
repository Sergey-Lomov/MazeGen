import { isTypingTarget } from "../pixi/domUtils";

const isAlt = (e: KeyboardEvent) => e.code === "AltLeft" || e.code === "AltRight";

/** Alt is a drag modifier on the canvas (it breaks a curve's smooth join). Pressed and released on its own it opens the browser's
 *  system menu, which breaks a drag that releases Alt before the mouse button. Cancelling both the press and the release of a lone
 *  Alt, in the capture phase so no other handler can get in the way, keeps the menu closed. Combinations with Alt are untouched and
 *  text fields keep the default. Returns the function that removes the listeners. */
export function installAltMenuGuard(target: Window = window): () => void {
  const guard = (e: KeyboardEvent) => {
    if (isAlt(e) && !isTypingTarget(e.target)) e.preventDefault();
  };
  target.addEventListener("keydown", guard, true);
  target.addEventListener("keyup", guard, true);
  return () => {
    target.removeEventListener("keydown", guard, true);
    target.removeEventListener("keyup", guard, true);
  };
}
