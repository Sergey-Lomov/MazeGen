import { useEffect, useRef, useState, type CSSProperties } from "react";
import { useMazeStore } from "../../store/mazeStore";
import type { RenderModeId } from "../../store/mazeStore";
import { Settings } from "lucide-react";
import { Button } from "../Button";
import { FlatIconButton } from "../FlatIconButton";
import { LoadIconButton } from "../LoadIconButton";
import { SaveIconButton } from "../SaveIconButton";
import { Stack } from "../Layout";
import { SidePanel } from "../SidePanel";
import { inset, spacing } from "../../styles/theme";
import { RENDER_MODES, resolveRenderMode } from "./imageExportRegistry";
import { RenderingWarningsSection } from "./RenderingWarningsSection";
import { FileNameModal, timestampedBaseName } from "../FileNameModal";
import { readJsonFile } from "../jsonFile";
import { registerNotificationCode } from "../../notifications/notificationRegistry";
import { notify } from "../../notifications/notificationStore";
import { downloadVisualPresetFile, saveJsonInPlace, serializeVisualPreset, parseVisualPreset, visualPresetFileAccept, FileKindMismatchError, VISUAL_PRESET_FILE_EXTENSION } from "../../store/projectExport";
import { TeleportConnectorEditorPanel } from "./TeleportConnectorEditorPanel";
import * as m from "~/paraglide/messages";

const VISUAL_PRESET_LOAD_SOURCE = "visual_preset_load";

const VISUAL_PRESET_LOAD_CODES = {
  invalid: "image_export.visual_preset.load_error",
  projectFile: "image_export.visual_preset.load_error_project_file",
  qualityPreset: "image_export.visual_preset.load_error_quality_preset",
} as const;
for (const code of Object.values(VISUAL_PRESET_LOAD_CODES)) {
  registerNotificationCode(code, { severity: "error", message: () => m[code]() });
}

/** The Rendering card (GitHub issue #1121): the render modes with their settings panels, the warnings of the active mode's
 *  parameters, and the save/load of the visual style. Its picture is drawn by `RenderingRenderer`, not the Image Export one. */
