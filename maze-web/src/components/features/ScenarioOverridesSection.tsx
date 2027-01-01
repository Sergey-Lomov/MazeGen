import * as React from "react";
import { ConfirmModal } from "../ConfirmModal";
import type { ScenarioNodeEventSettings, ScenarioNodeEventsPatch, ScenarioVariableOverride } from "../../store/imageExportTypes";
import {
  commonOverrideValue, isScenarioOverrideEmpty, overriddenScenarioFields, scenarioOverrideGroup, scenarioOverrideValue, scenarioVariableKey,
  SCENARIO_OVERRIDE_SIGN_TARGET, withoutScenarioOverride, withScenarioOverride,
  type ScenarioLabelField, type ScenarioMarkerField, type ScenarioOverrideField, type ScenarioVariableLook,
} from "../../store/scenarioNodeEventStyle";
import type { ProjectColorEntry } from "../../pixi/selectors/projectColorsSelector";
import { SCENARIO_PICTOGRAMS } from "../../domain/scenarioPictograms";
import type { LabelFont } from "../../domain/renderers/fontChoice";
import { MARKER_INDEX_MIN_HEIGHT, MARKER_INDEX_WIDTH_RANGE, PLATE_SKEW_RANGE, TEXT_MARGIN_RANGE, TEXT_SIZE_RANGE } from "../../domain/renderConstants";
import { TILE_SIZE } from "../../domain/constants";
import { indent, spacing, typography } from "../../styles/theme";
import { DeleteIconButton } from "../DeleteIconButton";
import { IconActionButton } from "../IconActionButton";
import { SelectRow } from "../SelectRow";
import { SliderRow } from "../SliderRow";
import { ToggleRow } from "../ToggleRow";
import { UnregisteredColorRow } from "../ColorRow";
import { useMazeStore } from "../../store/mazeStore";
import { useGate } from "./LinkContext";
import { LabelFontRow } from "./LabelFontRow";
import { ScenarioOverridePickerDialog } from "./ScenarioOverridePickerDialog";
import { SCENARIO_OVERRIDE_ORDER, scenarioOverridePath } from "./scenarioOverrideTree";
import { InlineRowLabels } from "../InlineRowLabels";
import { scenarioColorEntries, relatedScenarioColors, type ScenarioColorKey } from "./scenarioColorRelations";
import { SignOnlyRow, SignToggleButton, type SignToggle } from "./SignColorControls";
import { markerShapeSelectOptions } from "./MarkerFieldRows";
import { anchorPositionOptions } from "./anchorPositionOptions";
import * as m from "~/paraglide/messages";

/** The "Overrides" section of the scenario events (GitHub issue #1157), with several variables: for each variable the parameters it does not share with the
 *  others. A parameter is added to the variable's block from the picker dialog and then is the variable's own: its row edits the value and its trash returns the
 *  parameter to the common value. Any parameter of the marker group and of the look of the value and repeatability labels can be overridden; what decides
 *  whether and what a label says is common. See `Specs/scenario-node-events.md`. */

/** Upper end of the border width sliders (marker and label plates); a larger width can still be typed. */
const BORDER_WIDTH_MAX = 5;

/** What a row gets to draw itself with. */
interface RowContext {
  /** The row's label: its place in the settings, "Value → Text → Size". */
  label: string;
  value: unknown;
  set: (value: unknown) => void;
  /** The trailing controls of the row: the trash. */
  trailing: React.ReactNode;
  /** For the color rows: what the picker offers and the "by sign" switch of the color, if the sign can take it over. */
  color: { priority: ProjectColorEntry[]; defaultColor: number; signToggle: SignToggle | undefined };
}

interface RowDef {
  label: () => string;
  render: (context: RowContext) => React.ReactNode;
}

const slider = (label: () => string, range: { min: number; max: number; step: number; format?: (v: number) => string; round?: boolean }): RowDef => ({
  label,
  render: (c) => (
    <SliderRow
      label={c.label}
      value={c.value as number}
      onChange={(v) => c.set(range.round ? Math.round(v) : v)}
      min={range.min} max={range.max} step={range.step}
      format={range.format ?? String}
      resetButton={c.trailing}
    />
  ),
});

const select = (label: () => string, options: () => { value: string; label: string }[]): RowDef => ({
  label,
  render: (c) => <SelectRow<string> label={c.label} value={c.value as string} options={options()} onChange={c.set} resetButton={c.trailing} />,
});

const toggle = (label: () => string): RowDef => ({
  label,
  render: (c) => <ToggleRow label={c.label} checked={c.value as boolean} onChange={c.set} resetButton={c.trailing} />,
});

