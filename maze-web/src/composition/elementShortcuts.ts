import { ELEMENT_TYPES } from "./elementTypes";
import { GRID_TYPE_ID } from "./gridData";
import { MAZE_AREA_TYPE_ID } from "./mazeAreaData";

/** Hotkey of the select tool (no element tool picked). */
export const SELECT_SHORTCUT = "0";

/** Types with a fixed letter key; the others take digits 1 to 9 in the order of `ELEMENT_TYPES`. */
const LETTER_KEYS: Record<string, string> = { [MAZE_AREA_TYPE_ID]: "A", [GRID_TYPE_ID]: "G" };

const digitTypes = () => ELEMENT_TYPES.filter((t) => !(t.id in LETTER_KEYS));

/** Hotkey of an element tool on the Compositions card (GitHub issue #1120), as the field editor's tools have: A for the maze area, G for
 *  the grid, digits 1 to 9 for the other types in the order of `ELEMENT_TYPES` (0 is the select tool). */
export function elementShortcut(typeId: string): string | undefined {
  if (typeId in LETTER_KEYS) return LETTER_KEYS[typeId];
  const index = digitTypes().findIndex((t) => t.id === typeId);
  return index < 0 || index > 8 ? undefined : String(index + 1);
}

/** What a key code picks: an element type, `null` for the select tool, `undefined` for other keys (digits of the main row and the numpad). */
export function elementForShortcut(code: string): string | null | undefined {
  for (const [typeId, key] of Object.entries(LETTER_KEYS)) if (code === `Key${key}`) return typeId;
  const match = /^(?:Digit|Numpad)([0-9])$/.exec(code);
  if (!match) return undefined;
  if (match[1] === SELECT_SHORTCUT) return null;
  return digitTypes()[Number(match[1]) - 1]?.id;
}
