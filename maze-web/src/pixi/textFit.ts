import { Cache } from "pixi.js";
import type { AbstractBitmapFont } from "pixi.js";
import { MSDF_FONTS, type LabelFont } from "../domain/renderers/fontChoice";
import { msdfFontFamily } from "./renderers/msdfFont";
import { isLabelFontLoaded, labelFontCss, labelFontMetricsKey, usesCanvasText } from "./renderers/labelFont";
import { rasterAtlasSignature } from "./renderers/rasterFont/rasterMsdf";
import { TEXT_SIZE_RANGE, DEFAULT_TEXT_MARGIN, DEFAULT_PLATE_SKEW } from "../domain/renderConstants";
import type { MarkerShape } from "../domain/renderers/types";
import { markerPolygonPoints } from "../domain/renderers/markerShapes";

/** Text-vs-plate fit math for marker captions and floor-number badges (GitHub issue #707).
 *
 *  A label "fits" when its glyph ink, centred on the plate like `makeCenteredLabel` centres it, lies
 *  inside the plate's *actual shape* (circle, star, cross, ...) — so the allowed size depends on the
 *  shape. The ink is the real outline of each glyph: boundary pixels of the baked MSDF atlas
 *  (`inkBoundaryPoints`, median channel >= 0.5), not its bounding box — a rounded "S" leaves the
 *  corners of its box empty and fits a much tighter circle than the box would. When the atlas
 *  pixels can't be read (tests, font not loaded) it falls back to the glyph bounding rectangle
 *  (`measureText` + `rectInShape`). Metrics come from the same `Cache` entry `msdfFont.ts` reads
 *  for `inkCentreOffset`, not from a live `BitmapText`, so this module is pure and usable from
 *  selectors (export warnings) as well as UI handlers. Everything scales linearly with the font
 *  size, so one measurement resolves every fit question. `plateSize` is the plate's
 *  fill diameter and the shape's circle-equivalent size (`markerPolygonPoints` area-matches every
 *  shape to it). */

/** Atlas glyph quads carry this much distance-field padding per side, in atlas units at the font's
 *  base measurement size (`padding="4,4,4,4"` in the baked `.fnt`, `tools/msdf/generate.mjs`). It is
 *  empty space, not ink, so it is trimmed off every measured extent. */
const MSDF_GLYPH_PADDING = 4;

export interface TextExtent {
  width: number;
  height: number;
  /** Horizontal ink bounds relative to `makeCenteredLabel`'s transform origin. */
  left: number;
  right: number;
}

/** A label with the plate it must fit into — the unit the warnings and auto-fit operate on. */
export interface TextFitItem {
  text: string;
  /** Measured on the font's MSDF atlas (baked, or built from a raster font); Roboto while that is not ready. */
  font: LabelFont;
  /** Plate shape (`MarkerAppearance.shape`). */
  shape: MarkerShape;
  /** Plate fill diameter in px (`MarkerAppearance.size`). For a rectangular plate (`plateWidth` /
   *  `plateHeight` set) it is ignored. */
  plateSize: number;
  /** Rectangular plate (marker-index plates, GitHub issue #725): when both are set the label must
   *  fit this rectangle (centred) instead of `shape` / `plateSize`. */
  plateWidth?: number;
  plateHeight?: number;
  /** Shape of a rectangular plate. Parallelograms use the same skew as floor-label rendering. */
  plateShape?: "rectangle" | "parallelogram" | "capsule";
  /** Slant of a parallelogram plate in degrees (`DEFAULT_PLATE_SKEW` when omitted). */
  plateSkew?: number;
  /** Distance (px) the glyph ink must keep from the plate edge (`TextStyleFields.textMargin`);
   *  `DEFAULT_TEXT_MARGIN` when omitted. */
  margin?: number;
}

/** Ink extent of `text` at `fontSize` px. Falls back to a rough per-glyph estimate when the font
 *  isn't installed (e.g. before `loadMsdfFont` resolves). */
