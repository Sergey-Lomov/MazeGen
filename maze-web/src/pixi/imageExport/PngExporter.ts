import { Container, RenderTexture } from "pixi.js";
import type { Application, ICanvas } from "pixi.js";
import { useMazeStore } from "../../store/mazeStore";
import { selectFloorScopedMaze } from "../../domain/selectors/mazeSelectors";
import { createModeRenderer } from "./modeRendererFactory";
import { computeDigitalExportFit } from "../../domain/imageExport/exportFit";
import { computePrintExportFit } from "../../domain/imageExport/printFit";
import { NO_MARGIN } from "./exportContent";
import { deviceMaxTextureSize, textureLimitExcess } from "../../domain/imageExport/textureLimit";
import { compositionBounds } from "./compositionBounds";
import { buildCompositionExportScene } from "./compositionExportScene";
import type { PngExportSettings } from "../../store/storeTypes";
import { isPrintMirrorOn, mirrorCanvasHorizontally } from "./mirrorCanvas";
import { beginCanvasLabelScale, endCanvasLabelScale } from "../renderers/canvasLabelResolution";
import { whenRasterFontsSettled } from "../renderers/rasterFont/rasterMsdf";
import { reportProjectFontProblems } from "../labelFontSync";

/** Renders the active composition to a PNG `Blob` (GitHub issue #1126), sized/positioned by `settings.outputMode` (digital canvas fit or
 * print sheet fit, see `exportFit.ts`/`printFit.ts`) around the composition's bounds. The sheet is the composition: every visible element is
 * drawn once over the whole frame in z-order (`buildCompositionExportScene`); a maze area draws its own floor with the cut transfers of its
 * floor. A composition that draws nothing has nothing to export (`null`).
 *
 * Never reads or mutates the live on-screen container: it builds its own temporary `Container` with the displays, renders it into an
 * offscreen `RenderTexture`, then tears both down. A temporary mode renderer is built only to measure the mode's export margin, which the
 * elements' boxes hold. */
export class PngExporter {
  private exportInProgress = false;

  constructor(private readonly app: Application) {}

  async export(settings: PngExportSettings): Promise<Blob | null> {
    if (this.exportInProgress) return null;
    this.exportInProgress = true;
    try {
      return await this.doExport(settings);
    } finally {
      this.exportInProgress = false;
    }
  }

  private async doExport(settings: PngExportSettings): Promise<Blob | null> {
    // Labels are drawn from their final MSDF atlas, not from canvas text, once a conversion in progress ends.
    await whenRasterFontsSettled();
    const state = useMazeStore.getState();
    // A project font still unavailable is exported in Roboto: say so (GitHub issue #974).
    reportProjectFontProblems(state);
    const mode = state.activeRenderMode;
    if (mode === null || state.nodes.length === 0) return null;
    if (state.openCard !== "image_export") return null;
    const composition = state.compositions.find((c) => c.id === state.activeCompositionId);
    if (!composition) return null;

    const marginHolder = new Container();
    const sceneRoot = new Container();
    const modeRenderer = createModeRenderer(mode, marginHolder);
    let renderTexture: RenderTexture | null = null;
    try {
      const modeMargin = modeRenderer.getRequiredExportMargin();
      // The elements' boxes already hold the mode's margin.
      const box = compositionBounds(state, () => modeMargin);
      if (!box) return null;
      const floorNodes = selectFloorScopedMaze(state.nodes, [], state.floors, state.activeFloorId).nodes;
      const basis = { box };
      const fit = settings.outputMode === "print"
        ? toDigitalShapedFit(computePrintExportFit(state.activeFieldConfig, floorNodes, NO_MARGIN, settings.print, basis))
        : computeDigitalExportFit(state.activeFieldConfig, floorNodes, NO_MARGIN, settings.digital, basis);
      if (fit.width <= 0 || fit.height <= 0) return null;
      // The UI blocks this (GitHub issue #1150); a texture above the device limit would come out empty or cropped.
      const excess = textureLimitExcess(fit.width, fit.height, deviceMaxTextureSize());
      if (excess) throw new Error(`Output ${excess.width}x${excess.height} px exceeds the device texture limit of ${excess.limit} px`);

      // The screen transform, as `MazeScene.syncLayersToViewport` applies to its live layers, is set on the scene itself.
      sceneRoot.position.set(fit.x, fit.y);
      sceneRoot.scale.set(fit.scale);
      // Canvas-text labels (a font without an atlas) are rasterized at the export scale, not the on-screen zoom.
      beginCanvasLabelScale(fit.scale);
      renderTexture = RenderTexture.create({ width: fit.width, height: fit.height });
      buildCompositionExportScene(sceneRoot, composition, state, () => modeMargin, [fit.x, fit.y, fit.width, fit.height, fit.scale]);
      this.app.renderer.render({ container: sceneRoot, target: renderTexture, clearColor: 0x00000000 });
      const canvas = this.app.renderer.extract.canvas(renderTexture);
      return await canvasToBlob(isPrintMirrorOn(settings) ? mirrorCanvasHorizontally(canvas) : canvas);
    } finally {
      endCanvasLabelScale();
      renderTexture?.destroy(true);
      modeRenderer.destroy();
      marginHolder.destroy({ children: true });
      sceneRoot.destroy({ children: true });
    }
  }
}

function toDigitalShapedFit(printFit: ReturnType<typeof computePrintExportFit>): { width: number; height: number; x: number; y: number; scale: number } {
  return { width: printFit.sheetWidthPx, height: printFit.sheetHeightPx, x: printFit.x, y: printFit.y, scale: printFit.scale };
}

function canvasToBlob(canvas: ICanvas): Promise<Blob | null> {
  if (canvas.convertToBlob) return canvas.convertToBlob({ type: "image/png" });
  if (canvas.toBlob) return new Promise((resolve) => canvas.toBlob!(resolve, "image/png"));
  throw new Error("canvas does not support toBlob/convertToBlob");
}