/** A color row; with the "by sign" switch on, the row is the "By sign" note instead of the picker. */
const color = (label: () => string): RowDef => ({
  label,
  render: ({ label: rowLabel, value, set, trailing, color: { priority, defaultColor, signToggle } }) => (
    signToggle?.on
      ? <SignOnlyRow label={rowLabel} toggle={signToggle} trailing={trailing} />
      : (
        <UnregisteredColorRow
          label={rowLabel}
          color={value as number}
          onChange={(next) => set(next)}
          priorityColors={priority}
          defaultColor={defaultColor}
          resetButton={<><SignToggleButton toggle={signToggle} />{trailing}</>}
        />
      )
  ),
});

const roundFormat = (v: number) => String(Math.round(v));

const MARKER_ROWS: Record<ScenarioMarkerField, RowDef> = {
  showBody: toggle(() => m["image_export.scenario.show_body"]()),
  shape: select(() => m["image_export.vector_by_walls.marker_shape"](), markerShapeSelectOptions),
  cornerStyle: select(() => m["image_export.vector_by_walls.marker_corner_style"](), () => [
    { value: "miter", label: m["image_export.vector_by_walls.corner_style_sharp"]() },
    { value: "round", label: m["image_export.vector_by_walls.corner_style_round"]() },
  ]),
  size: slider(() => m["image_export.vector_by_walls.marker_size"](), { min: 0.1 * TILE_SIZE, max: TILE_SIZE, step: 1, format: roundFormat }),
  sizeAdaptation: slider(() => m["image_export.vector_by_walls.marker_size_adaptation"](), { min: 0, max: 1, step: 0.01, format: (v) => `${Math.round(v * 100)}%` }),
  fillColor: color(() => m["image_export.vector_by_walls.marker_fill_color"]()),
  borderColor: color(() => m["image_export.vector_by_walls.marker_border_color"]()),
  borderWidth: slider(() => m["image_export.vector_by_walls.marker_border_width"](), { min: 0, max: BORDER_WIDTH_MAX, step: 1 }),
  pictogram: select(() => m["image_export.scenario.pictogram"](), () => SCENARIO_PICTOGRAMS.map((value) => ({
    value, label: (m as unknown as Record<string, () => string>)[`image_export.scenario.pictogram_${value}`](),
  }))),
  pictogramFilled: toggle(() => m["image_export.scenario.pictogram_filled"]()),
  pictogramStrokeWidth: slider(() => m["image_export.scenario.pictogram_stroke_width"](), { min: 0.5, max: 4, step: 0.25, format: (v) => String(Math.round(v * 100) / 100) }),
  pictogramColor: color(() => m["image_export.scenario.pictogram_color"]()),
  pictogramSize: slider(() => m["image_export.scenario.pictogram_size"](), { min: 2, max: TILE_SIZE, step: 1, format: roundFormat, round: true }),
};

/** The rows of a label's look, the same for the value and the repeatability label. */
const LABEL_ROWS: Record<ScenarioLabelField, RowDef> = {
  position: select(() => m["image_export.scenario.position"](), anchorPositionOptions),
  textFont: {
    label: () => m["image_export.label_font_family"](),
    render: (c) => <LabelFontRow value={c.value as LabelFont} onChange={c.set} linkTarget={null} trailing={c.trailing} label={c.label} />,
  },
  textSize: slider(() => m["image_export.scenario.text_size"](), { min: TEXT_SIZE_RANGE.min, max: TEXT_SIZE_RANGE.max, step: TEXT_SIZE_RANGE.step, format: (v) => String(Math.round(v * 10) / 10) }),
  textMargin: slider(() => m["image_export.vector_by_walls.marker_text_margin"](), { min: TEXT_MARGIN_RANGE.min, max: TEXT_MARGIN_RANGE.max, step: TEXT_MARGIN_RANGE.step }),
  textColor: color(() => m["image_export.scenario.text_color"]()),
  backgroundShape: select(() => m["image_export.floors.shape"](), () => [
    { value: "none", label: m["image_export.floors.shape_none"]() },
    { value: "rectangle", label: m["image_export.floors.shape_rectangle"]() },
    { value: "parallelogram", label: m["image_export.floors.shape_parallelogram"]() },
    { value: "capsule", label: m["image_export.floors.shape_capsule"]() },
  ]),
  autoWidth: toggle(() => m["image_export.scenario.auto_width"]()),
  width: slider(() => m["image_export.floors.width"](), { min: MARKER_INDEX_WIDTH_RANGE.min, max: MARKER_INDEX_WIDTH_RANGE.max, step: 1, format: roundFormat, round: true }),
  height: slider(() => m["image_export.floors.height"](), { min: MARKER_INDEX_MIN_HEIGHT, max: 0.5 * TILE_SIZE, step: 1, format: roundFormat, round: true }),
  cornerRadius: slider(() => m["image_export.floors.corner_radius"](), { min: 0, max: 20, step: 1 }),
  skew: slider(() => m["image_export.floors.skew"](), { min: PLATE_SKEW_RANGE.min, max: PLATE_SKEW_RANGE.max, step: PLATE_SKEW_RANGE.step, format: (v) => `${v}°` }),
  gap: slider(() => m["image_export.floors.gap"](), { min: 0, max: 30, step: 1 }),
  borderWidth: slider(() => m["image_export.floors.border_width"](), { min: 0, max: BORDER_WIDTH_MAX, step: 1 }),
  fillColor: color(() => m["image_export.floors.color"]()),
  borderColor: color(() => m["image_export.floors.border_color"]()),
};

