import { useMemo, useState } from "react";
import { Maximize2, Ruler } from "lucide-react";
import { useMazeStore } from "../../store/mazeStore";
import { SelectRow } from "../SelectRow";
import { SliderRow } from "../SliderRow";
import { ToggleRow } from "../ToggleRow";
import { Stack, Inline } from "../Layout";
import { FlatIconButton } from "../FlatIconButton";
import { sharedStyles } from "../../styles/shared";
import { Button } from "../Button";
import { typography, spacing, inset, controlRowHeight, ui } from "../../styles/theme";
import { notAllowedCursor } from "../../styles/cursors";
import { PngOverflowWarningBubble, PngFitWarningBubble } from "./PngOverflowWarningBubble";
import { selectFloorScopedMaze } from "../../domain/selectors/mazeSelectors";
import { computeDigitalExportFit } from "../../domain/imageExport/exportFit";
import { computePrintExportFit, computeAutoFitPrintScale, printCellMeasureMm, printEnteredFromMeasure, DPI_BY_DENSITY, computePhysicalOneToOneViewportScale } from "../../domain/imageExport/printFit";
import { CellSizesSection, SmallSideWarning } from "../dialogs/CellSizesSection";
import { useTessellationCellTypes } from "../dialogs/useTessellationCellTypes";
import { hasTooSmallSide, measureTessellationCellTypes } from "../../pixi/printCellSizes";
import { applyPhysicalZoom } from "../../pixi/viewportScaleBridge";
import { useCalibratedCssPpi } from "./useCalibratedCssPpi";
import { ScreenDpiCalibrationModal } from "./ScreenDpiCalibrationModal";
import { resolveContentBoundsBasis } from "../../domain/imageExport/exportMargins";
import { NO_MARGIN, resolveCutPlan, resolveExportContent } from "../../pixi/imageExport/exportContent";
import { compositionBounds } from "../../pixi/imageExport/compositionBounds";
import { resolveEffectiveEndpoints } from "../../pixi/imageExport/VectorByWallsRenderer";
import { createModeRenderer } from "../../pixi/imageExport/modeRendererFactory";
import { Container } from "pixi.js";
import { TESSELLATION_UI } from "../../domain/geometry/tessellationUi";
import { getCurrentViewportScale } from "../../pixi/viewportScaleBridge";
import { TILE_SIZE } from "../../domain/constants";
import type { PngCanvasMode, PrintDensity, PrintAnchor } from "../../store/storeTypes";
import * as m from "~/paraglide/messages";
import { PaperLayoutFields } from "./PaperLayoutFields";
import { NumberInput } from "../NumberInput";
import { EmbeddedHotkeyHint } from "../EmbeddedHotkeyHint";

const CANVAS_MODE_OPTIONS: { value: PngCanvasMode; label: string }[] = [
  { value: "edge_to_edge", label: m["image_export.format.png.digital.canvas_edge_to_edge"]() },
  { value: "margin_px", label: m["image_export.format.png.digital.canvas_margin_px"]() },
  { value: "margin_cells", label: m["image_export.format.png.digital.canvas_margin_cells"]() },
  { value: "fixed_size", label: m["image_export.format.png.digital.canvas_fixed_size"]() },
];

const DENSITY_OPTIONS: { value: PrintDensity; label: string }[] = [
  { value: "screen_96", label: m["image_export.format.png.print.density_screen_96"]() },
  { value: "draft_150", label: m["image_export.format.png.print.density_draft_150"]() },
  { value: "print_300", label: m["image_export.format.png.print.density_print_300"]() },
  { value: "high_600", label: m["image_export.format.png.print.density_high_600"]() },
];

