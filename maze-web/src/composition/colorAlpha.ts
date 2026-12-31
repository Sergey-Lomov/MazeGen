/** The opacity of a composition element's color (GitHub issue #1125) is a field of its own next to the color (`strokeAlpha` beside
 *  `strokeColor`), 0 (invisible) to 1 (opaque). A field a file lacks, as every file written before opacity existed does, means
 *  opaque, so such a file opens unchanged and the readers add a field only when the file carries a valid one. */

/** The opacity a missing field stands for. */
export const OPAQUE = 1;

/** A stored opacity as a number to draw with: opaque when absent. */
export function alphaOf(alpha: number | undefined): number {
  return alpha ?? OPAQUE;
}

/** The valid opacity fields among `keys` that `obj` carries, each clamped to 0..1; an absent or non-finite one is left out. */
export function readAlphas<K extends string>(obj: Record<string, unknown>, keys: readonly K[]): Partial<Record<K, number>> {
  const read: Partial<Record<K, number>> = {};
  for (const key of keys) {
    const value = obj[key];
    if (typeof value === "number" && Number.isFinite(value)) read[key] = Math.min(1, Math.max(0, value));
  }
  return read;
}
