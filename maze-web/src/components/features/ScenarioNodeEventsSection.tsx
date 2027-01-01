import * as React from "react";
import type { ScenarioNodeEventSettings, ScenarioNodeEventsPatch, ScenarioPassageEventSettings, ScenarioRepeatSettings, ScenarioValueSettings } from "../../store/imageExportTypes";
import { DEFAULT_SCENARIO_NODE_EVENT_SETTINGS as D } from "../../store/slices/imageExportDefaults";
import type { ScenarioVariableLook } from "../../store/scenarioNodeEventStyle";
import { PC, type ProjectColorEntry } from "../../pixi/selectors/projectColorsSelector";
import { pictogramOptions } from "./scenarioPictogramOptions";
import { scenarioLabelTexts, scenarioSignInText, type ScenarioNodeEvent } from "../../domain/selectors/mazeSelectors/scenarioNodeEvents";
import { SCENARIO_SIGN_TARGETS, type ScenarioSignTarget } from "../../domain/scenarioSignTargets";
import type { GateName } from "../../store/parameterLinkRules";
import { plainLabelFont } from "../../domain/renderers/fontChoice";
import { maxFittingFontSize, UNBOUNDED_PLATE_WIDTH, type TextFitItem } from "../../pixi/textFit";
import { TILE_SIZE } from "../../domain/constants";
import { indent, spacing, typography } from "../../styles/theme";
import { Modal } from "../Modal";
import { ConfirmModal } from "../ConfirmModal";
import { FlatIconButton } from "../FlatIconButton";
import { RefreshCw } from "lucide-react";
import { useMazeStore } from "../../store/mazeStore";
import { iconSourceVariables, hasManualIconOverrides } from "../../store/scenarioIconSync";
import { Tooltip } from "../Tooltip";
import { CollapsibleSubGroup } from "./CollapsibleSubGroup";
import { StaticSubGroup } from "./StaticSubGroup";
import { LinkedColorRow, LinkedSelectRow, LinkedSliderRow, LinkedToggleRow } from "./LinkedRows";
import { useGate, useLinkContext } from "./LinkContext";
import { AutoFitIcon } from "./TextFitContext";
import { ScenarioOverridesSection } from "./ScenarioOverridesSection";
import type { SignToggle } from "./SignColorControls";
import { MarkerAppearanceRows, TextStyleRows } from "./MarkerFieldRows";
import { LINKED_ROWS, TextPlateRows } from "./TextSettingsRows";
import { anchorPositionOptions } from "./anchorPositionOptions";
import { MARKER_INDEX_MIN_HEIGHT, MARKER_INDEX_WIDTH_RANGE } from "../../domain/renderConstants";
import { scenarioColorEntries, relatedScenarioColors, type ScenarioColorKey } from "./scenarioColorRelations";
import * as m from "~/paraglide/messages";

/** "Scenario" > "Events" section body (GitHub issue #1157): the markers of the events the maze's nodes apply to the
 *  scenario variables, drawn by Vector by walls. Three groups, common to every variable: "Marker" (the marker's look and the
 *  pictogram in it), "Value" (the delta's label, and the colors the sign takes over) and "Repeatability" (the symbol of an
 *  event that applies on every visit), each split into non-collapsible subgroups (Body / Icon; Settings / Text / Plate; Text / Plate) with the show switch above them. With several variables an "Overrides" group follows: for each variable the parameters of the marker
 *  group and of the two labels' look it sets for itself (`ScenarioOverridesSection`). See `Specs/scenario-node-events.md`. */

/** Upper end of the border width sliders (marker and label plates); a larger width can still be typed. */
const SCENARIO_BORDER_WIDTH_MAX = 5;


/** The schema conditions of a sign-colorable color's "by sign" switch: its element is drawn (so the switch is offered), and the sign has taken its color. */
const SIGN_GATES: Record<ScenarioSignTarget, { exists: GateName; on: GateName }> = {
  markerFill: { exists: "scenarioVariables", on: "scenarioBySignMarkerFill" },
  markerBorder: { exists: "scenarioVariables", on: "scenarioBySignMarkerBorder" },
  pictogram: { exists: "scenarioPictogram", on: "scenarioBySignPictogram" },
  valueText: { exists: "scenarioValueShown", on: "scenarioBySignValueText" },
  valuePlateFill: { exists: "scenarioValuePlate", on: "scenarioBySignValuePlateFill" },
  valuePlateBorder: { exists: "scenarioValuePlateBorder", on: "scenarioBySignValuePlateBorder" },
  repeatPlateFill: { exists: "scenarioRepeatPlate", on: "scenarioBySignRepeatPlateFill" },
  repeatPlateBorder: { exists: "scenarioRepeatPlateBorder", on: "scenarioBySignRepeatPlateBorder" },
};

