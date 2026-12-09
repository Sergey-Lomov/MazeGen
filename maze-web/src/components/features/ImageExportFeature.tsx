import { useEffect, useState } from "react";
import { useMazeStore } from "../../store/mazeStore";
import type { ExportFormatId, PngExportOutputMode, PngExportSettings } from "../../store/mazeStore";
import { Button } from "../Button";
import { indent, spacing, typography } from "../../styles/theme";
import { Stack } from "../Layout";
import { SidePanel } from "../SidePanel";
import { ExportTopologyPanel } from "./ExportTopologyPanel";
import { ExportWarningsCardSection } from "./ExportWarningsCardSection";
import { EXPORT_FORMATS } from "./exportFormatRegistry";
import { EXPORT_MODES, resolveExportMode } from "./exportModeRegistry";
import { downloadPngExport } from "./pngExport";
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
  const [pendingDownload, setPendingDownload] = useState<{ defaultBaseName: string; extension: string } | null>(null);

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
    const blob = await onExportPng(pngExportSettings);
    if (blob) downloadPngExport(blob, fileName);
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
          disabled={activeRenderMode === null}
          title={activeRenderMode === null ? m["image_export.no_renderer_hint"]() : undefined}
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