export function measureText(text: string, font: LabelFont, fontSize: number): TextExtent {
  if (usesCanvasText(font, text) && typeof document !== "undefined") {
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d");
    if (context) {
      context.font = `${font.weight} ${fontSize}px ${labelFontCss(font.family.trim())}`;
      const metrics = context.measureText(text);
      const width = metrics.width;
      const height = (metrics.actualBoundingBoxAscent || fontSize * 0.7) + (metrics.actualBoundingBoxDescent || fontSize * 0.2);
      return { width, height, left: -width / 2, right: width / 2 };
    }
  }
  const cacheKey = `${msdfFontFamily(font)}-bitmap`;
  const bitmapFont = typeof Cache.has !== "function" || Cache.has(cacheKey)
    ? Cache.get<AbstractBitmapFont<unknown>>(cacheKey)
    : undefined;
  const glyphs = Array.from(text);
  if (glyphs.length === 0) return { width: 0, height: 0, left: 0, right: 0 };
  if (!bitmapFont) {
    const width = glyphs.length * fontSize * 0.6;
    return { width, height: fontSize * 0.7, left: -width / 2, right: width / 2 };
  }

  const scale = fontSize / bitmapFont.baseMeasurementFontSize;
  let cursor = 0;
  let minLeft = Infinity;
  let maxRight = -Infinity;
  let minTop = Infinity;
  let maxBottom = -Infinity;
  for (const ch of glyphs) {
    const glyph = bitmapFont.chars[ch];
    if (!glyph) continue;
    if (glyph.texture) {
      const left = cursor + glyph.xOffset + MSDF_GLYPH_PADDING;
      const right = cursor + glyph.xOffset + glyph.texture.orig.width - MSDF_GLYPH_PADDING;
      const top = glyph.yOffset + MSDF_GLYPH_PADDING;
      const bottom = glyph.yOffset + glyph.texture.orig.height - MSDF_GLYPH_PADDING;
      if (left < minLeft) minLeft = left;
      if (right > maxRight) maxRight = right;
      if (top < minTop) minTop = top;
      if (bottom > maxBottom) maxBottom = bottom;
    }
    cursor += glyph.xAdvance;
  }
  if (!Number.isFinite(minLeft)) return { width: 0, height: 0, left: 0, right: 0 };
  return {
    width: (maxRight - minLeft) * scale,
    height: (maxBottom - minTop) * scale,
    left: (minLeft - cursor / 2) * scale,
    right: (maxRight - cursor / 2) * scale,
  };
}

/** Raster scale for browser-font collision checks. The fixed cap makes this work predictable. */
const RUNTIME_INK_SCALE = 4;
const RUNTIME_INK_MAX_SIDE = 256;
const RUNTIME_INK_PADDING = 2;
const RUNTIME_INK_CACHE_LIMIT = 256;

type RuntimeInkMask = { width: number; height: number; pixels: Uint8ClampedArray };
const runtimeInkMasks = new Map<string, RuntimeInkMask>();

function runtimeInkMask(text: string, font: LabelFont, fontSize: number): RuntimeInkMask | null {
  const family = isLabelFontLoaded(font) ? font.family.trim() : null;
  if (!family || typeof document === "undefined") return null;
  const key = `${family}\u0000${font.weight}\u0000${fontSize}\u0000${text}`;
  const cached = runtimeInkMasks.get(key);
  if (cached) {
    // Move a hot label to the end, keeping this small cache LRU-like.
    runtimeInkMasks.delete(key);
    runtimeInkMasks.set(key, cached);
    return cached;
  }
  try {
    const probe = document.createElement("canvas").getContext("2d");
    if (!probe) return null;
    probe.font = `${font.weight} ${fontSize}px ${labelFontCss(family)}`;
    const metrics = probe.measureText(text);
    const width = Math.ceil((metrics.actualBoundingBoxLeft + metrics.actualBoundingBoxRight) * RUNTIME_INK_SCALE) + RUNTIME_INK_PADDING * 2;
    const height = Math.ceil((metrics.actualBoundingBoxAscent + metrics.actualBoundingBoxDescent) * RUNTIME_INK_SCALE) + RUNTIME_INK_PADDING * 2;
    if (width <= 0 || height <= 0 || width > RUNTIME_INK_MAX_SIDE || height > RUNTIME_INK_MAX_SIDE) return null;
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) return null;
    context.font = `${font.weight} ${fontSize * RUNTIME_INK_SCALE}px ${labelFontCss(family)}`;
    context.fillStyle = "#000";
    context.textBaseline = "alphabetic";
    context.fillText(text, RUNTIME_INK_PADDING - metrics.actualBoundingBoxLeft * RUNTIME_INK_SCALE, RUNTIME_INK_PADDING + metrics.actualBoundingBoxAscent * RUNTIME_INK_SCALE);
    const mask = { width, height, pixels: context.getImageData(0, 0, width, height).data };
    runtimeInkMasks.set(key, mask);
    if (runtimeInkMasks.size > RUNTIME_INK_CACHE_LIMIT) runtimeInkMasks.delete(runtimeInkMasks.keys().next().value!);
    return mask;
  } catch {
    return null;
  }
}