/** The "by sign" switch of each sign-colorable color. Switching one edits `signColored`, kept in the order of `SCENARIO_SIGN_TARGETS`. */
function useSignToggles(signColored: readonly ScenarioSignTarget[], onChange: (signColored: ScenarioSignTarget[]) => void): Record<ScenarioSignTarget, SignToggle> {
  const { gate } = useLinkContext<string>();
  return Object.fromEntries(SCENARIO_SIGN_TARGETS.map((target) => {
    const on = gate(SIGN_GATES[target].on);
    const toggle: SignToggle = {
      on,
      exists: gate(SIGN_GATES[target].exists),
      onToggle: () => onChange(SCENARIO_SIGN_TARGETS.filter((other) => (other === target ? !on : signColored.includes(other)))),
    };
    return [target, toggle];
  })) as Record<ScenarioSignTarget, SignToggle>;
}

/** The auto-fit of a label's text size: the largest size at which every text the label shows fits its plate. Nothing to fit (disabled)
 *  while the label has no plate or no event shows it. A plate of automatic width grows with the text, so only its height limits the size. */
function LabelAutoFit({ label, texts, onApply }: { label: ScenarioValueSettings | ScenarioRepeatSettings; texts: string[]; onApply: (textSize: number) => void }) {
  const { backgroundShape, textFont, width, height, skew, textMargin, autoWidth } = label;
  const fit = React.useMemo(() => {
    if (backgroundShape === "none") return null;
    const items: TextFitItem[] = texts.map((text) => ({
      text, font: plainLabelFont(textFont), shape: "square", plateSize: 0, plateWidth: autoWidth ? UNBOUNDED_PLATE_WIDTH : width, plateHeight: height, plateShape: backgroundShape, plateSkew: skew, margin: textMargin,
    }));
    return maxFittingFontSize(items);
  }, [texts, backgroundShape, textFont, width, height, skew, textMargin, autoWidth]);
  // Without a plate there is nothing to fit the size to; with one, the label simply shows no text.
  const disabledReason = backgroundShape === "none" ? m["image_export.vector_by_walls.text_autofit_no_plate"]() : undefined;
  return <AutoFitIcon disabled={fit === null} onClick={() => { if (fit !== null) onApply(fit); }} disabledReason={disabledReason} />;
}

