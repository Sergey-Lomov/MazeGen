import type React from "react";
import type { LinkPath } from "../../store/parameterLinkSchema";
import { useState } from "react";
import { LabelFontRow } from "./LabelFontRow";
import { indent, spacing, typography, muted, ui } from "../../styles/theme";
import { Button } from "../Button";
import { SelectRow } from "../SelectRow";
import { ToggleRow } from "../ToggleRow";
import { Modal } from "../Modal";
import { ConfirmModal } from "../ConfirmModal";
import { SectionHeader } from "../SectionHeader";
import { InfoIconButton } from "../InfoIconButton";
import { ContextsGeneralInfo, ContextsInfoSection } from "./ExportZoneOverrides";
import { sharedStyles } from "../../styles/shared";
import { MarkerAppearanceRows } from "./MarkerFieldRows";
import { LinkedSelectRow, LinkedSliderRow, LinkedToggleRow } from "./LinkedRows";
import { TEXT_MARGIN_RANGE } from "../../domain/renderConstants";
import type { ProjectColorEntry } from "../../pixi/selectors/projectColorsSelector";
import { PC } from "../../pixi/selectors/projectColorsSelector";
import { ParameterLinksDialog } from "./ParameterLinksDialog";
import { useMazeStore } from "../../store/mazeStore";
import { MarkerLayoutRows } from "./MarkerLayoutRows";
import type { MarkerLayoutMode } from "../../domain/selectors/mazeSelectors/markerLayout";
import type { LinkIconVisibility, ZoneOverrideDisplay, MarkerLayoutSettingsFields, SharedStyleSourceFields } from "../../store/imageExportTypes";
import type { ParamDescriptor, ParamLink, ParamModifier, ColorModifier } from "../../store/parameterLinks";
import type { TextFitKind } from "../../pixi/selectors/exportWarnings";
import * as m from "~/paraglide/messages";

/** The texts the Shared style font reaches: what its text-size Auto-fit fits (floor labels have an independent style). */
const SHARED_TEXT_KINDS: TextFitKind[] = ["start", "finish", "elevator", "teleport", "markerIndex"];

/** Explains the parameter-link system to end users (GitHub issue #669) — plain-language only, no
 *  internal terminology (driving/dependent link, `ParamModifier`, etc.) and no mention of
 *  already-expected behavior (e.g. that links/modifiers persist with the project). */
function ParamLinksInfoModal({ onClose }: { onClose: () => void }) {
  return (
    <Modal title={m["image_export.param_links.info_title"]()} onClose={onClose}>
      <div style={styles.infoText}>{m["image_export.param_links.info_what"]()}</div>
      <div style={styles.infoText}>{m["image_export.param_links.info_how"]()}</div>
      <div style={styles.infoText}>{m["image_export.param_links.info_modifiers"]()}</div>
      <div style={styles.infoText}>{m["image_export.param_links.info_icon"]()}</div>
      <div style={styles.infoText}>{m["image_export.param_links.info_visibility"]()}</div>
    </Modal>
  );
}

/** The renderer "Settings" dialog (GitHub issues #668, #1096) — opened by the gear button in the
 *  renderer panel's header, holding every link-editing/management control that isn't itself a style
 *  value: link icon visibility, zone override display, "Manage links...", and the destructive
 *  "Reset all parameters". The cut-line editor lives with the Cut lines subsection (GitHub issue
 *  #924). Kept out of the panel so it stays focused on the renderer's parameters. Shared by
 *  `VectorByWallsSettingsPanel`/`VectorByCorridorsSettingsPanel`, same per-mode-setters-only-differ
 *  reuse convention as `SharedStyleSection` itself. */
