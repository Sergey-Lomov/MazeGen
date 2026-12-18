import type { StateCreator } from "zustand";
import type { MazeStore } from "../storeTypes";
import type { FeatureId } from "../tessellationTypes";
import { INITIAL_PANELS, PANEL_BEHAVIOR, type PanelBehavior } from "../panelBehavior";
import type {
  PanelCloseReason, PanelEntry, PanelKind, SidePanelActions, SidePanelState,
} from "../sidePanelTypes";

/** Resting side panel state: no stack, no remembered UI, no overlay (loading a project resets it). */
export const sidePanelTransientUi = {
  panelStacks: {},
  panelUi: {},
  overlays: [],
  panelCloseRequest: null,
} satisfies SidePanelState;

let uidCounter = 0;
const nextUid = () => `panel-${++uidCounter}`;

const behaviorOf = (kind: PanelKind) => PANEL_BEHAVIOR[kind] as PanelBehavior;

/** Params are plain data, so a structural compare tells whether a re-open names the same entry. */
function sameParams(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** The entries of `stack` that descend from `uid` (not `uid` itself), deepest first. */
function descendantsOf(stack: PanelEntry[], uid: string): PanelEntry[] {
  const family = new Set([uid]);
  const found: PanelEntry[] = [];
  for (const entry of stack) {
    if (entry.parentUid !== null && family.has(entry.parentUid)) {
      family.add(entry.uid);
      found.push(entry);
    }
  }
  return found.reverse();
}

/** `uid` and everything under it, deepest first (the order they close in). */
function subtreeOf(stack: PanelEntry[], uid: string): PanelEntry[] {
  const root = stack.find((e) => e.uid === uid);
  return root ? [...descendantsOf(stack, uid), root] : [];
}

function featureOfUid(stacks: SidePanelState["panelStacks"], uid: string): FeatureId | null {
  for (const [feature, stack] of Object.entries(stacks)) {
    if (stack?.some((e) => e.uid === uid)) return feature as FeatureId;
  }
  return null;
}

function newEntry(kind: PanelKind, params: unknown, parent: PanelEntry | null): PanelEntry {
  const lifetime = parent?.lifetime === "tool" ? "tool" : behaviorOf(kind).lifetime;
  return { uid: nextUid(), kind, params, parentUid: parent?.uid ?? null, lifetime } as PanelEntry;
}

export const createSidePanelSlice: StateCreator<MazeStore, [], [], SidePanelState & SidePanelActions> = (set, get) => {
  const stackOf = (feature: FeatureId): PanelEntry[] => get().panelStacks[feature] ?? [];

  /** Removes `entries` (already ordered deepest first) from `feature`'s stack, then runs their cleanups. */
  function removeEntries(feature: FeatureId, entries: PanelEntry[], reason: PanelCloseReason) {
    if (entries.length === 0) return;
    const gone = new Set(entries.map((e) => e.uid));
    set((s) => {
      const panelUi = { ...s.panelUi };
      for (const uid of gone) delete panelUi[uid];
      const request = s.panelCloseRequest;
      return {
        panelStacks: { ...s.panelStacks, [feature]: stackOf(feature).filter((e) => !gone.has(e.uid)) },
        panelUi,
        panelCloseRequest: request && (gone.has(request.askerUid) || gone.has(request.targetUid)) ? null : request,
      };
    });
    for (const entry of entries) behaviorOf(entry.kind).onClosed?.(entry as never, reason, get());
  }

  function setStack(feature: FeatureId, stack: PanelEntry[]) {
    set((s) => ({ panelStacks: { ...s.panelStacks, [feature]: stack } }));
  }

  /** Opens `kind` over the current top: the shared path of push and present. */
  function open(kind: PanelKind, params: unknown) {
    const feature = get().openCard;
    if (get().panelStacks[feature] === undefined) get().ensureInitialStack(feature);
    const behavior = behaviorOf(kind);
    const same = stackOf(feature).find((e) => e.kind === kind && sameParams(e.params, params));
    if (same) {
      // The entry stays where it is; what sits above it closes so it becomes the top.
      removeEntries(feature, descendantsOf(stackOf(feature), same.uid), "trim");
      return;
    }
    if (!behavior.multiple) {
      const existing = stackOf(feature).find((e) => e.kind === kind);
      if (existing) removeEntries(feature, subtreeOf(stackOf(feature), existing.uid), "replace");
    }
    const stack = stackOf(feature);
    const entry = newEntry(kind, params, stack[stack.length - 1] ?? null);
    setStack(feature, [...stack, entry]);
  }

  return {
    ...sidePanelTransientUi,

    pushPanel: (kind, params) => open(kind, params),

    pushOrRetargetPanel: (kind, params) => {
      const feature = get().openCard;
      const top = stackOf(feature)[stackOf(feature).length - 1];
      if (top && top.kind === kind) get().retargetPanel(top.uid, params);
      else get().pushPanel(kind, params);
    },

    replacePanels: (kind, params) => {
      const feature = get().openCard;
      const stack = stackOf(feature);
      const keep = stack.find((e) => e.kind === kind && sameParams(e.params, params));
      const others = stack.filter((e) => e !== keep).reverse();
      removeEntries(feature, others, "replace");
      if (keep) {
        setStack(feature, [{ ...keep, parentUid: null } as PanelEntry]);
        return;
      }
      setStack(feature, [newEntry(kind, params, null)]);
    },

    closePanel: (uid, reason) => {
      const feature = featureOfUid(get().panelStacks, uid);
      if (!feature) return;
      removeEntries(feature, subtreeOf(stackOf(feature), uid), reason);
    },

    closePanelsOfKind: (kind, reason = "cancel") => {
      const feature = get().openCard;
      for (const entry of stackOf(feature).filter((e) => e.kind === kind)) get().closePanel(entry.uid, reason);
    },

    requestClosePanel: (uid) => {
      const feature = featureOfUid(get().panelStacks, uid);
      if (!feature) return;
      const family = subtreeOf(stackOf(feature), uid);
      const asker = family.find((e) => behaviorOf(e.kind).needsConfirm?.(e as never, get()));
      if (asker) set({ panelCloseRequest: { askerUid: asker.uid, targetUid: uid } });
      else get().closePanel(uid, "cancel");
    },

    confirmPanelClose: () => {
      const request = get().panelCloseRequest;
      if (!request) return;
      set({ panelCloseRequest: null });
      get().closePanel(request.targetUid, "cancel");
    },

    dismissPanelClose: () => set({ panelCloseRequest: null }),

    finishPanel: (uid) => {
      const feature = featureOfUid(get().panelStacks, uid);
      const entry = feature ? stackOf(feature).find((e) => e.uid === uid) : undefined;
      if (!entry) return;
      if (behaviorOf(entry.kind).finish?.(entry as never, get()) === false) return;
      get().closePanel(uid, "done");
    },

    retargetPanel: (uid, params) => {
      const feature = featureOfUid(get().panelStacks, uid);
      if (!feature) return;
      setStack(feature, stackOf(feature).map((e) => (e.uid === uid ? { ...e, params } as PanelEntry : e)));
    },

    ensureInitialStack: (feature) => {
      if (get().panelStacks[feature] !== undefined) return;
      const seeds = INITIAL_PANELS[feature]?.(get()) ?? [];
      const stack: PanelEntry[] = [];
      for (const seed of seeds) stack.push(newEntry(seed.kind, seed.params, stack[stack.length - 1] ?? null));
      setStack(feature, stack);
    },

    enterFeature: (from, to) => {
      set((s) => ({ overlays: s.overlays.filter((o) => o.feature !== from), panelCloseRequest: null }));
      if (from !== to) {
        const left = stackOf(from);
        const tools = left.filter((e) => e.lifetime === "tool").reverse();
        removeEntries(from, tools, "leave");
      }
      const stack = get().panelStacks[to];
      if (!stack) return;
      const invalid = [...stack].reverse().filter((e) => behaviorOf(e.kind).isValid?.(e as never, get()) === false);
      for (const entry of invalid) {
        const current = stackOf(to);
        if (current.some((e) => e.uid === entry.uid)) removeEntries(to, subtreeOf(current, entry.uid), "stale");
      }
    },

    setPanelUi: (uid, key, value) => {
      if (!featureOfUid(get().panelStacks, uid)) return;
      set((s) => ({ panelUi: { ...s.panelUi, [uid]: { ...s.panelUi[uid], [key]: value } } }));
    },

    registerOverlay: (uid) => set((s) => (s.overlays.some((o) => o.uid === uid) ? {} : { overlays: [...s.overlays, { uid, feature: s.openCard }] })),

    unregisterOverlay: (uid) => set((s) => (s.overlays.some((o) => o.uid === uid) ? { overlays: s.overlays.filter((o) => o.uid !== uid) } : {})),
  };
};
