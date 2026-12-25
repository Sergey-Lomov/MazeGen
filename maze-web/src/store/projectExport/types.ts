import type { FieldShape, PresetFieldShape, TessellationKind } from "../../fieldConfig";
import type { NodeLockKind, InitialGenerationConfig, ElementsConfig, SplitPattern, WireTopology } from "../../wasm/types";
import type { Crease } from "../creases";
import type { Zone } from "../../wasm/mazeService";
import type { Composition } from "../../composition/compositionModel";
import type { ScenarioMap } from "../../scenario/scenarioModel";
import type { ExportZoneOverride, ZoneGroup, ZoneOverride } from "../zonesTypes";
import type { PresetConnectionEntry, PresetTeleportEntry, PresetVerticalPassageEntry, PresetElevatorEntry } from "../../domain/fieldEditUtils";
import type { PresetEndpoint } from "../../domain/presetEndpoint";
import type { FeatureId, RenderModeId, LinkIconVisibility, ZoneOverrideDisplay, BackgroundImageLayerMode } from "../mazeStore";
import type { PostEditCommand } from "../postEditCommandTypes";
import type { VectorByWallsSettings, VectorByCorridorsSettings, PngExportSettings, HexOrientation, TriOrientation, QcProblem, QcZoneScopeTarget } from "../storeTypes";
import type { ParamLink } from "../parameterLinks";
import type { VectorByWallsParamPath, VectorByCorridorsParamPath } from "../parameterLinksRegistry";

export interface ProjectFileBackgroundImage {
  dataUrl: string;
  naturalWidth: number;
  naturalHeight: number;
  /** Optional source-image crop rectangle; absent means the complete image. */
  cropX?: number;
  cropY?: number;
  cropWidth?: number;
  cropHeight?: number;
  displayWidth: number;
  displayHeight: number;
  centerX: number;
  centerY: number;
  /** Optional for files saved before background-image settings existed; defaults to below_grid. */
  layer?: BackgroundImageLayerMode;
  /** Optional for files saved before background-image settings existed; defaults to 0.5. */
  opacity?: number;
}

/** Replayable command log (GitHub issue #543) — replaces the old per-entity draft snapshot +
 * suppression-set persistence shape. `commands` replays on top of the freshly-regenerated
 * baseline at load time (see `mazeStore.ts`'s load path); the high-water marks are persisted
 * separately from the log and never recomputed as max-of-log, since a point-reset can prune a
 * previously-issued high id out of the log while the mark itself must never go backwards (or a
 * later id could be reissued and collide with something still referenced elsewhere in the file).
 * Breaking change from the old per-entity shape — no migration, `CURRENT_VERSION` bumped. */
export interface ProjectFilePostEdit {
  commands: PostEditCommand[];
  nextTeleportId: number;
  nextVerticalPassageId: number;
  nextElevatorId: number;
  /** Per point key ("x,y" or "x,y@level") high-water mark for that point's split slot ids. */
  nextSplitSlotId: Record<string, number>;
  /** High-water mark for split point (whole-tile) ids (GitHub issue #564). */
  nextSplitPointId: number;
}

export interface ProjectFileAnalytics {
  showGridOverlay: boolean;
  showMazeOverlay: boolean;
  showComponentsOverlay: boolean;
  showGraphOverlay: boolean;
  showNavGraphOverlay: boolean;
  showPureCyclesOverlay: boolean;
  showRouteOverlay: boolean;
  showRegionClassesOverlay: boolean;
  sectionsExpanded: Record<string, boolean>;
}

export interface ProjectFileDebug {
  debugMode: boolean;
  debugStep: number;
  debugAutoPlayDelay: number;
}

export interface ProjectFileUi {
  showPresetOrigin: boolean;
  showPresetLocks: boolean;
  showFieldOrigin: boolean;
  /** The paper layout guide is shown; its paper and margins are the print settings in `pngExportSettings`. */
  showPaperLayout: boolean;
  /** The paper layout guide on the Compositions card (on by default). */
  showCompositionPaperLayout: boolean;
  openCard: FeatureId;
  postEditAutoConfirm: boolean;
}

