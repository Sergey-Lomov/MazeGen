import { TESSELLATION_UI } from "../domain/geometry/tessellationUi";
import { zoneOverrideWarningCount } from "../domain/zoneOverrides";
import React, { useRef, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { Maximize2, Bug } from "lucide-react";
import { FeatureCard } from "./FeatureCard";
import type { FeatureStatus } from "./FeatureCard";
import { LanguageSwitcher } from "./LanguageSwitcher";
import { FlatIconButton } from "./FlatIconButton";
import { SaveIconButton } from "./SaveIconButton";
import { FileNameModal, timestampedBaseName } from "./FileNameModal";
import { LoadIconButton } from "./LoadIconButton";
import { BasicConfigFeature, getHexOrientationLabel, getTriOrientationLabel } from "./features/BasicConfigFeature";
import { FieldSetupFeature, fieldSetupSubtitle, configCellCount } from "./features/FieldSetupFeature";
import { ZonesFeature } from "./features/ZonesFeature";
import { PresetConnectionsFeature } from "./features/PresetConnectionsFeature";
import { QualityFeature } from "./features/QualityFeature";
import { GenerationFeature } from "./features/GenerationFeature";
import { PostEditFeature } from "./features/PostEditFeature";
import { AnalyticsFeature } from "./features/AnalyticsFeature";
import { RenderingFeature } from "./features/RenderingFeature";
import { useRenderingWarningCount } from "./features/RenderingWarningsSection";
import { useExportBlockedByTextureLimit, useExportCardWarningCount } from "./features/ExportWarningsCardSection";
import { ImageExportFeature } from "./features/ImageExportFeature";
import { ScenarioFeature } from "./features/ScenarioFeature";
import { CompositionsFeature } from "./features/CompositionsFeature";
import { useCompositionWarnings } from "./features/CompositionWarningsCardSection";
import { resolveRenderMode } from "./features/imageExportRegistry";
import { resolveIssue, isIssueEntirelyHidden } from "./issueRegistry";
import { readJsonFile } from "./jsonFile";
import { notify } from "../notifications/notificationStore";
import { PROJECT_LOAD_SOURCE, PROJECT_LOAD_CODES } from "../store/projectLoadNotifications";
import { useMazeStore } from "../store/mazeStore";
import { problematicRuleCount } from "../store/qcDerivedProblems";
import type { TessellationKind, FeatureId, PngExportSettings } from "../store/mazeStore";
import { downloadProjectFile, saveJsonInPlace, serializeProject, parseAndValidate, projectFileAccept, FileKindMismatchError, PROJECT_FILE_EXTENSION } from "../store/projectExport";
import { buildExactGenerateCallPayload } from "../store/slices/generationSlice";
import { computePresetWarningCount } from "../pixi/selectors/presetWarnings";
import { resolveFieldAtOf } from "../store/storeHelpers";
import { selectAnalyticsIssues } from "../domain/selectors/mazeSelectors";
import { countManualZones } from "../domain/selectors/zoneSelectors";
import { isAutoGroupId } from "../domain/autoZones";
import { selectZoneProblems, zoneWarningCount } from "../store/zoneProblemsSelector";
import { ui, spacing, inset } from "../styles/theme";
import type { FieldConfig } from "../fieldConfig";
import { useScenarioWarnings } from "./features/useScenarioWarnings";
import * as m from "~/paraglide/messages";
import { presetStartOf, presetFinishOf } from "../store/presetMarkers";

/** Pause between raising the project-load dialog and the first heavy synchronous step of `loadProject`, so the dialog gets a frame. */
const PROJECT_LOAD_PAINT_DELAY_MS = 50;
let latestProjectFileLoadId = 0;

export function computeFieldStatus(
  tessellationConfirmed: boolean,
  floorFields: { fieldEditMode: "default" | "custom"; fieldPoints: Set<number>; fieldConfig: FieldConfig }[],
): FeatureStatus {
  if (!tessellationConfirmed) return "unavailable";
  const totalCount = floorFields.reduce(
    (sum, f) => sum + (f.fieldEditMode === "custom" ? f.fieldPoints.size : configCellCount(f.fieldConfig)),
    0,
  );
  if (totalCount === 0) return "critical";
  return "set";
}

export function presetConnectionsSubtitle(
  presetConnections: Map<string, unknown>,
  markerCount: number,
  teleportCount: number = 0,
  verticalPassageCount: number = 0,
  elevatorCount: number = 0,
): string {
  const n = presetConnections.size + markerCount + teleportCount + verticalPassageCount + elevatorCount;
  if (n === 0) return m["preset.subtitle_none"]();
  const base = n === 1
    ? m["preset.subtitle_count"]({ count: n })
    : m["preset.subtitle_count_plural"]({ count: n });
  return base;
}

/** "N manual zones", then " · N manual groups" while there are any, as the field card joins its parts. */
export function zonesSubtitle(manualZoneCount: number, manualGroupCount = 0): string {
  const zonePart = manualZoneCount === 0
    ? m["zones.subtitle_none"]()
    : manualZoneCount === 1
    ? m["zones.subtitle_count"]({ count: manualZoneCount })
    : m["zones.subtitle_count_plural"]({ count: manualZoneCount });
  if (manualGroupCount === 0) return zonePart;
  const groupPart = manualGroupCount === 1
    ? m["zones.subtitle_groups"]({ count: manualGroupCount })
    : m["zones.subtitle_groups_plural"]({ count: manualGroupCount });
  return `${zonePart} · ${groupPart}`;
}

export interface ZonesCardData {
  status: FeatureStatus;
  comment: string | undefined;
}

/// Zone problems turn the status yellow; the comment is their number, the number of warning bubbles of the card.
export function computeZonesCard(blocking: "unconfirmed" | "field" | null, problemCount: number): ZonesCardData {
  if (blocking === "unconfirmed") return { status: "unavailable", comment: m["status.confirm_tessellation_first"]() };
  if (blocking === "field") return { status: "unavailable", comment: m["status.configure_field_first"]() };
  if (problemCount > 0) return { status: "warning", comment: m["status.warnings_count"]({ count: problemCount }) };
  return { status: "set", comment: undefined };
}

export function getTessellationKindLabel(kind: TessellationKind): string {
  const labels: Record<TessellationKind, () => string> = {
    square: m["tessellation.square"],
    hex: m["tessellation.hex"],
    tri: m["tessellation.triangle"],
    cairo: m["tessellation.cairo"],
    square_octagon: m["tessellation.square_octagon"],
    brick: m["tessellation.brick"],
    trihexagonal: m["tessellation.trihexagonal"],
    snub_hexagonal: m["tessellation.snub_hexagonal"],
    rhombitrihexagonal: m["tessellation.rhombitrihexagonal"],
    truncated_hexagonal: m["tessellation.truncated_hexagonal"],
    truncated_trihexagonal: m["tessellation.truncated_trihexagonal"],
    elongated_triangular: m["tessellation.elongated_triangular"],
    snub_square: m["tessellation.snub_square"],
    curved_quadrilateral: m["tessellation.curved_quadrilateral"],
    radial: m["tessellation.radial"],
    voronoi: m["tessellation.voronoi"],
  };
  return labels[kind]();
}

export interface AnalyticsCardData {
  status: FeatureStatus;
  comment: string;
}

/// Universal rule: card status mirrors the worst issue severity present — critical beats
/// warning — and the comment always reports the issue count, not any single issue's title.
export function computeAnalyticsCard(hasNodes: boolean, issueKinds: string[]): AnalyticsCardData {
  if (!hasNodes) return { status: "unavailable", comment: m["status.no_maze"]() };

  const issues = issueKinds.map(resolveIssue);
  const comment = issues.length === 0
    ? m["status.analytics_no_issues"]()
    : issues.length === 1
      ? m["status.analytics_issues"]({ count: issues.length })
      : m["status.analytics_issues_plural"]({ count: issues.length });

  const critical = issues.find((issue) => issue.severity === "critical");
  if (critical != null) return { status: "critical", comment };
  const warning = issues.find((issue) => issue.severity === "warning");
  if (warning != null) return { status: "warning", comment };
  return { status: "set", comment };
}

export interface GenerationCardData {
  status: FeatureStatus;
  comment: string;
}

/// Pattern mode on + a positive split chance + no patterns defined is a dead-weight config —
/// splitting is enabled but has nothing to draw from, so it silently never fires. Only
/// `custom_vertex_based` even has pattern mode (see `GenerationFeature.tsx`'s `isVertexBased`).
export function computeGenerationCard(
  tessellationConfirmed: boolean,
  method: string,
  splitPatternMode: boolean,
  splitChance: number,
  patternCount: number,
  zoneOverrideWarnings = 0,
): GenerationCardData {
  if (!tessellationConfirmed) return { status: "unavailable", comment: m["status.confirm_tessellation_first"]() };

  const splitPatternsMissing = method === "custom_vertex_based" && splitPatternMode && splitChance > 0 && patternCount === 0;
  if (splitPatternsMissing) return { status: "warning", comment: m["status.split_patterns_missing"]() };

  // Zone overrides (GitHub issue #1038) only exist for the custom generator; one with no zones left, or one that
  // sets a parameter another sets on the same cell, is worth a look before generating.
  if (method === "custom_vertex_based" && zoneOverrideWarnings > 0) return { status: "warning", comment: m["status.warnings_count"]({ count: zoneOverrideWarnings }) };

  return { status: "set", comment: m["status.ready_to_generate"]() };
}

export interface ImageExportCardData {
  status: FeatureStatus;
  comment: string;
}

export interface RenderingCardData {
  status: FeatureStatus;
  comment: string;
}

/// A stale/unknown activeRenderMode (e.g. a project file naming a since-removed mode — see
/// `imageExportRegistry.ts`'s `resolveRenderMode`) falls back to the same "not selected" reading
/// as `null` — never crashes, never silently pretends a mode is active.
/// The warning count is the one of the card's Warnings section (renderer parameters and export zone overrides, GitHub issue #1040).
export function computeRenderingCard(hasNodes: boolean, resolvedRenderMode: { label: () => string } | null, warningCount = 0): RenderingCardData {
  if (!hasNodes) return { status: "unavailable", comment: m["status.post_edit_unavailable"]() };
  if (resolvedRenderMode === null) return { status: "warning", comment: m["status.render_mode_not_selected"]() };
  if (warningCount > 0) return { status: "warning", comment: m["status.warnings_count"]({ count: warningCount }) };
  return { status: "set", comment: m["status.renderer"]({ mode: resolvedRenderMode.label() }) };
}

/// The export needs a render mode as the rendering does. The warning count is the one of the card's Warnings section.
export function computeImageExportCard(hasNodes: boolean, resolvedRenderMode: { label: () => string } | null, warningCount = 0, textureLimitExceeded = false): ImageExportCardData {
  if (!hasNodes) return { status: "unavailable", comment: m["status.post_edit_unavailable"]() };
  if (resolvedRenderMode === null) return { status: "warning", comment: m["status.render_mode_not_selected"]() };
  if (textureLimitExceeded) return { status: "critical", comment: m["status.png_texture_limit"]() };
  if (warningCount > 0) return { status: "warning", comment: m["status.warnings_count"]({ count: warningCount }) };
  return { status: "set", comment: m["status.renderer"]({ mode: resolvedRenderMode.label() }) };
}

/// The Compositions card (GitHub issue #1120) needs a maze to show. The warning count is the one of its Warnings section: the
/// visible elements of the active composition that are not fully drawn.
export function computeCompositionsCard(hasNodes: boolean, warningCount = 0, autoCompositions = false, compositionCount = 0): ImageExportCardData {
  if (!hasNodes) return { status: "unavailable", comment: m["status.post_edit_unavailable"]() };
  if (warningCount > 0) return { status: "warning", comment: m["status.warnings_count"]({ count: warningCount }) };
  if (autoCompositions) return { status: "set", comment: m["status.compositions_auto"]() };
  return { status: "set", comment: m["status.compositions_count"]({ count: compositionCount }) };
}

/** Field-derived card state, selected as primitives: a cell edit replaces `floorFields`, and the panel
 *  must re-render only when one of these values actually changes. */
function selectFieldDerived(s: ReturnType<typeof useMazeStore.getState>) {
  const orderedFloorFields = s.floors.map((f) => s.floorFields[f.id]);
  const fieldStatus = computeFieldStatus(s.tessellationConfirmed, orderedFloorFields);
  const resolveFieldAt = resolveFieldAtOf({
    floors: s.floors,
    floorFields: s.floorFields,
    tessellationKind: s.tessellationKind,
    tessellationParams: s.tessellationParams,
    hexOrientation: s.hexOrientation,
    triOrientation: s.triOrientation,
    smoothPrimitives: s.smoothPrimitives,
  });
  const presetWarningCount = computePresetWarningCount(s, resolveFieldAt);
  return { fieldStatus, presetWarningCount };
}

/** The Field Setup card. It selects its own subtitle: the subtitle carries the cell count, which changes on
 *  every cell edit, and selecting it in `FeaturesPanel` would re-render the whole panel per edit. */
function FieldSetupCard({ status, comment, expanded, onOpen, children }: {
  status: FeatureStatus;
  comment: string;
  expanded: boolean;
  onOpen: () => void;
  children: React.ReactNode;
}) {
  const subtitle = useMazeStore((s) => s.tessellationConfirmed
    ? fieldSetupSubtitle(s.tessellationKind, s.floors.map((f) => s.floorFields[f.id]))
    : undefined);
  return (
    <FeatureCard title={m["field.title"]()} status={status} comment={comment} subtitle={subtitle} expanded={expanded} onOpen={onOpen}>
      {children}
    </FeatureCard>
  );
}

export function FeaturesPanel({ onRefit, onExportPng, onFocusTeleportConnector }: {
  onRefit: () => void;
  onExportPng: (settings: PngExportSettings) => Promise<Blob | null>;
  onFocusTeleportConnector?: (points: readonly [number, number][]) => void;
}) {
  const openCard = useMazeStore((s) => s.openCard);
  const setOpenCard = useMazeStore((s) => s.setOpenCard);

  const tessellationConfirmed = useMazeStore((s) => s.tessellationConfirmed);
  const tessellationKind = useMazeStore((s) => s.tessellationKind);
  const hexOrientation = useMazeStore((s) => s.hexOrientation);
  const triOrientation = useMazeStore((s) => s.triOrientation);
  const syncPreviewToConfirmed = useMazeStore((s) => s.syncPreviewToConfirmed);
  const zones = useMazeStore((s) => s.zones);
  const zoneGroups = useMazeStore((s) => s.zoneGroups);
  const zoneOverrides = useMazeStore((s) => s.zoneOverrides);
  const zoneProblems = useMazeStore(selectZoneProblems);
  const presetConnections = useMazeStore((s) => s.presetConnections);
  const presetStart = useMazeStore((s) => presetStartOf(s));
  const presetFinish = useMazeStore((s) => presetFinishOf(s));
  const presetTeleports = useMazeStore((s) => s.presetTeleports);
  const presetVerticalPassages = useMazeStore((s) => s.presetVerticalPassages);
  const presetElevators = useMazeStore((s) => s.presetElevators);

  const initialConfig = useMazeStore((s) => s.initialConfig);
  const elementsConfig = useMazeStore((s) => s.elementsConfig);
  const splitPatternMode = useMazeStore((s) => s.splitPatternMode);
  const splitPatterns = useMazeStore((s) => s.splitPatterns);

  const activeCheckCount = useMazeStore((s) => s.rules.reduce((n, r) => n + r.checks.length, 0));
  const problemRuleCount = useMazeStore((s) => problematicRuleCount(s.rules, s.stages, s.availableChecks, s.zones, s.zoneGroups));
  const repairMaxIterations = useMazeStore((s) => s.repairMaxIterations);
  const repairTimeBudgetSecs = useMazeStore((s) => s.repairTimeBudgetSecs);
  const nodes = useMazeStore((s) => s.nodes);
  const activeRenderMode = useMazeStore((s) => s.activeRenderMode);
  const analyticsIssues = useMazeStore(useShallow(selectAnalyticsIssues));
  const compositionWarningTotal = useCompositionWarnings().length;
  const autoCompositions = useMazeStore((s) => s.autoCompositions);
  const compositionCount = useMazeStore((s) => s.compositions.length);
  const renderingWarningTotal = useRenderingWarningCount();
  const exportCardWarningTotal = useExportCardWarningCount();
  const exportTextureLimitExceeded = useExportBlockedByTextureLimit();
  const showFullyPresetLockedIssues = useMazeStore((s) => s.showFullyPresetLockedIssues);
  const scenarioComponentCount = useMazeStore((s) => s.scenarioComponents.length);
  const scenarioWarningCount = useScenarioWarnings().length;
  const loadProject = useMazeStore((s) => s.loadProject);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const [projectSaveDialogOpen, setProjectSaveDialogOpen] = useState(false);
  const [debugDownload, setDebugDownload] = useState<{ baseName: string; payload: NonNullable<ReturnType<typeof buildExactGenerateCallPayload>> } | null>(null);

  function handleSave() {
    setProjectSaveDialogOpen(true);
  }

  function handleSaveDebugConfig() {
    const payload = buildExactGenerateCallPayload(useMazeStore.getState);
    if (!payload) return;
    setDebugDownload({ baseName: timestampedBaseName(`maze-debug-call-${payload.seed}`), payload });
  }

  function confirmSaveDebugConfig(fileName: string) {
    if (!debugDownload) return;
    setDebugDownload(null);
    const blob = new Blob([JSON.stringify(debugDownload.payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = fileName;
    a.click();
    URL.revokeObjectURL(url);
  }

  function handleLoadClick() {
    fileInputRef.current?.click();
  }

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = "";
    readJsonFile(file, PROJECT_LOAD_SOURCE, (json) => {
      // Validation runs before `loadProject`, so a rejected file leaves the store untouched.
      let project: ReturnType<typeof parseAndValidate>;
      try {
        project = parseAndValidate(json);
      } catch (err) {
        if (err instanceof FileKindMismatchError) {
          notify({ source: PROJECT_LOAD_SOURCE, code: err.found === "quality_preset" ? PROJECT_LOAD_CODES.qualityPreset : PROJECT_LOAD_CODES.visualPreset });
          return;
        }
        notify({ source: PROJECT_LOAD_SOURCE, code: PROJECT_LOAD_CODES.invalid, details: err instanceof Error ? err.message : String(err) });
        return;
      }
      // `loadProject` starts with synchronous work that blocks the main thread for a complex project. Raise the
      // loading dialog and give it a frame first, or it only appears once that work is done (GitHub issue #1143).
      // `generationStatus` is the previous maze's until `loadProject` resets it; the dialog's phase label reads it.
      useMazeStore.setState({ projectLoadInProgress: true, generationStatus: "idle" });
      const requestId = ++latestProjectFileLoadId;
      setTimeout(async () => {
        try {
          await loadProject(project);
        } finally {
          // A newer file picked meanwhile owns the dialog.
          if (requestId === latestProjectFileLoadId) useMazeStore.setState({ projectLoadInProgress: false });
        }
      }, PROJECT_LOAD_PAINT_DELAY_MS);
    });
  }

  function handleToggle(id: FeatureId) {
    if (openCard === id) return;
    if (id === "basic_config") syncPreviewToConfirmed();
    setOpenCard(id);
  }

  const basicConfigStatus: FeatureStatus = tessellationConfirmed ? "set" : "critical";
  const basicConfigComment = tessellationConfirmed
    ? m["status.tessellation_confirmed"]()
    : m["status.not_confirmed"]();

  function basicConfigSubtitle(): string | undefined {
    if (!tessellationConfirmed) return undefined;
    const label = getTessellationKindLabel(tessellationKind);
    const slot = TESSELLATION_UI[tessellationKind].orientationSlot;
    if (slot === "hex") return `${label} · ${getHexOrientationLabel(hexOrientation)}`;
    if (slot === "tri") return `${label} · ${getTriOrientationLabel(triOrientation)}`;
    return label;
  }

  const { fieldStatus, presetWarningCount } = useMazeStore(useShallow(selectFieldDerived));
  const fieldSetupComment = fieldStatus === "unavailable"
    ? m["status.confirm_tessellation_first"]()
    : fieldStatus === "critical"
    ? m["status.field_no_nodes"]()
    : m["status.field_configured"]();

  const fieldBlocking = fieldStatus === "unavailable" || fieldStatus === "critical";
  const markerCount = (presetStart ? 1 : 0) + (presetFinish ? 1 : 0);
  // Green with no problems, even with no zones defined; invalid cells and unused manual zones turn it yellow (#1034).
  const { status: zonesStatus, comment: zonesComment } = computeZonesCard(
    !tessellationConfirmed ? "unconfirmed" : fieldBlocking ? "field" : null, zoneWarningCount(zoneProblems));
  const presetStatus: FeatureStatus = fieldBlocking
    ? "unavailable"
    : presetWarningCount > 0
    ? "warning"
    : "set";
  const presetComment = !tessellationConfirmed
    ? m["status.confirm_tessellation_first"]()
    : fieldBlocking
    ? m["status.configure_field_first"]()
    : presetWarningCount > 0
    ? m["status.warnings_count"]({ count: presetWarningCount })
    : undefined;

  const analyticsCard = computeAnalyticsCard(
    nodes.length > 0,
    analyticsIssues
      .filter((issue) => !isIssueEntirelyHidden(issue, showFullyPresetLockedIssues))
      .map((issue) => issue.kind),
  );

  const resolvedRenderMode = activeRenderMode !== null ? resolveRenderMode(activeRenderMode) : null;
  const renderingCard = computeRenderingCard(nodes.length > 0, resolvedRenderMode, renderingWarningTotal);
  const imageExportCard = computeImageExportCard(nodes.length > 0, resolvedRenderMode, exportCardWarningTotal, exportTextureLimitExceeded);
  const compositionsCard = computeCompositionsCard(nodes.length > 0, compositionWarningTotal, autoCompositions, compositionCount);

  // No checks beats an unbounded repair loop — both are "warning", but having nothing to check
  // at all is the more fundamental gap, so its message takes priority when both are true.
  const repairUnbounded = repairMaxIterations == null && repairTimeBudgetSecs == null;
  // Problematic rules are left out of generation, so they rank right after having no checks at all.
  const qualityStatus: FeatureStatus = activeCheckCount === 0 || problemRuleCount > 0 || repairUnbounded ? "warning" : "set";
  const qualityComment = activeCheckCount === 0
    ? m["status.no_checks"]()
    : problemRuleCount > 0
    ? m["status.quality_problems"]({ count: problemRuleCount })
    : repairUnbounded
    ? m["status.repair_loop_unbounded"]()
    : m["status.quality_configured"]();

  const { status: generationStatus, comment: generationComment } = computeGenerationCard(
    tessellationConfirmed, initialConfig.method, splitPatternMode, elementsConfig.split_chance ?? 0, splitPatterns.length,
    zoneOverrideWarningCount(zoneOverrides, zones, zoneGroups),
  );

  return (
    <div style={styles.panel}>
      <div style={styles.scrollArea}>
      <FeatureCard
        title={m["tessellation.title"]()}
        status={basicConfigStatus}
        comment={basicConfigComment}
        subtitle={basicConfigSubtitle()}
        expanded={openCard === "basic_config"}
        onOpen={() => handleToggle("basic_config")}
      >
        <BasicConfigFeature />
      </FeatureCard>
      <FieldSetupCard
        status={fieldStatus}
        comment={fieldSetupComment}
        expanded={openCard === "field_setup"}
        onOpen={() => handleToggle("field_setup")}
      >
        <FieldSetupFeature />
      </FieldSetupCard>
      <FeatureCard
        title={m["zones.title"]()}
        status={zonesStatus}
        comment={zonesComment}
        subtitle={fieldBlocking ? undefined : zonesSubtitle(countManualZones(zones), zoneGroups.filter((g) => !isAutoGroupId(g.id)).length)}
        expanded={openCard === "zones"}
        onOpen={() => handleToggle("zones")}
      >
        <ZonesFeature />
      </FeatureCard>
      <FeatureCard
        title={m["scenario_map.title"]()}
        status={!tessellationConfirmed ? "unavailable" : scenarioWarningCount > 0 ? "warning" : "set"}
        comment={!tessellationConfirmed ? m["status.confirm_tessellation_first"]() : scenarioWarningCount > 0 ? m["status.warnings_count"]({ count: scenarioWarningCount }) : undefined}
        subtitle={tessellationConfirmed ? m["scenario_map.subtitle_count"]({ count: scenarioComponentCount }) : undefined}
        expanded={openCard === "scenario_map"}
        onOpen={() => handleToggle("scenario_map")}
      >
        <ScenarioFeature />
      </FeatureCard>
      <FeatureCard
        title={m["preset.title"]()}
        status={presetStatus}
        comment={presetComment}
        subtitle={tessellationConfirmed
          ? presetConnectionsSubtitle(presetConnections, markerCount, presetTeleports.length, presetVerticalPassages.length, presetElevators.length)
          : undefined}
        expanded={openCard === "preset_connections"}
        onOpen={() => handleToggle("preset_connections")}
      >
        <PresetConnectionsFeature />
      </FeatureCard>
      <FeatureCard
        title={m["quality.title"]()}
        status={qualityStatus}
        comment={qualityComment}
        subtitle={activeCheckCount === 1
          ? m["quality.checks_active"]({ count: activeCheckCount })
          : m["quality.checks_active_plural"]({ count: activeCheckCount })}
        expanded={openCard === "quality"}
        onOpen={() => handleToggle("quality")}
      >
        <QualityFeature />
      </FeatureCard>
      <FeatureCard
        title={m["generation.title"]()}
        status={generationStatus}
        comment={generationComment}
        expanded={openCard === "generation"}
        onOpen={() => handleToggle("generation")}
      >
        <GenerationFeature canGenerate={tessellationConfirmed} />
      </FeatureCard>
      <FeatureCard
        title={m["post_edit.title"]()}
        status={nodes.length === 0 ? "unavailable" : "set"}
        comment={nodes.length === 0 ? m["status.post_edit_unavailable"]() : m["status.post_edit_ready"]()}
        expanded={openCard === "post_edit"}
        onOpen={() => handleToggle("post_edit")}
      >
        <PostEditFeature />
      </FeatureCard>
      <FeatureCard
        title={m["analytics.title"]()}
        status={analyticsCard.status}
        comment={analyticsCard.comment}
        expanded={openCard === "analytics"}
        onOpen={() => handleToggle("analytics")}
      >
        <AnalyticsFeature />
      </FeatureCard>
      <FeatureCard
        title={m["rendering.title"]()}
        status={renderingCard.status}
        comment={renderingCard.comment}
        expanded={openCard === "rendering"}
        onOpen={() => handleToggle("rendering")}
      >
        <RenderingFeature onFocusTeleportConnector={onFocusTeleportConnector ?? (() => {})} />
      </FeatureCard>
      <FeatureCard
        title={m["compositions.title"]()}
        status={compositionsCard.status}
        comment={compositionsCard.comment}
        expanded={openCard === "compositions"}
        onOpen={() => handleToggle("compositions")}
      >
        <CompositionsFeature />
      </FeatureCard>
      <FeatureCard
        title={m["image_export.title"]()}
        status={imageExportCard.status}
        comment={imageExportCard.comment}
        expanded={openCard === "image_export"}
        onOpen={() => handleToggle("image_export")}
      >
        <ImageExportFeature onExportPng={onExportPng} />
      </FeatureCard>
      </div>
      <div style={styles.footer}>
        <LanguageSwitcher />
        <div style={styles.footerRight}>
          <SaveIconButton onClick={handleSave} title={m["project.save"]()} />
          <LoadIconButton onClick={handleLoadClick} title={m["project.load"]()} />
          <FlatIconButton onClick={handleSaveDebugConfig} title={m["generation.save_debug_config_tooltip"]()}><Bug size={16} /></FlatIconButton>
          <FlatIconButton onClick={onRefit} title={m["app.fit_to_screen"]()}><Maximize2 size={16} /></FlatIconButton>
        </div>
        <input
          ref={fileInputRef}
          type="file"
          name="project-file"
          accept={projectFileAccept(navigator)}
          style={{ display: "none" }}
          onChange={handleFileChange}
        />
        {projectSaveDialogOpen && (
          <FileNameModal
            defaultBaseName={timestampedBaseName("maze-project")}
            extension={PROJECT_FILE_EXTENSION}
            rememberKey="project"
            onSaveInPlace={(fileName) => { setProjectSaveDialogOpen(false); void saveJsonInPlace("project", serializeProject(useMazeStore.getState()), fileName, PROJECT_FILE_EXTENSION); }}
            onConfirm={(fileName) => { setProjectSaveDialogOpen(false); downloadProjectFile(useMazeStore.getState(), fileName); }}
            onCancel={() => setProjectSaveDialogOpen(false)}
          />
        )}
        {debugDownload !== null && (
          <FileNameModal
            defaultBaseName={debugDownload.baseName}
            extension=".json"
            onConfirm={confirmSaveDebugConfig}
            onCancel={() => setDebugDownload(null)}
          />
        )}
      </div>
    </div>
  );
}

const styles: Record<string, React.CSSProperties> = {
  panel: {
    display: "flex",
    flexDirection: "column",
    width: "100%",
    height: "100%",
    background: ui.bg.panel,
  },
  scrollArea: {
    display: "flex",
    flexDirection: "column",
    flex: 1,
    overflowY: "auto",
    minHeight: 0,
  },
  footer: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    padding: `${inset.panelInsetY}px ${inset.panelInsetX}px`,
    borderTop: `1px solid ${ui.border.default}`,
    flexShrink: 0,
  },
  footerRight: {
    display: "flex",
    gap: spacing.itemGap,
    alignItems: "center",
  },
};
