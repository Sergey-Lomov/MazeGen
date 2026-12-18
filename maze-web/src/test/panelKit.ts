import type { FeatureId } from "../store/tessellationTypes";
import type { PanelEntry } from "../store/sidePanelTypes";
import { useMazeStore } from "../store/mazeStore";
import { topEntryOfKind } from "../store/sidePanelSelectors";
import type { PngExportOutputMode, RenderModeId } from "../store/mazeStore";

let nextUid = 1;

/** A durable root entry for tests that put the store into a given panel state directly. */
export function panelEntry<K extends PanelEntry["kind"]>(kind: K, params: Extract<PanelEntry, { kind: K }>["params"], parentUid: string | null = null): PanelEntry {
  return { uid: `test-panel-${nextUid++}`, kind, params, parentUid, lifetime: "durable" } as PanelEntry;
}

/** `panelStacks` with the render-mode settings panel of `mode` open on the Rendering card (null: an emptied stack). */
export function renderModePanelStacks(mode: RenderModeId | null): Partial<Record<FeatureId, PanelEntry[]>> {
  return { rendering: mode === null ? [] : [panelEntry("image-export-render-mode", { mode })] };
}

/** `panelStacks` with the settings panel of an export output mode open on the Export card. */
export function exportModePanelStacks(mode: PngExportOutputMode | null): Partial<Record<FeatureId, PanelEntry[]>> {
  return { image_export: mode === null ? [] : [panelEntry("image-export-mode", { mode })] };
}

/** The export output mode whose settings panel is in the Export card's stack (covered or not), or null. */
export function openExportMode(): PngExportOutputMode | null {
  return topEntryOfKind(useMazeStore.getState(), "image-export-mode", "image_export")?.params.mode ?? null;
}

/** `panelStacks` with the export topology (cut lines) panel open on the Export card, or an emptied stack. */
export function exportTopologyPanelStacks(open: boolean): Partial<Record<FeatureId, PanelEntry[]>> {
  return { image_export: open ? [panelEntry("image-export-topology", {})] : [] };
}

/** The element whose editor is the top `composition-element` entry of the Compositions stack, or null. */
export function editingCompositionElementId(): string | null {
  return topEntryOfKind(useMazeStore.getState(), "composition-element", "compositions")?.params.elementId ?? null;
}