export function ScenarioNodeEventsSection({ settings, variableIds, events, resolveLook, onChange, baseColors, isExpanded, onToggle }: {
  settings: ScenarioNodeEventSettings;
  /** Ids of the maze's scenario variables, in declaration order. */
  variableIds: number[];
  /** The maze's node events (delta and whether it applies on every visit): the texts the labels show (a variable's own events decide what it hides), which the text-size auto-fit measures. */
  events: readonly Pick<ScenarioNodeEvent, "variable" | "delta" | "repeatable">[];
  /** The look of a variable: the common settings with its own overrides on top (`resolveScenarioVariable`). */
  resolveLook: (variable: number) => ScenarioVariableLook;
  onChange: (patch: ScenarioNodeEventsPatch) => void;
  /** Colors every picker lists as priority beside its own group's (the floor and the background). */
  baseColors: ProjectColorEntry[];
  /** Reads/toggles the caller's own sections-expanded record by id: `scenario_marker`, `scenario_value`, `scenario_repeat`, `scenario_passage`, `scenario_overrides`. */
  isExpanded: (id: string) => boolean;
  onToggle: (id: string) => void;
}) {
  const several = useGate("scenarioSeveralVariables");
  const [passageInfo, setPassageInfo] = React.useState<PassageInfoKind | null>(null);
  const passageInfoOpen = passageInfo !== null;
  const [overridesInfoOpen, setOverridesInfoOpen] = React.useState(false);
  const { value, repeat, passage } = settings;
  const setPassage = (patch: Partial<ScenarioPassageEventSettings>) => onChange({ passage: patch });
  const setValue = (patch: Partial<ScenarioValueSettings>) => onChange({ value: patch });
  const setRepeat = (patch: Partial<ScenarioRepeatSettings>) => onChange({ repeat: patch });

  const fitTexts = React.useMemo(
    () => scenarioLabelTexts(events, { signInText: scenarioSignInText(value), hidePlus: value.hidePlus, hideOne: value.hideOne, showValue: value.enabled, showRepeat: repeat.enabled }),
    [events, value.signInText, value.hidePlus, value.hideOne, value.enabled, repeat.enabled],
  );
  const signToggles = useSignToggles(value.signColored, (signColored) => setValue({ signColored }));

  // Every color of the markers is related to every other (the pickers drop the ones not shown), the floor last: see `scenarioColorRelations.ts`.
  const entries = scenarioColorEntries({ style: settings, value, repeat, passage });
  const related = (key: ScenarioColorKey) => relatedScenarioColors(key, entries, baseColors);
  const textLabels = { size: m["image_export.scenario.text_size"](), color: m["image_export.scenario.text_color"]() };
  return (
    <div style={styles.block}>
      <CollapsibleSubGroup id="scenario_marker" label={m["image_export.scenario.marker_group"]()} isExpanded={isExpanded} onToggle={onToggle}>
        <StaticSubGroup label={m["image_export.scenario.body_group"]()}>
          <LinkedToggleRow
            label={m["image_export.scenario.show_body"]()}
            checked={settings.showBody}
            onChange={(showBody) => onChange({ showBody })}
            linkTarget="scenarioNodeEvents.showBody"
          />
          <MarkerAppearanceRows
            settings={settings}
            onChange={onChange}
            linkTargets={{
              shape: "scenarioNodeEvents.shape", cornerStyle: "scenarioNodeEvents.cornerStyle", size: "scenarioNodeEvents.size", sizeAdaptation: "scenarioNodeEvents.sizeAdaptation",
              fillColor: "scenarioNodeEvents.fillColor", borderColor: "scenarioNodeEvents.borderColor", borderWidth: "scenarioNodeEvents.borderWidth", gapWidth: "scenarioNodeEvents.gapWidth",
            }}
            priorityColors={{ fillColor: related("markerFill"), borderColor: related("markerBorder") }}
            defaultColors={{ fillColor: D.fillColor, borderColor: D.borderColor }}
            fields={{ fillColor: PC.scenarioFill, borderColor: PC.scenarioBorder }}
            signToggles={{ fillColor: signToggles.markerFill, borderColor: signToggles.markerBorder }}
            borderWidthMax={SCENARIO_BORDER_WIDTH_MAX}
          />
        </StaticSubGroup>
        <StaticSubGroup label={m["image_export.scenario.icon_group"]()}>
          <LinkedSelectRow
            label={m["image_export.scenario.pictogram"]()}
            value={settings.pictogram}
            options={pictogramOptions()}
            onChange={(pictogram) => onChange({ pictogram })}
            linkTarget="scenarioNodeEvents.pictogram"
          />
          <LinkedToggleRow
            label={m["image_export.scenario.pictogram_filled"]()}
            checked={settings.pictogramFilled}
            onChange={(pictogramFilled) => onChange({ pictogramFilled })}
            linkTarget="scenarioNodeEvents.pictogramFilled"
          />
          <LinkedSliderRow
            label={m["image_export.scenario.pictogram_stroke_width"]()}
            value={settings.pictogramStrokeWidth}
            onChange={(pictogramStrokeWidth) => onChange({ pictogramStrokeWidth })}
            min={0.5} max={4} step={0.25}
            format={(v) => String(Math.round(v * 100) / 100)}
            linkTarget="scenarioNodeEvents.pictogramStrokeWidth"
          />
          <LinkedColorRow
            label={m["image_export.scenario.pictogram_color"]()}
            color={settings.pictogramColor}
            onChange={(color) => onChange({ pictogramColor: color })}
            priorityColors={related("pictogram")}
            defaultColor={D.pictogramColor}
            field={PC.scenarioPictogram}
            linkTarget="scenarioNodeEvents.pictogramColor"
            signToggle={signToggles.pictogram}
          />
          <LinkedSliderRow
            label={m["image_export.scenario.pictogram_size"]()}
            value={settings.pictogramSize}
            onChange={(pictogramSize) => onChange({ pictogramSize: Math.round(pictogramSize) })}
            min={2} max={TILE_SIZE} step={1}
            format={(v) => String(Math.round(v))}
            linkTarget="scenarioNodeEvents.pictogramSize"
          />
        </StaticSubGroup>
      </CollapsibleSubGroup>

      <CollapsibleSubGroup id="scenario_value" label={m["image_export.scenario.value_group"]()} isExpanded={isExpanded} onToggle={onToggle}>
        <LinkedToggleRow
          label={m["image_export.scenario.show_value"]()}
          checked={value.enabled}
          onChange={(enabled) => setValue({ enabled })}
          linkTarget="scenarioNodeEvents.value.enabled"
        />
        <StaticSubGroup label={m["image_export.scenario.settings_group"]()}>
          <LinkedSelectRow
            label={m["image_export.scenario.position"]()}
            value={value.position}
            options={anchorPositionOptions()}
            onChange={(position) => setValue({ position })}
            linkTarget="scenarioNodeEvents.value.position"
          />
          <LinkedColorRow
            label={m["image_export.scenario.positive_color"]()}
            color={value.positiveColor}
            onChange={(positiveColor) => setValue({ positiveColor })}
            priorityColors={related("positive")}
            defaultColor={D.value.positiveColor}
            field={PC.scenarioPositive}
            linkTarget="scenarioNodeEvents.value.positiveColor"
          />
          <LinkedColorRow
            label={m["image_export.scenario.negative_color"]()}
            color={value.negativeColor}
            onChange={(negativeColor) => setValue({ negativeColor })}
            priorityColors={related("negative")}
            defaultColor={D.value.negativeColor}
            field={PC.scenarioNegative}
            linkTarget="scenarioNodeEvents.value.negativeColor"
          />
          <LinkedToggleRow
            label={m["image_export.scenario.sign_in_text"]()}
            checked={value.signInText}
            onChange={(signInText) => setValue({ signInText })}
            linkTarget="scenarioNodeEvents.value.signInText"
          />
          <LinkedToggleRow
            label={m["image_export.scenario.hide_plus"]()}
            checked={value.hidePlus}
            onChange={(hidePlus) => setValue({ hidePlus })}
            linkTarget="scenarioNodeEvents.value.hidePlus"
          />
          <LinkedToggleRow
            label={m["image_export.scenario.hide_one"]()}
            checked={value.hideOne}
            onChange={(hideOne) => setValue({ hideOne })}
            linkTarget="scenarioNodeEvents.value.hideOne"
          />
        </StaticSubGroup>
        <StaticSubGroup label={m["image_export.scenario.text_group"]()}>
          <TextStyleRows
            settings={value}
            onChange={setValue}
            linkTargets={{ textFont: "scenarioNodeEvents.value.textFont", textSize: "scenarioNodeEvents.value.textSize", textMargin: "scenarioNodeEvents.value.textMargin", textColor: "scenarioNodeEvents.value.textColor" }}
            priorityColors={related("valueText")}
            defaultColor={D.value.textColor}
            field={PC.scenarioValueText}
            sizeTrailing={<LabelAutoFit label={value} texts={fitTexts.value} onApply={(textSize) => setValue({ textSize })} />}
            colorSignToggle={signToggles.valueText}
            labels={textLabels}
          />
        </StaticSubGroup>
        <StaticSubGroup label={m["image_export.scenario.plate_group"]()}>
          <LabelPlate
            plate={value}
            onChange={setValue}
            prefix="scenarioNodeEvents.value"
            fill={{ field: PC.scenarioValueFill, defaultColor: D.value.fillColor, priorityColors: related("valuePlateFill"), signToggle: signToggles.valuePlateFill }}
            border={{ field: PC.scenarioValueBorder, defaultColor: D.value.borderColor, priorityColors: related("valuePlateBorder"), signToggle: signToggles.valuePlateBorder }}
          />
        </StaticSubGroup>
      </CollapsibleSubGroup>

      <CollapsibleSubGroup id="scenario_repeat" label={m["image_export.scenario.repeat_group"]()} isExpanded={isExpanded} onToggle={onToggle}>
        <LinkedToggleRow
          label={m["image_export.scenario.show_repeat"]()}
          checked={repeat.enabled}
          onChange={(enabled) => setRepeat({ enabled })}
          linkTarget="scenarioNodeEvents.repeat.enabled"
        />
        <LinkedSelectRow
          label={m["image_export.scenario.position"]()}
          value={repeat.position}
          options={anchorPositionOptions()}
          onChange={(position) => setRepeat({ position })}
          linkTarget="scenarioNodeEvents.repeat.position"
        />
        <StaticSubGroup label={m["image_export.scenario.text_group"]()}>
          <TextStyleRows
            settings={repeat}
            onChange={setRepeat}
            linkTargets={{ textFont: "scenarioNodeEvents.repeat.textFont", textSize: "scenarioNodeEvents.repeat.textSize", textMargin: "scenarioNodeEvents.repeat.textMargin", textColor: "scenarioNodeEvents.repeat.textColor" }}
            priorityColors={related("repeatText")}
            defaultColor={D.repeat.textColor}
            field={PC.scenarioRepeatText}
            sizeTrailing={<LabelAutoFit label={repeat} texts={fitTexts.repeat} onApply={(textSize) => setRepeat({ textSize })} />}
            labels={textLabels}
          />
        </StaticSubGroup>
        <StaticSubGroup label={m["image_export.scenario.plate_group"]()}>
          <LabelPlate
            plate={repeat}
            onChange={setRepeat}
            prefix="scenarioNodeEvents.repeat"
            fill={{ field: PC.scenarioRepeatFill, defaultColor: D.repeat.fillColor, priorityColors: related("repeatPlateFill"), signToggle: signToggles.repeatPlateFill }}
            border={{ field: PC.scenarioRepeatBorder, defaultColor: D.repeat.borderColor, priorityColors: related("repeatPlateBorder"), signToggle: signToggles.repeatPlateBorder }}
          />
        </StaticSubGroup>
      </CollapsibleSubGroup>

      <CollapsibleSubGroup id="scenario_passage" label={m["image_export.scenario.passage_group"]()} isExpanded={isExpanded} onToggle={onToggle}>
      <LinkedSelectRow
        label={m["image_export.scenario.passage_scaling"]()}
        value={passage.scaling}
        options={[
          { value: "none", label: m["image_export.scenario.passage_scaling_none"]() },
          { value: "marker", label: m["image_export.scenario.passage_scaling_marker"]() },
          { value: "all", label: m["image_export.scenario.passage_scaling_all"]() },
        ]}
        onChange={(scaling) => setPassage({ scaling })}
        info={() => setPassageInfo("scaling")}
        linkTarget={null}
      />
      <LinkedSelectRow
        label={m["image_export.scenario.passage_callout_mode"]()}
        value={passage.calloutMode}
        options={[
          { value: "always", label: m["image_export.scenario.passage_callout_always"]() },
          { value: "when_needed", label: m["image_export.scenario.passage_callout_when_needed"]() },
          { value: "never", label: m["image_export.scenario.passage_callout_never"]() },
        ]}
        onChange={(calloutMode) => setPassage({ calloutMode })}
        info={() => setPassageInfo("callout")}
        linkTarget={null}
      />
      <Tooltip content={m["image_export.scenario.passage_max_callout_length_hint"]()} block focusable={false}>
      <LinkedSliderRow
        label={m["image_export.scenario.passage_max_callout_length"]()}
        value={passage.maxCalloutLength}
        onChange={(maxCalloutLength) => setPassage({ maxCalloutLength: Math.round(maxCalloutLength) })}
        min={1} max={8} step={1}
        format={(v) => String(Math.round(v))}
        linkTarget="scenarioNodeEvents.passage.maxCalloutLength"
      />
      </Tooltip>
      <LinkedSliderRow
        label={m["image_export.scenario.passage_line_width"]()}
        value={passage.lineWidth}
        onChange={(lineWidth) => setPassage({ lineWidth })}
        min={0} max={6} step={0.25}
        format={(v) => String(Math.round(v * 100) / 100)}
        linkTarget="scenarioNodeEvents.passage.lineWidth"
      />
      <LinkedSelectRow
        label={m["image_export.scenario.passage_corner_style"]()}
        value={passage.cornerStyle}
        options={[
          { value: "miter", label: m["image_export.vector_by_walls.corner_style_sharp"]() },
          { value: "round", label: m["image_export.vector_by_walls.corner_style_round"]() },
        ]}
        onChange={(cornerStyle) => setPassage({ cornerStyle })}
        linkTarget="scenarioNodeEvents.passage.cornerStyle"
      />
      <LinkedSelectRow
        label={m["image_export.scenario.passage_color_mode"]()}
        value={passage.colorMode}
        options={[
          { value: "adaptive", label: m["image_export.scenario.passage_color_adaptive"]() },
          { value: "constant", label: m["image_export.scenario.passage_color_constant"]() },
        ]}
        onChange={(colorMode) => setPassage({ colorMode })}
        info={() => setPassageInfo("color")}
        linkTarget={null}
      />
      <LinkedColorRow
        label={m["image_export.scenario.passage_line_color"]()}
        color={passage.lineColor}
        onChange={(lineColor) => setPassage({ lineColor })}
        defaultColor={D.passage.lineColor}
        field={PC.scenarioPassageLine}
        priorityColors={related("passageLine")}
        linkTarget="scenarioNodeEvents.passage.lineColor"
      />
      </CollapsibleSubGroup>

      {several && (
        <CollapsibleSubGroup
          id="scenario_overrides"
          label={m["image_export.scenario.overrides_group"]()}
          isExpanded={isExpanded}
          onToggle={onToggle}
          onOpenInfo={() => setOverridesInfoOpen(true)}
          afterInfo={<SyncIconsToggle settings={settings} onChange={onChange} />}
        >
          <ScenarioOverridesSection settings={settings} variableIds={variableIds} resolveLook={resolveLook} onChange={onChange} baseColors={baseColors} />
        </CollapsibleSubGroup>
      )}
      {passageInfoOpen && <PassageInfoModal kind={passageInfo} onClose={() => setPassageInfo(null)} />}
      {overridesInfoOpen && <OverridesInfoModal onClose={() => setOverridesInfoOpen(false)} />}
    </div>
  );
}