export function RendererSettingsDialog<P extends LinkPath>({
  onClose,
  onResetAll,
  settings,
  links,
  registry,
  onSetLinkEnabled,
  onAddLink,
  onRemoveLink,
  activePaths,
}: {
  onClose: () => void;
  onResetAll: () => void;
  /** Backs the "Manage links..." dialog (GitHub issue #644) — the active render mode's own link
   *  graph/registry and mutators, generic over that mode's `ParamPath` union. */
  settings: object;
  links: ParamLink<P>[];
  registry: Record<P, ParamDescriptor>;
  onSetLinkEnabled: (target: P, enabled: boolean) => void;
  onAddLink: (source: P, target: P, modifiers?: ParamModifier[], colorModifiers?: ColorModifier[]) => void;
  onRemoveLink: (target: P) => void;
  /** Paths currently shown in the settings panel (GitHub issue #670) — passed through to the
   *  parameter-links dialog so inactive parameters can be told apart from active ones. */
  activePaths: Set<P>;
}) {
  const [linksDialogOpen, setLinksDialogOpen] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);
  const linkIconVisibility = useMazeStore((s) => s.linkIconVisibility);
  const setLinkIconVisibility = useMazeStore((s) => s.setLinkIconVisibility);
  const showZoneOverrideButtons = useMazeStore((s) => s.showZoneOverrideButtons);
  const setShowZoneOverrideButtons = useMazeStore((s) => s.setShowZoneOverrideButtons);
  const zoneOverrideDisplay = useMazeStore((s) => s.zoneOverrideDisplay);
  const setZoneOverrideDisplay = useMazeStore((s) => s.setZoneOverrideDisplay);
  const [contextsInfoOpen, setContextsInfoOpen] = useState(false);
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);

  return (
    <Modal title={m["image_export.vector_by_walls.section_settings"]()} size="fit" onClose={onClose}>
    <div style={styles.dialogBody}>
      <div style={styles.sectionTitleRow}>
        <div style={sharedStyles.sectionHeader}>{m["image_export.settings_dialog.section_links"]()}</div>
        <InfoIconButton onClick={() => setInfoOpen(true)} />
      </div>
      <div style={styles.block}>
        <SelectRow
          label={m["image_export.param_links.link_icon_visibility_label"]()}
          value={linkIconVisibility}
          options={[
            { value: "always" as LinkIconVisibility, label: m["image_export.param_links.link_icon_visibility_always"]() },
            { value: "linked" as LinkIconVisibility, label: m["image_export.param_links.link_icon_visibility_linked"]() },
            { value: "never" as LinkIconVisibility, label: m["image_export.param_links.link_icon_visibility_never"]() },
          ]}
          onChange={setLinkIconVisibility}
        />
        <Button variant="secondary" onClick={() => setLinksDialogOpen(true)}>
          {m["image_export.param_links.manage_links"]()}
        </Button>
      </div>
      <div style={styles.sectionTitleRow}>
        <div style={sharedStyles.sectionHeader}>{m["image_export.settings_dialog.section_contexts"]()}</div>
        <InfoIconButton onClick={() => setContextsInfoOpen(true)} />
      </div>
      <div style={styles.block}>
        <ToggleRow
          label={m["image_export.zone_overrides.show_buttons"]()}
          checked={showZoneOverrideButtons}
          onChange={setShowZoneOverrideButtons}
        />
        <SelectRow
          label={m["image_export.zone_overrides.display_label"]()}
          value={zoneOverrideDisplay}
          options={[
            { value: "none" as ZoneOverrideDisplay, label: m["image_export.zone_overrides.display_none"]() },
            { value: "always" as ZoneOverrideDisplay, label: m["image_export.zone_overrides.display_always"]() },
            { value: "onRequest" as ZoneOverrideDisplay, label: m["image_export.zone_overrides.display_on_request"]() },
          ]}
          onChange={setZoneOverrideDisplay}
        />
      </div>
      <div style={styles.divider} />
      <Button variant="destructive" onClick={() => setResetConfirmOpen(true)}>
        {m["image_export.vector_by_walls.shared_style_reset_all"]()}
      </Button>
      {resetConfirmOpen && (
        <ConfirmModal
          message={m["image_export.settings_dialog.reset_all_confirm"]()}
          onConfirm={() => { setResetConfirmOpen(false); onResetAll(); }}
          onCancel={() => setResetConfirmOpen(false)}
        />
      )}
      {infoOpen && <ParamLinksInfoModal onClose={() => setInfoOpen(false)} />}
      {contextsInfoOpen && (
        <Modal title={m["image_export.settings_dialog.contexts_info_title"]()} onClose={() => setContextsInfoOpen(false)}>
          <ContextsGeneralInfo />
          <ContextsInfoSection title={m["image_export.vector_by_walls.section_settings"]()}>
            <div style={styles.infoText}>{m["image_export.settings_dialog.contexts_info_settings"]()}</div>
          </ContextsInfoSection>
        </Modal>
      )}
      {linksDialogOpen && (
        <ParameterLinksDialog
          registry={registry}
          settings={settings}
          links={links}
          onSetLinkEnabled={onSetLinkEnabled}
          onAddLink={onAddLink}
          onRemoveLink={onRemoveLink}
          onClose={() => setLinksDialogOpen(false)}
          activePaths={activePaths}
        />
      )}
    </div>
    </Modal>
  );
}

