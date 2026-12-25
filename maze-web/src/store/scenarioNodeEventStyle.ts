import type { ParamLink } from "./parameterLinks";
import type {
  ScenarioNodeEventSettings, ScenarioNodeEventsPatch, ProgressLabelStyle, ProgressMarkerStyle, ProgressRepeatSettings, ProgressValueSettings, ProgressVariableOverride, VectorByWallsSettings,
} from "./imageExportTypes";
import { applyLinkChain } from "./slices/parameterLinksEngine";
import { progressVariableSignColored, type ProgressSignTarget } from "../domain/progressSignTargets";

// The progress variables' event markers (GitHub issue #1157): merging of a settings patch and the per-variable
// resolution of the marker group and the two labels. See `Specs/scenario-node-events.md`.

/** The fields of the marker group, the ones a variable can override. The gap ring (`gapWidth`) is common to all variables. */
export const PROGRESS_MARKER_FIELDS = [
  "shape", "cornerStyle", "fillColor", "borderColor", "borderWidth", "size", "sizeAdaptation", "showBody", "pictogram", "pictogramFilled", "pictogramStrokeWidth", "pictogramColor", "pictogramSize",
] as const satisfies readonly (keyof ProgressMarkerStyle)[];

export type ProgressMarkerField = (typeof PROGRESS_MARKER_FIELDS)[number];

/** The fields of a label's look a variable can override, the same for the value and the repeatability label. */
export const PROGRESS_LABEL_FIELDS = [
  "position", "textFont", "textSize", "textMargin", "textColor", "backgroundShape", "autoWidth", "width", "height", "cornerRadius", "skew", "gap", "borderWidth", "fillColor", "borderColor",
] as const satisfies readonly (keyof ProgressLabelStyle)[];

export type ProgressLabelField = (typeof PROGRESS_LABEL_FIELDS)[number];

export const PROGRESS_LABEL_KINDS = ["value", "repeat"] as const;
export type ProgressLabelKind = (typeof PROGRESS_LABEL_KINDS)[number];

/** A parameter a variable can override: a marker field (`fillColor`) or a field of a label (`value.fillColor`, `repeat.position`); the same text as the
 *  parameter's path in the settings, without the `scenarioNodeEvents.` prefix. */
export type ProgressOverrideField = ProgressMarkerField | `${ProgressLabelKind}.${ProgressLabelField}`;

/** Every overridable parameter, in the order of the panel: the marker group, the value label, the repeatability label. */
export const PROGRESS_OVERRIDE_FIELDS: readonly ProgressOverrideField[] = [
  ...PROGRESS_MARKER_FIELDS,
  ...PROGRESS_LABEL_KINDS.flatMap((kind) => PROGRESS_LABEL_FIELDS.map((field) => `${kind}.${field}` as ProgressOverrideField)),
];

/** The part of the panel a parameter belongs to. */
export const progressOverrideGroup = (field: ProgressOverrideField): "marker" | ProgressLabelKind =>
  field.startsWith("value.") ? "value" : field.startsWith("repeat.") ? "repeat" : "marker";

/** The color the sign can take over, for the parameters that are such a color; the repeatability text color is not one. */
export const PROGRESS_OVERRIDE_SIGN_TARGET: Partial<Record<ProgressOverrideField, ProgressSignTarget>> = {
  fillColor: "markerFill", borderColor: "markerBorder", pictogramColor: "pictogram",
  "value.textColor": "valueText", "value.fillColor": "valuePlateFill", "value.borderColor": "valuePlateBorder",
  "repeat.fillColor": "repeatPlateFill", "repeat.borderColor": "repeatPlateBorder",
};

const PREFIX = "scenarioNodeEvents.";

/** `cur` with `patch` applied: the marker group and the two labels merge field by field, `variableOverrides` is replaced. */
export function mergeScenarioNodeEvents(cur: ScenarioNodeEventSettings, patch: ScenarioNodeEventsPatch): ScenarioNodeEventSettings {
  const { value, repeat, variableOverrides, ...marker } = patch;
  return {
    ...cur,
    ...marker,
    value: { ...cur.value, ...value },
    repeat: { ...cur.repeat, ...repeat },
    variableOverrides: variableOverrides ?? cur.variableOverrides,
  };
}

/** The key of a variable in `ScenarioNodeEventSettings.variableOverrides`. */
export const progressVariableKey = (variable: number): string => String(variable);

/** The marker group of the common settings: every field a variable can override. */
export function commonProgressStyle(settings: Pick<VectorByWallsSettings, "scenarioNodeEvents">): ProgressMarkerStyle {
  const e = settings.scenarioNodeEvents;
  return { ...Object.fromEntries(PROGRESS_MARKER_FIELDS.map((field) => [field, e[field]])), gapWidth: e.gapWidth } as unknown as ProgressMarkerStyle;
}

/** The common value of `field`. */
export function commonOverrideValue(progress: Pick<ScenarioNodeEventSettings, ProgressMarkerField | "value" | "repeat">, field: ProgressOverrideField): unknown {
  const group = progressOverrideGroup(field);
  if (group === "marker") return progress[field as ProgressMarkerField];
  return progress[group][field.slice(group.length + 1) as ProgressLabelField];
}