/** The switch beside the info icon of "Overrides" (GitHub issue #1177): while on, the icon override of every variable follows the icon of the variable. Turning it
 *  on over icon overrides set by hand asks first, they are replaced. */
function SyncIconsToggle({ settings, onChange }: { settings: ScenarioNodeEventSettings; onChange: (patch: ScenarioNodeEventsPatch) => void }) {
  const variables = useMazeStore(iconSourceVariables);
  const [confirmOpen, setConfirmOpen] = React.useState(false);
  const on = settings.syncVariableIcons;
  const toggle = () => {
    if (on) onChange({ syncVariableIcons: false });
    else if (hasManualIconOverrides(settings.variableOverrides, variables)) setConfirmOpen(true);
    else onChange({ syncVariableIcons: true });
  };
  return (
    <>
      <FlatIconButton
        title={on ? m["image_export.scenario.sync_icons_on"]() : m["image_export.scenario.sync_icons_off"]()}
        active={on}
        size="compact"
        onClick={toggle}
      >
        <RefreshCw size={12} />
      </FlatIconButton>
      {confirmOpen && (
        <ConfirmModal
          message={m["image_export.scenario.sync_icons_confirm_on"]()}
          onConfirm={() => { setConfirmOpen(false); onChange({ syncVariableIcons: true }); }}
          onCancel={() => setConfirmOpen(false)}
        />
      )}
    </>
  );
}