/** True when two centred floor labels share rendered glyph ink. Loaded browser fonts use alpha
 * masks; unavailable masks (including MSDF) retain the established metric comparison. */
export function labelInkOverlaps(
  a: { text: string; font: LabelFont; fontSize: number; x: number; y: number },
  b: { text: string; font: LabelFont; fontSize: number; x: number; y: number },
): boolean {
  const aMask = runtimeInkMask(a.text, a.font, a.fontSize);
  const bMask = runtimeInkMask(b.text, b.font, b.fontSize);
  if (aMask && bMask) {
    const ax = Math.round(a.x * RUNTIME_INK_SCALE - aMask.width / 2), ay = Math.round(a.y * RUNTIME_INK_SCALE - aMask.height / 2);
    const bx = Math.round(b.x * RUNTIME_INK_SCALE - bMask.width / 2), by = Math.round(b.y * RUNTIME_INK_SCALE - bMask.height / 2);
    const left = Math.max(ax, bx), right = Math.min(ax + aMask.width, bx + bMask.width);
    const top = Math.max(ay, by), bottom = Math.min(ay + aMask.height, by + bMask.height);
    for (let y = top; y < bottom; y++) for (let x = left; x < right; x++) {
      if (aMask.pixels[((y - ay) * aMask.width + x - ax) * 4 + 3] > 0 && bMask.pixels[((y - by) * bMask.width + x - bx) * 4 + 3] > 0) return true;
    }
    return false;
  }
  const first = measureText(a.text, a.font, a.fontSize), second = measureText(b.text, b.font, b.fontSize);
  return Math.abs(a.x - b.x) < (first.width + second.width) / 2 && Math.abs(a.y - b.y) < (first.height + second.height) / 2;
}

