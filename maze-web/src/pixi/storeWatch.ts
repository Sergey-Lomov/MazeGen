import { useMazeStore } from "../store/mazeStore";
import type { MazeStore } from "../store/storeTypes";

/// Calls `redraw` now and after every store update that changes one of `inputs` (compared by reference), not after
/// every update. The geometry cache is rewarmed by a store subscriber of its own (`topologySync`), so the draw is
/// deferred to a microtask: it runs after the notification has reached every subscriber and reads the warmed snapshot.
/// Returns the unsubscribe; a redraw already queued when it is called is dropped, so a destroyed owner is never drawn into.
/// `view` maps the store state to the state `inputs` reads (a floor view, GitHub issue #1100); the live state by default.
export function watchStoreInputs(inputs: (state: MazeStore) => readonly unknown[], redraw: () => void, view: (state: MazeStore) => MazeStore = (state) => state): () => void {
  let pending = false;
  let disposed = false;
  const schedule = (): void => {
    if (pending) return;
    pending = true;
    queueMicrotask(() => {
      pending = false;
      if (!disposed) redraw();
    });
  };
  const unsubscribe = useMazeStore.subscribe((state, prev) => {
    const now = inputs(view(state));
    const before = inputs(view(prev));
    if (now.length !== before.length || now.some((value, i) => !Object.is(value, before[i]))) schedule();
  });
  redraw();
  return () => {
    disposed = true;
    unsubscribe();
  };
}
