/** `<input type>` values that accept typed text; every other type (range, checkbox, file, ...) takes none. */
const TEXT_ENTRY_INPUT_TYPES = new Set(["text", "number", "search", "email", "url", "tel", "password", "date", "datetime-local", "month", "time", "week"]);

/** True when keyboard events from `target` belong to a text field, not to the canvas tools.
 *  Non-text inputs (e.g. a focused or dragged range slider) are not typing targets, so hotkeys
 *  such as hold-P preview must reach the app while they have focus. */
export function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target instanceof HTMLInputElement) return TEXT_ENTRY_INPUT_TYPES.has(target.type);
  return target.tagName === "TEXTAREA" || target.isContentEditable;
}