function pointInPolygon(x: number, y: number, pts: number[]): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 2; i < pts.length; j = i, i += 2) {
    const xi = pts[i], yi = pts[i + 1], xj = pts[j], yj = pts[j + 1];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Whether segment (x1,y1)-(x2,y2) passes through the open rectangle `|x| < hw, |y| < hh`
 *  (Liang-Barsky clip against the rectangle). */
function segmentCrossesRect(x1: number, y1: number, x2: number, y2: number, hw: number, hh: number): boolean {
  let t0 = 0;
  let t1 = 1;
  const dx = x2 - x1;
  const dy = y2 - y1;
  for (const [p, q] of [[-dx, x1 + hw], [dx, hw - x1], [-dy, y1 + hh], [dy, hh - y1]]) {
    if (Math.abs(p) < 1e-12) {
      if (q <= 1e-9) return false;
    } else {
      const t = q / p;
      if (p < 0) { if (t > t1) return false; if (t > t0) t0 = t; }
      else { if (t < t0) return false; if (t < t1) t1 = t; }
    }
  }
  return t1 - t0 > 1e-9;
}

/** Whether a `width` x `height` rectangle centred on a `shape` of circle-equivalent radius `r` lies
 *  inside it. Circle: corner distance. Polygons (incl. the concave star/cross): the contour must not
 *  cross the rectangle's interior and the rectangle's centre must be inside the polygon. */
function rectInShape(shape: MarkerShape, r: number, width: number, height: number): boolean {
  const hw = width / 2;
  const hh = height / 2;
  if (shape === "circle") return Math.hypot(hw, hh) <= r + 1e-9;
  const pts = markerPolygonPoints(shape, 0, 0, r);
  if (!pointInPolygon(0, 0, pts)) return false;
  for (let i = 0; i < pts.length; i += 2) {
    const j = (i + 2) % pts.length;
    if (segmentCrossesRect(pts[i], pts[i + 1], pts[j], pts[j + 1], hw, hh)) return false;
  }
  return true;
}


/** Boundary pixels of one glyph's ink in an RGBA atlas page: pixels inside the glyph (median of
 *  R/G/B >= 128, the MSDF surface) with at least one 4-neighbour outside it (or outside `frame`).
 *  Returns flat `[x, y, ...]` pixel centres relative to the frame's top-left corner, in atlas units
 *  (1 atlas pixel = 1 unit at the font's base size). Pure — the canvas read lives in
 *  `readAtlasPage`. */
export function inkBoundaryPoints(
  rgba: ArrayLike<number>, pageWidth: number, frame: { x: number; y: number; width: number; height: number },
): number[] {
  const inside = (px: number, py: number): boolean => {
    if (px < 0 || py < 0 || px >= frame.width || py >= frame.height) return false;
    const i = ((frame.y + py) * pageWidth + frame.x + px) * 4;
    const r = rgba[i], g = rgba[i + 1], b = rgba[i + 2];
    return Math.max(Math.min(r, g), Math.min(Math.max(r, g), b)) >= 128;
  };
  const points: number[] = [];
  for (let py = 0; py < frame.height; py++) {
    for (let px = 0; px < frame.width; px++) {
      if (!inside(px, py)) continue;
      if (!inside(px - 1, py) || !inside(px + 1, py) || !inside(px, py - 1) || !inside(px, py + 1)) {
        points.push(px + 0.5, py + 0.5);
      }
    }
  }
  return points;
}

type AtlasTexture = {
  frame: { x: number; y: number; width: number; height: number };
  source: { resource?: unknown };
};
type AtlasPage = { data: Uint8ClampedArray; width: number };

const atlasPages = new WeakMap<object, AtlasPage | null>();
const glyphInkCache = new Map<string, number[] | null>();

/** RGBA pixels of a texture's whole atlas page, read once through a 2D canvas. `null` when the
 *  runtime can't do it (no canvas, no image resource, cross-origin taint). */
function readAtlasPage(texture: AtlasTexture): AtlasPage | null {
  const source = texture.source;
  if (!source) return null;
  if (atlasPages.has(source)) return atlasPages.get(source) ?? null;
  let page: AtlasPage | null = null;
  try {
    const resource = source.resource as CanvasImageSource | ArrayBufferView | undefined;
    if (resource && ArrayBuffer.isView(resource)) {
      // A dynamic atlas page (GitHub issue #966) is a live RGBA buffer: read it in place, so glyphs
      // added later are visible without a second read.
      const width = (source as unknown as { width: number }).width;
      page = { data: new Uint8ClampedArray(resource.buffer, resource.byteOffset, resource.byteLength), width };
    } else if (resource) {
      const w = (resource as { width: number }).width;
      const h = (resource as { height: number }).height;
      const canvas = typeof OffscreenCanvas !== "undefined" ? new OffscreenCanvas(w, h) : document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d") as CanvasRenderingContext2D | null;
      if (ctx) {
        ctx.drawImage(resource, 0, 0);
        page = { data: ctx.getImageData(0, 0, w, h).data, width: w };
      }
    }
  } catch {
    page = null;
  }
  atlasPages.set(source, page);
  return page;
}

/** Ink boundary of one glyph in atlas units relative to the glyph's quad origin, or `null` when the
 *  atlas pixels aren't readable or the glyph has no ink. */
function glyphInk(family: string, ch: string, texture: AtlasTexture): number[] | null {
  const key = `${family}:${ch}`;
  if (glyphInkCache.has(key)) return glyphInkCache.get(key) ?? null;
  const page = readAtlasPage(texture);
  const points = page ? inkBoundaryPoints(page.data, page.width, texture.frame) : [];
  const result = points.length > 0 ? points : null;
  glyphInkCache.set(key, result);
  return result;
}

/** The label's ink outline as flat `[x, y, ...]` atlas-unit points relative to the label's drawn
 *  origin (`makeCenteredLabel`: `anchor 0.5` centres horizontally on the advance box, the pivot
 *  centres vertically on the quads' extent), plus the atlas base font size they are measured at.
 *  `null` when any glyph's ink is unavailable — callers fall back to the bounding rectangle. */
function textInk(text: string, labelFont: LabelFont): { points: number[]; base: number } | null {
  if (usesCanvasText(labelFont, text)) return null;
  const family = msdfFontFamily(labelFont);
  const cacheKey = `${family}-bitmap`;
  const font = typeof Cache.has !== "function" || Cache.has(cacheKey)
    ? Cache.get<AbstractBitmapFont<unknown>>(cacheKey)
    : undefined;
  if (!font) return null;
  const raw: number[] = [];
  let cursor = 0;
  let minTop = Infinity;
  let maxBottom = -Infinity;
  for (const ch of Array.from(text)) {
    const glyph = font.chars[ch];
    if (!glyph) continue;
    if (glyph.texture) {
      const ink = glyphInk(family, ch, glyph.texture as unknown as AtlasTexture);
      if (!ink) return null;
      for (let i = 0; i < ink.length; i += 2) raw.push(cursor + glyph.xOffset + ink[i], glyph.yOffset + ink[i + 1]);
      minTop = Math.min(minTop, glyph.yOffset);
      maxBottom = Math.max(maxBottom, glyph.yOffset + glyph.texture.orig.height);
    }
    cursor += glyph.xAdvance;
  }
  if (raw.length === 0) return null;
  const cx = cursor / 2;
  const cy = (minTop + maxBottom) / 2;
  const points = raw.map((v, i) => v - (i % 2 === 0 ? cx : cy));
  return { points, base: font.baseMeasurementFontSize };
}

/** Whether every ink point, scaled by `scale`, lies inside `shape` of circle-equivalent radius `r`. */
function inkInShape(shape: MarkerShape, r: number, points: number[], scale: number): boolean {
  if (shape === "circle") {
    const r2 = r * r + 1e-9;
    for (let i = 0; i < points.length; i += 2) {
      const x = points[i] * scale, y = points[i + 1] * scale;
      if (x * x + y * y > r2) return false;
    }
    return true;
  }
  const outline = markerPolygonPoints(shape, 0, 0, r);
  for (let i = 0; i < points.length; i += 2) {
    if (!pointInPolygon(points[i] * scale, points[i + 1] * scale, outline)) return false;
  }
  return true;
}

function itemMargin(item: TextFitItem): number {
  return Math.max(item.margin ?? DEFAULT_TEXT_MARGIN, 0);
}

/** Horizontal offset (px) of a parallelogram's top edge from its bottom edge: `height * tan(angle)`, never more than 40% of the
 *  width, so the plate stays a parallelogram however narrow it gets. The one place the drawing, the text area and auto-fit agree. */
export function plateSkewPx(width: number, height: number, angleDeg: number): number {
  const angle = Math.min(Math.max(angleDeg, 0), 89);
  return Math.min(height * Math.tan((angle * Math.PI) / 180), width * 0.4);
}

/** Half width of the widest rectangle, centred in a capsule `width` x `height` less `margin`, that is `2 * blockHalfHeight` high:
 *  the capsule's end arcs have radius `r` (half the inner height), and a rectangle reaching up to `y` from the middle may extend
 *  `sqrt(r^2 - y^2)` into each arc. A flatter block gets a wider area, so text fits the capsule by its real outline.
 *  `Infinity` gives the narrowest case, a block as high as the capsule. */
export function capsuleHalfWidth(width: number, height: number, margin: number, blockHalfHeight: number): number {
  const m = Math.max(margin, 0);
  const innerWidth = Math.max(width - m * 2, 0);
  const radius = Math.max(height - m * 2, 0) / 2;
  const y = Math.min(Math.max(blockHalfHeight, 0), radius);
  return Math.max(innerWidth / 2 - radius + Math.sqrt(radius * radius - y * y), 0);
}

/** Conservative inner half-extents for rectangular text frames. Parallelograms use their
 *  narrowest horizontal slice and capsules their narrowest slice too (a block as high as the capsule; see `capsuleHalfWidth` for
 *  a lower one), so rendering, overflow validation, and auto-fit share one frame. `skewAngle` is the parallelogram's slant. */
export function rectangularTextFrameHalfExtents(
  width: number,
  height: number,
  shape: "rectangle" | "parallelogram" | "capsule",
  margin: number,
  skewAngle: number = DEFAULT_PLATE_SKEW,
): { hw: number; hh: number } {
  const innerWidth = Math.max(width - Math.max(margin, 0) * 2, 0);
  const innerHeight = Math.max(height - Math.max(margin, 0) * 2, 0);
  if (shape === "capsule") {
    return { hw: capsuleHalfWidth(width, height, margin, Infinity), hh: innerHeight / 2 };
  }
  if (shape === "parallelogram") {
    // The text's rectangle must keep `margin` from the slanted sides, measured across them: along a row that is
    // margin / cos(slant), and the sides lean further in at the rectangle's top and bottom rows than at the plate's middle.
    const m = Math.max(margin, 0);
    const skew = plateSkewPx(width, height, skewAngle);
    const lean = skew * Math.max(0, 1 - (height > 0 ? m / height : 0));
    const across = m * Math.sqrt(1 + (height > 0 ? (skew / height) ** 2 : 0));
    return { hw: Math.max(width / 2 - lean - across, 0), hh: innerHeight / 2 };
  }
  return { hw: Math.max(innerWidth / 2, 0), hh: innerHeight / 2 };
}

/** Radius of the shape the ink must stay inside: the plate's circle-equivalent radius less the
 *  text margin. */
function plateRadius(item: TextFitItem): number {
  return Math.max(item.plateSize / 2 - itemMargin(item), 0);
}

/** Half extents of a rectangular plate (margin applied), or `null` for a shaped plate. */
function plateHalfExtents(item: TextFitItem): { hw: number; hh: number } | null {
  if (item.plateWidth === undefined || item.plateHeight === undefined) return null;
  if (item.plateShape === "parallelogram" || item.plateShape === "capsule") return null;
  return rectangularTextFrameHalfExtents(item.plateWidth, item.plateHeight, "rectangle", itemMargin(item));
}

function parallelogramInnerHalfExtents(item: TextFitItem): { hw: number; hh: number } | null {
  if (item.plateWidth === undefined || item.plateHeight === undefined || item.plateShape !== "parallelogram") return null;
  // Use the narrowest horizontal slice of the plate. This is deliberately stricter than checking
  // only the text's current y-coordinates: BitmapText's ink pivot can differ by a few pixels from
  // the metric box, and the label must remain clear of both slanted sides in that case too.
  return rectangularTextFrameHalfExtents(item.plateWidth, item.plateHeight, "parallelogram", itemMargin(item), item.plateSkew);
}

function isCapsule(item: TextFitItem): item is TextFitItem & { plateWidth: number; plateHeight: number } {
  return item.plateShape === "capsule" && item.plateWidth !== undefined && item.plateHeight !== undefined;
}

/** Whether the point (`x`, `y` from the plate's centre) lies inside the item's capsule less the text margin. With `widthOnly` the height is not
 *  judged: a point above the margin's reach still keeps the margin from the plate's end arc at its own height. */
function pointInCapsule(item: TextFitItem & { plateWidth: number; plateHeight: number }, x: number, y: number, widthOnly = false): boolean {
  const radius = Math.max(item.plateHeight - itemMargin(item) * 2, 0) / 2;
  const absY = Math.abs(y);
  if (widthOnly && absY > radius + 1e-9) {
    // Above the margin's reach: the margin is kept as a distance from the plate's outline at that height, so it still moves the width.
    const outer = item.plateHeight / 2;
    const reach = (item.plateWidth - item.plateHeight) / 2 + Math.sqrt(Math.max(outer * outer - Math.min(absY, outer) ** 2, 0)) - itemMargin(item);
    return Math.abs(x) <= Math.max(reach, 0) + 1e-9;
  }
  return absY <= radius + 1e-9 && Math.abs(x) <= capsuleHalfWidth(item.plateWidth, item.plateHeight, itemMargin(item), absY) + 1e-9;
}

/** Smallest plate width (px, rounded up) at which `item` drawn at `fontSize` fits its plate, the item's own height and shape kept, but not below
 *  `minWidth`. When the plate is too low for the text no width fits it: the width is then the narrowest that keeps the text margin horizontally
 *  (the height's margin is lost, and the overflow stays for the warnings to report). */
export function minFittingPlateWidth(item: TextFitItem, fontSize: number, minWidth: number): number {
  if (item.text.length === 0) return minWidth;
  const fitsBoth = (width: number) => !textOverflows({ ...item, plateWidth: width }, fontSize);
  const fitsWide = (width: number) => !overflows({ ...item, plateWidth: width }, fontSize, true);
  const fits = fitsBoth(Math.max(minWidth, 1) * 2 ** 13) ? fitsBoth : fitsWide;
  if (fits(minWidth)) return minWidth;
  let lo = minWidth;
  let hi = Math.max(minWidth, 1) * 2;
  for (let i = 0; i < 12 && !fits(hi); i++) {
    lo = hi;
    hi *= 2;
  }
  if (!fits(hi)) return minWidth;
  for (let i = 0; i < 30; i++) {
    const mid = (lo + hi) / 2;
    if (fits(mid)) hi = mid;
    else lo = mid;
  }
  return Math.ceil(hi);
}

/** A plate width no text reaches the end of: auto-fit of a font size that ignores the plate's width judges the height alone. */
export const UNBOUNDED_PLATE_WIDTH = 10000;

/** Whether `item` drawn at `fontSize` px exceeds its plate shape. */
export function textOverflows(item: TextFitItem, fontSize: number): boolean {
  return overflows(item, fontSize, false);
}

/** `textOverflows`, or with `widthOnly` whether the text exceeds the plate's width alone: the height is not judged (a plate shape without
 *  rectangular or capsule sides is judged as a whole either way). */
function overflows(item: TextFitItem, fontSize: number, widthOnly: boolean): boolean {
  if (item.text.length === 0) return false;
  const ink = textInk(item.text, item.font);
  if (ink) return !inkFitsPlate(item, ink.points, fontSize / ink.base, widthOnly);
  const extent = measureText(item.text, item.font, fontSize);
  return !extentFitsPlate(item, extent.width, extent.height, widthOnly);
}

/** Whether every ink point, scaled by `scale`, lies inside the item's plate (`widthOnly`: its height is not judged). */
function inkFitsPlate(item: TextFitItem, points: number[], scale: number, widthOnly = false): boolean {
  if (isCapsule(item)) {
    // Each point must lie in the capsule at its own height: the outline is checked, not a rectangle inside it.
    for (let i = 0; i < points.length; i += 2) {
      if (!pointInCapsule(item, points[i] * scale, points[i + 1] * scale, widthOnly)) return false;
    }
    return true;
  }
  const parallelogram = parallelogramInnerHalfExtents(item);
  if (parallelogram) {
    for (let i = 0; i < points.length; i += 2) {
      if (Math.abs(points[i] * scale) > parallelogram.hw + 1e-9 || (!widthOnly && Math.abs(points[i + 1] * scale) > parallelogram.hh + 1e-9)) return false;
    }
    return true;
  }
  const half = plateHalfExtents(item);
  if (!half) return inkInShape(item.shape, plateRadius(item), points, scale);
  for (let i = 0; i < points.length; i += 2) {
    if (Math.abs(points[i] * scale) > half.hw + 1e-9 || (!widthOnly && Math.abs(points[i + 1] * scale) > half.hh + 1e-9)) return false;
  }
  return true;
}

/** Whether a `width` x `height` centred rectangle lies inside the item's plate (`widthOnly`: its height is not judged). */
function extentFitsPlate(item: TextFitItem, width: number, height: number, widthOnly = false): boolean {
  // The extent's rectangle fits a capsule when its corner does.
  if (isCapsule(item)) return pointInCapsule(item, width / 2, height / 2, widthOnly);
  const parallelogram = parallelogramInnerHalfExtents(item);
  if (parallelogram) {
    return width / 2 <= parallelogram.hw + 1e-9 && (widthOnly || height / 2 <= parallelogram.hh + 1e-9);
  }
  const half = plateHalfExtents(item);
  if (!half) return rectInShape(item.shape, plateRadius(item), width, height);
  return width / 2 <= half.hw + 1e-9 && (widthOnly || height / 2 <= half.hh + 1e-9);
}

/** Upper bound of the bisection range: any scale beyond it overflows regardless of shape. */
function plateReach(item: TextFitItem): number {
  if ((item.plateShape === "parallelogram" || item.plateShape === "capsule") && item.plateWidth !== undefined && item.plateHeight !== undefined) {
    return Math.max(item.plateWidth, item.plateHeight) / 2;
  }
  const half = plateHalfExtents(item);
  return half ? Math.max(half.hw, half.hh) : plateRadius(item);
}

/** Largest scale `k` such that the probe rectangle scaled by `k` still fits (bisection — fitting is
 *  monotonic in `k` for a shape containing its own centre). */
function maxFitScale(item: TextFitItem, width: number, height: number): number {
  let lo = 0;
  let hi = (4 * plateReach(item)) / Math.max(width, height);
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (extentFitsPlate(item, width * mid, height * mid)) lo = mid;
    else hi = mid;
  }
  return lo;
}

