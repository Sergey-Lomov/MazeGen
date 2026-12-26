import type { ParamLink } from "./parameterLinks";
import type {
  ScenarioNodeEventSettings, ScenarioNodeEventsPatch, ScenarioLabelStyle, ScenarioMarkerStyle, ScenarioRepeatSettings, ScenarioValueSettings, ScenarioVariableOverride, VectorByWallsSettings,
} from "./imageExportTypes";
import { applyLinkChain } from "./slices/parameterLinksEngine";
import { scenarioVariableSignColored, type ScenarioSignTarget } from "../domain/scenarioSignTargets";
import type { ScenarioPictogram } from "../domain/scenarioPictograms";

// The scenario variables' event markers (GitHub issue #1157): merging of a settings patch and the per-variable
// resolution of the marker group and the two labels. See `Specs/scenario-node-events.md`.

/** The fields of the marker group, the ones a variable can override. The gap ring (`gapWidth`) is common to all variables. */
export const SCENARIO_MARKER_FIELDS = [
  "shape", "cornerStyle", "fillColor", "borderColor", "borderWidth", "size", "sizeAdaptation", "showBody", "pictogram", "pictogramFilled", "pictogramStrokeWidth", "pictogramColor", "pictogramSize",
] as const satisfies readonly (keyof ScenarioMarkerStyle)[];

export type ScenarioMarkerField = (typeof SCENARIO_MARKER_FIELDS)[number];

/** The fields of a label's look a variable can override, the same for the value and the repeatability label. */
export const SCENARIO_LABEL_FIELDS = [
  "position", "textFont", "textSize", "textMargin", "textColor", "backgroundShape", "autoWidth", "width", "height", "cornerRadius", "skew", "gap", "borderWidth", "fillColor", "borderColor",
] as const satisfies readonly (keyof ScenarioLabelStyle)[];

export type ScenarioLabelField = (typeof SCENARIO_LABEL_FIELDS)[number];

export const SCENARIO_LABEL_KINDS = ["value", "repeat"] as const;
export type ScenarioLabelKind = (typeof SCENARIO_LABEL_KINDS)[number];

/** A parameter a variable can override: a marker field (`fillColor`) or a field of a label (`value.fillColor`, `repeat.position`); the same text as the
 *  parameter's path in the settings, without the `scenarioNodeEvents.` prefix. */
export type ScenarioOverrideField = ScenarioMarkerField | `${ScenarioLabelKind}.${ScenarioLabelField}`;

/** Every overridable parameter, in the order of the panel: the marker group, the value label, the repeatability label. */
export const SCENARIO_OVERRIDE_FIELDS: readonly ScenarioOverrideField[] = [
  ...SCENARIO_MARKER_FIELDS,
  ...SCENARIO_LABEL_KINDS.flatMap((kind) => SCENARIO_LABEL_FIELDS.map((field) => `${kind}.${field}` as ScenarioOverrideField)),
];

/** The part of the panel a parameter belongs to. */
export const scenarioOverrideGroup = (field: ScenarioOverrideField): "marker" | ScenarioLabelKind =>
  field.startsWith("value.") ? "value" : field.startsWith("repeat.") ? "repeat" : "marker";

/** The color the sign can take over, for the parameters that are such a color; the repeatability text color is not one. */
export const SCENARIO_OVERRIDE_SIGN_TARGET: Partial<Record<ScenarioOverrideField, ScenarioSignTarget>> = {
  fillColor: "markerFill", borderColor: "markerBorder", pictogramColor: "pictogram",
  "value.textColor": "valueText", "value.fillColor": "valuePlateFill", "value.borderColor": "valuePlateBorder",
  "repeat.fillColor": "repeatPlateFill", "repeat.borderColor": "repeatPlateBorder",
};

const PREFIX = "scenarioNodeEvents.";