/** Image Export feature's persisted state (GitHub issue #295) — `activeRenderMode`/
 * `openRenderModeSettings` degrade to `null` on load if they name an unknown/future
 * `RenderModeId` (same "never throw" convention `resolveRenderMode` itself uses). */
export interface ProjectFileImageExport {
  activeRenderMode: RenderModeId | null;
  openRenderModeSettings: RenderModeId | null;
  vectorByWallsSettings: VectorByWallsSettings;
  /** Expanded/collapsed state per "Vector by walls" settings section, keyed by section id —
   * mirrors `analytics.sectionsExpanded`. */
  vectorByWallsSectionsExpanded: Record<string, boolean>;
  showColorWarnings: boolean;
  /** GitHub issue #652 follow-up — see `ImageExportState.linkIconVisibility`'s own doc comment. */
  linkIconVisibility: LinkIconVisibility;
  /** GitHub issue #1040 — see `ImageExportState.showZoneOverrideButtons`; absent in older files (on). */
  showZoneOverrideButtons: boolean;
  /** GitHub issue #1040 — see `ImageExportState.showZoneProblems`; absent in older files (on). */
  showZoneProblems: boolean;
  /** GitHub issue #1040 — see `ImageExportState.zoneOverrideDisplay`; absent in older files (by request). */
  zoneOverrideDisplay: ZoneOverrideDisplay;
  vectorByCorridorsSettings: VectorByCorridorsSettings;
  /** Expanded/collapsed state per "Vector by corridors" settings section, keyed by section id —
   * mirrors `vectorByWallsSectionsExpanded`. */
  vectorByCorridorsSectionsExpanded: Record<string, boolean>;
  pngExportSettings: PngExportSettings;
  /** See `ImageExportState.floorLabelModeChosen`. */
  floorLabelModeChosen: boolean;
  /** `vectorByWallsSettings.links`, persisted only when it deviates from
   * `DEFAULT_VECTOR_BY_WALLS_LINKS` (GitHub issue #651) — `null` for a project untouched since
   * load (or saved before this issue existed), meaning "use the current defaults as-is" rather than
   * freezing today's defaults into the file; a non-`null` value is the full link list verbatim. */
  vectorByWallsLinks: ParamLink<VectorByWallsParamPath>[] | null;
  /** Same role as `vectorByWallsLinks`, for `vectorByCorridorsSettings.links` against
   * `DEFAULT_VECTOR_BY_CORRIDORS_LINKS`. */
  vectorByCorridorsLinks: ParamLink<VectorByCorridorsParamPath>[] | null;
}

/** Floor list — GitHub issue #335, epic #333. See `FloorsState`'s doc comment for why
 * `nextFloorNumber` must be persisted rather than recomputed from `floors` on load. */
export interface ProjectFileFloors {
  floors: { id: string; title: string; titleCustomized?: boolean }[];
  nextFloorNumber: number;
  /** Active floor selection (GitHub issue #354) — absent in project files saved before this
   * issue, defaulting to `floors[0].id` on load (see `validateFloors` in validation/validatePrimitives.ts). */
  activeFloorId: string;
}

/** One floor's own field-shape state — GitHub issue #338. Mirrors `FloorFieldConfig`
 * (storeTypes.ts), minus `fieldPoints`/`isEditingField` (both re-derived on load from
 * `freeFieldPoints`/shape, same as the pre-#338 maze-wide `tessellation` section always did). */
export interface ProjectFileFloorField {
  /** The floor's own field shape; the tessellation kind/params are maze-wide (`tessellation`). */
  shape: FieldShape;
  savedShapes: PresetFieldShape[];
  /** Per-kind free-field points, as flat coordinate arrays keyed by kind. */
  freeFieldPoints: Record<TessellationKind, [number, number][]>;
  fieldEditMode: "default" | "custom";
}

export interface ProjectFileDirtyFlags {
  postEdit: boolean;
  field: boolean;
  presets: boolean;
  maze: boolean;
}

/** One active check, inlined inside its owning rule — see GitHub issue #60. `localId` is unique
 * only within this rule's `checks`, not globally; not stable across save/load cycles (see
 * `CheckInstance`'s doc comment in storeTypes.ts) — only uniqueness-at-load-time matters. */
export interface ProjectFileCheckInstance {
  localId: number;
  typeId: string;
  params: Record<string, string>;
  disabled: boolean;
}

