import { TEXT_LINE_HEIGHT, alignmentParts, type TextData } from "../../composition/textData";

/** One laid-out line of a text element, relative to the centre of the element's frame (the rotation pivot): `x` is the
 *  pen's left edge, `y` the middle of the line's box. */
export interface TextLinePlacement {
  line: string;
  x: number;
  y: number;
}

export const ELLIPSIS = "…";

/** Advance width of a string in the element's font and size: spaces count, glyph ink does not. */
export type MeasureText = (text: string) => number;

/** Breaks one paragraph (no `\n`) into lines no wider than `width`, at spaces; a word wider than the frame is broken
 *  between characters. Spaces at the start of the paragraph stay, the spaces at a break are dropped. */
function wrapParagraph(paragraph: string, width: number, measure: MeasureText): string[] {
  const lines: string[] = [];
  let line: string | null = null;
  const flush = () => {
    if (line !== null) lines.push(line.trimEnd());
    line = null;
  };
  for (const word of paragraph.split(" ")) {
    const candidate: string = line === null ? word : `${line} ${word}`;
    if (measure(candidate) <= width) {
      line = candidate;
      continue;
    }
    flush();
    if (measure(word) <= width) {
      line = word;
      continue;
    }
    for (const char of Array.from(word)) {
      const next: string = line === null ? char : line + char;
      if (line !== null && measure(next) > width) {
        flush();
        line = char;
      } else {
        line = next;
      }
    }
  }
  flush();
  return lines.length > 0 ? lines : [""];
}

/** `line` shortened until it and an ellipsis fit in `width`. */
function ellipsize(line: string, width: number, measure: MeasureText): string {
  let chars = Array.from(line.trimEnd());
  while (chars.length > 0 && measure(chars.join("") + ELLIPSIS) > width) chars = chars.slice(0, -1);
  return chars.join("").trimEnd() + ELLIPSIS;
}

/** How a plate whose width depends on the block of text (a capsule: a flatter block reaches further into its rounded ends)
 *  bounds the text. `halfWidthFor(blockHalfHeight)` is the half width of the area for a block that high, and `capRatio` is
 *  the height of a capital letter in font sizes: the block's ink, which is what must stay inside the plate, is the lines above
 *  the last plus that capital's height, not whole line boxes, whose leading is empty. */
export interface BlockBounds {
  halfWidthFor: (blockHalfHeight: number) => number;
  capRatio: number;
}

/** Height of the ink of a block of `lines` lines: the line pitch for every line but the last, and a capital for the last
 *  (`bounds`), or whole line boxes without bounds. */
function blockHeight(lines: number, fontSize: number, lineHeight: number, bounds?: BlockBounds): number {
  return bounds ? (lines - 1) * lineHeight + bounds.capRatio * fontSize : lines * lineHeight;
}

/** The most lines whose block is no higher than `height`. */
function blockCapacity(height: number, fontSize: number, lineHeight: number, bounds?: BlockBounds): number {
  return bounds ? Math.floor((height - bounds.capRatio * fontSize) / lineHeight) + 1 : Math.floor(height / lineHeight);
}

/** The width of the area for a block of `lines` lines: the frame's, or with `bounds` that of a block as high as its ink. */
function widthForBlock(lines: number, frameWidth: number, fontSize: number, lineHeight: number, bounds?: BlockBounds): number {
  return bounds ? bounds.halfWidthFor(blockHeight(lines, fontSize, lineHeight, bounds) / 2) * 2 : frameWidth;
}

/** Wraps `text` for the smallest number of lines `n` (up to `capacity`) whose block holds the text wrapped at the width for `n`
 *  lines. When no `n` does, the text wrapped at the width for `capacity` lines (more lines than fit, to be cut by the caller). */
