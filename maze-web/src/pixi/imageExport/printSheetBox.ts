import type { useMazeStore } from "../../store/mazeStore";
import { createFloorNodesSelector } from "../../domain/selectors/mazeSelectors";
import { computePrintExportFit } from "../../domain/imageExport/printFit";
import { resolveContentBoundsBasis, type ExportMargin } from "../../domain/imageExport/exportMargins";
import { NO_MARGIN, resolveCutPlan, resolveExportContent } from "./exportContent";
import { compositionBounds } from "./compositionBounds";

type State = ReturnType<typeof useMazeStore.getState>;
export interface WorldBox { minX: number; minY: number; maxX: number; maxY: number }

/** Active floor's nodes only: the export image draws one floor, so fit and placement ignore the rest (GitHub issue #790). */
const selectActiveFloorNodes = createFloorNodesSelector();
export function activeFloorNodes(state: State) {
  return selectActiveFloorNodes(state.nodes, state.floors, state.activeFloorId);
}

/** The margin and bounds basis of the export fit math: the composition's elements when there is one (their bounds already hold the margin), the cut
 *  sheet's region when a glue has a cut line (GitHub issue #859), else the active mode's own margin. */
export function resolveExportContentOf(state: State, modeMargin: ExportMargin) {
  const box = compositionBounds(state, () => modeMargin);
  if (box) return { margin: NO_MARGIN, basis: { box } };
  const plan = resolveCutPlan({
    cfg: state.activeFieldConfig,
    floorId: state.activeFloorId,
    topology: state.floorTopology[state.activeFloorId],
    cuts: state.pngExportSettings.cuts,
    floorNodes: activeFloorNodes(state),
    margin: () => modeMargin,
  });
  return resolveExportContent(plan, modeMargin, resolveContentBoundsBasis(state.activeRenderMode!));
}

/** The print sheet's box in world units, placed by the print settings (anchor, offset, scale) around the exported content, whether or not the Image Export
 *  card is open: the one place the sheet lies in the world, for the export frame and for the paper layout on the Compositions card.
 *  `null` with no active mode or nothing to export. The sheet's pixels map to the world by `px = world * fit.scale + fit.x` (the mapping
 *  `computeViewportFromPrintPlacement` inverts). */
export function printSheetWorldBox(state: State, modeMargin: ExportMargin = NO_MARGIN): WorldBox | null {
  if (state.activeRenderMode === null || state.nodes.length === 0) return null;
  const { margin, basis } = resolveExportContentOf(state, modeMargin);
  const fit = computePrintExportFit(state.activeFieldConfig, activeFloorNodes(state), margin, state.pngExportSettings.print, basis);
  if (fit.sheetWidthPx <= 0 || fit.sheetHeightPx <= 0 || fit.scale <= 0) return null;
  const minX = -fit.x / fit.scale;
  const minY = -fit.y / fit.scale;
  return { minX, minY, maxX: minX + fit.sheetWidthPx / fit.scale, maxY: minY + fit.sheetHeightPx / fit.scale };
}
