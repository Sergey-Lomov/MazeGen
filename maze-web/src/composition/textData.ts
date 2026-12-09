import { CSS_FONT_WEIGHTS, DEFAULT_LABEL_FONT, withMsdfConversion, type LabelFont } from "../domain/renderers/fontChoice";
import { DEFAULT_MAZE_RENDER_STYLE } from "../domain/defaultMazeRenderStyle";
import { TEXT_PLATE_SHAPES, type TextPlateStyle } from "../store/imageExportTypes";
import { DEFAULT_FLOOR_LABEL_SETTINGS } from "../store/slices/imageExportDefaults";
import { DEFAULT_TEXT_MARGIN, PLATE_SKEW_RANGE } from "../domain/renderConstants";
import { assertObject, optEnum, optNumber } from "../validation/validatePrimitives";
import { readAlphas } from "./colorAlpha";

export const TEXT_TYPE_ID = "text";

/** Where the text sits in its frame: one of nine positions, `<vertical>_<horizontal>`; the middle row and column omit the part. */
export const TEXT_ALIGNMENTS = [
  "top_left", "top_center", "top_right",
  "middle_left", "center", "middle_right",
  "bottom_left", "bottom_center", "bottom_right",
] as const;
export type TextAlignment = (typeof TEXT_ALIGNMENTS)[number];

/** The horizontal and vertical part of an alignment. */
export function alignmentParts(align: TextAlignment): { h: "left" | "center" | "right"; v: "top" | "middle" | "bottom" } {
  if (align === "center") return { h: "center", v: "middle" };
  const [first, second] = align.split("_");
  if (first === "middle") return { h: second as "left" | "right", v: "middle" };
  return { h: (second ?? "center") as "left" | "center" | "right", v: first as "top" | "bottom" };
}

/** Data of a `text` element (GitHub issue #1101): multiline text in a frame of its own size on the main canvas, in its
 *  world units, on an optional backplate: the same `TextPlateStyle` the floor label has, drawn by the same `drawTextPlate`;
 *  the frame is the plate's size, and the text fills the frame less `textMargin`. `x`, `y` is the top-left corner of the frame before rotation; `rotation` turns the frame (and the text in
 *  it) around the frame's centre. `width` and `height` are independent of the text. Lines break at `\n` and wrap at the
 *  frame's width; the text never leaves the frame: what does not fit vertically is cut and the last line that does fit
 *  ends with an ellipsis. `align` places the block of lines in the frame, and each line within it horizontally. */
export interface TextData extends TextPlateStyle {
  x: number;
  y: number;
  /** Degrees, clockwise on the canvas. */
  rotation: number;
  text: string;
  font: LabelFont;
  fontSize: number;
  /** `#RRGGBB`. */
  color: string;
  /** Opacity of the text, of the plate's fill and of its border, each 0 to 1; absent means opaque (`colorAlpha.ts`). */
  colorAlpha?: number;
  fillAlpha?: number;
  borderAlpha?: number;
  align: TextAlignment;
  /** Distance the text keeps from the plate edge (the frame edge without a plate), as `TextStyleFields.textMargin`. */
  textMargin: number;
}

const COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;

export const DEFAULT_TEXT_FRAME = { width: 240, height: 80 } as const;

/** The font sizes the edit panel offers. */
export const TEXT_FONT_SIZE_RANGE = { min: 6, max: 200 } as const;

/** Distance between the baselines of two lines, as a multiple of the font size. */
export const TEXT_LINE_HEIGHT = 1.25;

/** A new text is drawn in the default wall color. */
export function defaultTextData(ordinal: number, text: string): TextData {
  const step = 40 * ((ordinal - 1) % 8);
  return {
    x: 20 + step,
    y: 20 + step,
    ...DEFAULT_TEXT_FRAME,
    rotation: 0,
    text,
    font: { ...DEFAULT_LABEL_FONT },
    fontSize: 24,
    color: `#${DEFAULT_MAZE_RENDER_STYLE.wall.color.toString(16).padStart(6, "0")}`,
    align: "center",
    textMargin: DEFAULT_TEXT_MARGIN,
    // No plate until asked for; its look, once on, is the floor label's.
    backgroundShape: "none",
    cornerRadius: DEFAULT_FLOOR_LABEL_SETTINGS.cornerRadius,
    skew: DEFAULT_FLOOR_LABEL_SETTINGS.skew,
    gap: DEFAULT_FLOOR_LABEL_SETTINGS.gap,
    borderWidth: DEFAULT_FLOOR_LABEL_SETTINGS.borderWidth,
    fillColor: DEFAULT_FLOOR_LABEL_SETTINGS.fillColor,
    borderColor: DEFAULT_FLOOR_LABEL_SETTINGS.borderColor,
  };
}

