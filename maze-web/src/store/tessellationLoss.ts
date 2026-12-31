import type { MazeState } from "./mazeStore";
import { elementsForTessellation, splitPatternsFor } from "../domain/shapeTemplates";
import { qcForTessellation } from "./slices/qcTessellationFilter";
import { isAutoGroupId } from "../domain/autoZones";
import { withPositionsReset } from "../scenario/scenarioTessellationReset";
import { sameTessellationSettings, tessellationOf } from "./storeHelpers";

// Data-loss confirmation predicate (see maze-web/CLAUDE.md, Data-loss confirmation dialogs).

/** True when confirming tessellation would destroy data the user has entered. A settings change
 * (kind, params, orientation) resets every floor's own field config (Specs/field-editor.md), so
 * any floor being dirty counts. */
export function selectTessellationWouldLoseData(s: Pick<MazeState,
  "previewKind" | "previewParams" | "tessellationKind" | "tessellationParams" | "floorFields"
  | "previewHexOrientation" | "previewTriOrientation" | "hexOrientation" | "triOrientation" | "presetsDirty" | "mazeDirty" | "postEditDirty"
  | "lockedNodes" | "presetGenSource" | "defaultEdgeState"
  | "zones" | "zoneGroups" | "zoneOverrides" | "exportZoneOverrides" | "zoneColorOverrides" | "scenarioComponents"
  | "previewFieldConfig" | "elementsConfig" | "splitPatterns" | "rules" | "availableChecks" | "availableStrategies" | "availableRuleParams"
>): boolean {
  // Any settings change (kind, params, orientation) resets the fields and presets.
  if (sameTessellationSettings(
    { tessellation: { kind: s.previewKind, params: s.previewParams }, hexOrientation: s.previewHexOrientation, triOrientation: s.previewTriOrientation },
    { tessellation: { kind: s.tessellationKind, params: s.tessellationParams }, hexOrientation: s.hexOrientation, triOrientation: s.triOrientation },
  )) return false;
  if (Object.values(s.floorFields).some((f) => f.fieldDirty) || s.presetsDirty || s.mazeDirty || s.postEditDirty) return true;
  if (s.lockedNodes.size || s.presetGenSource || s.defaultEdgeState !== "undefined") return true;
  if (s.zones.some((z) => z.kind === "manual") || s.zoneGroups.some((g) => !isAutoGroupId(g.id))
    || s.zoneOverrides.length || s.exportZoneOverrides.length || Object.keys(s.zoneColorOverrides).length) return true;
  if (withPositionsReset(s.scenarioComponents).lost) return true;
  // Split patterns survive only when the new tessellation config provides their shape template
  // (GitHub issue #758) — checked on any config change, not just a kind change.
  const tessellation = s.previewFieldConfig.tessellation;
  if (elementsForTessellation(s.elementsConfig, tessellation) !== s.elementsConfig) return true;
  if (splitPatternsFor(s.splitPatterns, tessellation).length !== s.splitPatterns.length) return true;
  const qc = qcForTessellation(s, tessellation, tessellationOf(s));
  return qc.rules !== s.rules;
}
