import { useMemo } from "react";
import { useSettledValue } from "../useSettledValue";
import { Container } from "pixi.js";
import { useMazeStore } from "../../store/mazeStore";
import { useMazeStoreHeldWhileConnectorDrag } from "./useHeldWhileConnectorDrag";
import { selectFloorScopedMaze } from "../../domain/selectors/mazeSelectors";
import { computeDigitalExportFit } from "../../domain/imageExport/exportFit";
import { deviceMaxTextureSize, textureLimitExcess, type TextureLimitExcess } from "../../domain/imageExport/textureLimit";
import { computePrintExportFit, printCellMeasureMm, DPI_BY_DENSITY } from "../../domain/imageExport/printFit";
import { useTessellationCellTypes } from "../dialogs/useTessellationCellTypes";
import { hasTooSmallSide, measureTessellationCellTypes } from "../../pixi/printCellSizes";
import { resolveContentBoundsBasis } from "../../domain/imageExport/exportMargins";
import { NO_MARGIN, resolveCutPlan, resolveExportContent } from "../../pixi/imageExport/exportContent";
import { compositionBounds } from "../../pixi/imageExport/compositionBounds";
import { resolveEffectiveEndpoints } from "../../pixi/imageExport/VectorByWallsRenderer";
import { createModeRenderer } from "../../pixi/imageExport/modeRendererFactory";
import { inputMemo } from "../../pixi/selectors/trackedMemo";

const MARGIN_SETTLE_MS = 250;

/** How the active floor's image fits the PNG output (GitHub issue #1121: shared by the export settings panels, which show the
 *  result, and the Export card, which warns about it). */
export function usePngExportFit() {
  const digital = useMazeStore((s) => s.pngExportSettings.digital);
  const print = useMazeStore((s) => s.pngExportSettings.print);
  const activeRenderMode = useMazeStore((s) => s.activeRenderMode);
  const nodes = useMazeStore((s) => s.nodes);
  const floors = useMazeStore((s) => s.floors);
  const activeFloorId = useMazeStore((s) => s.activeFloorId);
  // Fit/placement describe only the active floor's image (GitHub issue #790).
  const floorNodes = useMemo(() => selectFloorScopedMaze(nodes, [], floors, activeFloorId).nodes, [nodes, floors, activeFloorId]);
  const edges = useMazeStore((s) => s.edges);
  const cfg = useMazeStore((s) => s.activeFieldConfig);
  const rawStart = useMazeStore((s) => s.start);
  const rawFinish = useMazeStore((s) => s.finish);
  const postEditMeta = useMazeStore((s) => s.postEditMeta);
  const postEditDraftSplitPoints = useMazeStore((s) => s.postEditDraftSplitPoints);
  // Only subscribed to the currently active mode's own settings — the inactive mode's settings
  // can't affect this panel's margin/fit computation below, so subscribing to both unconditionally
  // would re-render this panel on every edit to a render mode's settings the user isn't even
  // exporting with right now.
  const vectorByWallsSettings = useMazeStoreHeldWhileConnectorDrag((s) => (activeRenderMode === "vector_by_walls" ? s.vectorByWallsSettings : null));
  const vectorByCorridorsSettings = useMazeStoreHeldWhileConnectorDrag((s) => (activeRenderMode === "vector_by_corridors" ? s.vectorByCorridorsSettings : null));

  const { start: effStart, finish: effFinish } = useMemo(
    () => resolveEffectiveEndpoints({ nodes, start: rawStart, finish: rawFinish, postEditMeta, postEditDraftSplitPoints }),
    [nodes, rawStart, rawFinish, postEditMeta, postEditDraftSplitPoints],
  );

  // Pixel-accurate (GitHub issue #324 follow-up): a throwaway, never-rendered-to-screen mode
  // renderer instance reads the real drawn geometry's own bounds (`getRequiredExportMargin`,
  // same method `PngExporter`'s actual export pass uses) instead of a settings-derived
  // approximation of it. Construct/render/measure/destroy is pure bounds math (no GPU/canvas
  // work — nothing is ever drawn to a screen or texture here).
  // The panel and the Export card each use this hook, and the measure is a whole render pass: the last result is shared between
  // them, so one settings edit measures once (GitHub issue #1140).
  // The measure is a whole render pass, so it follows the settings once they rest: dragging a slider measures the value it
  // stops on, not every value on the way (GitHub issue #1140).
  const measuredWallsSettings = useSettledValue(vectorByWallsSettings, MARGIN_SETTLE_MS);
  const measuredCorridorsSettings = useSettledValue(vectorByCorridorsSettings, MARGIN_SETTLE_MS);
  const margin = useMemo(() => {
    if (!activeRenderMode || nodes.length === 0) return { left: 0, right: 0, top: 0, bottom: 0 };
    return inputMemo("pngExportMargin", [activeRenderMode, measuredWallsSettings, measuredCorridorsSettings, cfg, nodes, edges, effStart, effFinish], () => {
      const container = new Container();
      const renderer = createModeRenderer(activeRenderMode, container);
      try {
        return renderer.getRequiredExportMargin();
      } finally {
        renderer.destroy();
        container.destroy();
      }
    });
  }, [activeRenderMode, measuredWallsSettings, measuredCorridorsSettings, cfg, nodes, edges, effStart, effFinish]);

  const topology = useMazeStore((s) => s.floorTopology[s.activeFloorId]);
  const cuts = useMazeStore((s) => s.pngExportSettings.cuts);
  // A glue with a cut line turns the sheet into the cut region (GitHub issue #859): its bounds
  // replace the mode's own margin and basis in every fit below.
  const cutPlan = useMemo(
    () => resolveCutPlan({ cfg, floorId: activeFloorId, topology, cuts, floorNodes, margin: () => margin }),
    [cfg, activeFloorId, topology, cuts, floorNodes, margin],
  );
  // A composition replaces the floor's picture: every fit below measures all of its elements (their box already holds the
  // mode's margin) instead of the active floor.
  const compositions = useMazeStore((s) => s.compositions);
  const activeCompositionId = useMazeStore((s) => s.activeCompositionId);
  const floorFields = useMazeStore((s) => s.floorFields);
  const floorTopology = useMazeStore((s) => s.floorTopology);
  const smoothPrimitives = useMazeStore((s) => s.smoothPrimitives);
  const compositionBox = useMemo(
    () => compositionBounds(useMazeStore.getState(), () => margin),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the box reads the store snapshot; these are the slices it reads
    [compositions, activeCompositionId, floorFields, floorTopology, smoothPrimitives, floors, activeFloorId, nodes, cuts, cfg, margin],
  );
  const { margin: fitMargin, basis } = useMemo(
    () => (compositionBox
      ? { margin: NO_MARGIN, basis: { box: compositionBox } }
      : resolveExportContent(cutPlan, margin, activeRenderMode ? resolveContentBoundsBasis(activeRenderMode) : "cell")),
    [compositionBox, cutPlan, margin, activeRenderMode],
  );

  const digitalFit = useMemo(
    () => (floorNodes.length > 0 ? computeDigitalExportFit(cfg, floorNodes, fitMargin, digital, basis) : null),
    [cfg, floorNodes, fitMargin, digital, basis],
  );

  const printFit = useMemo(
    () => (floorNodes.length > 0 ? computePrintExportFit(cfg, floorNodes, fitMargin, print, basis) : null),
    [cfg, floorNodes, fitMargin, print, basis],
  );

  return { floorNodes, cfg, fitMargin, basis, digitalFit, printFit };
}

