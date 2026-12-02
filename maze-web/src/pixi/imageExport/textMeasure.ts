import type { LabelFont } from "../../domain/renderers/fontChoice";
import { makeLabelText } from "../renderers/labelFont";
import { measureText } from "../textFit";
import type { MeasureText } from "./textLayout";

/** Advance width of a string in `font` at `fontSize`, as the label that draws it measures it (spaces count, glyph ink does not).
 *  Each distinct string is measured once. */
export function makeTextMeasure(font: LabelFont, fontSize: number): MeasureText {
  const widths = new Map<string, number>();
  return (text) => {
    if (text === "") return 0;
    let width = widths.get(text);
    if (width === undefined) {
      const probe = makeLabelText(text, font, fontSize, 0);
      width = probe.width;
      probe.destroy();
      widths.set(text, width);
    }
    return width;
  };
}

const REFERENCE_SIZE = 100;

/** The measure of `font` at any size, each size measured on a label of that size, as the element's display measures: widths do
 *  not scale exactly with the size (pixel rounding of the labels), and a fit that relied on a scaled width would overflow the
 *  display's wrapping by a pixel and lose a line. Each size is measured once. */
export function makeSizedTextMeasure(font: LabelFont): (fontSize: number) => MeasureText {
  const bySize = new Map<number, MeasureText>();
  return (fontSize) => {
    let measure = bySize.get(fontSize);
    if (!measure) {
      measure = makeTextMeasure(font, fontSize);
      bySize.set(fontSize, measure);
    }
    return measure;
  };
}

/** Height of a capital letter in font sizes (measured on "H", the glyph the line centring uses too): the visible height of a line
 *  of text, which is less than its line box. */
export function capHeightRatio(font: LabelFont): number {
  return measureText("H", font, REFERENCE_SIZE).height / REFERENCE_SIZE;
}
