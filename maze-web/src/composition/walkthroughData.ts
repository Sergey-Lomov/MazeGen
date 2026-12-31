import { CSS_FONT_WEIGHTS, DEFAULT_LABEL_FONT, withMsdfConversion, type LabelFont } from "../domain/renderers/fontChoice";
import { DEFAULT_MAZE_RENDER_STYLE } from "../domain/defaultMazeRenderStyle";
import { assertObject, optEnum, optNumber } from "../validation/validatePrimitives";
import { readAlphas } from "./colorAlpha";

export const WALKTHROUGH_TYPE_ID = "walkthrough";

/** How a step is drawn: a letter (square field only), an arrow turned by the exit's direction on the canvas, or the cell with the
 *  side to leave through highlighted. */
export const WALKTHROUGH_STYLES = ["letters", "arrows", "icons"] as const;
export type WalkthroughStyle = (typeof WALKTHROUGH_STYLES)[number];

/** How much of the route is written down: `full`, `compact` or `minimal` (see `walkthroughSteps` for what each marks). */
export const WALKTHROUGH_MODES = ["full", "compact", "minimal"] as const;
export type WalkthroughMode = (typeof WALKTHROUGH_MODES)[number];

/** What the directions of the steps are measured from: `absolute` is the canvas (up is up on the screen), `relative` is the player's
 *  own heading (up is straight ahead, right is a turn to the player's right), which is the only meaningful reading on a polyhedron.
 *  `marks` writes the route down in the navigation marks of the active render mode instead of directions (GitHub issue #1141). The
 *  UI calls the parameter "Navigation"; the saved key stays `orientation`. */
export const WALKTHROUGH_ORIENTATIONS = ["absolute", "relative", "marks"] as const;
export type WalkthroughOrientation = (typeof WALKTHROUGH_ORIENTATIONS)[number];

/** The symbol sizes the edit panel offers (world units, the side of one symbol's square). */
export const WALKTHROUGH_SYMBOL_SIZE_RANGE = { min: 6, max: 60 } as const;

/** The font sizes the edit panel offers for the walkthrough written as a string (world units). */
export const WALKTHROUGH_FONT_SIZE_RANGE = { min: 6, max: 60 } as const;

/** The most characters a separator holds. */
export const WALKTHROUGH_SEPARATOR_MAX = 16;

/** The grid sizes the edit panel offers (world units, the side of one grid cell). */
export const WALKTHROUGH_CELL_SIZE_RANGE = { min: 6, max: 60 } as const;

/** The icons style's line widths the edit panel offers (world units). */
export const WALKTHROUGH_LINE_WIDTH_RANGE = { min: 1, max: 10 } as const;

/** Data of a `walkthrough` element (GitHub issue #1103): the written solution of the maze as a row-by-row table of symbols, one per
 *  step (`walkthroughSteps`), in a frame of its own size on the main canvas. `x`, `y` is the frame's top-left corner. What does
 *  not fit the frame is not drawn and is reported as a warning. */
export interface WalkthroughData {
  x: number;
  y: number;
  width: number;
  height: number;
  style: WalkthroughStyle;
  /** What the sequence holds. */
  mode: WalkthroughMode;
  /** Whether directions are absolute (canvas), relative to the player's heading (GitHub issue #1135) or replaced by marks (#1141). */
  orientation: WalkthroughOrientation;
  /** The side of a symbol's square. */
  symbolSize: number;
  /** The side of a grid cell: the table's pitch. A symbol is drawn at its own size in the centre of its cell, so the two sizes
   *  together set where symbols stand, not only how big they are. */
  cellSize: number;
  /** `#RRGGBB`. The icons style's target side colour. */
  color: string;
  /** `#RRGGBB`, the icons style's non-target sides. */
  otherColor: string;
  /** Opacity of `color` and of `otherColor`, 0 to 1; absent means opaque (`colorAlpha.ts`). */
  colorAlpha?: number;
  otherColorAlpha?: number;
  /** The icons style's line width (world units). */
  lineWidth: number;
  /** The font of the letters and of the string (`WalkthroughRepresentation` text). */
  font: LabelFont;
  /** The string representation (text navigation marks, GitHub issue #1141): the font size. */
  fontSize: number;
  /** The string representation: what is put between two marks. */
  separator: string;
}

const COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;

const hex6 = (n: number) => `#${n.toString(16).padStart(6, "0")}`;

export const DEFAULT_WALKTHROUGH_FRAME = { width: 240, height: 120 } as const;

