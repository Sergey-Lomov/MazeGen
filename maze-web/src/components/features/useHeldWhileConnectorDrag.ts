import { useRef } from "react";
import { useMazeStore } from "../../store/mazeStore";

type State = ReturnType<typeof useMazeStore.getState>;

/** `useMazeStore(select)` that keeps returning its last value while a teleport connector control point is dragged
 *  (GitHub issue #1149). Every pointer move rewrites the manual paths in the settings, and each subscriber of the settings
 *  (panels, warning lists, text fit, ...) would re-render and re-derive per move, which made the drag lag. The selected
 *  value stays the same reference during the drag, so those subscribers are not re-rendered; they catch up once on release. */
export function useMazeStoreHeldWhileConnectorDrag<T>(select: (s: State) => T): T {
  const held = useRef<{ value: T } | null>(null);
  return useMazeStore((s) => {
    if (s.teleportConnectorDragging && held.current) return held.current.value;
    const value = select(s);
    held.current = { value };
    return value;
  });
}