/** `cur` with `patch` applied: the marker group and the two labels merge field by field, `variableOverrides` is replaced. */
export function mergeScenarioNodeEvents(cur: ScenarioNodeEventSettings, patch: ScenarioNodeEventsPatch): ScenarioNodeEventSettings {
  const { value, repeat, passage, variableOverrides, ...marker } = patch;
  return {
    ...cur,
    ...marker,
    value: { ...cur.value, ...value },
    repeat: { ...cur.repeat, ...repeat },
    passage: { ...cur.passage, ...passage },
    variableOverrides: variableOverrides ?? cur.variableOverrides,
  };
}

/** The key of a variable in `ScenarioNodeEventSettings.variableOverrides`. */
export const scenarioVariableKey = (variable: number): string => String(variable);

/** The marker group of the common settings: every field a variable can override. */
export function commonScenarioStyle(settings: Pick<VectorByWallsSettings, "scenarioNodeEvents">): ScenarioMarkerStyle {
  const e = settings.scenarioNodeEvents;
  return { ...Object.fromEntries(SCENARIO_MARKER_FIELDS.map((field) => [field, e[field]])), gapWidth: e.gapWidth } as unknown as ScenarioMarkerStyle;
}

/** The common value of `field`. */
export function commonOverrideValue(scenario: Pick<ScenarioNodeEventSettings, ScenarioMarkerField | "value" | "repeat">, field: ScenarioOverrideField): unknown {
  const group = scenarioOverrideGroup(field);
  if (group === "marker") return scenario[field as ScenarioMarkerField];
  return scenario[group][field.slice(group.length + 1) as ScenarioLabelField];
}

/** What the variable overrides `field` with, or `undefined` while it does not. */
export function scenarioOverrideValue(override: ScenarioVariableOverride | undefined, field: ScenarioOverrideField): unknown {
  if (!override) return undefined;
  const group = scenarioOverrideGroup(field);
  if (group === "marker") return override[field as ScenarioMarkerField];
  return override[group]?.[field.slice(group.length + 1) as ScenarioLabelField];
}

/** Whether the variable overrides `field`. */
export const isScenarioOverridden = (override: ScenarioVariableOverride | undefined, field: ScenarioOverrideField): boolean => scenarioOverrideValue(override, field) !== undefined;

/** The parameters the variable overrides, in the order of the panel. */
export const overriddenScenarioFields = (override: ScenarioVariableOverride | undefined): ScenarioOverrideField[] =>
  SCENARIO_OVERRIDE_FIELDS.filter((field) => isScenarioOverridden(override, field));

/** `override` with `field` set to `value`. */
export function withScenarioOverride(override: ScenarioVariableOverride | undefined, field: ScenarioOverrideField, value: unknown): ScenarioVariableOverride {
  const group = scenarioOverrideGroup(field);
  if (group === "marker") return { ...override, [field]: value };
  const name = field.slice(group.length + 1);
  return { ...override, [group]: { ...override?.[group], [name]: value } };
}

/** `override` without `field` (and, for a color the sign can take over, without the variable's decision about it); label groups and the whole override that
 *  become empty are dropped. */
export function withoutScenarioOverride(override: ScenarioVariableOverride | undefined, field: ScenarioOverrideField): ScenarioVariableOverride {
  if (!override) return {};
  const next: ScenarioVariableOverride = { ...override };
  const group = scenarioOverrideGroup(field);
  if (group === "marker") delete next[field as ScenarioMarkerField];
  else {
    const label = { ...next[group] };
    delete label[field.slice(group.length + 1) as ScenarioLabelField];
    if (Object.keys(label).length === 0) delete next[group];
    else next[group] = label;
  }
  const target = SCENARIO_OVERRIDE_SIGN_TARGET[field];
  if (target && next.signColored && target in next.signColored) {
    const { [target]: _dropped, ...rest } = next.signColored;
    if (Object.keys(rest).length === 0) delete next.signColored;
    else next.signColored = rest;
  }
  return next;
}

/** Whether `override` holds nothing. */
export const isScenarioOverrideEmpty = (override: ScenarioVariableOverride): boolean => Object.keys(override).length === 0;

