import { useState } from "react";
import type { CSSProperties } from "react";
import type { FieldConfig } from "../../fieldConfig";
import { useMazeStore } from "../../store/mazeStore";
import { ToggleRow } from "../ToggleRow";
import { SettingsIconButton } from "../SettingsIconButton";
import { PaperLayoutDialog } from "../dialogs/PaperLayoutDialog";
import * as m from "~/paraglide/messages";

/** The paper layout switch with its gear button and settings dialog, shared by every place that shows the layout (the custom
 *  field editor and the Compositions card). The settings are the store's own (`pngExportSettings.print`), so the layout set up in one place is the layout in the others;
 *  each place has its own switch (`show`). `currentConfig` is read when the
 *  dialog opens and applies. `extended` adds the cell size and its mode to the dialog (the field editor). */
export function PaperLayoutToggle({ currentConfig, show, setShow, disabled, disabledHint, extended = false, layoutStyle }: {
  currentConfig: () => FieldConfig;
  show: boolean;
  setShow: (show: boolean) => void;
  /** The switch is off and cannot be changed (the settings stay open). */
  disabled?: boolean;
  disabledHint?: string;
  extended?: boolean;
  layoutStyle?: CSSProperties;
}) {
  const setPrintFieldSizing = useMazeStore((s) => s.setPrintFieldSizing);
  const setPrintPaperSize = useMazeStore((s) => s.setPrintPaperSize);
  const setPrintCustomSize = useMazeStore((s) => s.setPrintCustomSize);
  const setPrintOrientation = useMazeStore((s) => s.setPrintOrientation);
  const setPrintMargins = useMazeStore((s) => s.setPrintMargins);
  const [dialogOpen, setDialogOpen] = useState(false);

  return (
    <>
      <ToggleRow
        label={m["paper_layout.title"]()}
        checked={show}
        onChange={setShow}
        disabled={disabled}
        disabledHint={disabledHint}
        layoutStyle={layoutStyle ?? { flex: 1 }}
        action={<SettingsIconButton title={m["paper_layout.configure"]()} onClick={() => setDialogOpen(true)} />}
      />
      {dialogOpen && (
        <PaperLayoutDialog
          config={currentConfig()}
          extended={extended}
          onApply={(input) => {
            if (input.cellSizeMm === undefined) {
              setPrintPaperSize(input.paperSize);
              setPrintCustomSize(input.customWidthMm, input.customHeightMm);
              setPrintOrientation(input.orientation);
              setPrintMargins(input.marginHMm, input.marginVMm);
            } else {
              setPrintFieldSizing({ ...input, cellSizeMm: input.cellSizeMm }, { tessellation: currentConfig().tessellation });
            }
            if (!disabled) setShow(true);
          }}
          onClose={() => setDialogOpen(false)}
        />
      )}
    </>
  );
}
