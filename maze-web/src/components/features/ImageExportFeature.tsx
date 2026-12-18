import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useMazeStore } from "../../store/mazeStore";
import type { ExportFormatId, PngExportOutputMode, PngExportSettings } from "../../store/mazeStore";
import { Button } from "../Button";
import { indent, spacing, typography } from "../../styles/theme";
import { Stack } from "../Layout";
import { SidePanel } from "../SidePanel";
import { ExportProgressDialog } from "./ExportProgressDialog";
import { ExportTopologyPanel } from "./ExportTopologyPanel";
import { ExportWarningsCardSection, useExportBlockedByTextureLimit } from "./ExportWarningsCardSection";
import { EXPORT_FORMATS } from "./exportFormatRegistry";
import { EXPORT_MODES, resolveExportMode } from "./exportModeRegistry";
import { downloadPngExport } from "./pngExport";
import { notifyImageExportEmpty, notifyImageExportFailed } from "../../notifications/imageExportNotifications";
import { INDICATOR_MIN_VISIBLE } from "../useDelayedIndicator";
import { FileNameModal, timestampedBaseName } from "../FileNameModal";
import { resolveInitialExportMode } from "../../store/slices/imageExportDefaults";
import * as m from "~/paraglide/messages";

/** The Export card: the PNG output modes (digital image, print) with their settings, the export buttons and the warnings of the output.
 *  The render modes and the visual style belong to the Rendering card (GitHub issue #1121). */
export function ImageExportFeature({ onExportPng }: { onExportPng: (settings: PngExportSettings) => Promise<Blob | null> }) {
  const activeRenderMode = useMazeStore((s) => s.activeRenderMode);
  const openExportModeSettings = useMazeStore((s) => s.openExportModeSettings);
  const setOpenExportModeSettings = useMazeStore((s) => s.setOpenExportModeSettings);
  const setExportModeSettingsCovered = useMazeStore((s) => s.setExportModeSettingsCovered);
  const pngExportSettings = useMazeStore((s) => s.pngExportSettings);
  const setPngOutputMode = useMazeStore((s) => s.setPngOutputMode);
  const exportTopologyOpen = useMazeStore((s) => s.exportTopologyOpen);
  // An output above the device's texture limit cannot be rendered (GitHub issue #1150).
  const blockedByTextureLimit = useExportBlockedByTextureLimit();
  const [pendingDownload, setPendingDownload] = useState<{ defaultBaseName: string; extension: string } | null>(null);
  const [exporting, setExporting] = useState(false);
  // Set synchronously, unlike `exporting`: a second confirm cannot start while an export runs (`PngExporter` returns `null` for it).
  const exportRunning = useRef(false);

  // The mode panel opens with the card, for the mode the user most likely needs: print once print is set up (issue #1121).
  useEffect(() => {
    const state = useMazeStore.getState();
    if (state.openExportModeSettings !== null) return;
    const mode = resolveInitialExportMode(state.pngExportSettings, state.showPaperLayout);
    if (mode !== state.pngExportSettings.outputMode) state.setPngOutputMode(mode);
    state.setOpenExportModeSettings(mode);
  }, []);

  function handleModeClick(mode: PngExportOutputMode) {
    setPngOutputMode(mode);
    setOpenExportModeSettings(mode);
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

  const openMode = openExportModeSettings ? resolveExportMode(openExportModeSettings) : null;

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

      {exportTopologyOpen && <ExportTopologyPanel />}

      {openMode && (
        <SidePanel
          title={openMode.label()}
          stackKey="image-export-mode"
          onClose={() => setOpenExportModeSettings(null)}
          onTopChange={(isTop) => setExportModeSettingsCovered(!isTop)}
        >
          <openMode.SettingsPanel />
        </SidePanel>
      )}
    </Stack>
  );
}

const styles = {
  modeSection: { display: "flex", flexDirection: "column", gap: spacing.itemGap, marginBottom: spacing.sectionGap },
  sectionCaption: { ...typography.body },
  modeRow: { display: "flex", gap: spacing.itemGap, paddingLeft: indent.tree },
} as const;