/** `overrides` with the marker symbol of `variable` set to `pictogram`; "none" removes that override (and the variable's entry once it holds nothing). */
export function withVariablePictogram(overrides: Record<string, ScenarioVariableOverride>, variable: number, pictogram: ScenarioPictogram): Record<string, ScenarioVariableOverride> {
  const key = scenarioVariableKey(variable);
  const next = pictogram === "none" ? withoutScenarioOverride(overrides[key], "pictogram") : withScenarioOverride(overrides[key], "pictogram", pictogram);
  const { [key]: _old, ...rest } = overrides;
  return isScenarioOverrideEmpty(next) ? rest : { ...rest, [key]: next };
}

/** `overrides` without the entry of `variable`. */
export function withoutVariableOverrides(overrides: Record<string, ScenarioVariableOverride>, variable: number): Record<string, ScenarioVariableOverride> {
  const { [scenarioVariableKey(variable)]: _old, ...rest } = overrides;
  return rest;
}

/** The look of one variable's events as resolved: its marker group and its two labels, with the common values where it overrides nothing. */
export interface ScenarioVariableLook {
  style: ScenarioMarkerStyle;
  value: ScenarioValueSettings;
  /** The sign-colored targets of the variable (`value.signColored`) are its own, with its decisions applied. */
  repeat: ScenarioRepeatSettings;
}

/** The look of `variable`: the common settings with the variable's own overrides on top. A field the variable does not override but that follows another
 *  overridable field through an enabled link (the border color follows the fill, the pictogram size the marker size, the repeatability label follows the value
 *  label, ...) is derived from the variable's own resolved source, through the link's modifiers, so a variable with its own fill gets the matching border. A field
 *  without such a link keeps the common value. */
export function resolveScenarioVariable(settings: Pick<VectorByWallsSettings, "scenarioNodeEvents" | "links">, variable: number): ScenarioVariableLook {
  const e = settings.scenarioNodeEvents;
  const override = e.variableOverrides[scenarioVariableKey(variable)];
  if (!override) return { style: commonScenarioStyle(settings), value: e.value, repeat: e.repeat };
  const incoming = new Map<ScenarioOverrideField, { source: ScenarioOverrideField; link: ParamLink<string> }>();
  const known = new Set<string>(SCENARIO_OVERRIDE_FIELDS);
  for (const link of settings.links as ParamLink<string>[]) {
    if (!link.enabled || !link.target.startsWith(PREFIX) || !link.source.startsWith(PREFIX)) continue;
    const target = link.target.slice(PREFIX.length);
    const source = link.source.slice(PREFIX.length);
    if (known.has(target) && known.has(source)) incoming.set(target as ScenarioOverrideField, { source: source as ScenarioOverrideField, link });
  }
  const resolved = new Map<ScenarioOverrideField, unknown>();
  const resolve = (field: ScenarioOverrideField): unknown => {
    if (resolved.has(field)) return resolved.get(field);
    const own = scenarioOverrideValue(override, field);
    const via = incoming.get(field);
    const value = own !== undefined ? own : via ? applyLinkChain(via.link, resolve(via.source)) : commonOverrideValue(e, field);
    resolved.set(field, value);
    return value;
  };
  const label = <T extends ScenarioValueSettings | ScenarioRepeatSettings>(kind: ScenarioLabelKind, common: T): T =>
    ({ ...common, ...Object.fromEntries(SCENARIO_LABEL_FIELDS.map((field) => [field, resolve(`${kind}.${field}`)])) }) as T;
  return {
    style: { ...Object.fromEntries(SCENARIO_MARKER_FIELDS.map((field) => [field, resolve(field)])), gapWidth: e.gapWidth } as unknown as ScenarioMarkerStyle,
    value: { ...label("value", e.value), signColored: scenarioVariableSignColored(e, variable) },
    repeat: label("repeat", e.repeat),
  };
}

/** The marker look of `variable` (see `resolveScenarioVariable`). */
export const resolveScenarioStyle = (settings: Pick<VectorByWallsSettings, "scenarioNodeEvents" | "links">, variable: number): ScenarioMarkerStyle =>
  resolveScenarioVariable(settings, variable).style;