/** Mirrors `NestedStrategyState` — see its doc comment in storeTypes.ts. Recursive. */
export interface ProjectFileNestedStrategy {
  slotId: string;
  strategyId: string;
  params: Record<string, string>;
  nested: ProjectFileNestedStrategy[];
  /** UI-only nested-panel state; absent legacy entries load collapsed. */
  collapsed?: boolean;
}

export interface ProjectFileQcRule {
  id: string;
  /** Mirrors `QcRuleState.name` — `null` means "no custom name" (GitHub issue #556). */
  name: string | null;
  kind: string;
  checks: ProjectFileCheckInstance[];
  strategyId: string | null;
  strategyParams: Record<string, string>;
  disabled: boolean;
  ruleDisabled: boolean;
  nestedStrategies: ProjectFileNestedStrategy[];
  /** Mirrors `QcRuleState.params` — rule-level parameters (GitHub issue #253). */
  params: Record<string, string>;
  /** Mirrors `QcRuleState.collapsed` — UI-only rule card collapse state (GitHub issue #320). */
  collapsed: boolean;
  /** Mirrors `QcRuleState.problems` — absent means none (GitHub issue #1044). */
  problems?: QcProblem[];
  /** Mirrors `QcRuleState.zoneScope` — absent means the whole map (GitHub issue #1039). Not saved in a
   *  quality preset: zone ids belong to their project. */
  zoneScope?: QcZoneScopeTarget;
}

/** A named, ordered group of rule ids — see GitHub issue #65 and `RepairStageState`'s doc
 * comment in storeTypes.ts. Flat sibling of `ProjectFileQcRule[]`, nothing computed on load. */
export interface ProjectFileStage {
  id: string;
  name: string;
  ruleIds: string[];
  disabled: boolean;
  /** Mirrors `RepairStageState.collapsed` — UI-only stage section collapse state (GitHub issue
   * #320). */
  collapsed: boolean;
}

/** Quality control settings — the project file's `quality` section, also the whole payload of a
 *  quality preset (`QualityPresetFile`). */
export interface ProjectFileQuality {
  rules: ProjectFileQcRule[];
  stages: ProjectFileStage[];
  repairMaxIterations: number | null;
  repairTimeBudgetSecs: number | null;
}

/** Persisted export compositions (GitHub issue #1099, `Specs/composition.md`). Required: a project always has at
 *  least one composition. The counters keep ids of removed compositions and elements from being reused. */
export interface ProjectFileCompositions {
  compositions: Composition[];
  activeCompositionId: string;
  nextCompositionNumber: number;
  nextElementNumber: number;
  /** Auto compositions (GitHub issue #1106). Optional: a file without it is read as on when its compositions are already the floors' ones, else off. */
  autoCompositions?: boolean;
}

/** Persisted scenario map (GitHub issue #1158, `Specs/scenario-map.md`): components with their card positions, links and id counters. */
export type ProjectFileScenario = ScenarioMap;

/** Persisted zones state (`Specs/zones.md`). The counters keep ids of deleted zones and groups from being reused. */
export interface ProjectFileZones {
  zones: Zone[];
  nextZoneId: number;
  groups: ZoneGroup[];
  nextGroupId: number;
  /** Explicit zone colours (0xRRGGBB) by zone id. */
  colorOverrides: Record<string, number>;
  /** Per-zone generation parameter overrides (GitHub issue #1038); absent in files saved before them. */
  generationOverrides?: ZoneOverride[];
  nextOverrideId?: number;
  /** Per-zone export parameter overrides (GitHub issue #1040); absent in files saved before them. */
  exportOverrides?: ExportZoneOverride[];
  nextExportOverrideId?: number;
}

