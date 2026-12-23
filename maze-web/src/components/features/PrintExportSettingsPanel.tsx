import { useState } from "react";
import { Ruler } from "lucide-react";
import { useMazeStore } from "../../store/mazeStore";
import { SelectRow } from "../SelectRow";
import { ToggleRow } from "../ToggleRow";
import { Stack, Inline } from "../Layout";
import { FlatIconButton } from "../FlatIconButton";
import { Button } from "../Button";
import { typography, spacing } from "../../styles/theme";
import { pngTextureLimitExcess, usePngExportFit, usePngPrintCellSizes } from "./usePngExportFit";
import { computeAutoFitPrintScale, printEnteredFromMeasure, computePhysicalOneToOneViewportScale } from "../../domain/imageExport/printFit";
import { CellSizesSection } from "../dialogs/CellSizesSection";
import { applyPhysicalZoom } from "../../pixi/viewportScaleBridge";
import { useCalibratedCssPpi } from "./useCalibratedCssPpi";
import { ScreenDpiCalibrationModal } from "./ScreenDpiCalibrationModal";
import { TESSELLATION_UI } from "../../domain/geometry/tessellationUi";
import type { PrintDensity, PrintAnchor } from "../../store/storeTypes";
import * as m from "~/paraglide/messages";
import { PaperLayoutFields } from "./PaperLayoutFields";
import { PngTextureLimitErrorBubble } from "./PngOverflowWarningBubble";
import { EmbeddedHotkeyHint } from "../EmbeddedHotkeyHint";
import { ExportScaleRow, floorScale } from "./ExportScaleRow";
import { exportSettingsPanelStyles as shared } from "./exportSettingsPanelStyles";

const DENSITY_OPTIONS: { value: PrintDensity; label: string }[] = [
  { value: "screen_96", label: m["image_export.format.png.print.density_screen_96"]() },
  { value: "draft_150", label: m["image_export.format.png.print.density_draft_150"]() },
  { value: "print_300", label: m["image_export.format.png.print.density_print_300"]() },
  { value: "high_600", label: m["image_export.format.png.print.density_high_600"]() },
];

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
  { value: "origin", label: m["image_export.format.png.print.anchor_origin"]() },
  { value: "custom", label: m["image_export.format.png.print.anchor_custom"](), disabled: true },
];

/** Settings of the print PNG: density, the sheet, the placement on it, the scale, and the physical-size tools. */
export function PrintExportSettingsPanel() {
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
  const { floorNodes, cfg, fitMargin, basis, printFit } = usePngExportFit();
  const { cellTypes, cellTypeSizes, printCellSizeMm } = usePngPrintCellSizes();
  const textureLimit = pngTextureLimitExcess("print", null, printFit);
  const sizeModes = TESSELLATION_UI[cfg.tessellation.kind].editor.sizeModes;
  const printRingThicknessMm = printEnteredFromMeasure(cfg, "ring_thickness", printCellSizeMm);

  function handlePrintAutoFit() {
    if (floorNodes.length === 0) return;
    setPrintScale(floorScale(computeAutoFitPrintScale(cfg, floorNodes, fitMargin, print, basis)));
    // `scaleAutoFit` remains in persisted projects for compatibility, but no longer enables a
    // persistent fitting mode. This button performs exactly one calculation.
    if (print.scaleAutoFit) setPrintScaleAutoFit(false);
  }

  return (
    <div style={shared.root}>
      <div style={shared.paramsBlock}>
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

          <ExportScaleRow
            value={print.scale}
            onChange={setPrintScale}
            onFit={handlePrintAutoFit}
            fitTitle={m["image_export.format.png.print.scale_auto_fit"]()}
          />

          {printFit && (
            <>
              <div style={shared.divider} />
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

          <div style={shared.divider} />

          <Inline gap="itemGap" justify="space-between">
            <span style={shared.label}>{m["image_export.format.png.print.screen_calibration"]()}</span>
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

          {textureLimit && <PngTextureLimitErrorBubble excess={textureLimit} />}

          <div style={styles.instructions}>
            <EmbeddedHotkeyHint keys={["mod"]}>
              {m["image_export.format.png.print.canvas_navigation_hint"]()}
            </EmbeddedHotkeyHint>
          </div>
        </Stack>
      </div>

      {calibrationOpen && <ScreenDpiCalibrationModal onClose={() => setCalibrationOpen(false)} />}
    </div>
  );
}

const styles = {
  instructions: { marginTop: spacing.groupGap * 3, padding: `0 ${spacing.groupGap}px ${spacing.groupGap}px` },
} as const;
