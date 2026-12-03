import { useState } from "react";
import type React from "react";
import { Modal } from "./Modal";
import { embeddedNotificationStyle, notificationPalette, type NotificationSeverity } from "./EmbeddedNotification";
import { spacing, typography, muted } from "../styles/theme";

/** An inline notice with a longer explanation behind it: the message and an info glyph in the severity colour; a click on the
 *  bubble opens a modal titled with `title` (the message by default) and holding `description`. The shape the analytics issue bubbles and the export
 *  warnings share, as one component for any notice that needs a "why" (`severity` defaults to a warning). */
export function InfoWarningBubble({ message, description, title = message, severity = "warning" }: { message: string; description: React.ReactNode; title?: string; severity?: NotificationSeverity }) {
  const [open, setOpen] = useState(false);
  const palette = notificationPalette(severity);
  return (
    <>
      <div
        className="hoverable-tint"
        style={{ ...styles.bubble, background: palette.bg, borderColor: palette.text }}
        onClick={() => setOpen(true)}
      >
        <span style={{ ...styles.label, color: palette.text }}>{message}</span>
        <span style={{ ...styles.infoIcon, color: palette.text }}>ℹ</span>
      </div>
      {open && (
        <Modal title={title} onClose={() => setOpen(false)}>
          <p style={styles.description}>{description}</p>
        </Modal>
      )}
    </>
  );
}

const styles: Record<string, React.CSSProperties> = {
  bubble: {
    ...embeddedNotificationStyle,
    display: "flex",
    alignItems: "center",
    gap: spacing.itemGap,
    cursor: "default",
  },
  label: { flex: 1, ...typography.body, lineHeight: 1.4 },
  infoIcon: { ...typography.icon, flexShrink: 0, lineHeight: 1 },
  description: {
    margin: 0,
    ...muted(typography.body),
    lineHeight: 1.5,
  },
};
