import React, { useEffect, useState } from "react";
import { useMazeStore } from "../store/mazeStore";
import { useDelayedIndicator } from "./useDelayedIndicator";
import { Button } from "./Button";
import { ProgressDialog } from "./ProgressDialog";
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
    <ProgressDialog title={projectLoadInProgress ? m["project.load_progress_title"]() : m["generation.progress_title"]()} status={status}>
      {!projectLoadInProgress && progress !== null && <Button variant="secondary" layoutStyle={styles.cancel} onClick={cancelGeneration}>{m["common.cancel"]()}</Button>}
    </ProgressDialog>
  );
}

const styles: Record<string, React.CSSProperties> = {
  cancel: { alignSelf: "center", minWidth: 100 },
};
