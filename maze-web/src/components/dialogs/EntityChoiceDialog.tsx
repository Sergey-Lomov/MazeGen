import type React from "react";
import { Modal } from "../Modal";
import { Button } from "../Button";
import { Tooltip } from "../Tooltip";
import { Bubble, BubbleArrow } from "../Bubble";
import { ui, radius, dialogSpacing, spacing, typography, inset } from "../../styles/theme";
import * as m from "~/paraglide/messages";

export interface EntityChoiceRow {
  key: string;
  title: string;
  entityId?: string | number;
  bubbles: string[];
  showArrow?: boolean;
  arrow?: string;
  /** The row that creates something new: the primary button, its text centered. */
  primary?: boolean;
  /** Why the row cannot be chosen: the row is disabled and the text is its tooltip. */
  disabledReason?: string;
}

interface Props {
  title: string;
  /** Omitted for a dialog whose title says it all. */
  hint?: string;
  rows: EntityChoiceRow[];
  /** Omitted (with `onDeleteAll`) for a pure choice dialog — e.g. the move/settings pickers. */
  deleteAllLabel?: string;
  onSelect: (row: EntityChoiceRow) => void;
  onDeleteAll?: () => void;
  onClose: () => void;
  /** One line per row; the dialog is exactly as wide as its widest row (the hint wraps to that
   *  width instead of widening it). */
  compact?: boolean;
  /** No separator and no Cancel row: the dialog closes by Escape or a click outside. */
  bare?: boolean;
}

/** Shared presentation for entity-delete, move/settings pick and post-edit command-choice dialogs. */
export function EntityChoiceDialog({ title, hint, rows, deleteAllLabel, onSelect, onDeleteAll, onClose, compact = false, bare = false }: Props) {
  return (
    <Modal title={title} size={compact ? "fit" : "approveWide"} onClose={onClose}>
      {hint && <p style={compact ? { ...styles.hint, ...styles.compactHint } : styles.hint}>{hint}</p>}
      <div style={styles.list}>
        {rows.map((row) => {
          const button = (
          <Button key={row.key} variant={row.primary ? "primary" : "secondary"} disabled={row.disabledReason !== undefined} layoutStyle={{ ...styles.item, ...(compact ? styles.compactItem : {}), ...(row.primary ? styles.primaryItem : {}) }} onClick={() => onSelect(row)}>
            <span style={styles.action}>{row.title}</span>
            {row.entityId !== undefined && <Bubble variant="success">id: {row.entityId}</Bubble>}
            <div style={compact ? { ...styles.bubbles, ...styles.compactBubbles } : styles.bubbles}>
              {row.bubbles.map((bubble, index) => (
                <span key={`${row.key}:${index}`} style={styles.bubbleGroup}>
                  {index > 0 && row.showArrow && <BubbleArrow>{row.arrow}</BubbleArrow>}
                  <Bubble>{bubble}</Bubble>
                </span>
              ))}
            </div>
          </Button>
          );
          return row.disabledReason === undefined ? button : <Tooltip key={row.key} content={row.disabledReason} block><span style={styles.disabledWrap}>{button}</span></Tooltip>;
        })}
      </div>
      {!bare && <div style={styles.footer}>
        <Button variant="secondary" layoutStyle={styles.footerButton} onClick={onClose}>{m["common.cancel"]()}</Button>
        {onDeleteAll && deleteAllLabel && (
          <Button variant="destructive" layoutStyle={styles.footerButton} onClick={onDeleteAll}>{deleteAllLabel}</Button>
        )}
      </div>}
    </Modal>
  );
}

const styles: Record<string, React.CSSProperties> = {
  hint: { ...typography.control, color: ui.text.secondary, margin: 0, paddingBottom: dialogSpacing.paddingY },
  // `width: 0` + `minWidth: 100%` keeps the hint out of the dialog's shrink-to-fit width.
  compactHint: { width: 0, minWidth: "100%" },
  disabledWrap: { display: "block" },
  list: { display: "flex", flexDirection: "column", gap: dialogSpacing.gap },
  item: {
    ...typography.control, display: "flex", alignItems: "center", flexWrap: "wrap", gap: spacing.rowGap,
    width: "100%", justifyContent: "flex-start", padding: `${inset.buttonInsetY}px ${inset.buttonInsetX}px`, borderRadius: radius.sm,
  },
  compactItem: { flexWrap: "nowrap" },
  primaryItem: { justifyContent: "center" },
  action: { ...typography.body, whiteSpace: "nowrap" },
  bubbles: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: spacing.itemGap / 2 },
  compactBubbles: { flexWrap: "nowrap" },
  bubbleGroup: { display: "inline-flex", alignItems: "center", gap: spacing.itemGap },
  footer: { display: "flex", justifyContent: "flex-end", gap: dialogSpacing.gap, paddingTop: dialogSpacing.paddingY, borderTop: `1px solid ${ui.border.default}` },
  footerButton: { ...typography.control, padding: `${inset.buttonInsetY}px ${inset.buttonInsetX}px`, cursor: "default", borderRadius: radius.sm },
};
