import type { TestTextData } from "../../composition/elementTypes";
import { VECTOR_FONT_FAMILY } from "../../domain/renderers/fontChoice";
import { measureText } from "../textFit";

export const TEST_TEXT_FONT = { family: VECTOR_FONT_FAMILY, weight: 400 } as const;

/** Where the stand-in text element's label goes so that its glyph ink (not its line box) starts at the element's `x`, `y`:
 *  the label is `makeCenteredLabel`'s, centred on its ink horizontally and vertically. `width` and `height` are the ink's
 *  own extent, measured by the same code that measures labels for the text fit, so the display and everything that sizes
 *  the canvas to it (`compositionBounds`) agree to the pixel. */
export function testTextLayout(d: TestTextData): { originX: number; originY: number; width: number; height: number } {
  const ink = measureText(d.text, TEST_TEXT_FONT, d.fontSize);
  return { originX: d.x - ink.left, originY: d.y + ink.height / 2, width: ink.right - ink.left, height: ink.height };
}
