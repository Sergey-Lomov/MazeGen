import { SidePanel } from "../SidePanel";
import { usePanelEntry } from "../panelContext";
import { resolveExportMode } from "./exportModeRegistry";

/** The panel view of an `image-export-mode` entry: the settings of one output mode. */
export function ExportModeView() {
  const entry = usePanelEntry("image-export-mode");
  const mode = resolveExportMode(entry.params.mode);
  if (!mode) return null;
  return (
    <SidePanel title={mode.label()}>
      <mode.SettingsPanel />
    </SidePanel>
  );
}