/** What the variable overrides `field` with, or `undefined` while it does not. */
export function progressOverrideValue(override: ProgressVariableOverride | undefined, field: ProgressOverrideField): unknown {
  if (!override) return undefined;
  const group = progressOverrideGroup(field);
  if (group === "marker") return override[field as ProgressMarkerField];
  return override[group]?.[field.slice(group.length + 1) as ProgressLabelField];
}

/** Whether the variable overrides `field`. */
export const isProgressOverridden = (override: ProgressVariableOverride | undefined, field: ProgressOverrideField): boolean => progressOverrideValue(override, field) !== undefined;

/** The parameters the variable overrides, in the order of the panel. */
export const overriddenProgressFields = (override: ProgressVariableOverride | undefined): ProgressOverrideField[] =>
  PROGRESS_OVERRIDE_FIELDS.filter((field) => isProgressOverridden(override, field));

/** `override` with `field` set to `value`. */
export function withProgressOverride(override: ProgressVariableOverride | undefined, field: ProgressOverrideField, value: unknown): ProgressVariableOverride {
  const group = progressOverrideGroup(field);
  if (group === "marker") return { ...override, [field]: value };
  const name = field.slice(group.length + 1);
  return { ...override, [group]: { ...override?.[group], [name]: value } };
}

/** `override` without `field` (and, for a color the sign can take over, without the variable's decision about it); label groups and the whole override that
 *  become empty are dropped. */
export function withoutProgressOverride(override: ProgressVariableOverride | undefined, field: ProgressOverrideField): ProgressVariableOverride {
  if (!override) return {};
  const next: ProgressVariableOverride = { ...override };
  const group = progressOverrideGroup(field);
  if (group === "marker") delete next[field as ProgressMarkerField];
  else {
    const label = { ...next[group] };
    delete label[field.slice(group.length + 1) as ProgressLabelField];
    if (Object.keys(label).length === 0) delete next[group];
    else next[group] = label;
  }
  const target = PROGRESS_OVERRIDE_SIGN_TARGET[field];
  if (target && next.signColored && target in next.signColored) {
    const { [target]: _dropped, ...rest } = next.signColored;
    if (Object.keys(rest).length === 0) delete next.signColored;
    else next.signColored = rest;
  }
  return next;
}

/** Whether `override` holds nothing. */
export const isProgressOverrideEmpty = (override: ProgressVariableOverride): boolean => Object.keys(override).length === 0;

/** The look of one variable's events as resolved: its marker group and its two labels, with the common values where it overrides nothing. */
export interface ProgressVariableLook {
  style: ProgressMarkerStyle;
  value: ProgressValueSettings;
  /** The sign-colored targets of the variable (`value.signColored`) are its own, with its decisions applied. */
  repeat: ProgressRepeatSettings;
}

/** The look of `variable`: the common settings with the variable's own overrides on top. A field the variable does not override but that follows another
 *  overridable field through an enabled link (the border color follows the fill, the pictogram size the marker size, the repeatability label follows the value
 *  label, ...) is derived from the variable's own resolved source, through the link's modifiers, so a variable with its own fill gets the matching border. A field
 *  without such a link keeps the common value. */
export function resolveProgressVariable(settings: Pick<VectorByWallsSettings, "scenarioNodeEvents" | "links">, variable: number): ProgressVariableLook {
  const e = settings.scenarioNodeEvents;
  const override = e.variableOverrides[progressVariableKey(variable)];
  if (!override) return { style: commonProgressStyle(settings), value: e.value, repeat: e.repeat };
  const incoming = new Map<ProgressOverrideField, { source: ProgressOverrideField; link: ParamLink<string> }>();
  const known = new Set<string>(PROGRESS_OVERRIDE_FIELDS);
  for (const link of settings.links as ParamLink<string>[]) {
    if (!link.enabled || !link.target.startsWith(PREFIX) || !link.source.startsWith(PREFIX)) continue;
    const target = link.target.slice(PREFIX.length);
    const source = link.source.slice(PREFIX.length);
    if (known.has(target) && known.has(source)) incoming.set(target as ProgressOverrideField, { source: source as ProgressOverrideField, link });
  }
  const resolved = new Map<ProgressOverrideField, unknown>();
  const resolve = (field: ProgressOverrideField): unknown => {
    if (resolved.has(field)) return resolved.get(field);
    const own = progressOverrideValue(override, field);
    const via = incoming.get(field);
    const value = own !== undefined ? own : via ? applyLinkChain(via.link, resolve(via.source)) : commonOverrideValue(e, field);
    resolved.set(field, value);
    return value;
  };
  const label = <T extends ProgressValueSettings | ProgressRepeatSettings>(kind: ProgressLabelKind, common: T): T =>
    ({ ...common, ...Object.fromEntries(PROGRESS_LABEL_FIELDS.map((field) => [field, resolve(`${kind}.${field}`)])) }) as T;
  return {
    style: { ...Object.fromEntries(PROGRESS_MARKER_FIELDS.map((field) => [field, resolve(field)])), gapWidth: e.gapWidth } as unknown as ProgressMarkerStyle,
    value: { ...label("value", e.value), signColored: progressVariableSignColored(e, variable) },
    repeat: label("repeat", e.repeat),
  };
}

/** The marker look of `variable` (see `resolveProgressVariable`). */
export const resolveProgressStyle = (settings: Pick<VectorByWallsSettings, "scenarioNodeEvents" | "links">, variable: number): ProgressMarkerStyle =>
  resolveProgressVariable(settings, variable).style;