function OverridesInfoModal({ onClose }: { onClose: () => void }) {
  return (
    <Modal title={m["image_export.scenario.overrides_group"]()} onClose={onClose}>
      <div style={infoStyles.info}>
        <div style={infoStyles.text}>{m["image_export.scenario.overrides_info"]()}</div>
        <div style={infoStyles.item}>
          <div style={typography.body}>{m["image_export.scenario.overrides_info_sync_title"]()}</div>
          <div style={infoStyles.text}>{m["image_export.scenario.overrides_info_sync"]()}</div>
        </div>
      </div>
    </Modal>
  );
}

type PassageInfoKind = "scaling" | "callout" | "color";

/** The help of a passage parameter: what it does, then what each of its values does. Looks like the navigation positioning help. */
function PassageInfoModal({ kind, onClose }: { kind: PassageInfoKind; onClose: () => void }) {
  const info: Record<PassageInfoKind, { title: string; intro: string; items: [string, string][] }> = {
    scaling: {
      title: m["image_export.scenario.passage_scaling"](), intro: m["image_export.scenario.passage_info_scaling"](),
      items: [
        [m["image_export.scenario.passage_scaling_none"](), m["image_export.scenario.passage_info_scaling_none"]()],
        [m["image_export.scenario.passage_scaling_marker"](), m["image_export.scenario.passage_info_scaling_marker"]()],
        [m["image_export.scenario.passage_scaling_all"](), m["image_export.scenario.passage_info_scaling_all"]()],
      ],
    },
    callout: {
      title: m["image_export.scenario.passage_callout_mode"](), intro: m["image_export.scenario.passage_info_callout"](),
      items: [
        [m["image_export.scenario.passage_callout_always"](), m["image_export.scenario.passage_info_callout_always"]()],
        [m["image_export.scenario.passage_callout_when_needed"](), m["image_export.scenario.passage_info_callout_when_needed"]()],
        [m["image_export.scenario.passage_callout_never"](), m["image_export.scenario.passage_info_callout_never"]()],
      ],
    },
    color: {
      title: m["image_export.scenario.passage_color_mode"](), intro: m["image_export.scenario.passage_info_color"](),
      items: [
        [m["image_export.scenario.passage_color_adaptive"](), m["image_export.scenario.passage_info_color_adaptive"]()],
        [m["image_export.scenario.passage_color_constant"](), m["image_export.scenario.passage_info_color_constant"]()],
      ],
    },
  };
  const { title, intro, items } = info[kind];
  return (
    <Modal title={title} onClose={onClose}>
      <div style={infoStyles.info}>
        <div style={infoStyles.text}>{intro}</div>
        {items.map(([label, text]) => (
          <div key={label} style={infoStyles.item}>
            <div style={typography.body}>{label}</div>
            <div style={infoStyles.text}>{text}</div>
          </div>
        ))}
      </div>
    </Modal>
  );
}

