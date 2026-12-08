import { useMazeStore } from "../../store/mazeStore";
import { SelectRow } from "../SelectRow";
import { Stack, Inline } from "../Layout";
import { sharedStyles } from "../../styles/shared";
import { typography } from "../../styles/theme";
import { NumberInput } from "../NumberInput";
import { usePngExportFit } from "./usePngExportFit";
import { ExportScaleRow, floorScale } from "./ExportScaleRow";
import { exportSettingsPanelStyles as styles } from "./exportSettingsPanelStyles";
import { getCurrentViewportScale } from "../../pixi/viewportScaleBridge";
import { TILE_SIZE } from "../../domain/constants";
import type { PngCanvasMode } from "../../store/storeTypes";
import * as m from "~/paraglide/messages";

const CANVAS_MODE_OPTIONS: { value: PngCanvasMode; label: string }[] = [
  { value: "edge_to_edge", label: m["image_export.format.png.digital.canvas_edge_to_edge"]() },
  { value: "margin_px", label: m["image_export.format.png.digital.canvas_margin_px"]() },
  { value: "margin_cells", label: m["image_export.format.png.digital.canvas_margin_cells"]() },
  { value: "fixed_size", label: m["image_export.format.png.digital.canvas_fixed_size"]() },
];

const DEFAULT_MARGIN_PX = 20;
const DEFAULT_MARGIN_CELLS = 1;

/** Settings of the digital PNG: the scale and the canvas (edge to edge, margins or a fixed size). */
export function DigitalExportSettingsPanel() {
  const digital = useMazeStore((s) => s.pngExportSettings.digital);
  const setDigitalScale = useMazeStore((s) => s.setDigitalScale);
  const setDigitalCanvasMode = useMazeStore((s) => s.setDigitalCanvasMode);
  const setDigitalMarginValue = useMazeStore((s) => s.setDigitalMarginValue);
  const setDigitalFixedSize = useMazeStore((s) => s.setDigitalFixedSize);
  const { digitalFit } = usePngExportFit();

  function handleCanvasModeChange(mode: PngCanvasMode) {
    setDigitalCanvasMode(mode);
    if (mode === "margin_px" && digital.canvasMode !== "margin_px") setDigitalMarginValue(DEFAULT_MARGIN_PX);
    else if (mode === "margin_cells" && digital.canvasMode !== "margin_cells") setDigitalMarginValue(DEFAULT_MARGIN_CELLS);
  }

  return (
    <div style={styles.root}>
      <Stack gap="itemGap">
        <ExportScaleRow
          value={digital.scale}
          onChange={setDigitalScale}
          onFit={() => setDigitalScale(floorScale(getCurrentViewportScale()))}
          fitTitle={m["image_export.format.png.digital.scale_from_zoom_tooltip"]()}
        />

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
              <Inline gap="sectionGap">
                <Inline gap="itemGap">
                  <span style={fixedSizeStyles.label}>{m["image_export.format.png.digital.width"]()}</span>
                  <NumberInput
                    name="png-digital-width"
                    min={1}
                    style={{ ...sharedStyles.input, ...styles.control, ...fixedSizeStyles.input }}
                    value={String(digital.fixedWidth)}
                    onChange={(value) => setDigitalFixedSize(Number(value), digital.fixedHeight)}
                  />
                </Inline>
                <Inline gap="itemGap">
                  <span style={fixedSizeStyles.label}>{m["image_export.format.png.digital.height"]()}</span>
                  <NumberInput
                    name="png-digital-height"
                    min={1}
                    style={{ ...sharedStyles.input, ...styles.control, ...fixedSizeStyles.input }}
                    value={String(digital.fixedHeight)}
                    onChange={(value) => setDigitalFixedSize(digital.fixedWidth, Number(value))}
                  />
                </Inline>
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
                    {m["image_export.format.png.result.cell_size_px"]({ size: (TILE_SIZE * digital.scale).toFixed(1) })}
                  </span>
                </Stack>
              </>
            )}
          </Stack>
        </div>
      </Stack>
    </div>
  );
}

// The width and height pairs sit close to their own label and far from each other; the inputs hold about 5 digits.
const fixedSizeStyles = {
  label: { ...typography.body },
  input: { width: 56 },
} as const;