export function defaultWalkthroughData(ordinal: number): WalkthroughData {
  const o = 20 + 40 * ((ordinal - 1) % 8);
  return {
    x: o,
    y: o,
    ...DEFAULT_WALKTHROUGH_FRAME,
    style: "arrows",
    mode: "compact",
    orientation: "absolute",
    symbolSize: 32,
    cellSize: 40,
    color: hex6(DEFAULT_MAZE_RENDER_STYLE.wall.color),
    // The default colour of the grid outside the maze.
    otherColor: hex6(DEFAULT_MAZE_RENDER_STYLE.grid.color),
    lineWidth: 3,
    font: { ...DEFAULT_LABEL_FONT },
    fontSize: 16,
    separator: " - ",
  };
}

function positive(obj: Record<string, unknown>, key: string, fallback: number): number {
  const n = optNumber(obj, key, fallback);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

function finite(obj: Record<string, unknown>, key: string, fallback: number): number {
  const n = optNumber(obj, key, fallback);
  return Number.isFinite(n) ? n : fallback;
}

function readFont(raw: unknown, fallback: LabelFont): LabelFont {
  if (typeof raw !== "object" || raw === null) return fallback;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.family !== "string" || typeof obj.weight !== "number" || !(CSS_FONT_WEIGHTS as readonly number[]).includes(obj.weight)) return fallback;
  return withMsdfConversion({ family: obj.family, weight: obj.weight }, typeof obj.msdf === "boolean" ? obj.msdf : true);
}

/** Read leniently like the text's: a missing or invalid field takes its default, a number out of range is clamped; only data that
 *  is not an object is refused. */
export function validateWalkthroughData(raw: unknown, path: string): WalkthroughData {
  const obj = assertObject(raw, path);
  const d = defaultWalkthroughData(1);
  return {
    x: finite(obj, "x", d.x),
    y: finite(obj, "y", d.y),
    width: positive(obj, "width", d.width),
    height: positive(obj, "height", d.height),
    style: optEnum(obj, "style", WALKTHROUGH_STYLES, d.style),
    mode: optEnum(obj, "mode", WALKTHROUGH_MODES, d.mode),
    orientation: optEnum(obj, "orientation", WALKTHROUGH_ORIENTATIONS, d.orientation),
    symbolSize: Math.min(WALKTHROUGH_SYMBOL_SIZE_RANGE.max, Math.max(WALKTHROUGH_SYMBOL_SIZE_RANGE.min, positive(obj, "symbolSize", d.symbolSize))),
    cellSize: Math.min(WALKTHROUGH_CELL_SIZE_RANGE.max, Math.max(WALKTHROUGH_CELL_SIZE_RANGE.min, positive(obj, "cellSize", d.cellSize))),
    color: typeof obj.color === "string" && COLOR_PATTERN.test(obj.color) ? obj.color : d.color,
    otherColor: typeof obj.otherColor === "string" && COLOR_PATTERN.test(obj.otherColor) ? obj.otherColor : d.otherColor,
    lineWidth: Math.min(WALKTHROUGH_LINE_WIDTH_RANGE.max, Math.max(WALKTHROUGH_LINE_WIDTH_RANGE.min, positive(obj, "lineWidth", d.lineWidth))),
    ...readAlphas(obj, ["colorAlpha", "otherColorAlpha"]),
    font: readFont(obj.font, d.font),
    fontSize: Math.min(WALKTHROUGH_FONT_SIZE_RANGE.max, Math.max(WALKTHROUGH_FONT_SIZE_RANGE.min, positive(obj, "fontSize", d.fontSize))),
    separator: typeof obj.separator === "string" ? Array.from(obj.separator).slice(0, WALKTHROUGH_SEPARATOR_MAX).join("") : d.separator,
  };
}

/** Whether the walkthrough may draw text in its font: letters, or navigation by marks (its text marks are written as a string, and
 *  whether they are text depends on the renderer, so the font is kept ready for the whole mode). */
export function walkthroughUsesFont(d: Pick<WalkthroughData, "orientation" | "style">): boolean {
  return d.orientation === "marks" || d.style === "letters";
}

/** The table the symbols form in a frame: how many grid cells fit as columns and rows, and the top-left corner of the grid cell of
 *  symbol `index` (left to right, then top to bottom). `fits` is false when `count` symbols do not all fit. */
export function walkthroughLayout(
  d: Pick<WalkthroughData, "width" | "height" | "cellSize">,
  count: number,
): { columns: number; rows: number; capacity: number; fits: boolean; position: (index: number) => { x: number; y: number } } {
  const pitch = d.cellSize;
  const columns = Math.max(0, Math.floor(d.width / pitch + 1e-9));
  const rows = Math.max(0, Math.floor(d.height / pitch + 1e-9));
  const capacity = columns * rows;
  return {
    columns,
    rows,
    capacity,
    fits: count <= capacity,
    position: (index) => ({ x: (index % Math.max(1, columns)) * pitch, y: Math.floor(index / Math.max(1, columns)) * pitch }),
  };
}
