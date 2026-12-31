import React from "react";
import { ui, radius, typography } from "../styles/theme";

/** Full-app modal card with an indeterminate progress strip, shared by the generation overlay and the export dialog. `children` go
 *  under the strip (a cancel button, say). */
export function ProgressDialog({ title, status, children }: { title: string; status: string; children?: React.ReactNode }) {
  return (
    <div style={styles.backdrop} role="dialog" aria-modal="true" aria-label={title}>
      <div style={styles.card}>
        <div style={styles.title}>{title}</div>
        <div role="status" style={styles.status}>{status}</div>
        <div role="progressbar" aria-label={status} style={styles.track}>
          <div className="loading-progress-indeterminate" style={styles.bar} />
        </div>
        {children}
      </div>
    </div>
  );
}

const styles: Record<string, React.CSSProperties> = {
  backdrop: { position: "fixed", inset: 0, zIndex: 1000, display: "grid", placeItems: "center", background: "rgba(7, 9, 12, 0.72)" },
  card: { width: 320, padding: 24, border: `1px solid ${ui.border.default}`, borderRadius: radius.md, background: ui.bg.panel, boxShadow: "0 18px 60px rgba(0, 0, 0, 0.5)", display: "flex", flexDirection: "column", gap: 14 },
  title: { ...typography.body, fontWeight: 600, textAlign: "center" },
  status: { ...typography.body, textAlign: "center" },
  track: { height: 4, overflow: "hidden", borderRadius: 2, background: ui.bg.input },
  bar: { width: "100%", height: "100%", borderRadius: "inherit", background: ui.accent.base, transformOrigin: "left", transform: "scaleX(0.3)" },
};