/** The output image against the device's texture limit (GitHub issue #1150): digital's canvas or print's sheet, whichever output mode is on.
 *  Null when it fits or there is nothing to export. */
export function pngTextureLimitExcess(
  outputMode: "digital" | "print",
  digitalFit: { width: number; height: number } | null,
  printFit: { sheetWidthPx: number; sheetHeightPx: number } | null,
): TextureLimitExcess | null {
  const size = outputMode === "print"
    ? (printFit ? { width: printFit.sheetWidthPx, height: printFit.sheetHeightPx } : null)
    : (digitalFit ? { width: digitalFit.width, height: digitalFit.height } : null);
  return size ? textureLimitExcess(size.width, size.height, deviceMaxTextureSize()) : null;
}

/** `pngTextureLimitExcess` of the current output mode and fit, without the rest of the Export card's warnings. */
export function usePngTextureLimitExcess(): TextureLimitExcess | null {
  const outputMode = useMazeStore((s) => s.pngExportSettings.outputMode);
  const { digitalFit, printFit } = usePngExportFit();
  return useMemo(() => pngTextureLimitExcess(outputMode, digitalFit, printFit), [outputMode, digitalFit, printFit]);
}

/** The sizes of the printed cells of every cell type, for the print scale in the PNG settings. */
export function usePngPrintCellSizes() {
  const print = useMazeStore((s) => s.pngExportSettings.print);
  const cfg = useMazeStore((s) => s.activeFieldConfig);
  const printDpi = DPI_BY_DENSITY[print.density];
  const printCellSizeMm = printCellMeasureMm(cfg, print.scale, printDpi);
  // Core measures sample cells of every type (no field cells), so the call is cheap and runs here;
  // it is made at a measure of 1 mm because every printed length is linear in the measure.
  // Cells that vary in size have no sizes to measure (their own line above states the entered
  // size), so core is not asked, which would build their costly tessellation again.
  const cellTypes = useTessellationCellTypes(cfg.tessellation);
  const unitCellTypeSizes = useMemo(
    () => (cellTypes.cellsVary ? [] : measureTessellationCellTypes({ tessellation: cfg.tessellation }, 1)),
    [cfg.tessellation, cellTypes.cellsVary],
  );
  const cellTypeSizes = useMemo(
    () => (Number.isFinite(printCellSizeMm) && printCellSizeMm > 0
      ? unitCellTypeSizes.map((type) => ({
        ...type,
        sidesMm: type.sidesMm.map((side) => side * printCellSizeMm),
        diameterMm: type.diameterMm * printCellSizeMm,
      }))
      : []),
    [unitCellTypeSizes, printCellSizeMm],
  );
  const hasSmallSide = useMemo(() => cellTypeSizes.some(hasTooSmallSide), [cellTypeSizes]);
  return { cellTypes, cellTypeSizes, hasSmallSide, printCellSizeMm };
}
