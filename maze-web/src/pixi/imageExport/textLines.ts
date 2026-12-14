import type { Container } from "pixi.js";
import type { LabelFont } from "../../domain/renderers/fontChoice";
import { makeLabelText } from "../renderers/labelFont";
import { makeCenteredLabel } from "../renderers/msdfFont";
import type { TextLinePlacement } from "./textLayout";

/** The glyph whose ink centre stands for the middle of a line of text. */
const REFERENCE_GLYPH = "H";

/** Adds the laid-out lines of a text to `root`, each one label anchored at the left of its pen and the middle of its line box. The line
 *  box is not centred on what the eye sees: caps sit above its middle. Every line gets the same correction, taken from a fixed
 *  reference glyph (never from the line's own ink), so the block looks centred and no line moves with its letters. */
export function addTextLines(root: Container, lines: readonly TextLinePlacement[], font: LabelFont, fontSize: number, color: number, alpha: number): void {
  const reference = makeCenteredLabel(REFERENCE_GLYPH, font, fontSize, color);
  const inkShift = reference.pivot.y;
  reference.destroy();
  for (const { line, x, y } of lines) {
    if (line === "") continue;
    const label = makeLabelText(line, font, fontSize, color);
    label.anchor.set(0, 0.5);
    label.pivot.y = inkShift;
    label.position.set(x, y);
    label.alpha = alpha;
    root.addChild(label);
  }
}