export interface ProjectFile {
  version: number;
  /** Maze-wide kind/orientation confirmation only (Specs/field-editor.md) — per-floor field shape
   * moved to `floorFields` (GitHub issue #338). `hexOrientation`/`triOrientation` are always
   * present (unlike the pre-#338 shape) since they're no longer derivable from a single shared
   * `config`. */
  tessellation: { kind: TessellationKind; params: Record<string, unknown>; hexOrientation: HexOrientation; triOrientation: TriOrientation };
  /** One entry per floor id in `floors.floors`, its own field-shape state (GitHub issue #338). */
  floorFields: Record<string, ProjectFileFloorField>;
  /** One entry per floor id that has folds (GitHub issue #836); a floor without folds has no entry.
   * Optional on disk: absent in files saved before this issue, meaning no topology anywhere. Each
   * entry's `fingerprint` must equal the file's tessellation fingerprint or the file is rejected. */
  floorTopology?: Record<string, WireTopology>;
  /** One entry per floor id that has crease lines (GitHub issue #898): free segments in world units. Optional on
   * disk: absent in files saved before this issue, meaning no creases anywhere. */
  floorCreases?: Record<string, Crease[]>;
  /** Zones and zone groups (GitHub issue #1048). Optional on disk: absent in files saved before this issue,
   * and when the project has neither, meaning no zones and no groups. */
  zones?: ProjectFileZones;
  generation: {
    seed: number;
    randomSeed: boolean;
    initial: InitialGenerationConfig;
    elements: ElementsConfig;
    /** CustomVertexBased-only automatic split-point assignment settings (GitHub issue #222) —
     * scoped to the tessellation active when saved, same as `presets.splitPoints` below. */
    splitGeneration: {
      patternMode: boolean;
      maxSplitNodes: number;
      patterns: SplitPattern[];
    };
    qcExperiment: boolean;
    /** Whether the CustomVertexBased settings side panel was open when saved (GitHub issue #351's
     * follow-up) — restored on load so the panel reappears in the same state. */
    vertexSettingsPanelOpen: boolean;
    seedHistory: number[];
    seedHistoryIndex: number;
  };
  quality: ProjectFileQuality;
  presets: {
    connections: [string, PresetConnectionEntry][];
    lockedNodes: [string, NodeLockKind][];
    defaultEdgeState: "undefined" | "wall" | "passage";
    autoLock: boolean;
    start: PresetEndpoint | null;
    finish: PresetEndpoint | null;
    genSource: PresetEndpoint | null;
    /** Geometric fallback mode for the generation start point when `genSource` is unset (GitHub
     * issue #640) — absent in a project file saved before this issue, defaulting to `"default"`
     * on load (see `mazeStore.ts`), never `"random"`, so opening an old project never silently
     * changes its reproducibility. */
    generationSourceMode?: "default" | "random";
    teleports: PresetTeleportEntry[];
    /** Preset `VerticalPassage`/`Elevator` links (GitHub issue #357) — absent in a project file
     * saved before this issue, defaulting to empty on load (see `validate.ts`). */
    verticalPassages: PresetVerticalPassageEntry[];
    elevators: PresetElevatorEntry[];
    /** slotIds of each split point's extra nodes declared on the preset stage, keyed by "x,y"
     * (GitHub issue #231) — mirrors `postEdit.splitPoints` below. */
    splitPoints: Record<string, number[]>;
    /** Optional stable ids/order for the preset list; absent in older project files. */
    splitPointIds?: Record<string, string>;
    entityOrder?: string[];
  };
  postEdit: ProjectFilePostEdit | null;
  dirtyFlags: ProjectFileDirtyFlags;
  analytics: ProjectFileAnalytics;
  debug: ProjectFileDebug;
  ui: ProjectFileUi;
  /** Shared editor-only underlay (GitHub issue #673). */
  showBackgroundImage?: boolean;
  backgroundImage?: ProjectFileBackgroundImage | null;
  /** Shared underlay direct-manipulation mode (GitHub issue #674). */
  backgroundImageManualPositioning?: boolean;
  /** Shared underlay source-image crop mode (GitHub issue #680). */
  backgroundImageCropping?: boolean;
  imageExport: ProjectFileImageExport;
  /** Export compositions (GitHub issue #1099); required since version 7 (elements carry `rotation` since 8), older files are not loaded. */
  compositions: ProjectFileCompositions;
  /** Scenario map (GitHub issue #1158). Optional: a file saved before it loads with the default map. */
  scenario?: ProjectFileScenario;
  floors: ProjectFileFloors;
}

