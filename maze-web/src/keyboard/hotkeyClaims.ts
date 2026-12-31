import { isTypingTarget } from "../pixi/domUtils";

/** A window-level hotkey owner. `onDown` returns `true` when it consumed the press. */
export interface HotkeyClaim {
  onDown: (event: KeyboardEvent) => boolean;
  /** Called when the key of a consumed press is released, or when the claim is released while the key is still held. */
  onUp?: (code: string) => void;
}

const claims: HotkeyClaim[] = [];
/** `code` of every consumed press that has not been released yet, with the claim that consumed it. */
const consumed = new Map<string, HotkeyClaim>();
let listening = false;

function dispatchDown(event: KeyboardEvent): void {
  if (event.defaultPrevented || isTypingTarget(event.target) || insideModal()) return;
  const held = consumed.get(event.code);
  if (held) {
    // Auto-repeat of a consumed press must not reach the focused control either.
    swallow(event);
    return;
  }
  for (let i = claims.length - 1; i >= 0; i--) {
    const claim = claims[i];
    if (!claim.onDown(event)) continue;
    consumed.set(event.code, claim);
    swallow(event);
    dropFocusRing();
    return;
  }
}

/** Keys typed while the focus is in a modal dialog belong to that dialog (its own Enter / Space confirm, Tab trap). */
function insideModal(): boolean {
  const active = document.activeElement;
  return active instanceof HTMLElement && active.closest('[aria-modal="true"]') !== null;
}

/** The browser turns `:focus-visible` on for the focused control at any key press, even one that is stopped before it gets there.
 *  Only taking the focus away keeps the ring (e.g. on a slider that was dragged with the mouse) from showing. */
function dropFocusRing(): void {
  const active = document.activeElement;
  if (active instanceof HTMLElement && active !== document.body) active.blur();
}

function dispatchUp(event: KeyboardEvent): void {
  const claim = consumed.get(event.code);
  if (!claim) return;
  consumed.delete(event.code);
  claim.onUp?.(event.code);
  swallow(event);
}

function dispatchBlur(): void {
  // The release happens in another window, so the key is no longer held here: the claimants are told it is up.
  const held = [...consumed];
  consumed.clear();
  for (const [code, claim] of held) claim.onUp?.(code);
}

/** Stops the event before it reaches the focused control (which would react, e.g. show a focus ring) and any other listener. */
function swallow(event: KeyboardEvent): void {
  event.preventDefault();
  event.stopImmediatePropagation();
}

function ensureListeners(): void {
  if (listening) return;
  window.addEventListener("keydown", dispatchDown, true);
  window.addEventListener("keyup", dispatchUp, true);
  window.addEventListener("blur", dispatchBlur);
  listening = true;
}

function maybeRemoveListeners(): void {
  if (!listening || claims.length !== 0) return;
  window.removeEventListener("keydown", dispatchDown, true);
  window.removeEventListener("keyup", dispatchUp, true);
  window.removeEventListener("blur", dispatchBlur);
  consumed.clear();
  listening = false;
}

/** Claims hotkeys in the capture phase of `window`, so a consumed press (down, repeats and up) never reaches the focused
 *  control or any later listener. Presses in a text-entry field are never offered. The newest claim is asked first.
 *  Returns the function that releases the claim. */
export function claimHotkeys(claim: HotkeyClaim): () => void {
  claims.push(claim);
  ensureListeners();
  return () => {
    const index = claims.indexOf(claim);
    if (index !== -1) claims.splice(index, 1);
    for (const [code, owner] of consumed) {
      if (owner !== claim) continue;
      consumed.delete(code);
      claim.onUp?.(code);
    }
    maybeRemoveListeners();
  };
}
