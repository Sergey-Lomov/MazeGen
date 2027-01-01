import type { MazeStore, RenderModeId } from "../../store/storeTypes";
import { postEditScenarioOf } from "../../store/postEditScenario";
import type { ExportMargin } from "../../domain/imageExport/exportMargins";

/** Renderers and cut masks must follow the same content changes. */
export function marginInputs(state: MazeStore, mode: RenderModeId): readonly unknown[] {
  const walls = mode === "vector_by_walls";
  return [
    state.nodes, state.edges, state.start, state.finish, state.postEditMeta, state.postEditDraftSplitPoints, state.activeFieldConfig,
    state.activeFloorId, state.floors, state.floorFields, state.floorTopology, state.smoothPrimitives, state.pngExportSettings?.cuts,
    state.exportZoneOverrides, state.zones, state.zoneGroups, walls ? state.vectorByWallsSettings : state.vectorByCorridorsSettings,
    postEditScenarioOf(state),
  ];
}

export function sheetInputs(state: MazeStore): readonly unknown[] {
  const mode = state.activeRenderMode;
  return mode ? [mode, ...marginInputs(state, mode)] : [mode];
}

/** Remembers the last measured export margin of a mode renderer together with the state references its drawn content was built from
 *  (GitHub issue #1130). `getRequiredExportMargin` redraws the whole floor before it measures, and it is asked for on every store
 *  update (the export frame), several times per maze area rebuild and once per box of a composition, so a repeated question about
 *  the same content must not redraw it again. */
export class ExportMarginMemo {
  private inputs: readonly unknown[] | null = null;
  private value: ExportMargin | null = null;

  /** The remembered margin when it was measured from exactly these inputs (compared by reference), else `null`. */
  get(inputs: readonly unknown[]): ExportMargin | null {
    const known = this.inputs;
    if (!known || !this.value || known.length !== inputs.length || known.some((ref, i) => !Object.is(ref, inputs[i]))) return null;
    return this.value;
  }

  set(inputs: readonly unknown[], value: ExportMargin): ExportMargin {
    this.inputs = inputs;
    this.value = value;
    return value;
  }

  /** The drawn content changed with no change in the inputs (a font landed, the render pass moved). */
  clear(): void {
    this.inputs = null;
    this.value = null;
  }
}
