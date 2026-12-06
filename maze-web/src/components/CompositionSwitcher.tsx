import { useMemo } from "react";
import { useMazeStore } from "../store/mazeStore";
import { IconActionButton } from "./IconActionButton";
import { switcherStyles, switcherTitleWidth } from "./FloorSwitcher";
import * as m from "~/paraglide/messages";

/** Top-center switcher of the active composition on the Image Export card (GitHub issue #1105); it replaces the floor
 *  switcher there. The first composition is the leftmost, so "next" steps toward the end of the list. */
export function CompositionSwitcher() {
  const compositions = useMazeStore((s) => s.compositions);
  const activeId = useMazeStore((s) => s.activeCompositionId);
  const setActive = useMazeStore((s) => s.setActiveComposition);

  const index = Math.max(compositions.findIndex((c) => c.id === activeId), 0);
  const active = compositions[index];
  const label = (name: string, i: number) => `${i + 1}: ${name}`;
  // Sized to the longest name, so the panel does not jump between compositions (as the floor switcher does).
  const titleWidth = useMemo(() => switcherTitleWidth(compositions.map((c, i) => label(c.name, i))), [compositions]);

  return (
    <div style={switcherStyles.panel} data-testid="composition-switcher">
      <IconActionButton action="move-down" title={m["composition.switcher_prev"]()} disabled={index <= 0} onClick={() => setActive(compositions[index - 1].id)} />
      <span style={{ ...switcherStyles.title, width: titleWidth, textAlign: "center" }}>{label(active.name, index)}</span>
      <IconActionButton action="move-up" title={m["composition.switcher_next"]()} disabled={index >= compositions.length - 1} onClick={() => setActive(compositions[index + 1].id)} />
    </div>
  );
}
