import type { FeatureId } from "./tessellationTypes";
import type { ZoneOverride } from "./zonesTypes";
import type { RenderModeId, PngExportOutputMode } from "./imageExportTypes";

/** A panel that takes no parameters: its data lives in a slice. */
export type NoParams = Record<string, never>;

/** Every kind of panel the right side panel can show, with the data that tells two entries of one kind
 *  apart (`params`). Callbacks never live here: `params` is compared and restored as plain data. */
export interface PanelParamsMap {
  topology: NoParams;
  "topology-glue": NoParams;
  floors: NoParams;
  "background-image-settings": NoParams;
  zones: NoParams;
  "zone-groups": NoParams;
  "zone-edit": NoParams;
  "zone-group-edit": NoParams;
  "zone-combine": NoParams;
  "scenario-variables": NoParams;
  "scenario-variable-edit": { variableId: number };
  "preset-list": NoParams;
  "preset-split-nodes": { point: [number, number] };
  "vertex-based-settings": NoParams;
  /** The picker of a zone override: a new override of `params`, or the new target of the override `overrideId`. */
  "zone-override-target": { params: ZoneOverride["params"]; overrideId: number | null };
  debug: NoParams;
  "post-edit-changes": NoParams;
  "post-edit-split-nodes": { point: [number, number] };
  /** The settings of a scenario component in post-edit (GitHub issue #1177). */
  "post-edit-scenario-component": { componentId: string };
  /** The variables of the scenario in post-edit (GitHub issue #1177). */
  "post-edit-scenario-variables": NoParams;
  /** The edit panel of one variable in post-edit (GitHub issue #1177). */
  "post-edit-scenario-variable-edit": { variableId: number };
  "image-export-render-mode": { mode: RenderModeId };
  "image-export-teleport-connectors": NoParams;
  "export-zone-context": NoParams;
  composition: NoParams;
  compositions: NoParams;
  "composition-element": { elementId: string };
  "image-export-mode": { mode: PngExportOutputMode };
  "image-export-topology": NoParams;
  "analytics-detailed-report": NoParams;
  mirror: NoParams;
  /** The settings of a scenario map component (GitHub issue #1160). */
  "scenario-component": { componentId: string };
  /** The picker of a zone or group a scenario component may be placed in (GitHub issue #1165). */
  "scenario-zone-target": { componentId: string };
  /** Picking the cell or the passage of a scenario component on the maze (GitHub issue #1166). */
  "scenario-position-pick": { componentId: string; target: "cell" | "passage" };
}

export type PanelKind = keyof PanelParamsMap;

/** `durable` entries are restored when their feature is opened again; `tool` entries are a temporary
 *  context (a pick, a canvas tool, a draft) that ends when the feature is left and is never restored. */
export type PanelLifetime = "durable" | "tool";

/** How an entry is drawn: `normal` docks beside the canvas and takes width, `overlay` covers the slot. */
export type PanelDisplay = "normal" | "overlay";

/** Why an entry left the stack. */
export type PanelCloseReason = "done" | "cancel" | "replace" | "trim" | "stale" | "leave";

export type PanelEntryOf<K extends PanelKind> = {
  uid: string;
  kind: K;
  params: PanelParamsMap[K];
  /** The entry this one was opened from; closing the parent closes this one too. */
  parentUid: string | null;
  lifetime: PanelLifetime;
};

/** One entry of a feature's stack, a union over the kinds so `params` stays typed after narrowing. */
export type PanelEntry = { [K in PanelKind]: PanelEntryOf<K> }[PanelKind];

/** What an initial stack lists: a kind with its params. */
export type PanelSeed = { [K in PanelKind]: { kind: K; params: PanelParamsMap[K] } }[PanelKind];

/** A registered local overlay (colour or font picker): never stored in a stack, but part of the
 *  one displayed order so `isTop`, Escape and the covered flags see it. */
export interface OverlayRegistration {
  uid: string;
  feature: FeatureId;
}

export interface SidePanelState {
  /** The side panels of each feature, bottom to top. A feature never visited has no key; one the user
   *  emptied has `[]`, which is how "first visit" is told from "closed everything". */
  panelStacks: Partial<Record<FeatureId, PanelEntry[]>>;
  /** Restorable per-panel UI state by entry uid (scroll, tab, expanded sections, width). */
  panelUi: Record<string, Record<string, unknown>>;
  overlays: OverlayRegistration[];
  /** A pending cancel that needs a confirmation: `askerUid` shows it, `targetUid` is what closes on confirm. */
  panelCloseRequest: { askerUid: string; targetUid: string } | null;
}

export interface SidePanelActions {
  /** Opens a child of the current top entry (everything beneath stays and returns when it closes). */
  pushPanel: <K extends PanelKind>(kind: K, params: PanelParamsMap[K]) => void;
  /** Push, except that a top entry of the same kind is retargeted to `params` instead of stacking a second one. */
  pushOrRetargetPanel: <K extends PanelKind>(kind: K, params: PanelParamsMap[K]) => void;
  /** Opens an unrelated screen: every other entry of the stack closes (reason `replace`). */
  replacePanels: <K extends PanelKind>(kind: K, params: PanelParamsMap[K]) => void;
  /** Closes the entry and its descendants without asking. */
  closePanel: (uid: string, reason: PanelCloseReason) => void;
  /** A user-initiated close (X button, Escape): asks first when an entry has unapplied changes. */
  requestClosePanel: (uid: string) => void;
  confirmPanelClose: () => void;
  dismissPanelClose: () => void;
  /** The "Done" of an entry: its `finish` commits first, the entry closes only when that succeeds. */
  finishPanel: (uid: string) => void;
  /** Changes the params of an entry in place (the same editor now shows another target). */
  retargetPanel: <K extends PanelKind>(uid: string, params: PanelParamsMap[K]) => void;
  /** Closes the top entry of `kind` in the open feature's stack, if there is one. */
  closePanelsOfKind: (kind: PanelKind, reason?: PanelCloseReason) => void;
  /** Gives a feature its initial stack on the first visit, when it has none yet. */
  ensureInitialStack: (feature: FeatureId) => void;
  /** Called when the open card changes: drops what the left feature's tools held, validates the new one. */
  enterFeature: (from: FeatureId, to: FeatureId) => void;
  setPanelUi: (uid: string, key: string, value: unknown) => void;
  registerOverlay: (uid: string) => void;
  unregisterOverlay: (uid: string) => void;
}