/** The "Shared style" section (GitHub issue #322) — one collapsible section, shared by
 *  `VectorByWallsSettingsPanel`/`VectorByCorridorsSettingsPanel` (only the underlying store setter
 *  differs, same per-mode-setters-only-differ reuse convention as `MarkerSettingsGroup`/
 *  `TeleportSettingsSection`). GitHub issue #701: holds one "Markers" sub-section with every
 *  property all markers share (shape, corner style, size, fill/border color, border width, gap
 *  width — the same `MarkerAppearanceRows` every marker-like consumer renders), each a shared value
 *  that every linked dependent field across the panel follows. Per-field reset buttons live on the
 *  *dependent* field's own row elsewhere in the panel, not here. Link editing/icon-visibility/
 *  "Reset all parameters" live in the separate "Settings" section (GitHub issue #668) — this section
 *  is style values only. */
export function SharedStyleSection<P extends LinkPath>({
  settings,
  onChange,
  onLayoutChange,
  onScaleChange,
  priorityColors,
  isExpanded,
  onToggle,
  simulateGaps,
}: {
  settings: SharedStyleSourceFields & MarkerLayoutSettingsFields;
  onChange: (patch: Partial<SharedStyleSourceFields>) => void;
  onLayoutChange: (mode: MarkerLayoutMode) => void;
  onScaleChange: (v: number) => void;
  isExpanded: (id: string) => boolean;
  onToggle: (id: string) => void;
  /** "Priority" project colors (GitHub issue #503) for the fill / border color rows. */
  priorityColors?: { fillColor?: ProjectColorEntry[]; borderColor?: ProjectColorEntry[] };
  /** "Simulate gaps" switch of the modes that can cut real holes (Vector by walls); absent where gaps are always painted. */
  simulateGaps?: { checked: boolean; onChange: (v: boolean) => void };
}) {
  const [gapsInfoOpen, setGapsInfoOpen] = useState(false);
  return (
    <div style={styles.block}>
      {simulateGaps && (
        <LinkedToggleRow
          label={m["image_export.vector_by_walls.simulate_gaps"]()}
          checked={simulateGaps.checked}
          onChange={simulateGaps.onChange}
          info={() => setGapsInfoOpen(true)}
          linkTarget={"simulateGaps" as P}
        />
      )}
      {gapsInfoOpen && (
        <Modal title={m["image_export.vector_by_walls.simulate_gaps_info_title"]()} onClose={() => setGapsInfoOpen(false)}>
          <div style={styles.infoText}>{m["image_export.vector_by_walls.simulate_gaps_info"]()}</div>
        </Modal>
      )}
      <LinkedSelectRow
        label={m["image_export.vector_by_walls.marker_corner_style"]()}
        value={settings.cornerStyle}
        options={[
          { value: "miter", label: m["image_export.vector_by_walls.corner_style_sharp"]() },
          { value: "round", label: m["image_export.vector_by_walls.corner_style_round"]() },
        ]}
        onChange={(cornerStyle) => onChange({ cornerStyle })}
        linkTarget={"cornerStyle" as P}
      />
      <LinkedSelectRow
        label={m["image_export.floors.general_style_floor_label"]()}
        value={settings.floorLabelType}
        options={[
          { value: "arabic", label: m["image_export.vector_by_walls.elevator_badges_label_type_arabic"]() },
          { value: "roman", label: m["image_export.vector_by_walls.elevator_badges_label_type_roman"]() },
          { value: "letters", label: m["image_export.vector_by_walls.elevator_badges_label_type_letters"]() },
        ]}
        onChange={(floorLabelType) => onChange({ floorLabelType })}
        linkTarget={"floorLabelType" as P}
      />
      <SectionHeader label={m["image_export.vector_by_walls.shared_style_subsection_markers"]()} expanded={isExpanded("shared_style_markers")} onToggle={() => onToggle("shared_style_markers")} />
      {isExpanded("shared_style_markers") && <div style={styles.group}>
        <MarkerAppearanceRows
          settings={{
            shape: settings.markerShape,
            cornerStyle: settings.cornerStyle,
            size: settings.markerSize,
            sizeAdaptation: settings.markerSizeAdaptation,
            fillColor: settings.markerFillColor,
            borderColor: settings.markerBorderColor,
            borderWidth: settings.markerBorderWidth,
            gapWidth: settings.gapWidth,
          }}
          showCornerStyle={false}
          onChange={(patch) => {
            const mapped: Partial<SharedStyleSourceFields> = {};
            if (patch.shape !== undefined) mapped.markerShape = patch.shape;
            if (patch.cornerStyle !== undefined) mapped.cornerStyle = patch.cornerStyle;
            if (patch.size !== undefined) mapped.markerSize = patch.size;
            if (patch.sizeAdaptation !== undefined) mapped.markerSizeAdaptation = patch.sizeAdaptation;
            if (patch.fillColor !== undefined) mapped.markerFillColor = patch.fillColor;
            if (patch.borderColor !== undefined) mapped.markerBorderColor = patch.borderColor;
            if (patch.borderWidth !== undefined) mapped.markerBorderWidth = patch.borderWidth;
            if (patch.gapWidth !== undefined) mapped.gapWidth = patch.gapWidth;
            onChange(mapped);
          }}
          linkTargets={{
            shape: "markerShape" as P,
            cornerStyle: "cornerStyle" as P,
            size: "markerSize" as P,
            sizeAdaptation: "markerSizeAdaptation" as P,
            fillColor: "markerFillColor" as P,
            borderColor: "markerBorderColor" as P,
            borderWidth: "markerBorderWidth" as P,
            gapWidth: "gapWidth" as P,
          }}
          priorityColors={priorityColors}
          fields={{ fillColor: PC.sharedMarkerFill, borderColor: PC.sharedMarkerBorder }}
        />
      </div>}
      <SectionHeader label={m["image_export.marker_layout.section"]()} expanded={isExpanded("marker_layout")} onToggle={() => onToggle("marker_layout")} />
      {isExpanded("marker_layout") && <div style={styles.group}>
        <MarkerLayoutRows layout={settings.markerLayout} onLayoutChange={onLayoutChange} scale={settings.markerScale} onScaleChange={onScaleChange} />
      </div>}
      <SectionHeader label={m["image_export.vector_by_walls.shared_style_subsection_text"]()} expanded={isExpanded("shared_style_text")} onToggle={() => onToggle("shared_style_text")} />
      {isExpanded("shared_style_text") && <div style={styles.group}>
        <LabelFontRow value={settings.labelFont} onChange={(labelFont) => onChange({ labelFont })} linkTarget={"labelFont" as P} warningKinds={SHARED_TEXT_KINDS} />
        <LinkedSliderRow
          label={m["image_export.vector_by_walls.marker_text_margin"]()}
          value={settings.markerTextMargin}
          onChange={(markerTextMargin) => onChange({ markerTextMargin })}
          min={TEXT_MARGIN_RANGE.min}
          max={TEXT_MARGIN_RANGE.max}
          step={TEXT_MARGIN_RANGE.step}
          format={(v) => String(v)}
          linkTarget={"markerTextMargin" as P}
        />
      </div>}
    </div>
  );
}

const styles: Record<string, React.CSSProperties> = {
  divider: { borderTop: `1px solid ${ui.border.default}`, margin: `${spacing.sectionGap / 2}px 0` },
  sectionTitleRow: { display: "flex", alignItems: "center", gap: spacing.itemGap },
  dialogBody: { display: "flex", flexDirection: "column", gap: spacing.itemGap },
  block: { display: "flex", flexDirection: "column", gap: spacing.itemGap, paddingLeft: indent.tree },
  group: { display: "flex", flexDirection: "column", gap: spacing.itemGap, paddingLeft: indent.tree },
  infoText: { ...muted(typography.body) },
};