const rowOf = (field: ScenarioOverrideField): RowDef => {
  const group = scenarioOverrideGroup(field);
  return group === "marker" ? MARKER_ROWS[field as ScenarioMarkerField] : LABEL_ROWS[field.slice(group.length + 1) as ScenarioLabelField];
};

/** The value `look` has for `field`: what an override added now starts with. */
function lookValue(look: ScenarioVariableLook, field: ScenarioOverrideField): unknown {
  const group = scenarioOverrideGroup(field);
  if (group === "marker") return look.style[field as ScenarioMarkerField];
  return look[group][field.slice(group.length + 1) as ScenarioLabelField];
}

export function ScenarioOverridesSection({ settings, variableIds, resolveLook, onChange, baseColors }: {
  settings: ScenarioNodeEventSettings;
  /** Ids of the maze's scenario variables, in declaration order. */
  variableIds: number[];
  /** The look of a variable: the common settings with its own overrides on top (`resolveScenarioVariable`). */
  resolveLook: (variable: number) => ScenarioVariableLook;
  onChange: (patch: ScenarioNodeEventsPatch) => void;
  /** Colors every picker lists as priority beside its own group's (the floor and the background). */
  baseColors: ProjectColorEntry[];
}) {
  // Changing an icon override by hand while the icons follow the variables turns that off, after a confirmation (GitHub issue #1177).
  const [pending, setPending] = React.useState<ScenarioNodeEventsPatch | null>(null);
  const guarded = (patch: ScenarioNodeEventsPatch) => {
    const next = patch.variableOverrides;
    const keys = next === undefined ? [] : [...new Set([...Object.keys(next), ...Object.keys(settings.variableOverrides)])];
    const iconChanged = next !== undefined && settings.syncVariableIcons && keys.some((k) => next[k]?.pictogram !== settings.variableOverrides[k]?.pictogram);
    if (iconChanged) setPending(patch);
    else onChange(patch);
  };
  return (
    <>
      {variableIds.map((id) => (
        <VariableOverrides key={id} id={id} settings={settings} look={resolveLook(id)} onChange={guarded} baseColors={baseColors} />
      ))}
      {pending && (
        <ConfirmModal
          message={m["image_export.scenario.sync_icons_confirm_manual"]()}
          onConfirm={() => { onChange({ ...pending, syncVariableIcons: false }); setPending(null); }}
          onCancel={() => setPending(null)}
        />
      )}
    </>
  );
}

/** Between the headings of the place of an override row and its own name. */
const PATH_SEPARATOR = " → ";

/** The color a color override row edits. */
const SCENARIO_COLOR_OF_FIELD = {
  fillColor: "markerFill", borderColor: "markerBorder", pictogramColor: "pictogram",
  "value.textColor": "valueText", "value.fillColor": "valuePlateFill", "value.borderColor": "valuePlateBorder",
  "repeat.textColor": "repeatText", "repeat.fillColor": "repeatPlateFill", "repeat.borderColor": "repeatPlateBorder",
} as const satisfies Partial<Record<ScenarioOverrideField, ScenarioColorKey>>;

const NO_OVERRIDE: ScenarioVariableOverride = Object.freeze({});