export function RenderingFeature({ onFocusTeleportConnector = () => {} }: { onFocusTeleportConnector?: (points: readonly [number, number][]) => void }) {
  const activeRenderMode = useMazeStore((s) => s.activeRenderMode);
  const setActiveRenderMode = useMazeStore((s) => s.setActiveRenderMode);
  const openRenderModeSettings = useMazeStore((s) => s.openRenderModeSettings);
  const setOpenRenderModeSettings = useMazeStore((s) => s.setOpenRenderModeSettings);
  const teleportConnectorEdit = useMazeStore((s) => s.teleportConnectorEdit !== null);
  const finishTeleportConnectorEdit = useMazeStore((s) => s.finishTeleportConnectorEdit);
  const loadVisualPreset = useMazeStore((s) => s.loadVisualPreset);
  const presetInputRef = useRef<HTMLInputElement>(null);
  const [styleSaveOpen, setStyleSaveOpen] = useState(false);
  // The mode whose Settings dialog is open (GitHub issue #1096). The dialog belongs to that mode's panel: when the panel
  // closes or another mode's opens, the dialog is closed with it.
  const [settingsDialogMode, setSettingsDialogMode] = useState<RenderModeId | null>(null);
  useEffect(() => { setSettingsDialogMode((mode) => (mode === openRenderModeSettings ? mode : null)); }, [openRenderModeSettings]);

  // Opening the feature shows the active renderer's settings panel at once, unless a panel is already open.
  useEffect(() => {
    const state = useMazeStore.getState();
    if (state.activeRenderMode !== null && state.openRenderModeSettings === null) state.setOpenRenderModeSettings(state.activeRenderMode);
  }, []);

  function handleClick(mode: RenderModeId) {
    if (mode !== activeRenderMode) setActiveRenderMode(mode);
    setOpenRenderModeSettings(mode);
  }

  // The Settings button belongs to the active mode: it opens the mode's panel when it is not open, with the dialog over it.
  function handleSettingsClick() {
    if (activeRenderMode === null) return;
    setSettingsDialogMode(activeRenderMode);
    setOpenRenderModeSettings(activeRenderMode);
  }

  function handlePresetFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = "";
    readJsonFile(file, VISUAL_PRESET_LOAD_SOURCE, (json) => {
      // Parsed before `loadVisualPreset`, so a rejected file leaves the store untouched.
      let preset: ReturnType<typeof parseVisualPreset>;
      try {
        preset = parseVisualPreset(json);
      } catch (err) {
        if (err instanceof FileKindMismatchError) {
          notify({
            source: VISUAL_PRESET_LOAD_SOURCE,
            code: err.found === "quality_preset" ? VISUAL_PRESET_LOAD_CODES.qualityPreset : VISUAL_PRESET_LOAD_CODES.projectFile,
          });
          return;
        }
        notify({ source: VISUAL_PRESET_LOAD_SOURCE, code: VISUAL_PRESET_LOAD_CODES.invalid, details: err instanceof Error ? err.message : String(err) });
        return;
      }
      loadVisualPreset(preset);
    });
  }

  // A stale openRenderModeSettings (e.g. a removed/renamed mode from a loaded project) resolves
  // to null just like "nothing open" — the panel simply doesn't render for it.
  const openMode = openRenderModeSettings ? resolveRenderMode(openRenderModeSettings) : null;

  return (
    <Stack gap="itemGap">
      <RenderingWarningsSection />

      {RENDER_MODES.map((mode) => (
        <Button
          key={mode.id}
          variant={mode.id === activeRenderMode ? "toggle-selected" : "toggle"}
          layoutStyle={{ width: "100%" }}
          onClick={() => handleClick(mode.id)}
        >
          {mode.label()}
        </Button>
      ))}

      <div style={styles.presetActions}>
        <FlatIconButton title={m["image_export.vector_by_walls.section_settings"]()} disabled={activeRenderMode === null} onClick={handleSettingsClick}>
          <Settings size={16} />
        </FlatIconButton>
        <SaveIconButton title={m["image_export.visual_preset.save"]()} onClick={() => setStyleSaveOpen(true)} />
        <LoadIconButton title={m["image_export.visual_preset.load"]()} onClick={() => presetInputRef.current?.click()} />
      </div>
      <input
        ref={presetInputRef}
        type="file"
        name="visual-preset-file"
        accept={visualPresetFileAccept(navigator)}
        style={{ display: "none" }}
        onChange={handlePresetFileChange}
      />

      {styleSaveOpen && (
        <FileNameModal
          defaultBaseName={timestampedBaseName("maze-style")}
          extension={VISUAL_PRESET_FILE_EXTENSION}
          rememberKey="style"
          onSaveInPlace={(fileName) => {
            setStyleSaveOpen(false);
            void saveJsonInPlace("style", serializeVisualPreset(useMazeStore.getState()), fileName, VISUAL_PRESET_FILE_EXTENSION);
          }}
          onConfirm={(fileName) => {
            setStyleSaveOpen(false);
            downloadVisualPresetFile(useMazeStore.getState(), fileName);
          }}
          onCancel={() => setStyleSaveOpen(false)}
        />
      )}

      {teleportConnectorEdit && <TeleportConnectorEditorPanel onClose={finishTeleportConnectorEdit} onFocusPath={onFocusTeleportConnector} />}

      {openMode && (
        <SidePanel
          title={openMode.label()}
          stackKey="image-export-render-mode"
          onClose={() => setOpenRenderModeSettings(null)}
        >
          {openMode.SettingsPanel ? <openMode.SettingsPanel settingsOpen={settingsDialogMode === openMode.id} onSettingsClose={() => setSettingsDialogMode(null)} /> : (
            <span>{m["image_export.settings_empty"]()}</span>
          )}
        </SidePanel>
      )}
    </Stack>
  );
}

const styles: Record<string, CSSProperties> = {
  presetActions: {
    position: "absolute",
    top: inset.panelInsetY,
    right: inset.panelInsetX,
    display: "flex",
    gap: spacing.itemGap,
  },
};
