import React from "react";
import { Button } from "../Button";
import { SelectRow } from "../SelectRow";
import { SectionHeader } from "../SectionHeader";
import { ImageSourceDialog } from "./ImageSourceDialog";
import { ImageWarning } from "./ImageFields";
import { IMAGE_FIT_MODES, type ImageFitMode } from "../../composition/imageData";
import { retryImage } from "../../composition/imageSource";
import { notifyBackdropGapsHint } from "../../notifications/imageExportNotifications";
import { indent, spacing } from "../../styles/theme";
import * as m from "~/paraglide/messages";

/** The "Backdrop" subsection of the "Background" section, shared by "Vector by walls" and "Vector by corridors": the picture under
 *  the maze, chosen in the composition image picker, and how it is scaled to the maze's frame. Only the store setters differ. */
export function BackdropSubsection({ settings, simulateGaps, setUrl, setFit, expanded, onToggle }: {
  settings: { backdropUrl: string; backdropFit: ImageFitMode };
  /** Whether gaps are still simulated: picking a picture then suggests turning that off. */
  simulateGaps: boolean;
  setUrl: (url: string) => void;
  setFit: (fit: ImageFitMode) => void;
  expanded: boolean;
  onToggle: () => void;
}) {
  const [backdropDialogOpen, setBackdropDialogOpen] = React.useState(false);
  return (
    <>
      <SectionHeader label={m["image_export.vector_by_walls.backdrop_section"]()} expanded={expanded} onToggle={onToggle} />
      {expanded && (
        <div style={styles.block}>
          {/* Not linkable, confirmed by the user: an enum without a `ParamType` (see `NOT_LINKABLE`). */}
          <SelectRow
            label={m["image_export.vector_by_walls.backdrop_fit"]()}
            value={settings.backdropFit}
            options={IMAGE_FIT_MODES.map((mode) => ({ value: mode, label: m[`composition.image.fit.${mode}`]() }))}
            onChange={setFit}
          />
          <Button variant="secondary" onClick={() => setBackdropDialogOpen(true)}>{m["image_export.vector_by_walls.backdrop_choose"]()}</Button>
          <Button variant="secondary" disabled={settings.backdropUrl === ""} onClick={() => setUrl("")}>
            {m["image_export.vector_by_walls.backdrop_remove"]()}
          </Button>
          {settings.backdropUrl !== "" && <ImageWarning url={settings.backdropUrl} />}
          {backdropDialogOpen && (
            <ImageSourceDialog
              initialUrl={settings.backdropUrl}
              onClose={() => setBackdropDialogOpen(false)}
              onConfirm={(url) => {
                retryImage(url);
                setBackdropDialogOpen(false);
                setUrl(url);
                if (simulateGaps) notifyBackdropGapsHint();
              }}
            />
          )}
        </div>
      )}
    </>
  );
}

const styles: Record<string, React.CSSProperties> = {
  block: { display: "flex", flexDirection: "column", gap: spacing.itemGap, paddingLeft: indent.tree },
};
