import { useEffect, useState } from "react";
import { useMazeStore } from "../../store/mazeStore";
import type { ExportFormatId, PngExportOutputMode, PngExportSettings } from "../../store/mazeStore";
import { Button } from "../Button";
import { ToggleRow } from "../ToggleRow";
import { ConfirmModal } from "../ConfirmModal";
import { AutoCompositionsInfoModal } from "./CompositionModals";
import { matchesAutoCompositions } from "../../composition/floorCompositions";
import { indent, spacing, typography, ui } from "../../styles/theme";
import { Stack } from "../Layout";
import { SidePanel } from "../SidePanel";
import { ExportTopologyPanel } from "./ExportTopologyPanel";
import { CompositionPanel } from "./CompositionPanel";
import { CompositionsPanel } from "./CompositionsPanel";
import { TeleportConnectorEditorPanel } from "./TeleportConnectorEditorPanel";
import { ExportWarningsCardSection } from "./ExportWarningsCardSection";
import { EXPORT_FORMATS } from "./exportFormatRegistry";
import { EXPORT_MODES, resolveExportMode } from "./exportModeRegistry";
import { downloadPngExport } from "./pngExport";
import { FileNameModal, timestampedBaseName } from "../FileNameModal";
import { resolveInitialExportMode } from "../../store/slices/imageExportDefaults";
import * as m from "~/paraglide/messages";

/** The Export card: the compositions, the PNG output modes (digital image, print) with their settings, the export buttons and the warnings of the output.
 *  The render modes and the visual style belong to the Rendering card (GitHub issue #1121). */
export function ImageExportFeature({ onExportPng, onFocusTeleportConnector = () => {} }: { onExportPng: (settings: PngExportSettings) => Promise<Blob | null>; onFocusTeleportConnector?: (points: readonly [number, number][]) => void }) {
  const activeRenderMode = useMazeStore((s) => s.activeRenderMode);
  const openExportModeSettings = useMazeStore((s) => s.openExportModeSettings);
  const setOpenExportModeSettings = useMazeStore((s) => s.setOpenExportModeSettings);
  const setExportModeSettingsCovered = useMazeStore((s) => s.setExportModeSettingsCovered);
  const pngExportSettings = useMazeStore((s) => s.pngExportSettings);
  const setPngOutputMode = useMazeStore((s) => s.setPngOutputMode);
  const compositionPanelOpen = useMazeStore((s) => s.compositionPanelOpen);
  const setCompositionPanelOpen = useMazeStore((s) => s.setCompositionPanelOpen);
  const [compositionsPanelOpen, setCompositionsPanelOpen] = useState(false);
  const autoCompositions = useMazeStore((s) => s.autoCompositions);
  const setAutoCompositions = useMazeStore((s) => s.setAutoCompositions);
  const [autoInfoOpen, setAutoInfoOpen] = useState(false);
  const [autoConfirmOpen, setAutoConfirmOpen] = useState(false);
  const exportTopologyOpen = useMazeStore((s) => s.exportTopologyOpen);
  const teleportConnectorEdit = useMazeStore((s) => s.teleportConnectorEdit);
  const finishTeleportConnectorEdit = useMazeStore((s) => s.finishTeleportConnectorEdit);
  const [pendingDownload, setPendingDownload] = useState<{ defaultBaseName: string; extension: string } | null>(null);

  // Auto compositions cannot be edited: their panels close when it is turned on.
  useEffect(() => {
    if (!autoCompositions) return;
    setCompositionPanelOpen(false);
    setCompositionsPanelOpen(false);
  }, [autoCompositions, setCompositionPanelOpen]);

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

  // Turning auto compositions on replaces the compositions: the user is asked first unless they already are the floors' ones.
  function requestAutoCompositions(on: boolean) {
    const state = useMazeStore.getState();
    if (on && !matchesAutoCompositions(state, state.floors)) setAutoConfirmOpen(true);
    else setAutoCompositions(on);
  }

  const openMode = openExportModeSettings ? resolveExportMode(openExportModeSettings) : null;

  return (
    <Stack gap="itemGap">
      <ExportWarningsCardSection />
      <Button
        variant="secondary"
        layoutStyle={{ width: "100%" }}
        disabled={autoCompositions}
        title={autoCompositions ? m["composition.auto_locked_tip"]() : undefined}
        onClick={() => setCompositionPanelOpen(true)}
      >
        {m["composition.title"]()}
      </Button>
      <Button
        variant="secondary"
        layoutStyle={{ width: "100%" }}
        disabled={autoCompositions}
        title={autoCompositions ? m["composition.auto_locked_tip"]() : undefined}
        onClick={() => setCompositionsPanelOpen(true)}
      >
        {m["composition.compositions_title"]()}
      </Button>
      <ToggleRow
        label={m["composition.auto_label"]()}
        checked={autoCompositions}
        onChange={requestAutoCompositions}
        info={() => setAutoInfoOpen(true)}
      />

      <div style={{ borderTop: `1px solid ${ui.border.default}` }} />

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

      {autoInfoOpen && <AutoCompositionsInfoModal onClose={() => setAutoInfoOpen(false)} />}
      {autoConfirmOpen && (
        <ConfirmModal
          message={m["composition.confirm_auto_on"]()}
          onConfirm={() => {
            setAutoConfirmOpen(false);
            setAutoCompositions(true);
          }}
          onCancel={() => setAutoConfirmOpen(false)}
        />
      )}

      {pendingDownload !== null && (
        <FileNameModal
          defaultBaseName={pendingDownload.defaultBaseName}
          extension={pendingDownload.extension}
          rememberKey="png"
          onConfirm={confirmDownload}
          onCancel={() => setPendingDownload(null)}
        />
      )}

      {compositionPanelOpen && <CompositionPanel />}
      {compositionsPanelOpen && <CompositionsPanel onClose={() => setCompositionsPanelOpen(false)} />}
      {exportTopologyOpen && <ExportTopologyPanel />}
      {teleportConnectorEdit && <TeleportConnectorEditorPanel onClose={finishTeleportConnectorEdit} onFocusPath={onFocusTeleportConnector} />}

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