// Separator options use sentinel values distinct from every real `PaperSize` (and from each
// other) — a native `<select>` resolves a controlled `value` to the *first* `<option>` sharing it,
// so reusing "custom" for the separators made the select display the separator's dash text instead
// of "Custom" whenever `paperSize === "custom"` was actually selected.
// "custom" is never manually selectable from the dropdown — it's set automatically when the user
// pans/zooms the maze under the on-canvas print frame (ExportFrameOverlay / setPrintCustomPlacement).
// Listed as a disabled option purely so the select has something to display while that state holds
// (a controlled <select>'s value must match one of its own <option>s).
const ANCHOR_OPTIONS: { value: PrintAnchor; label: string; disabled?: boolean }[] = [
  { value: "top_left", label: m["image_export.format.png.print.anchor_top_left"]() },
  { value: "top_center", label: m["image_export.format.png.print.anchor_top_center"]() },
  { value: "top_right", label: m["image_export.format.png.print.anchor_top_right"]() },
  { value: "center_left", label: m["image_export.format.png.print.anchor_center_left"]() },
  { value: "center", label: m["image_export.format.png.print.anchor_center"]() },
  { value: "center_right", label: m["image_export.format.png.print.anchor_center_right"]() },
  { value: "bottom_left", label: m["image_export.format.png.print.anchor_bottom_left"]() },
  { value: "bottom_center", label: m["image_export.format.png.print.anchor_bottom_center"]() },
  { value: "bottom_right", label: m["image_export.format.png.print.anchor_bottom_right"]() },
  { value: "custom", label: m["image_export.format.png.print.anchor_custom"](), disabled: true },
];

const DEFAULT_MARGIN_PX = 20;
const DEFAULT_MARGIN_CELLS = 1;

// Always rounds down — an up-rounded auto-fit scale can push content a fraction of a percent past
// the available area/margins, flagging a spurious overflow warning even though the true (unrounded)
// fit was exact.
function floor2(value: number): number {
  return Math.floor(value * 100) / 100;
}

