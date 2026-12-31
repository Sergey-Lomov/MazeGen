import { useMemo, useState, useSyncExternalStore, type CSSProperties } from "react";
import { useShallow } from "zustand/react/shallow";
import { useMazeStore } from "../../store/mazeStore";
import { SectionHeader } from "../SectionHeader";
import { WarningBubble } from "../WarningBubble";
import { WalkthroughWarning } from "./WalkthroughWarning";
import { WALKTHROUGH_TYPE_ID, type WalkthroughData } from "../../composition/walkthroughData";
import { compositionWarnings } from "../../composition/elementProblems";
import { mazeAreaOverlapWarnings } from "../../pixi/imageExport/mazeAreaOverlap";
import { imageStatusVersion, subscribeImageStatus } from "../../composition/imageSource";
import { resolveExportWarningsSectionTitle } from "./exportWarningsI18n";
import { indent, spacing, ui } from "../../styles/theme";

/** The visible elements of the active composition that are not fully drawn, as `compositionWarnings` lists them. An image's
 *  problem appears or goes when its load finishes, so the list follows the image status too. */
export function useCompositionWarnings() {
  const version = useSyncExternalStore(subscribeImageStatus, imageStatusVersion);
  // Selected as strings: the selector builds new objects on every call, which a shallow comparison would take for a change.
  const serialized = useMazeStore(useShallow((s) => [...compositionWarnings(s), ...mazeAreaOverlapWarnings(s)].map((warning) => JSON.stringify(warning))));
  void version;
  return useMemo(() => serialized.map((item) => JSON.parse(item) as ReturnType<typeof compositionWarnings>[number]), [serialized]);
}

/** The Compositions card's warnings section (GitHub issue #1120): one bubble per element that is not fully drawn, named by the
 *  element. Collapsed until opened. */
export function CompositionWarningsCardSection() {
  const warnings = useCompositionWarnings();
  const elements = useMazeStore((s) => s.compositions.find((c) => c.id === s.activeCompositionId)?.elements);
  const [expanded, setExpanded] = useState(false);
  const count = warnings.length;
  return (
    <div data-testid="composition-warnings">
      <SectionHeader
        label={<span className={count > 0 ? "problem-section-attention" : undefined}>{resolveExportWarningsSectionTitle(count)}</span>}
        expanded={expanded}
        onToggle={() => setExpanded((value) => !value)}
      />
      {expanded && count > 0 && (
        <div style={styles.list}>
          {warnings.map((warning) => {
            const element = elements?.find((e) => e.id === warning.elementId);
            return element?.type === WALKTHROUGH_TYPE_ID
              ? <WalkthroughWarning key={`${warning.elementId}:${warning.message}`} data={element.data as WalkthroughData} name={warning.name} />
              : <WarningBubble key={`${warning.elementId}:${warning.message}`} message={`${warning.name}: ${warning.message}`} />;
          })}
        </div>
      )}
      <div style={styles.divider} />
    </div>
  );
}

const styles: Record<string, CSSProperties> = {
  list: { display: "flex", flexDirection: "column", gap: spacing.itemGap, marginTop: spacing.itemGap, paddingLeft: indent.tree },
  divider: { borderTop: `1px solid ${ui.border.default}`, margin: `${spacing.groupGap}px 0 ${spacing.itemGap}px` },
};
