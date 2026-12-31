import { colorToHex } from "./colorFormat";

/** The checkerboard that shows through a transparent color (a swatch, the picker's preview, the alpha track). */
export const CHECKERBOARD_BACKGROUND = "repeating-conic-gradient(#bdbdbd 0% 25%, #ffffff 0% 50%) 50% / 12px 12px";

/** CSS `background` of a swatch showing `color` at `alpha`: plain when opaque; otherwise split along the diagonal, the top-left
 *  half the color without opacity and the bottom-right half the color as it really looks, over the checkerboard. */
export function colorWithAlphaBackground(color: number, alpha: number): string {
  if (alpha >= 1) return colorToHex(color);
  const hex = colorToHex(color);
  const translucent = `${hex}${alphaHex(alpha)}`;
  return `linear-gradient(to bottom right, ${hex} 50%, transparent 50%), linear-gradient(${translucent}, ${translucent}), ${CHECKERBOARD_BACKGROUND}`;
}

/** Tooltip text of a color: its hex, with the opacity in percent when it is not opaque. */
export function colorWithAlphaLabel(color: number, alpha: number): string {
  return alpha >= 1 ? colorToHex(color) : `${colorToHex(color)} · ${Math.min(99, Math.round(alpha * 100))}%`;
}

function alphaHex(alpha: number): string {
  return Math.round(Math.min(1, Math.max(0, alpha)) * 255).toString(16).padStart(2, "0");
}