export function PngExportSettingsPanel() {
  const outputMode = useMazeStore((s) => s.pngExportSettings.outputMode);
  const setPngOutputMode = useMazeStore((s) => s.setPngOutputMode);
  const digital = useMazeStore((s) => s.pngExportSettings.digital);
  const setDigitalScale = useMazeStore((s) => s.setDigitalScale);
  const setDigitalCanvasMode = useMazeStore((s) => s.setDigitalCanvasMode);
  const setDigitalMarginValue = useMazeStore((s) => s.setDigitalMarginValue);
  const setDigitalFixedSize = useMazeStore((s) => s.setDigitalFixedSize);
  const print = useMazeStore((s) => s.pngExportSettings.print);
  const setPrintDensity = useMazeStore((s) => s.setPrintDensity);
  const setPrintPaperSize = useMazeStore((s) => s.setPrintPaperSize);
  const setPrintCustomSize = useMazeStore((s) => s.setPrintCustomSize);
  const setPrintOrientation = useMazeStore((s) => s.setPrintOrientation);
  const setPrintMargins = useMazeStore((s) => s.setPrintMargins);
  const setPrintScale = useMazeStore((s) => s.setPrintScale);
  const setPrintScaleAutoFit = useMazeStore((s) => s.setPrintScaleAutoFit);
  const setPrintAnchor = useMazeStore((s) => s.setPrintAnchor);
  const setPrintMirror = useMazeStore((s) => s.setPrintMirror);

  const calibratedCssPpi = useCalibratedCssPpi();
  const [calibrationOpen, setCalibrationOpen] = useState(false);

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
  const vectorByWallsSettings = useMazeStore((s) => (activeRenderMode === "vector_by_walls" ? s.vectorByWallsSettings : null));
  const vectorByCorridorsSettings = useMazeStore((s) => (activeRenderMode === "vector_by_corridors" ? s.vectorByCorridorsSettings : null));

  const { start: effStart, finish: effFinish } = useMemo(
    () => resolveEffectiveEndpoints({ nodes, start: rawStart, finish: rawFinish, postEditMeta, postEditDraftSplitPoints }),
    [nodes, rawStart, rawFinish, postEditMeta, postEditDraftSplitPoints],
  );

  // Pixel-accurate (GitHub issue #324 follow-up): a throwaway, never-rendered-to-screen mode
  // renderer instance reads the real drawn geometry's own bounds (`getRequiredExportMargin`,
  // same method `PngExporter`'s actual export pass uses) instead of a settings-derived
  // approximation of it. Construct/render/measure/destroy is pure bounds math (no GPU/canvas
  // work — nothing is ever drawn to a screen or texture here).
  const margin = useMemo(() => {
    if (!activeRenderMode || nodes.length === 0) return { left: 0, right: 0, top: 0, bottom: 0 };
    const container = new Container();
    const renderer = createModeRenderer(activeRenderMode, container);
    try {
      return renderer.getRequiredExportMargin();
    } finally {
      renderer.destroy();
      container.destroy();
    }
  }, [activeRenderMode, vectorByWallsSettings, vectorByCorridorsSettings, cfg, nodes, edges, effStart, effFinish]);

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

  function handleCanvasModeChange(mode: PngCanvasMode) {
    setDigitalCanvasMode(mode);
    if (mode === "margin_px" && digital.canvasMode !== "margin_px") setDigitalMarginValue(DEFAULT_MARGIN_PX);
    else if (mode === "margin_cells" && digital.canvasMode !== "margin_cells") setDigitalMarginValue(DEFAULT_MARGIN_CELLS);
  }

  function handleScaleFromZoom() {
    setDigitalScale(floor2(getCurrentViewportScale()));
  }

  function handlePrintScaleChange(scale: number) {
    setPrintScale(scale);
  }

  function handlePrintAutoFit() {
    if (floorNodes.length === 0) return;
    const autoScale = floor2(computeAutoFitPrintScale(cfg, floorNodes, fitMargin, print, basis));
    setPrintScale(autoScale);
    // `scaleAutoFit` remains in persisted projects for compatibility, but no longer enables a
    // persistent fitting mode. This button performs exactly one calculation.
    if (print.scaleAutoFit) setPrintScaleAutoFit(false);
  }

  const digitalCellSizePx = TILE_SIZE * digital.scale;
  const printDpi = DPI_BY_DENSITY[print.density];
  const printCellSizeMm = printCellMeasureMm(cfg, print.scale, printDpi);
  // The sizes the print result reports are the ones the print-sizing dialog takes for the kind.
  const sizeModes = TESSELLATION_UI[cfg.tessellation.kind].editor.sizeModes;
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
  const printRingThicknessMm = printEnteredFromMeasure(cfg, "ring_thickness", printCellSizeMm);
  const scaleRow = (
    <SliderRow
      label={m["image_export.format.png.digital.scale"]()}
      value={outputMode === "digital" ? digital.scale : print.scale}
      onChange={outputMode === "digital" ? setDigitalScale : handlePrintScaleChange}
      min={1}
      max={8}
      step={0.1}
      preciseWidth={48}
      preciseMin={0.11}
      preciseMax={null}
      preciseAriaLabel={m["image_export.format.png.digital.scale"]()}
      trailingAction={
        <FlatIconButton
          onClick={outputMode === "digital" ? handleScaleFromZoom : handlePrintAutoFit}
          title={outputMode === "digital"
            ? m["image_export.format.png.digital.scale_from_zoom_tooltip"]()
            : m["image_export.format.png.print.scale_auto_fit"]()}
          tooltipStretch
          layoutStyle={{ aspectRatio: "1 / 1", margin: 0 }}
        >
          <Maximize2 size={16} />
        </FlatIconButton>
      }
    />
  );

  return (
    <div style={styles.root}>
      <Stack gap="itemGap">
        <Inline gap="itemGap">
          <Button
            variant={outputMode === "digital" ? "toggle-selected" : "toggle"}
            layoutStyle={{ flex: 1 }}
            onClick={() => setPngOutputMode("digital")}
          >
            {m["image_export.format.png.mode.digital"]()}
          </Button>
          <Button
            variant={outputMode === "print" ? "toggle-selected" : "toggle"}
            layoutStyle={{ flex: 1 }}
            onClick={() => setPngOutputMode("print")}
          >
            {m["image_export.format.png.mode.print"]()}
          </Button>
        </Inline>

        {outputMode === "digital" && scaleRow}

        {outputMode === "digital" && (
          <div style={styles.paramsBlock}>
          <Stack gap="itemGap">
            <SelectRow<PngCanvasMode>
              label={m["image_export.format.png.digital.canvas"]()}
              value={digital.canvasMode}
              options={CANVAS_MODE_OPTIONS}
              onChange={handleCanvasModeChange}
            />

            {(digital.canvasMode === "margin_px" || digital.canvasMode === "margin_cells") && (
              <Inline gap="itemGap" justify="space-between">
                <span style={styles.label}>{m["image_export.format.png.digital.margin"]()}</span>
                <NumberInput
                  name="png-digital-margin"
                  min={0}
                  style={{ ...sharedStyles.input, ...styles.control, width: 90 }}
                  value={String(digital.marginValue)}
                  onChange={(value) => setDigitalMarginValue(Number(value))}
                />
              </Inline>
            )}

            {digital.canvasMode === "fixed_size" && (
              <Inline gap="itemGap">
                <span style={styles.label}>{m["image_export.format.png.digital.width"]()}</span>
                <NumberInput
                  name="png-digital-width"
                  min={1}
                  style={{ ...sharedStyles.input, ...styles.control, width: 90 }}
                  value={String(digital.fixedWidth)}
                  onChange={(value) => setDigitalFixedSize(Number(value), digital.fixedHeight)}
                />
                <span style={styles.label}>{m["image_export.format.png.digital.height"]()}</span>
                <NumberInput
                  name="png-digital-height"
                  min={1}
                  style={{ ...sharedStyles.input, ...styles.control, width: 90 }}
                  value={String(digital.fixedHeight)}
                  onChange={(value) => setDigitalFixedSize(digital.fixedWidth, Number(value))}
                />
              </Inline>
            )}

            {digitalFit && (
              <>
                <div style={styles.divider} />
                <Stack gap="elementsGap">
                  <span style={typography.caption}>
                    {m["image_export.format.png.result.image_size"]({
                      width: String(Math.round(digitalFit.width)),
                      height: String(Math.round(digitalFit.height)),
                    })}
                  </span>
                  <span style={typography.caption}>
                    {m["image_export.format.png.result.cell_size_px"]({ size: digitalCellSizePx.toFixed(1) })}
                  </span>
                </Stack>
              </>
            )}

            {digitalFit?.overflow && (
              <PngOverflowWarningBubble
                id="png_content_overflows_canvas"
                percent={(Math.max(digitalFit.contentWidth / digitalFit.width, digitalFit.contentHeight / digitalFit.height)) * 100}
              />
            )}
          </Stack>
          </div>
        )}

        {outputMode === "print" && (
          <div style={styles.paramsBlock}>
          <Stack gap="itemGap">
            <SelectRow<PrintDensity>
              label={m["image_export.format.png.print.density"]()}
              value={print.density}
              options={DENSITY_OPTIONS}
              onChange={setPrintDensity}
            />

            <PaperLayoutFields
              paperSize={print.paperSize}
              customWidthMm={print.customWidthMm}
              customHeightMm={print.customHeightMm}
              orientation={print.orientation}
              marginHMm={print.marginHMm}
              marginVMm={print.marginVMm}
              onPaperSizeChange={setPrintPaperSize}
              onCustomWidthChange={(value) => setPrintCustomSize(Number(value), print.customHeightMm)}
              onCustomHeightChange={(value) => setPrintCustomSize(print.customWidthMm, Number(value))}
              onOrientationChange={setPrintOrientation}
              onMarginHChange={(value) => setPrintMargins(Number(value), print.marginVMm)}
              onMarginVChange={(value) => setPrintMargins(print.marginHMm, Number(value))}
              inputNamePrefix="png-print"
            />

            <SelectRow<PrintAnchor>
              label={m["image_export.format.png.print.anchor"]()}
              value={print.anchor}
              options={ANCHOR_OPTIONS}
              onChange={setPrintAnchor}
            />

            <ToggleRow
              label={m["image_export.format.png.print.mirror"]()}
              checked={print.mirror}
              onChange={setPrintMirror}
            />

            {scaleRow}

            {printFit && (
              <>
                <div style={styles.divider} />
                <Stack gap="elementsGap">
                  <span style={typography.caption}>
                    {m["image_export.format.png.result.image_size"]({
                      width: String(Math.round(printFit.sheetWidthPx)),
                      height: String(Math.round(printFit.sheetHeightPx)),
                    })}
                  </span>
                  {sizeModes.includes("average_size") && (
                    <span style={typography.caption}>
                      {m["image_export.format.png.result.average_size_mm"]({ size: printCellSizeMm.toFixed(2) })}
                    </span>
                  )}
                  {sizeModes.includes("ring_thickness") && (
                    <span style={typography.caption}>
                      {m["image_export.format.png.result.ring_thickness_mm"]({ size: printRingThicknessMm.toFixed(2) })}
                    </span>
                  )}
                </Stack>
                {/* The same per-type table as the print-sizing dialog (GitHub issue #1006). */}
                <CellSizesSection
                  sizes={cellTypeSizes}
                  tessellationKind={cfg.tessellation.kind}
                  placeholderTypes={cellTypes.keys}
                  cellsVary={cellTypes.cellsVary}
                />
              </>
            )}

            {hasSmallSide && <SmallSideWarning sizes={cellTypeSizes} />}
            {printFit?.clipsSheetBounds && <PngFitWarningBubble id="png_content_clips_sheet" />}
            {printFit?.entersMarginZone && <PngFitWarningBubble id="png_content_in_margin_zone" />}

            <div style={styles.divider} />

            <Inline gap="itemGap" justify="space-between">
              <span style={styles.label}>{m["image_export.format.png.print.screen_calibration"]()}</span>
              <Inline gap="itemGap">
                <span style={typography.caption}>
                  {calibratedCssPpi == null
                    ? m["image_export.format.png.print.screen_calibration_uncalibrated"]()
                    : m["image_export.format.png.print.screen_calibration_value"]({ ppi: calibratedCssPpi.toFixed(0) })}
                </span>
                <FlatIconButton
                  onClick={() => setCalibrationOpen(true)}
                  title={m["image_export.format.png.print.calibrate_tooltip"]()}
                >
                  <Ruler size={16} />
                </FlatIconButton>
              </Inline>
            </Inline>

            <Button
              variant="secondary"
              layoutStyle={{ width: "100%" }}
              disabled={nodes.length === 0 || !activeRenderMode}
              title={m["image_export.format.png.print.physical_size_tooltip"]()}
              onClick={() => {
                if (calibratedCssPpi == null) {
                  setCalibrationOpen(true);
                  return;
                }
                applyPhysicalZoom(computePhysicalOneToOneViewportScale(print.scale, print.density, calibratedCssPpi));
              }}
            >
              {m["image_export.format.png.print.physical_size"]()}
            </Button>

            <div style={styles.instructions}>
              <EmbeddedHotkeyHint keys={["mod"]}>
                {m["image_export.format.png.print.canvas_navigation_hint"]()}
              </EmbeddedHotkeyHint>
            </div>
          </Stack>
          </div>
        )}

        {calibrationOpen && <ScreenDpiCalibrationModal onClose={() => setCalibrationOpen(false)} />}
      </Stack>
    </div>
  );
}

const styles = {
  root: { padding: `${inset.panelInsetY}px ${inset.panelInsetX}px` },
  paramsBlock: { marginTop: spacing.groupGap },
  label: { ...typography.body, minWidth: 70 },
  shortLabel: { ...typography.body },
  labelDisabled: { opacity: 0.4 },
  control: { height: controlRowHeight, boxSizing: "border-box" as const },
  inputDisabled: { opacity: 0.4, cursor: notAllowedCursor },
  divider: { borderTop: `1px solid ${ui.border.default}`, margin: `${spacing.itemGap}px 0` },
  instructions: { marginTop: spacing.groupGap * 3, padding: `0 ${spacing.groupGap}px ${spacing.groupGap}px` },
} as const;
