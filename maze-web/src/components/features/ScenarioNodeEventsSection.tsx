import * as React from "react";
import type { ScenarioNodeEventSettings, ScenarioNodeEventsPatch, ProgressRepeatSettings, ProgressValueSettings } from "../../store/imageExportTypes";
import { DEFAULT_PROGRESS_EFFECT_SETTINGS as D } from "../../store/slices/imageExportDefaults";
import type { ProgressVariableLook } from "../../store/scenarioNodeEventStyle";
import { PC, type ProjectColorEntry } from "../../pixi/selectors/projectColorsSelector";
import { PROGRESS_PICTOGRAMS, type ProgressPictogram } from "../../domain/progressPictograms";
import { progressLabelTexts, progressSignInText, type ScenarioNodeEvent } from "../../domain/selectors/mazeSelectors/scenarioNodeEvents";
import { PROGRESS_SIGN_TARGETS, type ProgressSignTarget } from "../../domain/progressSignTargets";
import type { GateName } from "../../store/parameterLinkRules";
import { plainLabelFont } from "../../domain/renderers/fontChoice";
import { maxFittingFontSize, UNBOUNDED_PLATE_WIDTH, type TextFitItem } from "../../pixi/textFit";
import { TILE_SIZE } from "../../domain/constants";
import { indent, spacing } from "../../styles/theme";
import { CollapsibleSubGroup } from "./CollapsibleSubGroup";
import { StaticSubGroup } from "./StaticSubGroup";
import { LinkedColorRow, LinkedSelectRow, LinkedSliderRow, LinkedToggleRow } from "./LinkedRows";
import { useGate, useLinkContext } from "./LinkContext";
import { AutoFitIcon } from "./TextFitContext";
import { ProgressOverridesSection } from "./ProgressOverridesSection";
import type { SignToggle } from "./SignColorControls";
import { MarkerAppearanceRows, TextStyleRows } from "./MarkerFieldRows";
import { LINKED_ROWS, TextPlateRows } from "./TextSettingsRows";
import { anchorPositionOptions } from "./anchorPositionOptions";
import { MARKER_INDEX_MIN_HEIGHT, MARKER_INDEX_WIDTH_RANGE } from "../../domain/renderConstants";
import { progressColorEntries, relatedProgressColors, type ProgressColorKey } from "./progressColorRelations";
import * as m from "~/paraglide/messages";

/** "Scenario" > "Events" section body (GitHub issue #1157): the markers of the events the maze's nodes apply to the
 *  progress variables, drawn by Vector by walls. Three groups, common to every variable: "Marker" (the marker's look and the
 *  pictogram in it), "Value" (the delta's label, and the colors the sign takes over) and "Repeatability" (the symbol of an
 *  event that applies on every visit), each split into non-collapsible subgroups (Body / Icon; Settings / Text / Plate; Text / Plate) with the show switch above them. With several variables an "Overrides" group follows: for each variable the parameters of the marker
 *  group and of the two labels' look it sets for itself (`ProgressOverridesSection`). See `Specs/scenario-node-events.md`. */

/** Upper end of the border width sliders (marker and label plates); a larger width can still be typed. */
const PROGRESS_BORDER_WIDTH_MAX = 5;

const PICTOGRAM_LABEL = Object.fromEntries(PROGRESS_PICTOGRAMS.map((id) => [id, () => (m as unknown as Record<string, () => string>)[`image_export.progress.pictogram_${id}`]()])) as Record<ProgressPictogram, () => string>;
const pictogramOptions = () => PROGRESS_PICTOGRAMS.map((value) => ({ value, label: PICTOGRAM_LABEL[value]() }));

/** The schema conditions of a sign-colorable color's "by sign" switch: its element is drawn (so the switch is offered), and the sign has taken its color. */
const SIGN_GATES: Record<ProgressSignTarget, { exists: GateName; on: GateName }> = {
  markerFill: { exists: "progressVariables", on: "progressBySignMarkerFill" },
  markerBorder: { exists: "progressVariables", on: "progressBySignMarkerBorder" },
  pictogram: { exists: "progressPictogram", on: "progressBySignPictogram" },
  valueText: { exists: "progressValueShown", on: "progressBySignValueText" },
  valuePlateFill: { exists: "progressValuePlate", on: "progressBySignValuePlateFill" },
  valuePlateBorder: { exists: "progressValuePlateBorder", on: "progressBySignValuePlateBorder" },
  repeatPlateFill: { exists: "progressRepeatPlate", on: "progressBySignRepeatPlateFill" },
  repeatPlateBorder: { exists: "progressRepeatPlateBorder", on: "progressBySignRepeatPlateBorder" },
};

