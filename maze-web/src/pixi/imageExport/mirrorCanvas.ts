import type { ICanvas } from "pixi.js";
import type { PngExportSettings } from "../../store/storeTypes";

/** Whether the export (and its preview) is mirrored: only the print sheet has the setting (GitHub issue #1112). */
export function isPrintMirrorOn(settings: Pick<PngExportSettings, "outputMode" | "print">): boolean {
  return settings.outputMode === "print" && settings.print.mirror;
}

/** A horizontally flipped copy of `source` (GitHub issue #1112). Works on the finished raster, so
 * everything drawn on it (labels, glue tabs, cut-transfer copies) is mirrored as one picture. */
export function mirrorCanvasHorizontally(source: ICanvas): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = source.width;
  canvas.height = source.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("2d canvas context is unavailable");
  ctx.translate(canvas.width, 0);
  ctx.scale(-1, 1);
  ctx.drawImage(source as CanvasImageSource, 0, 0);
  return canvas;
}
