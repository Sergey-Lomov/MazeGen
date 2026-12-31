import type { FeatureId } from "./tessellationTypes";
import type { MazeState } from "./storeTypes";
import { PANEL_BEHAVIOR } from "./panelBehavior";
import type { PngExportOutputMode, RenderModeId } from "./imageExportTypes";
import type { PanelDisplay, PanelEntryOf, PanelKind } from "./sidePanelTypes";

type SidePanelSlice = Pick<MazeState, "openCard" | "panelStacks" | "overlays">;

interface DisplayItem {
  uid: string;
  display: PanelDisplay;
}

/** What the open feature shows, bottom to top: its stack entries, then the registered local overlays
 *  (colour and font pickers). The one source for which panel is on top, which keeps the slot's width
 *  and who answers Escape (GitHub issue #1116). */
function displayStack(state: SidePanelSlice): DisplayItem[] {
  const entries = (state.panelStacks[state.openCard] ?? []).map((e) => ({ uid: e.uid, display: PANEL_BEHAVIOR[e.kind].display }));
  const overlays = state.overlays.filter((o) => o.feature === state.openCard).map((o) => ({ uid: o.uid, display: "overlay" as const }));
  return [...entries, ...overlays];
}

/** The uid of the panel that is shown on top of the open feature, or `null` when none is open. */
export function selectActivePanelUid(state: SidePanelSlice): string | null {
  // Read from the ends instead of building the display list: every `SidePanel` evaluates this on each store change.
  for (let i = state.overlays.length - 1; i >= 0; i -= 1) if (state.overlays[i].feature === state.openCard) return state.overlays[i].uid;
  const stack = state.panelStacks[state.openCard];
  return stack && stack.length > 0 ? stack[stack.length - 1].uid : null;
}

export const selectIsTopPanel = (uid: string) => (state: SidePanelSlice): boolean => selectActivePanelUid(state) === uid;

/** True while every item above `uid` is an overlay (or there is none): `uid` keeps its width in the slot even
 *  when it is not on top, because an overlay takes none of its own. */
export const selectKeepsFlowWidth = (uid: string) => (state: SidePanelSlice): boolean => {
  const items = displayStack(state);
  const index = items.findIndex((i) => i.uid === uid);
  if (index === -1) return true;
  return items.slice(index + 1).every((i) => i.display === "overlay");
};

/** The topmost entry of `kind` in `feature`'s stack (default: the open feature's). */
export function topEntryOfKind<K extends PanelKind>(state: SidePanelSlice, kind: K, feature: FeatureId = state.openCard): PanelEntryOf<K> | null {
  const stack = state.panelStacks[feature] ?? [];
  for (let i = stack.length - 1; i >= 0; i -= 1) if (stack[i].kind === kind) return stack[i] as PanelEntryOf<K>;
  return null;
}

/** True when the entry of `kind` exists in the open feature and nothing covers it. */
export function isKindActive(state: SidePanelSlice, kind: PanelKind): boolean {
  const entry = topEntryOfKind(state, kind);
  return entry !== null && selectActivePanelUid(state) === entry.uid;
}

/** True when the open feature has an entry of `kind`, covered or not. */
export const hasPanelOfKind = (state: SidePanelSlice, kind: PanelKind, feature: FeatureId = state.openCard): boolean =>
  topEntryOfKind(state, kind, feature) !== null;

/** The output mode whose settings panel is shown and not covered, or null. */
export function selectActiveExportModePanel(state: SidePanelSlice): PngExportOutputMode | null {
  const entry = topEntryOfKind(state, "image-export-mode");
  return entry !== null && selectActivePanelUid(state) === entry.uid ? entry.params.mode : null;
}

/** The render mode whose settings panel is open on the Rendering card (covered or not), or null. */
export const selectOpenRenderModeSettings = (state: SidePanelSlice): RenderModeId | null =>
  topEntryOfKind(state, "image-export-render-mode", "rendering")?.params.mode ?? null;

/** True while the export topology panel (cut lines) is open on the current rendering or export card. */
export const selectExportTopologyOpen = (state: SidePanelSlice): boolean =>
  (state.openCard === "rendering" || state.openCard === "image_export") && hasPanelOfKind(state, "image-export-topology");
