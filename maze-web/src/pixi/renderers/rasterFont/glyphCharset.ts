import { LOCALE_MSDF_CHARSETS } from "../../../i18n/localeCharsets";
import { BASE_LATIN, COMMON, expandCharsets } from "./charsetSets";

export { expandCharsets };

/** The character set converted when a raster font's MSDF atlas is built (GitHub issue #966): the union of the
 *  base Latin letters, the symbols every label may use and the sets the locales declare
 *  (`LOCALE_MSDF_CHARSETS`). Anything else a label needs is generated on demand. */

/** A short fingerprint of a code point list: part of the atlas cache identity, so a changed set is noticed. */
export function charsetVersion(points: readonly number[]): string {
  let hash = 0x811c9dc5;
  for (const point of points) hash = Math.imul(hash ^ point, 0x01000193) >>> 0;
  return `${points.length}:${hash.toString(16)}`;
}

export interface GlyphCharset {
  codepoints: number[];
  version: string;
}

let cached: GlyphCharset | null = null;

/** The set every atlas is built with: base Latin, common symbols and every locale's declaration. All locales
 *  count, not only the active one, so switching the interface language never rebuilds an atlas. */
export function currentCharset(): GlyphCharset {
  if (!cached) {
    const codepoints = expandCharsets([BASE_LATIN, COMMON, ...Object.values(LOCALE_MSDF_CHARSETS)]);
    cached = { codepoints, version: charsetVersion(codepoints) };
  }
  return cached;
}
