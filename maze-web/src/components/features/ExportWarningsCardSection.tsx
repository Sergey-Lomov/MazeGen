import { useState, type CSSProperties } from "react";
import { useMazeStore } from "../../store/mazeStore";
import { SectionHeader } from "../SectionHeader";
import { SmallSideWarning } from "../dialogs/CellSizesSection";
import { ExportWarningBubble } from "./ExportWarningBubble";
import { PngFitWarningBubble, PngOverflowWarningBubble, PngTextureLimitErrorBubble } from "./PngOverflowWarningBubble";
import { resolveExportWarningsSectionTitle } from "./exportWarningsI18n";
import { pngTextureLimitExcess, usePngExportFit, usePngPrintCellSizes, usePngTextureLimitExcess } from "./usePngExportFit";
import { useActiveModeTopologyWarnings } from "./useExportPanelModel";
import { hasTooSmallSide } from "../../pixi/printCellSizes";
import { indent, spacing, ui } from "../../styles/theme";

/** The Export card's warnings section (GitHub issue #1121): the topology warnings (glue tabs, cuts)
 *  and the warnings of the PNG output, the digital canvas overflow or the print sheet fit and cell sizes, whichever output
 *  mode is on. An output side above the device's texture limit is an error, not a warning (GitHub issue #1150): it blocks the export.
 *  Collapsed until opened; absent while no render mode is selected. */
export function useExportCardWarnings() {
  const outputMode = useMazeStore((s) => s.pngExportSettings.outputMode);
  const topologyWarnings = useActiveModeTopologyWarnings("image_export");
  const { digitalFit, printFit } = usePngExportFit();
  const { cellTypeSizes } = usePngPrintCellSizes();
  const overflows = outputMode === "digital" && !!digitalFit?.overflow;
  const smallSide = outputMode === "print" && cellTypeSizes.some(hasTooSmallSide);
  const clipsSheet = outputMode === "print" && !!printFit?.clipsSheetBounds;
  const entersMargin = outputMode === "print" && !!printFit?.entersMarginZone;
  const textureLimit = pngTextureLimitExcess(outputMode, digitalFit, printFit);
  const count = topologyWarnings.length + (overflows ? 1 : 0) + (smallSide ? 1 : 0) + (clipsSheet ? 1 : 0) + (entersMargin ? 1 : 0) + (textureLimit ? 1 : 0);
  return { topologyWarnings, overflows, smallSide, clipsSheet, entersMargin, cellTypeSizes, textureLimit, count };
}

/** Whether the output exceeds the device's texture limit, so the export is blocked (GitHub issue #1150). */
export function useExportBlockedByTextureLimit(): boolean {
  const hasMode = useMazeStore((s) => s.activeRenderMode !== null);
  const textureLimit = usePngTextureLimitExcess();
  return hasMode && textureLimit !== null;
}

/** The number of the Export section's warnings, for the card status: 0 while no render mode is selected. */
export function useExportCardWarningCount(): number {
  const hasMode = useMazeStore((s) => s.activeRenderMode !== null);
  const { count } = useExportCardWarnings();
  return hasMode ? count : 0;
}

export function ExportWarningsCardSection() {
  const hasMode = useMazeStore((s) => s.activeRenderMode !== null);
  const { topologyWarnings, overflows, smallSide, clipsSheet, entersMargin, cellTypeSizes, textureLimit, count } = useExportCardWarnings();
  const [expanded, setExpanded] = useState(false);
  if (!hasMode) return null;

  return (
    <div data-testid="export-warnings">
      <SectionHeader
        label={<span className={count > 0 ? "problem-section-attention" : undefined}>{resolveExportWarningsSectionTitle(count)}</span>}
        expanded={expanded}
        onToggle={() => setExpanded((value) => !value)}
      />
      {expanded && count > 0 && (
        <div style={styles.list}>
          {textureLimit && <PngTextureLimitErrorBubble excess={textureLimit} />}
          {topologyWarnings.map((warning) => <ExportWarningBubble key={warning.key} warning={warning} />)}
          {overflows && <PngOverflowWarningBubble id="png_content_overflows_canvas" />}
          {smallSide && <SmallSideWarning sizes={cellTypeSizes} />}
          {clipsSheet && <PngFitWarningBubble id="png_content_clips_sheet" />}
          {entersMargin && <PngFitWarningBubble id="png_content_in_margin_zone" />}
        </div>
      )}
      <div style={styles.divider} />
    </div>
  );
}

const styles: Record<string, CSSProperties> = {
  list: { display: "flex", flexDirection: "column", gap: spacing.itemGap, marginTop: spacing.itemGap, paddingLeft: indent.tree },
  divider: { borderTop: `1px solid ${ui.border.default}`, margin: `${spacing.itemGap}px 0` },
};
