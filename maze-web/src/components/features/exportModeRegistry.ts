import type React from "react";
import type { PngExportOutputMode } from "../../store/storeTypes";
import { DigitalExportSettingsPanel } from "./DigitalExportSettingsPanel";
import { PrintExportSettingsPanel } from "./PrintExportSettingsPanel";
import * as m from "~/paraglide/messages";

export interface ExportModeDescriptor {
  id: PngExportOutputMode;
  label: () => string;
  /** Settings panel content shown in the mode's `SidePanel`. */
  SettingsPanel: React.ComponentType;
}

/// Single source of truth for the Export card's mode switcher — one entry per PNG output mode, as `RENDER_MODES` is for the
/// Rendering card. Adding a mode means adding one entry here (plus its settings branch in `PngExportSettings`).
export const EXPORT_MODES: ExportModeDescriptor[] = [
  { id: "digital", label: () => m["image_export.format.png.mode.digital"](), SettingsPanel: DigitalExportSettingsPanel },
  { id: "print", label: () => m["image_export.format.png.mode.print"](), SettingsPanel: PrintExportSettingsPanel },
];

/** Looks up a mode's descriptor, or `null` if `id` isn't registered. */
export function resolveExportMode(id: PngExportOutputMode): ExportModeDescriptor | null {
  return EXPORT_MODES.find((mode) => mode.id === id) ?? null;
}
