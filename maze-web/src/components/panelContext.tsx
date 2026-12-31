import { createContext, useCallback, useContext } from "react";
import { useMazeStore } from "../store/mazeStore";
import type { PanelEntryOf, PanelKind } from "../store/sidePanelTypes";

/** The entry a panel view renders (GitHub issue #1116), provided by `PanelHost`. A `SidePanel` outside
 *  any entry (a local colour or font picker) has none and registers as an overlay instead. */
export const PanelEntryContext = createContext<PanelEntryOf<PanelKind> | null>(null);

/** The entry of the panel being rendered; throws outside a `PanelHost`, where a kind-specific view has no meaning. */
export function usePanelEntry<K extends PanelKind>(kind: K): PanelEntryOf<K> {
  const entry = useContext(PanelEntryContext);
  if (!entry || entry.kind !== kind) throw new Error(`usePanelEntry("${kind}") outside its own panel`);
  return entry as PanelEntryOf<K>;
}

/** Closes the entry the way the user does (X, Escape): asks first when it holds unapplied changes. */
export function usePanelClose(): () => void {
  const entry = useContext(PanelEntryContext);
  const request = useMazeStore((s) => s.requestClosePanel);
  return useCallback(() => { if (entry) request(entry.uid); }, [entry, request]);
}

/** State that survives leaving the feature and coming back: kept in the store by entry uid, removed with the entry. */
export function usePanelState<T>(uid: string, key: string, initial: T): [T, (value: T) => void] {
  const value = useMazeStore((s) => (s.panelUi[uid] && key in s.panelUi[uid] ? (s.panelUi[uid][key] as T) : initial));
  const setPanelUi = useMazeStore((s) => s.setPanelUi);
  const set = useCallback((next: T) => setPanelUi(uid, key, next), [setPanelUi, uid, key]);
  return [value, set];
}

/** The confirmation of a cancel the user asked for (GitHub issue #1116): `open` while the store waits for
 *  this entry's answer, since this entry is the one that holds the unapplied changes. */
export function usePanelCloseConfirm(): { open: boolean; confirm: () => void; dismiss: () => void } {
  const entry = useContext(PanelEntryContext);
  const open = useMazeStore((s) => entry !== null && s.panelCloseRequest?.askerUid === entry.uid);
  const confirm = useMazeStore((s) => s.confirmPanelClose);
  const dismiss = useMazeStore((s) => s.dismissPanelClose);
  return { open, confirm, dismiss };
}
