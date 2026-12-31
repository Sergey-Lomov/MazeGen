// Free of runtime imports on purpose: `tools/msdf/generate.mjs` imports this file directly under Node (type stripping), so
// the baked fonts and the runtime-converted atlases are built from the same sets (GitHub issue #1142).

import type { CharsetSpec } from "../../../i18n/localeCharsets.ts";

export const BASE_LATIN: CharsetSpec = { ranges: [[0x41, 0x5a], [0x61, 0x7a]] };

/** Digits, ASCII punctuation and symbols common in labels. */
export const COMMON: CharsetSpec = { ranges: [[0x30, 0x39]], chars: " :;,.!?'\"()[]{}#+-=_*%@&/\\|<>~^$№«»–—…°±×÷€•·§∞≤≥≠" };

/** Code points of `specs`, ascending and without duplicates; characters beyond the BMP count once. */
export function expandCharsets(specs: readonly CharsetSpec[]): number[] {
  const points = new Set<number>();
  for (const spec of specs) {
    for (const [from, to] of spec.ranges ?? []) for (let point = from; point <= to; point++) points.add(point);
    for (const char of spec.chars ?? "") points.add(char.codePointAt(0)!);
  }
  return [...points].sort((a, b) => a - b);
}
