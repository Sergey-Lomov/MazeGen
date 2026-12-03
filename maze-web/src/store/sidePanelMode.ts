/** How opening a panel relates to the panels already open (GitHub issue #1111). `push` opens a
 *  child of the current panel: everything beneath stays mounted and returns when the child closes.
 *  `replace` navigates to an unrelated screen: every other panel is closed, so nothing stale is
 *  revealed later and no overlay of a left-behind panel stays on the canvas. The mode follows where
 *  the open comes from, not which panel opens: from outside any panel it is `replace`, from a panel
 *  it is `push`. */
export type SidePanelOpenMode = "push" | "replace";

/** Mode applied to the panel-opening calls made right now. A panel opened from outside any panel
 *  (a feature card button, mount-time auto-open, `DebugPanel`) is a root: `replace`, the default. A
 *  panel opened from another panel's content or from a canvas interaction that belongs to a panel
 *  is a child: the caller states it with `openAsChild`. Lives outside `components/` so canvas
 *  controllers can state it too. */
let currentOpenMode: SidePanelOpenMode = "replace";

export function currentSidePanelOpenMode(): SidePanelOpenMode {
  return currentOpenMode;
}

/** Runs `open` with `mode` as the opening mode of every panel it opens. */
export function withSidePanelMode<T>(mode: SidePanelOpenMode, open: () => T): T {
  const previous = currentOpenMode;
  currentOpenMode = mode;
  try {
    return open();
  } finally {
    currentOpenMode = previous;
  }
}

/** Runs `open` so that the panels it opens are children of the current panel (`push`). */
export function openAsChild<T>(open: () => T): T {
  return withSidePanelMode("push", open);
}
