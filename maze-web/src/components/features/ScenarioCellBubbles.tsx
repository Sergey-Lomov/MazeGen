import React from "react";
import { Bubble, BubbleArrow } from "../Bubble";
import type { ScenarioCell } from "../../scenario/scenarioModel";
import { spacing } from "../../styles/theme";
import { cellText } from "./scenarioCardSize";

/** The coordinates of a node (one bubble) or of a passage (two with an arrow) as on the map; a cell outside the field is in the warning style. */
export function ScenarioCellBubbles({ cells, floorCount, isOutside }: { cells: readonly ScenarioCell[]; floorCount: number; isOutside: (index: number) => boolean }) {
  return (
    <>
      {cells.map((cell, i) => (
        <span key={i} style={styles.item}>
          {i > 0 && <BubbleArrow>{"->"}</BubbleArrow>}
          <Bubble variant={isOutside(i) ? "warning" : "neutral"}>{cellText(cell, floorCount)}</Bubble>
        </span>
      ))}
    </>
  );
}

const styles: Record<string, React.CSSProperties> = {
  item: { display: "inline-flex", alignItems: "baseline", gap: spacing.itemGap },
};
