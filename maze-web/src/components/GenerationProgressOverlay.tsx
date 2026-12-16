import React, { useEffect, useState } from "react";
import { useMazeStore } from "../store/mazeStore";
import { useDelayedIndicator } from "./useDelayedIndicator";
import { Button } from "./Button";
import { ui, radius, typography } from "../styles/theme";
import * as m from "~/paraglide/messages";

/** Full-app guard for an in-flight generation. Delaying it avoids a distracting flash for fast runs. */
export function GenerationProgressOverlay() {
  const progress = useMazeStore((s) => s.generationProgress);
  const projectLoadInProgress = useMazeStore((s) => s.projectLoadInProgress);
  const generationStatus = useMazeStore((s) => s.generationStatus);
  const cancelGeneration = useMazeStore((s) => s.cancelGeneration);
  const delayedVisible = useDelayedIndicator(progress !== null || projectLoadInProgress);
  // A project load blocks the main thread early, so its dialog cannot wait for the show delay (GitHub issue #1143).
  const visible = delayedVisible || projectLoadInProgress;
  const [displayedProgress, setDisplayedProgress] = useState<number | null>(null);

  useEffect(() => {
    if (progress !== null) setDisplayedProgress(progress);
  }, [progress]);

  useEffect(() => {
    if (!visible && progress === null) setDisplayedProgress(null);
  }, [visible, progress]);

  if (!visible || (!projectLoadInProgress && displayedProgress === null)) return null;
  // Before the maze is regenerated a load is still preparing the project; analytics follow the generation.
  const status = projectLoadInProgress && progress === null
    ? generationStatus === "done" ? m["project.load_progress_analytics"]() : m["project.load_progress_preparing"]()
    : (displayedProgress ?? 0) < 70
    ? m["generation.progress_generating"]()
    : (displayedProgress ?? 0) < 98
      ? m["generation.progress_quality_control"]()
      : m["generation.progress_analytics"]();

  return (
    <div style={styles.backdrop} role="dialog" aria-modal="true" aria-label={projectLoadInProgress ? m["project.load_progress_title"]() : m["generation.progress_title"]()}>
      <div style={styles.card}>
        <div style={styles.title}>{projectLoadInProgress ? m["project.load_progress_title"]() : m["generation.progress_title"]()}</div>
        <div role="status" style={styles.status}>{status}</div>
        <div role="progressbar" aria-label={status} style={styles.track}>
          <div className="loading-progress-indeterminate" style={styles.bar} />
        </div>
        {!projectLoadInProgress && progress !== null && <Button variant="secondary" layoutStyle={styles.cancel} onClick={cancelGeneration}>{m["common.cancel"]()}</Button>}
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
  cancel: { alignSelf: "center", minWidth: 100 },
};