/** The "by sign" switch of each sign-colorable color. Switching one edits `signColored`, kept in the order of `PROGRESS_SIGN_TARGETS`. */
function useSignToggles(signColored: readonly ProgressSignTarget[], onChange: (signColored: ProgressSignTarget[]) => void): Record<ProgressSignTarget, SignToggle> {
  const { gate } = useLinkContext<string>();
  return Object.fromEntries(PROGRESS_SIGN_TARGETS.map((target) => {
    const on = gate(SIGN_GATES[target].on);
    const toggle: SignToggle = {
      on,
      exists: gate(SIGN_GATES[target].exists),
      onToggle: () => onChange(PROGRESS_SIGN_TARGETS.filter((other) => (other === target ? !on : signColored.includes(other)))),
    };
    return [target, toggle];
  })) as Record<ProgressSignTarget, SignToggle>;
}

/** The auto-fit of a label's text size: the largest size at which every text the label shows fits its plate. Nothing to fit (disabled)
 *  while the label has no plate or no event shows it. A plate of automatic width grows with the text, so only its height limits the size. */
function LabelAutoFit({ label, texts, onApply }: { label: ProgressValueSettings | ProgressRepeatSettings; texts: string[]; onApply: (textSize: number) => void }) {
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
  /** Ids of the maze's progress variables, in declaration order. */
  variableIds: number[];
  /** The maze's node events (delta and whether it applies on every visit): the texts the labels show (a variable's own events decide what it hides), which the text-size auto-fit measures. */
  events: readonly Pick<ScenarioNodeEvent, "variable" | "delta" | "repeatable">[];
  /** The look of a variable: the common settings with its own overrides on top (`resolveProgressVariable`). */
  resolveLook: (variable: number) => ProgressVariableLook;
  onChange: (patch: ScenarioNodeEventsPatch) => void;
  /** Colors every picker lists as priority beside its own group's (the floor and the background). */
  baseColors: ProjectColorEntry[];
  /** Reads/toggles the caller's own sections-expanded record by id: `progress_marker`, `progress_value`, `progress_repeat`, `progress_overrides`. */
  isExpanded: (id: string) => boolean;
  onToggle: (id: string) => void;
}) {
  const several = useGate("progressSeveralVariables");
  const { value, repeat } = settings;
  const setValue = (patch: Partial<ProgressValueSettings>) => onChange({ value: patch });
  const setRepeat = (patch: Partial<ProgressRepeatSettings>) => onChange({ repeat: patch });

  const fitTexts = React.useMemo(
    () => progressLabelTexts(events, { signInText: progressSignInText(value), hideSingleSign: value.hideSingleSign, hideSingleValue: value.hideSingleValue, showValue: value.enabled, showRepeat: repeat.enabled }),
    [events, value.signInText, value.hideSingleSign, value.hideSingleValue, value.enabled, repeat.enabled],
  );
  const signToggles = useSignToggles(value.signColored, (signColored) => setValue({ signColored }));

  // Every color of the markers is related to every other (the pickers drop the ones not shown), the floor last: see `progressColorRelations.ts`.
  const entries = progressColorEntries({ style: settings, value, repeat });
  const related = (key: ProgressColorKey) => relatedProgressColors(key, entries, baseColors);
  const textLabels = { size: m["image_export.progress.text_size"](), color: m["image_export.progress.text_color"]() };
  return (
    <div style={styles.block}>
      <CollapsibleSubGroup id="progress_marker" label={m["image_export.progress.marker_group"]()} isExpanded={isExpanded} onToggle={onToggle}>
        <StaticSubGroup label={m["image_export.progress.body_group"]()}>
          <LinkedToggleRow
            label={m["image_export.progress.show_body"]()}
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
            fields={{ fillColor: PC.progressFill, borderColor: PC.progressBorder }}
            signToggles={{ fillColor: signToggles.markerFill, borderColor: signToggles.markerBorder }}
            borderWidthMax={PROGRESS_BORDER_WIDTH_MAX}
          />
        </StaticSubGroup>
        <StaticSubGroup label={m["image_export.progress.icon_group"]()}>
          <LinkedSelectRow
            label={m["image_export.progress.pictogram"]()}
            value={settings.pictogram}
            options={pictogramOptions()}
            onChange={(pictogram) => onChange({ pictogram })}
            linkTarget="scenarioNodeEvents.pictogram"
          />
          <LinkedToggleRow
            label={m["image_export.progress.pictogram_filled"]()}
            checked={settings.pictogramFilled}
            onChange={(pictogramFilled) => onChange({ pictogramFilled })}
            linkTarget="scenarioNodeEvents.pictogramFilled"
          />
          <LinkedSliderRow
            label={m["image_export.progress.pictogram_stroke_width"]()}
            value={settings.pictogramStrokeWidth}
            onChange={(pictogramStrokeWidth) => onChange({ pictogramStrokeWidth })}
            min={0.5} max={4} step={0.25}
            format={(v) => String(Math.round(v * 100) / 100)}
            linkTarget="scenarioNodeEvents.pictogramStrokeWidth"
          />
          <LinkedColorRow
            label={m["image_export.progress.pictogram_color"]()}
            color={settings.pictogramColor}
            onChange={(color) => onChange({ pictogramColor: color })}
            priorityColors={related("pictogram")}
            defaultColor={D.pictogramColor}
            field={PC.progressPictogram}
            linkTarget="scenarioNodeEvents.pictogramColor"
            signToggle={signToggles.pictogram}
          />
          <LinkedSliderRow
            label={m["image_export.progress.pictogram_size"]()}
            value={settings.pictogramSize}
            onChange={(pictogramSize) => onChange({ pictogramSize: Math.round(pictogramSize) })}
            min={2} max={TILE_SIZE} step={1}
            format={(v) => String(Math.round(v))}
            linkTarget="scenarioNodeEvents.pictogramSize"
          />
        </StaticSubGroup>
      </CollapsibleSubGroup>

      <CollapsibleSubGroup id="progress_value" label={m["image_export.progress.value_group"]()} isExpanded={isExpanded} onToggle={onToggle}>
        <LinkedToggleRow
          label={m["image_export.progress.show_value"]()}
          checked={value.enabled}
          onChange={(enabled) => setValue({ enabled })}
          linkTarget="scenarioNodeEvents.value.enabled"
        />
        <StaticSubGroup label={m["image_export.progress.settings_group"]()}>
          <LinkedSelectRow
            label={m["image_export.progress.position"]()}
            value={value.position}
            options={anchorPositionOptions()}
            onChange={(position) => setValue({ position })}
            linkTarget="scenarioNodeEvents.value.position"
          />
          <LinkedColorRow
            label={m["image_export.progress.positive_color"]()}
            color={value.positiveColor}
            onChange={(positiveColor) => setValue({ positiveColor })}
            priorityColors={related("positive")}
            defaultColor={D.value.positiveColor}
            field={PC.progressPositive}
            linkTarget="scenarioNodeEvents.value.positiveColor"
          />
          <LinkedColorRow
            label={m["image_export.progress.negative_color"]()}
            color={value.negativeColor}
            onChange={(negativeColor) => setValue({ negativeColor })}
            priorityColors={related("negative")}
            defaultColor={D.value.negativeColor}
            field={PC.progressNegative}
            linkTarget="scenarioNodeEvents.value.negativeColor"
          />
          <LinkedToggleRow
            label={m["image_export.progress.sign_in_text"]()}
            checked={value.signInText}
            onChange={(signInText) => setValue({ signInText })}
            linkTarget="scenarioNodeEvents.value.signInText"
          />
          <LinkedToggleRow
            label={m["image_export.progress.hide_single_sign"]()}
            checked={value.hideSingleSign}
            onChange={(hideSingleSign) => setValue({ hideSingleSign })}
            linkTarget="scenarioNodeEvents.value.hideSingleSign"
          />
          <LinkedToggleRow
            label={m["image_export.progress.hide_single_value"]()}
            checked={value.hideSingleValue}
            onChange={(hideSingleValue) => setValue({ hideSingleValue })}
            linkTarget="scenarioNodeEvents.value.hideSingleValue"
          />
        </StaticSubGroup>
        <StaticSubGroup label={m["image_export.progress.text_group"]()}>
          <TextStyleRows
            settings={value}
            onChange={setValue}
            linkTargets={{ textFont: "scenarioNodeEvents.value.textFont", textSize: "scenarioNodeEvents.value.textSize", textMargin: "scenarioNodeEvents.value.textMargin", textColor: "scenarioNodeEvents.value.textColor" }}
            priorityColors={related("valueText")}
            defaultColor={D.value.textColor}
            field={PC.progressValueText}
            sizeTrailing={<LabelAutoFit label={value} texts={fitTexts.value} onApply={(textSize) => setValue({ textSize })} />}
            colorSignToggle={signToggles.valueText}
            labels={textLabels}
          />
        </StaticSubGroup>
        <StaticSubGroup label={m["image_export.progress.plate_group"]()}>
          <LabelPlate
            plate={value}
            onChange={setValue}
            prefix="scenarioNodeEvents.value"
            fill={{ field: PC.progressValueFill, defaultColor: D.value.fillColor, priorityColors: related("valuePlateFill"), signToggle: signToggles.valuePlateFill }}
            border={{ field: PC.progressValueBorder, defaultColor: D.value.borderColor, priorityColors: related("valuePlateBorder"), signToggle: signToggles.valuePlateBorder }}
          />
        </StaticSubGroup>
      </CollapsibleSubGroup>

      <CollapsibleSubGroup id="progress_repeat" label={m["image_export.progress.repeat_group"]()} isExpanded={isExpanded} onToggle={onToggle}>
        <LinkedToggleRow
          label={m["image_export.progress.show_repeat"]()}
          checked={repeat.enabled}
          onChange={(enabled) => setRepeat({ enabled })}
          linkTarget="scenarioNodeEvents.repeat.enabled"
        />
        <LinkedSelectRow
          label={m["image_export.progress.position"]()}
          value={repeat.position}
          options={anchorPositionOptions()}
          onChange={(position) => setRepeat({ position })}
          linkTarget="scenarioNodeEvents.repeat.position"
        />
        <StaticSubGroup label={m["image_export.progress.text_group"]()}>
          <TextStyleRows
            settings={repeat}
            onChange={setRepeat}
            linkTargets={{ textFont: "scenarioNodeEvents.repeat.textFont", textSize: "scenarioNodeEvents.repeat.textSize", textMargin: "scenarioNodeEvents.repeat.textMargin", textColor: "scenarioNodeEvents.repeat.textColor" }}
            priorityColors={related("repeatText")}
            defaultColor={D.repeat.textColor}
            field={PC.progressRepeatText}
            sizeTrailing={<LabelAutoFit label={repeat} texts={fitTexts.repeat} onApply={(textSize) => setRepeat({ textSize })} />}
            labels={textLabels}
          />
        </StaticSubGroup>
        <StaticSubGroup label={m["image_export.progress.plate_group"]()}>
          <LabelPlate
            plate={repeat}
            onChange={setRepeat}
            prefix="scenarioNodeEvents.repeat"
            fill={{ field: PC.progressRepeatFill, defaultColor: D.repeat.fillColor, priorityColors: related("repeatPlateFill"), signToggle: signToggles.repeatPlateFill }}
            border={{ field: PC.progressRepeatBorder, defaultColor: D.repeat.borderColor, priorityColors: related("repeatPlateBorder"), signToggle: signToggles.repeatPlateBorder }}
          />
        </StaticSubGroup>
      </CollapsibleSubGroup>

      {several && (
        <CollapsibleSubGroup id="progress_overrides" label={m["image_export.progress.overrides_group"]()} isExpanded={isExpanded} onToggle={onToggle}>
          <ProgressOverridesSection settings={settings} variableIds={variableIds} resolveLook={resolveLook} onChange={onChange} baseColors={baseColors} />
        </CollapsibleSubGroup>
      )}
    </div>
  );
}

/** The backplate rows of a label: the shared `TextPlateRows` with the link targets of the label's own `prefix` and the plate width/height rows. */
function LabelPlate({ plate, onChange, prefix, fill, border }: {
  plate: ProgressValueSettings | ProgressRepeatSettings;
  onChange: (patch: Partial<ProgressValueSettings & ProgressRepeatSettings>) => void;
  prefix: "scenarioNodeEvents.value" | "scenarioNodeEvents.repeat";
  fill: { field: typeof PC.progressValueFill; defaultColor: number; priorityColors: ProjectColorEntry[]; signToggle: SignToggle };
  border: { field: typeof PC.progressValueBorder; defaultColor: number; priorityColors: ProjectColorEntry[]; signToggle: SignToggle };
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
      borderWidthMax={PROGRESS_BORDER_WIDTH_MAX}
      sizeRows={<>
        <LinkedToggleRow
          label={m["image_export.progress.auto_width"]()}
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
