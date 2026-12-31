import type * as React from "react";
import { indent, spacing, typography, ui } from "../../styles/theme";

/** A titled group of rows that cannot be collapsed: only structure inside a settings section (the counterpart of `CollapsibleSubGroup`). The parameters under
 *  it are named for their group, so a row says "Size" rather than "Icon size". */
export function StaticSubGroup({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div style={styles.wrap} role="group" aria-label={label}>
      <div style={styles.title}>{label}</div>
      <div style={styles.body}>{children}</div>
    </div>
  );
}

const styles: Record<string, React.CSSProperties> = {
  wrap: { display: "flex", flexDirection: "column", gap: spacing.itemGap },
  title: { ...typography.body, color: ui.text.secondary },
  body: { display: "flex", flexDirection: "column", gap: spacing.itemGap, paddingLeft: indent.tree },
};
