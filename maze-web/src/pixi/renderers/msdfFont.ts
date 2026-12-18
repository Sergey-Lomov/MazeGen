import { Cache } from "pixi.js";
import type { AbstractBitmapFont } from "pixi.js";
import { VECTOR_FONT_FAMILY, msdfFace, type LabelFont } from "../../domain/renderers/fontChoice";
import { canvasInkCentreOffset, makeLabelText, usesCanvasText } from "./labelFont";
import { loadMsdfFamily } from "./msdfLoader";

/** MSDF (multi-channel signed distance field) bitmap fonts for canvas labels (GitHub issue #352).
 *
 *  Plain pixi `Text` rasterizes each instance at a fixed pixel size and blurs once the viewport
 *  zooms past it. An MSDF `BitmapText` stays crisp at any zoom because the GPU reconstructs the
 *  glyph edges from the distance field.
 *
 *  pixi.js v8 has no runtime MSDF generator — the bundled atlases are baked offline
 *  (`tools/msdf/generate.mjs`, `npm run gen:msdf`) from `tools/msdf/Roboto-{Regular,Bold}.ttf` and
 *  committed under `public/fonts/` as `.fnt` (AngelCode XML — pixi's bitmap-font loader only
 *  recognizes `.fnt`/`.xml` by extension; a `.json` atlas loads as a plain object and `BitmapText`
 *  silently falls back to a blurry runtime canvas font). `msdfLoader.ts` loads them on demand (GitHub
 *  issue #982); this module loads the default one at startup.
 *
 *  Each font bakes its own set of weights (MSDF glyph shapes can't be synthesized bold at runtime;
 *  `fontChoice.ts`'s `MSDF_FONTS` lists them), so the chosen weight actually switches. Every canvas-label call site (`floorBadge`,
 *  `MarkerIndexRenderer`, `VerticalConnectionRenderer`, `MazeGraphRenderer`) picks its font name
 *  via {@link msdfFontFamily}. A new label that needs a glyph outside the baked charset must
 *  extend the shared sets in `rasterFont/charsetSets.ts` (or a locale's in `i18n/localeCharsets.ts`) and re-run `npm run gen:msdf` (see
 *  `maze-web/CLAUDE.md`). */

/** `BitmapText`'s `style.fontFamily` value for `font` — the `face` recorded in the baked atlas of its
 *  nearest baked weight (its source `.ttf`'s font-face name). Use this rather than literal names at
 *  call sites. */
export function msdfFontFamily(font: LabelFont): string {
  return msdfFace(font).atlasName;
}

/** The regular-weight Roboto atlas name — for call sites that draw a single fixed weight (debug node
 *  labels). */
export const MSDF_FONT_FAMILY = msdfFontFamily({ family: "", weight: 400 });

/** How far `text`'s glyph-ink centre sits *below* a `BitmapText`'s transform origin when it's
 *  drawn with `anchor.set(0.5)` — scaled to `fontSize`, in local pixels. Feed straight into
 *  `pivot.y` to lift the ink onto the origin.
 *
 *  `anchor.set(0.5)` centres the font's *line box*, not the glyph ink, so descender-less labels
 *  (our digits / roman numerals / uppercase) sit low. Computed from the baked atlas's own metrics,
 *  matching how pixi lays a `BitmapText` out (`getBitmapTextLayout` + `BitmapText.updateBounds`):
 *
 *   - a glyph's ink spans `(yOffset + baseLineOffset) .. (yOffset + glyphHeight + baseLineOffset)`
 *     below the line-box top (atlas units);
 *   - `anchor.y = 0.5` then shifts everything up by `(lineHeight + baseLineOffset) / 2`;
 *   - so the ink centre lands at
 *     `(minTop + maxBottom)/2 + baseLineOffset - (lineHeight + baseLineOffset)/2` below the origin.
 *
 *  Returns `0` if the font isn't installed (shouldn't happen after `loadMsdfFont`) or carries no
 *  metrics for any glyph in `text`. */
function inkCentreOffset(text: string, fontFamily: string, fontSize: number): number {
  const cacheKey = `${fontFamily}-bitmap`;
  const font = typeof Cache.has !== "function" || Cache.has(cacheKey)
    ? Cache.get<AbstractBitmapFont<unknown>>(cacheKey)
    : undefined;
  if (!font) return 0;

  let minTop = Infinity;
  let maxBottom = -Infinity;
  for (const ch of text) {
    const glyph = font.chars[ch];
    if (!glyph?.texture) continue;
    const top = glyph.yOffset;
    const bottom = top + glyph.texture.orig.height;
    if (top < minTop) minTop = top;
    if (bottom > maxBottom) maxBottom = bottom;
  }
  if (!Number.isFinite(minTop)) return 0;

  const inkCentreBelowOrigin =
    (minTop + maxBottom) / 2 + font.baseLineOffset - (font.lineHeight + font.baseLineOffset) / 2;
  return inkCentreBelowOrigin * (fontSize / font.baseMeasurementFontSize);
}

/** Creates a label `BitmapText` centred on its glyph ink (not the font line box) under
 *  `anchor.set(0.5)` — the vertical correction ({@link inkCentreOffset}) is folded into `.pivot.y`
 *  so it survives later `.x`/`.y` writes by the caller. */
export function makeCenteredLabel(text: string, font: LabelFont, fontSize: number, fill: number) {
  const canvas = usesCanvasText(font, text);
  const label = makeLabelText(text, font, fontSize, fill);
  // Canvas text and MSDF text both end up ink-centred, so the label does not move when the atlas replaces the canvas text.
  label.pivot.y = canvas ? canvasInkCentreOffset(text, font, fontSize) : inkCentreOffset(text, msdfFontFamily(font), fontSize);
  return label;
}

/** Loads and installs the default MSDF font (both Roboto weights) so `BitmapText` can reference it by
 *  the names {@link msdfFontFamily} returns. Idempotent — repeated calls await the same load. Awaited
 *  once at app startup (see `App.tsx`): every other font falls back to it. Rejects when the download
 *  fails. Other fonts are loaded on demand by `loadMsdfFamily` and never reject. */
export async function loadMsdfFont(): Promise<void> {
  if (!(await loadMsdfFamily(VECTOR_FONT_FAMILY))) throw new Error("Default MSDF font failed to load");
}