/** The font as saved, or `fallback` for anything that is not a font (an unknown CSS weight included). */
function readFont(raw: unknown, fallback: LabelFont): LabelFont {
  if (typeof raw !== "object" || raw === null) return fallback;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.family !== "string" || typeof obj.weight !== "number" || !(CSS_FONT_WEIGHTS as readonly number[]).includes(obj.weight)) return fallback;
  return withMsdfConversion({ family: obj.family, weight: obj.weight }, typeof obj.msdf === "boolean" ? obj.msdf : true);
}

/** A finite number of at least `min` (greater than it when `strict`), else `fallback`. */
function optAtLeast(obj: Record<string, unknown>, key: string, fallback: number, min: number, strict = false): number {
  const n = optNumber(obj, key, fallback);
  return Number.isFinite(n) && (strict ? n > min : n >= min) ? n : fallback;
}

/** Reads the data of a text element leniently, as the render settings are read: a missing or invalid field takes its default
 *  (`defaultTextData`), a number outside its range is clamped, so a file from an older version, or one with a bad value, still
 *  opens. Only a value that is not an object at all is rejected. */
export function validateTextData(raw: unknown, path: string): TextData {
  const obj = assertObject(raw, path);
  const d = defaultTextData(1, "");
  const color = typeof obj.color === "string" && COLOR_PATTERN.test(obj.color) ? obj.color : d.color;
  return {
    x: optNumber(obj, "x", d.x),
    y: optNumber(obj, "y", d.y),
    width: optAtLeast(obj, "width", d.width, 0, true),
    height: optAtLeast(obj, "height", d.height, 0, true),
    rotation: optNumber(obj, "rotation", d.rotation),
    text: typeof obj.text === "string" ? obj.text : d.text,
    font: readFont(obj.font, d.font),
    fontSize: Math.min(TEXT_FONT_SIZE_RANGE.max, Math.max(TEXT_FONT_SIZE_RANGE.min, optAtLeast(obj, "fontSize", d.fontSize, 0, true))),
    color,
    align: optEnum(obj, "align", TEXT_ALIGNMENTS, d.align),
    textMargin: optAtLeast(obj, "textMargin", d.textMargin, 0),
    backgroundShape: optEnum(obj, "backgroundShape", TEXT_PLATE_SHAPES, d.backgroundShape),
    cornerRadius: optAtLeast(obj, "cornerRadius", d.cornerRadius, 0),
    skew: Math.min(PLATE_SKEW_RANGE.max, optAtLeast(obj, "skew", d.skew, 0)),
    gap: optAtLeast(obj, "gap", d.gap, 0),
    borderWidth: optAtLeast(obj, "borderWidth", d.borderWidth, 0),
    fillColor: optNumber(obj, "fillColor", d.fillColor),
    borderColor: optNumber(obj, "borderColor", d.borderColor),
    ...readAlphas(obj, ["colorAlpha", "fillAlpha", "borderAlpha"]),
  };
}

/** The frame's centre: the pivot of the rotation and the origin of the text's own layout. */
export function textFrameCentre(d: Pick<TextData, "x" | "y" | "width" | "height">): { x: number; y: number } {
  return { x: d.x + d.width / 2, y: d.y + d.height / 2 };
}

/** The frame's corners after rotation, clockwise from the top-left one. */
export function textFrameCorners(d: Pick<TextData, "x" | "y" | "width" | "height" | "rotation">): { x: number; y: number }[] {
  const c = textFrameCentre(d);
  const rad = (d.rotation * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sy]) => {
    const dx = (sx * d.width) / 2;
    const dy = (sy * d.height) / 2;
    return { x: c.x + dx * cos - dy * sin, y: c.y + dx * sin + dy * cos };
  });
}
