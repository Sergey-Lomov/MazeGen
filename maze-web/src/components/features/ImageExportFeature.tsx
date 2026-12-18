import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useMazeStore } from "../../store/mazeStore";
import type { ExportFormatId, PngExportOutputMode, PngExportSettings } from "../../store/mazeStore";
import { Button } from "../Button";
import { indent, spacing, typography } from "../../styles/theme";
import { Stack } from "../Layout";
import { PanelHost } from "../PanelHost";
import { ExportProgressDialog } from "./ExportProgressDialog";
import { ExportWarningsCardSection, useExportBlockedByTextureLimit } from "./ExportWarningsCardSection";
import { EXPORT_FORMATS } from "./exportFormatRegistry";
import { EXPORT_MODES } from "./exportModeRegistry";
import { downloadPngExport } from "./pngExport";
import { notifyImageExportEmpty, notifyImageExportFailed } from "../../notifications/imageExportNotifications";
import { INDICATOR_MIN_VISIBLE } from "../useDelayedIndicator";
import { FileNameModal, timestampedBaseName } from "../FileNameModal";
import * as m from "~/paraglide/messages";

/** The Export card: the PNG output modes (digital image, print) with their settings, the export buttons and the warnings of the output.
 *  The render modes and the visual style belong to the Rendering card (GitHub issue #1121). */
export function ImageExportFeature({ onExportPng }: { onExportPng: (settings: PngExportSettings) => Promise<Blob | null> }) {
  const activeRenderMode = useMazeStore((s) => s.activeRenderMode);
  const replacePanels = useMazeStore((s) => s.replacePanels);
  const pngExportSettings = useMazeStore((s) => s.pngExportSettings);
  const setPngOutputMode = useMazeStore((s) => s.setPngOutputMode);
  // An output above the device's texture limit cannot be rendered (GitHub issue #1150).
  const blockedByTextureLimit = useExportBlockedByTextureLimit();
  const [pendingDownload, setPendingDownload] = useState<{ defaultBaseName: string; extension: string } | null>(null);
  const [exporting, setExporting] = useState(false);
  // Set synchronously, unlike `exporting`: a second confirm cannot start while an export runs (`PngExporter` returns `null` for it).
  const exportRunning = useRef(false);

  function handleModeClick(mode: PngExportOutputMode) {
    setPngOutputMode(mode);
    replacePanels("image-export-mode", { mode });
  }

  function handleExportClick(format: ExportFormatId) {
    if (format === "png") setPendingDownload({ defaultBaseName: timestampedBaseName("maze-export"), extension: ".png" });
  }

  async function confirmDownload(fileName: string) {
    setPendingDownload(null);
    if (exportRunning.current) return;
    exportRunning.current = true;
    // The render pass blocks the main thread, so no timer can show the dialog once it runs: it is committed to the DOM and painted first.
    flushSync(() => setExporting(true));
    const shownAt = Date.now();
    try {
      await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, 0))));
      const blob = await onExportPng(pngExportSettings);
      if (blob) downloadPngExport(blob, fileName);
      else notifyImageExportEmpty();
    } catch (error) {
      notifyImageExportFailed(error);
    } finally {
      // Held for the minimum time, so a quick export does not flash the dialog.
      const rest = INDICATOR_MIN_VISIBLE - (Date.now() - shownAt);
      if (rest > 0) await new Promise<void>((resolve) => setTimeout(resolve, rest));
      setExporting(false);
      exportRunning.current = false;
    }
  }

  return (
    <Stack gap="itemGap">
      <ExportWarningsCardSection />

      <div style={styles.modeSection}>
        <span style={styles.sectionCaption}>{m["image_export.mode_section"]()}</span>
        <div style={styles.modeRow}>
          {EXPORT_MODES.map((mode) => (
            <Button
              key={mode.id}
              variant={mode.id === pngExportSettings.outputMode ? "toggle-selected" : "toggle"}
              layoutStyle={{ flex: 1 }}
              onClick={() => handleModeClick(mode.id)}
            >
              {mode.label()}
            </Button>
          ))}
        </div>
      </div>

      {EXPORT_FORMATS.map((format) => (
        <Button
          key={format.id}
          variant="primary"
          layoutStyle={{ width: "100%" }}
          disabled={activeRenderMode === null || blockedByTextureLimit}
          title={activeRenderMode === null ? m["image_export.no_renderer_hint"]() : blockedByTextureLimit ? m["status.png_texture_limit"]() : undefined}
          onClick={() => handleExportClick(format.id)}
        >
          {format.label()}
        </Button>
      ))}

      {pendingDownload !== null && (
        <FileNameModal
          defaultBaseName={pendingDownload.defaultBaseName}
          extension={pendingDownload.extension}
          rememberKey="png"
          onConfirm={confirmDownload}
          onCancel={() => setPendingDownload(null)}
        />
      )}

      {exporting && <ExportProgressDialog />}

      <PanelHost feature="image_export" />
    </Stack>
  );
}

export { ExportModeView } from "./ExportModeView";

const styles = {
  modeSection: { display: "flex", flexDirection: "column", gap: spacing.itemGap, marginBottom: spacing.sectionGap },
  sectionCaption: { ...typography.body },
  modeRow: { display: "flex", gap: spacing.itemGap, paddingLeft: indent.tree },
} as const;