/** The block of one variable: its name with the button that opens the picker of a parameter to add, then the rows of the parameters it overrides, under the headings of their groups. */
function VariableOverrides({ id, settings, look, onChange, baseColors }: {
  id: number;
  settings: ScenarioNodeEventSettings;
  look: ScenarioVariableLook;
  onChange: (patch: ScenarioNodeEventsPatch) => void;
  baseColors: ProjectColorEntry[];
}) {
  const areaSpread = useGate("areaSpread");
  // The name the variable has on the scenario map (web only, the core has none); a variable the map does not define is shown by its id.
  const definedName = useMazeStore((s) => s.scenarioVariables.find((v) => v.id === id)?.name);
  const name = definedName ?? String(id);
  const key = scenarioVariableKey(id);
  const own = settings.variableOverrides[key] ?? NO_OVERRIDE;
  const write = (next: ScenarioVariableOverride) => {
    const { [key]: _old, ...rest } = settings.variableOverrides;
    onChange({ variableOverrides: isScenarioOverrideEmpty(next) ? rest : { ...rest, [key]: next } });
  };

  const [picking, setPicking] = React.useState(false);
  // In the order of the picker (the settings panel), not the order the overrides were added in.
  const fields = overriddenScenarioFields(own).sort((a, b) => SCENARIO_OVERRIDE_ORDER.indexOf(a) - SCENARIO_OVERRIDE_ORDER.indexOf(b));

  // The colors of the variable as it is drawn, with the common sign colors: every color is related to every other (`scenarioColorRelations.ts`).
  const entries = scenarioColorEntries({ style: look.style, value: { ...look.value, positiveColor: settings.value.positiveColor, negativeColor: settings.value.negativeColor }, repeat: look.repeat, passage: settings.passage });

  // Whether the sign colors a color of this variable is its own decision, the common one while it has none: a variable can take its own color where the common
  // settings are by sign, and the sign where they have a color. A decision equal to the common one is not kept.
  const signToggleOf = (field: ScenarioOverrideField): SignToggle | undefined => {
    const target = SCENARIO_OVERRIDE_SIGN_TARGET[field];
    if (!target) return undefined;
    const common = settings.value.signColored.includes(target);
    const on = own.signColored?.[target] ?? common;
    return {
      on,
      exists: true,
      onToggle: () => {
        const { signColored: decided, ...rest } = own;
        const next = { ...decided };
        if (!on === common) delete next[target];
        else next[target] = !on;
        write(Object.keys(next).length === 0 ? rest : { ...rest, signColored: next });
      },
    };
  };

  const renderRow = (field: ScenarioOverrideField) => {
    const colorKey = SCENARIO_COLOR_OF_FIELD[field as keyof typeof SCENARIO_COLOR_OF_FIELD];
    return (
      <React.Fragment key={field}>
        {rowOf(field).render({
          label: [...scenarioOverridePath(field), rowOf(field).label()].join(PATH_SEPARATOR),
          value: scenarioOverrideValue(own, field),
          set: (value) => write(withScenarioOverride(own, field, value)),
          trailing: <DeleteIconButton title={m["image_export.scenario.override_remove"]()} onClick={() => write(withoutScenarioOverride(own, field))} />,
          color: {
            priority: colorKey ? relatedScenarioColors(colorKey, entries, baseColors) : [],
            defaultColor: commonOverrideValue(settings, field) as number,
            signToggle: signToggleOf(field),
          },
        })}
      </React.Fragment>
    );
  };

  return (
    <div style={styles.variable}>
      <div style={styles.header}>
        <span style={styles.title}>{definedName ?? m["image_export.scenario.variable_section"]({ name })}</span>
        <IconActionButton action="add" title={m["image_export.scenario.override_add"]()} aria-haspopup="dialog" onClick={() => setPicking(true)} />
      </div>
      {picking && (
        <ScenarioOverridePickerDialog
          variableName={name}
          taken={fields}
          hidden={(field) => field === "sizeAdaptation" && !areaSpread}
          labelOf={(field) => rowOf(field).label()}
          onPick={(field) => write(withScenarioOverride(own, field, lookValue(look, field)))}
          onClose={() => setPicking(false)}
        />
      )}
      <div style={styles.rows}><InlineRowLabels value>{fields.map(renderRow)}</InlineRowLabels></div>
    </div>
  );
}

const styles: Record<string, React.CSSProperties> = {
  variable: { display: "flex", flexDirection: "column", gap: spacing.itemGap },
  header: { display: "flex", alignItems: "center", gap: spacing.itemGap },
  title: { flex: 1, ...typography.body },
  // The parameters sit one level in from the variable's name.
  rows: { display: "flex", flexDirection: "column", gap: spacing.itemGap, paddingLeft: indent.tree },
};
