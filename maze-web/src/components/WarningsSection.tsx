import { useState } from "react";
import { SectionHeader } from "./SectionHeader";
import { WarningBubble } from "./WarningBubble";
import { Modal } from "./Modal";
import { spacing, indent, ui, typography, muted } from "../styles/theme";
import * as m from "~/paraglide/messages";

/** A warning with its own details: the bubble shows the `message`, a click opens the details with the `components` it concerns as their last paragraph. */
export interface DetailedWarning {
  message: string;
  description?: string;
  components?: string;
}

function WarningItem({ warning }: { warning: string | DetailedWarning }) {
  const [open, setOpen] = useState(false);
  if (typeof warning === "string") return <WarningBubble message={warning} />;
  if (warning.components === undefined) return <WarningBubble message={warning.message} />;
  return (
    <>
      <WarningBubble message={warning.message} onInfo={() => setOpen(true)} />
      {open && (
        <Modal title={warning.message} onClose={() => setOpen(false)}>
          {warning.description !== undefined && <p style={styles.description}>{warning.description}</p>}
          <p style={warning.description !== undefined ? styles.components : styles.description}>{m["scenario_map.warning_components"]({ names: warning.components })}</p>
        </Modal>
      )}
    </>
  );
}

/** Standard collapsed-by-default diagnostics section. It stays available at zero warnings so a
 * changing diagnostic set never shifts the surrounding editor layout. */
export function WarningsSection({ warnings, testId }: { warnings: (string | DetailedWarning)[]; testId?: string }) {
  const [expanded, setExpanded] = useState(false);
  return (
    <div data-testid={testId}>
      <SectionHeader
        label={<span className={warnings.length > 0 ? "problem-section-attention" : undefined}>
          {m["common.warnings"]({ count: String(warnings.length) })}
        </span>}
        expanded={expanded}
        onToggle={() => setExpanded((value) => !value)}
      />
      {expanded && warnings.length > 0 && (
        <div style={styles.list}>{warnings.map((warning, index) => <WarningItem key={index} warning={warning} />)}</div>
      )}
      <div style={styles.divider} />
    </div>
  );
}

const styles: Record<string, React.CSSProperties> = {
  // Diagnostics are actionable messages, not compact setting rows: give the first bubble and its
  // siblings a full group gap below the header, while the following editor section stays close to
  // the divider (its bottom margin is deliberately only one item gap).
  list: { display: "flex", flexDirection: "column", gap: spacing.groupGap, paddingLeft: indent.tree, marginTop: spacing.groupGap },
  description: { margin: 0, ...muted(typography.body), lineHeight: 1.5 },
  // A separate paragraph under the description, so a blank line sits between them.
  components: { margin: `${spacing.itemGap * 2}px 0 0`, ...muted(typography.body), lineHeight: 1.5 },
  divider: { borderTop: `1px solid ${ui.border.default}`, margin: `${spacing.groupGap}px 0 ${spacing.itemGap}px` },
};