/** Largest font size (px, floored to `TEXT_SIZE_RANGE.step`, clamped to its range) at which every
 *  item fits its plate. `null` when there is nothing to fit. Items that can never fit even at the
 *  range minimum resolve to the minimum. */
export function maxFittingFontSize(items: readonly TextFitItem[], range: { min: number; max: number; step: number } = TEXT_SIZE_RANGE): number | null {
  let best = Infinity;
  // Identical labels (one elevator badge per floor target, many markers) fit identically.
  const seen = new Set<string>();
  for (const item of items) {
    if (item.text.length === 0) continue;
    const key = `${item.text}|${item.font.family}|${item.font.weight}|${item.shape}|${item.plateSize}|${item.plateWidth}|${item.plateHeight}|${item.plateShape}|${item.plateSkew}|${itemMargin(item)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const reachLimit = plateReach(item);
    const ink = textInk(item.text, item.font);
    if (ink) {
      let reach = 0;
      for (const v of ink.points) reach = Math.max(reach, Math.abs(v));
      if (reach <= 0) continue;
      let lo = 0;
      let hi = (4 * reachLimit) / reach;
      for (let i = 0; i < 40; i++) {
        const mid = (lo + hi) / 2;
        if (inkFitsPlate(item, ink.points, mid)) lo = mid;
        else hi = mid;
      }
      best = Math.min(best, lo * ink.base);
      continue;
    }
    const probeSize = 100;
    const extent = measureText(item.text, item.font, probeSize);
    if (extent.width <= 0 || extent.height <= 0) continue;
    best = Math.min(best, probeSize * maxFitScale(item, extent.width, extent.height));
  }
  if (!Number.isFinite(best)) return null;
  const { min, max, step } = range;
  const snapped = Math.floor(best / step + 1e-9) * step;
  return Math.min(Math.max(snapped, min), max);
}

/** Required rectangular plate dimensions for every label in `items` at the supplied font size.
 *  The largest measured glyph extent across all floors wins; the text margin is added on both
 *  sides. This is intentionally based on glyph metrics rather than character count, so Roman
 *  `VIII` and `X` receive their actual widths. */
export function requiredTextPlateDimensions(items: readonly TextFitItem[], fontSize: number): { width: number; height: number } | null {
  let width = 0;
  let height = 0;
  let found = false;
  for (const item of items) {
    if (!item.text) continue;
    const extent = measureText(item.text, item.font, fontSize);
    if (extent.width <= 0 || extent.height <= 0) continue;
    const margin = item.margin ?? DEFAULT_TEXT_MARGIN;
    const baseWidth = extent.width + margin * 2;
    const baseHeight = extent.height + margin * 2;
    if (item.plateShape === "parallelogram") {
      // Invert `rectangularTextFrameHalfExtents`: the skew depends on the width (`plateSkewPx`), so solve that before rounding.
      // The height is rounded up at the end, so the slant is solved for the rounded height the plate will have.
      const plateHeight = Math.ceil(baseHeight);
      let requiredWidth = baseWidth;
      for (let i = 0; i < 60; i++) {
        const skew = plateSkewPx(Math.ceil(requiredWidth), plateHeight, item.plateSkew ?? DEFAULT_PLATE_SKEW);
        const lean = skew * (1 - margin / plateHeight);
        requiredWidth = extent.width + lean * 2 + margin * 2 * Math.sqrt(1 + (skew / plateHeight) ** 2);
      }
      width = Math.max(width, requiredWidth);
    } else if (item.plateShape === "capsule") {
      // The text's corner on the end arc (`capsuleHalfWidth` with the block as high as the capsule's inner height): the
      // capsule is as long as the text plus its own height.
      width = Math.max(width, extent.width + extent.height + margin * 2);
    } else {
      width = Math.max(width, baseWidth);
    }
    height = Math.max(height, baseHeight);
    found = true;
  }
  return found ? { width: Math.ceil(width), height: Math.ceil(height) } : null;
}

/** Which label fonts are installed, as a string: the one global input of {@link measureText} besides its arguments (a font that
 *  finishes loading changes every measurement), so cached text-fit results list it among their inputs (GitHub issue #928). */
export function textMetricsKey(): string {
  return `${labelFontMetricsKey()}|${Object.values(MSDF_FONTS)
    .flatMap((font) => font.faces)
    .map((face) => (typeof Cache.has !== "function" || Cache.has(`${face.atlasName}-bitmap`) ? "1" : "0"))
    .join("")}${rasterAtlasSignature()}`;
}