// v4 -> v5 (GitHub issue #564): stable ids for one-way edges/split points; `suppressGenerationPair`
// and the `suppressPair(s)` fields removed; generation-baked vertical passages/elevators are now
// full baseline draft entries. Breaking, no migration — same policy as v3 -> v4.
// v6 -> v7 (GitHub issue #1099): required `compositions` section. Breaking, no migration.
// v7 -> v8 (GitHub issue #1127): `rotation` on every composition element, moved out of the text's and the regular polygon's data. Breaking, no migration.
export const CURRENT_VERSION = 8;

/** Project files are plain JSON saved under a dedicated extension, so the load dialog shows only
 *  project files (not debug configs or other JSON). */
export const PROJECT_FILE_EXTENSION = ".maze";

type PlatformInfo = Pick<Navigator, "userAgent" | "platform" | "maxTouchPoints">;

/** iOS/iPadOS file pickers map `accept` to system file types (UTIs); an unknown extension like
 *  `.maze` has none, so the picker can grey out every file. iPadOS reports a desktop Mac user agent,
 *  hence the touch-points check. */
function isIOS(nav: PlatformInfo): boolean {
  return /iPad|iPhone|iPod/.test(nav.userAgent) || (nav.platform === "MacIntel" && nav.maxTouchPoints > 1);
}

/** `accept` value for the project load dialog: the project extension, or no filter on iOS/iPadOS
 *  (see `isIOS`). */
export function projectFileAccept(nav: PlatformInfo): string | undefined {
  return isIOS(nav) ? undefined : PROJECT_FILE_EXTENSION;
}

/** Standalone visual preset (GitHub issue #750): the Image Export renderer/export settings and their
 *  parameter links, without generation settings or maze content. `kind` tells it apart from a
 *  project file, which has no `kind` field. */
export const VISUAL_PRESET_KIND = "maze-visual-preset";
export const VISUAL_PRESET_VERSION = 1;
export const VISUAL_PRESET_FILE_EXTENSION = ".mazestyle";

/** `ProjectFileImageExport` minus the per-section expanded/collapsed UI state. The renderer
 *  settings omit maze-bound data (`floorLabel.positionsByFloorId`, `teleportGroupOverrides`) when
 *  saved; loading keeps the target project's values for those. */
export type VisualPresetImageExport = Omit<ProjectFileImageExport, "openRenderModeSettings" | "vectorByWallsSectionsExpanded" | "vectorByCorridorsSectionsExpanded">;

export interface VisualPresetFile {
  kind: typeof VISUAL_PRESET_KIND;
  version: number;
  imageExport: VisualPresetImageExport;
}

/** Raised when a project file is loaded as a visual preset or the other way round, so the UI can
 *  show a dedicated message instead of a generic validation error. */
export type FileKind = "project" | "visual_preset" | "quality_preset";

export class FileKindMismatchError extends Error {
  constructor(readonly expected: FileKind, readonly found: FileKind) {
    super(`Expected a ${expected} file, got a ${found} file`);
    this.name = "FileKindMismatchError";
  }
}

/** A project file has no `kind` marker; recognize it by its mandatory top-level sections. */
export function looksLikeProjectFile(obj: Record<string, unknown>): boolean {
  return obj.kind === undefined && obj.generation != null && obj.tessellation != null;
}

/** `accept` value for the visual preset load dialog — same iOS/iPadOS exception as
 *  `projectFileAccept`. */
export function visualPresetFileAccept(nav: PlatformInfo): string | undefined {
  return isIOS(nav) ? undefined : VISUAL_PRESET_FILE_EXTENSION;
}

/** Standalone quality preset (GitHub issue #751): only the quality control settings (rules,
 *  stages, strategy params, repair limits), without anything else from the project. */
export const QUALITY_PRESET_KIND = "maze-quality-preset";
export const QUALITY_PRESET_VERSION = 1;
export const QUALITY_PRESET_FILE_EXTENSION = ".mazequality";

export interface QualityPresetFile {
  kind: typeof QUALITY_PRESET_KIND;
  version: number;
  quality: ProjectFileQuality;
}

/** `accept` value for the quality preset load dialog — same iOS/iPadOS exception as
 *  `projectFileAccept`. */
export function qualityPresetFileAccept(nav: PlatformInfo): string | undefined {
  return isIOS(nav) ? undefined : QUALITY_PRESET_FILE_EXTENSION;
}