function wrapForBlock(text: string, capacity: number, fontSize: number, lineHeight: number, frameWidth: number, measure: MeasureText, bounds?: BlockBounds): { lines: string[]; width: number } {
  let width = frameWidth;
  let lines: string[] = [];
  for (let n = 1; n <= capacity; n++) {
    width = widthForBlock(n, frameWidth, fontSize, lineHeight, bounds);
    lines = text.split("\n").flatMap((paragraph) => wrapParagraph(paragraph, width, measure));
    if (lines.length <= n) break;
  }
  return { lines, width };
}

/** Lays the text out inside its frame. Lines break at `\n` and wrap at the frame's width; only as many lines as the frame's
 *  height holds (at least one) are kept, and when some are dropped the last one ends with an ellipsis, so nothing is drawn
 *  outside the frame. The horizontal part of `align` places each line by its advance width (leading spaces shift it) and the vertical
 *  part places the block of lines. The vertical place of a line depends only on its index, never on its glyphs. With
 *  `bounds` the frame's width is that of the block the text makes (see `BlockBounds`), and `d.width` is its narrowest value. */
export function layoutText(
  d: Pick<TextData, "text" | "width" | "height" | "fontSize" | "align">,
  measure: MeasureText,
  bounds?: BlockBounds,
): TextLinePlacement[] {
  const { h, v } = alignmentParts(d.align);
  const lineHeight = d.fontSize * TEXT_LINE_HEIGHT;
  const capacity = Math.max(1, blockCapacity(d.height, d.fontSize, lineHeight, bounds));
  const { lines: all, width } = wrapForBlock(d.text, capacity, d.fontSize, lineHeight, d.width, measure, bounds);
  const lines = all.slice(0, capacity);
  if (all.length > capacity) lines[lines.length - 1] = ellipsize(lines[lines.length - 1], width, measure);
  const block = lines.length * lineHeight;
  const top = v === "top" ? -d.height / 2 : v === "bottom" ? d.height / 2 - block : -block / 2;
  return lines.map((line, i) => {
    const lineWidth = measure(line);
    return {
      line,
      x: h === "left" ? -width / 2 : h === "right" ? width / 2 - lineWidth : -lineWidth / 2,
      y: top + i * lineHeight + lineHeight / 2,
    };
  });
}

/** Whether the whole text fits an area of `width` x `height` at `fontSize` without being cut: no word wider than the area (it
 *  would be broken between characters) and the wrapped lines no taller than the area. With `bounds` the width may grow
 *  as the block gets flatter (see `BlockBounds`). */
export function textFitsArea(text: string, width: number, height: number, fontSize: number, measure: MeasureText, bounds?: BlockBounds): boolean {
  if (width <= 0 || height <= 0) return false;
  const lineHeight = fontSize * TEXT_LINE_HEIGHT;
  const capacity = blockCapacity(height, fontSize, lineHeight, bounds);
  // A fixed width fits or not at the most lines the height holds; a width that depends on the block is tried for every count.
  for (let n = bounds ? 1 : capacity; n <= capacity; n++) {
    const w = widthForBlock(n, width, fontSize, lineHeight, bounds);
    let lines = 0;
    let broken = false;
    for (const paragraph of text.split("\n")) {
      if (paragraph.split(" ").some((word) => measure(word) > w)) { broken = true; break; }
      lines += wrapParagraph(paragraph, w, measure).length;
    }
    if (!broken && lines <= n) return true;
  }
  return false;
}

/** The largest whole font size in `min..max` at which the text fits the area (`textFitsArea`), `min` when none does, `null` for
 *  an empty text, which has nothing to fit. `measureAt` gives the measure of a size. */
export function fitFontSize(
  text: string,
  width: number,
  height: number,
  measureAt: (fontSize: number) => MeasureText,
  min: number,
  max: number,
  bounds?: BlockBounds,
): number | null {
  if (text.trim() === "") return null;
  let low = min;
  let high = max;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (textFitsArea(text, width, height, mid, measureAt(mid), bounds)) low = mid;
    else high = mid - 1;
  }
  return low;
}
