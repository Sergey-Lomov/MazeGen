import type { CSSProperties, ReactNode } from "react";
import { EmbeddedHotkeyHint } from "../EmbeddedHotkeyHint";
import { spacing } from "../../styles/theme";
import * as m from "~/paraglide/messages";

/** What the keys and the mouse do while composition elements are edited on the canvas: shown under the element list and in the element
 *  edit panel. `children` are rows specific to the place, listed before the shared ones. */
export function CompositionHints({ children }: { children?: ReactNode }) {
  return (
    <div style={styles.root}>
      {children}
      <EmbeddedHotkeyHint keys={["mod"]}>{m["composition.hint_proportional"]()}</EmbeddedHotkeyHint>
      <EmbeddedHotkeyHint keys={["shift"]}>{m["composition.hint_symmetric"]()}</EmbeddedHotkeyHint>
      <EmbeddedHotkeyHint keys={["P"]}>{m["composition.shape.hint_preview"]()}</EmbeddedHotkeyHint>
      <EmbeddedHotkeyHint keys={["LMB"]}>{m["composition.hint_sticky_tool"]()}</EmbeddedHotkeyHint>
    </div>
  );
}

const styles: Record<string, CSSProperties> = {
  root: { display: "flex", flexDirection: "column", gap: spacing.groupGap, marginTop: spacing.groupGap * 2 },
};
