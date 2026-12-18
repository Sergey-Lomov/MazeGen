import type { FieldConfig } from "../fieldConfig";
import type { PrintExportSettings } from "../store/storeTypes";
import { cellMeasureWorldUnits, printCellMeasureMm, resolveSheetSizeMm, DPI_BY_DENSITY, mmToPx } from "../domain/imageExport/printFit";

export interface PaperLayoutWorldGeometry {
  sheetWidth: number;
  sheetHeight: number;
  marginHorizontal: number;
  marginVertical: number;
  cellSizeMm: number;
}

/** Converts the shared print settings into editor-world dimensions. The editor uses the same
 * print scale as PNG export, so a paper edge drawn here has exactly the same physical ratio as
 * the sheet used by the print exporter. */
export function paperLayoutWorldGeometry(
  config: Pick<FieldConfig, "tessellation">,
  settings: PrintExportSettings,
): PaperLayoutWorldGeometry | null {
  const { widthMm, heightMm } = resolveSheetSizeMm(settings);
  const dpi = DPI_BY_DENSITY[settings.density];
  const cellSizeMm = printCellMeasureMm(config, settings.scale, dpi);
  const measureWorld = cellMeasureWorldUnits(config);
  const cellScale = mmToPx(cellSizeMm, dpi) / measureWorld;
  if (![widthMm, heightMm, cellSizeMm, cellScale].every(Number.isFinite)
    || widthMm <= 0 || heightMm <= 0 || cellSizeMm <= 0 || cellScale <= 0
    || !Number.isFinite(settings.marginHMm) || !Number.isFinite(settings.marginVMm)
    || settings.marginHMm < 0 || settings.marginVMm < 0) return null;

  return {
    sheetWidth: mmToPx(widthMm, dpi) / cellScale,
    sheetHeight: mmToPx(heightMm, dpi) / cellScale,
    marginHorizontal: mmToPx(settings.marginHMm, dpi) / cellScale,
    marginVertical: mmToPx(settings.marginVMm, dpi) / cellScale,
    cellSizeMm,
  };
}

/** Whether the paper layout guide is on for the Compositions card: its own switch is on and auto compositions (which lock it off) are not. */
export function compositionPaperLayoutOn(state: { openCard: string | null; showCompositionPaperLayout: boolean; autoCompositions: boolean }): boolean {
  return state.openCard === "compositions" && state.showCompositionPaperLayout && !state.autoCompositions;
}

/** The world box of the paper layout guide as it is shown now (centred on the origin), or `null` while it is not shown: it is on the custom field
 *  editor and on the Compositions card, switched by `showPaperLayout`. The auto-zoom fits it so the whole sheet is visible. */
export function shownPaperLayoutBox(state: {
  showPaperLayout: boolean;
  showCompositionPaperLayout: boolean;
  autoCompositions: boolean;
  openCard: string | null;
  activeFloorId: string;
  activeFieldConfig: FieldConfig;
  floorFields: Record<string, { fieldConfig: FieldConfig; fieldEditMode: string }>;
  pngExportSettings: { print: PrintExportSettings };
}): { minX: number; minY: number; maxX: number; maxY: number } | null {
  const field = state.floorFields[state.activeFloorId];
  const config = state.openCard === "compositions"
    ? (compositionPaperLayoutOn(state) ? state.activeFieldConfig : null)
    : state.openCard === "field_setup" && state.showPaperLayout && field.fieldEditMode === "custom" ? field.fieldConfig : null;
  if (!config) return null;
  const geometry = paperLayoutWorldGeometry(config, state.pngExportSettings.print);
  if (!geometry) return null;
  return { minX: -geometry.sheetWidth / 2, minY: -geometry.sheetHeight / 2, maxX: geometry.sheetWidth / 2, maxY: geometry.sheetHeight / 2 };
}
