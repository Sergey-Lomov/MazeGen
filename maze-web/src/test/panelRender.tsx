import type { ComponentType, ReactElement } from "react";
import { render } from "@testing-library/react";
import { PanelEntryContext } from "../components/panelContext";
import { useMazeStore } from "../store/mazeStore";
import type { PanelEntry, PanelEntryOf, PanelKind } from "../store/sidePanelTypes";
import type { FeatureId } from "../store/tessellationTypes";
import { panelEntry } from "./panelKit";

/** Puts a panel entry of `kind` on top of `feature`'s stack (opening the card) and returns it. */
export function openPanelEntry<K extends PanelKind>(feature: FeatureId, kind: K, params: PanelEntryOf<K>["params"], parentUid: string | null = null): PanelEntryOf<K> {
  const entry = panelEntry(kind, params as never, parentUid) as PanelEntryOf<K>;
  const stack = useMazeStore.getState().panelStacks[feature] ?? [];
  useMazeStore.setState({ openCard: feature, panelStacks: { ...useMazeStore.getState().panelStacks, [feature]: [...stack, entry as PanelEntry] } });
  return entry;
}

/** Renders a panel view the way `PanelHost` does: inside the context of its own store entry. */
export function renderPanelView<K extends PanelKind>(View: ComponentType, feature: FeatureId, kind: K, params: PanelEntryOf<K>["params"]) {
  const entry = openPanelEntry(feature, kind, params);
  const ui: ReactElement = <PanelEntryContext.Provider value={entry as PanelEntry}><View /></PanelEntryContext.Provider>;
  return { entry, ...render(ui) };
}

/** Renders a panel view inside the context of the top entry of `kind` already in `feature`'s stack. */
export function renderTopPanelView<K extends PanelKind>(View: ComponentType, feature: FeatureId, kind: K) {
  const entry = (useMazeStore.getState().panelStacks[feature] ?? []).filter((e) => e.kind === kind).at(-1);
  if (!entry) throw new Error(`no ${kind} entry in the ${feature} stack`);
  return render(<PanelEntryContext.Provider value={entry}><View /></PanelEntryContext.Provider>);
}
