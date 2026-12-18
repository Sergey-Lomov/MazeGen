import { SidePanel } from "../SidePanel";
import { usePanelEntry, usePanelState } from "../panelContext";
import { resolveRenderMode } from "./imageExportRegistry";
import * as m from "~/paraglide/messages";

/** The panel view of an `image-export-render-mode` entry: the settings of one render mode. */
export function RenderModeView() {
  const entry = usePanelEntry("image-export-render-mode");
  const [settingsOpen, setSettingsOpen] = usePanelState(entry.uid, "settingsOpen", false);
  const mode = resolveRenderMode(entry.params.mode);
  if (!mode) return null;
  // The Settings dialog of the mode (GitHub issue #1096) belongs to this panel and closes with it.
  return (
    <SidePanel title={mode.label()}>
      {mode.SettingsPanel ? <mode.SettingsPanel settingsOpen={settingsOpen} onSettingsClose={() => setSettingsOpen(false)} /> : (
        <span>{m["image_export.settings_empty"]()}</span>
      )}
    </SidePanel>
  );
}
