import { useEffect, useSyncExternalStore } from "react";

/** A handoff from the component that owns some callbacks or refs to the panel view that needs them
 *  (GitHub issue #1116). A stack entry holds plain data only, so what cannot be data (a file input ref,
 *  a handler of the owning card) is published here while the owner is mounted and read by the view.
 *  The view renders nothing until the owner has published. */
export function createViewBridge<T>() {
  let value: T | null = null;
  const listeners = new Set<() => void>();
  const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
  const emit = () => { for (const listener of listeners) listener(); };
  return {
    /** Publishes `next` while the calling component is mounted. */
    usePublish(next: T) {
      // eslint-disable-next-line react-hooks/exhaustive-deps
      useEffect(() => { value = next; emit(); return () => { if (value === next) { value = null; emit(); } }; }, [next]);
    },
    useValue(): T | null {
      return useSyncExternalStore(subscribe, () => value);
    },
  };
}