const infoStyles: Record<string, React.CSSProperties> = {
  info: { display: "flex", flexDirection: "column", gap: spacing.sectionGap },
  item: { display: "flex", flexDirection: "column", gap: spacing.elementsGap },
  text: { ...typography.caption, lineHeight: 1.4 },
};

/** The backplate rows of a label: the shared `TextPlateRows` with the link targets of the label's own `prefix` and the plate width/height rows. */
function LabelPlate({ plate, onChange, prefix, fill, border }: {
  plate: ScenarioValueSettings | ScenarioRepeatSettings;
  onChange: (patch: Partial<ScenarioValueSettings & ScenarioRepeatSettings>) => void;
  prefix: "scenarioNodeEvents.value" | "scenarioNodeEvents.repeat";
  fill: { field: typeof PC.scenarioValueFill; defaultColor: number; priorityColors: ProjectColorEntry[]; signToggle: SignToggle };
  border: { field: typeof PC.scenarioValueBorder; defaultColor: number; priorityColors: ProjectColorEntry[]; signToggle: SignToggle };
}) {
  return (
    <TextPlateRows
      rows={LINKED_ROWS}
      plate={plate}
      onChange={onChange}
      details={plate.backgroundShape !== "none"}
      links={{
        backgroundShape: `${prefix}.backgroundShape`, cornerRadius: `${prefix}.cornerRadius`, skew: `${prefix}.skew`, gap: `${prefix}.gap`,
        borderWidth: `${prefix}.borderWidth`, fillColor: `${prefix}.fillColor`, borderColor: `${prefix}.borderColor`,
      }}
      fill={fill}
      border={border}
      borderWidthMax={SCENARIO_BORDER_WIDTH_MAX}
      sizeRows={<>
        <LinkedToggleRow
          label={m["image_export.scenario.auto_width"]()}
          checked={plate.autoWidth}
          onChange={(autoWidth) => onChange({ autoWidth })}
          linkTarget={`${prefix}.autoWidth`}
        />
        <LinkedSliderRow
          label={m["image_export.floors.width"]()}
          value={plate.width}
          onChange={(width) => onChange({ width: Math.round(width) })}
          min={MARKER_INDEX_WIDTH_RANGE.min} max={MARKER_INDEX_WIDTH_RANGE.max} step={1}
          format={(v) => String(Math.round(v))}
          linkTarget={`${prefix}.width`}
        />
        <LinkedSliderRow
          label={m["image_export.floors.height"]()}
          value={plate.height}
          onChange={(height) => onChange({ height: Math.round(height) })}
          min={MARKER_INDEX_MIN_HEIGHT} max={0.5 * TILE_SIZE} step={1}
          format={(v) => String(Math.round(v))}
          linkTarget={`${prefix}.height`}
        />
      </>}
    />
  );
}

const styles: Record<string, React.CSSProperties> = {
  block: { display: "flex", flexDirection: "column", gap: spacing.itemGap, paddingLeft: indent.tree },
};
