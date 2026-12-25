import { describe, it, expect } from "vitest";
import type { ScenarioConfig, NodeDto } from "../wasm/types";
import {
  anchoredBoxCenter, scenarioLabelPlan, scenarioLabelTexts, scenarioMarkerLabels, scenarioSign, resolveScenarioNodeEvents, listScenarioNodeEvents,
  type ScenarioNodeEvent,
} from "../domain/selectors/mazeSelectors/scenarioNodeEvents";
import { applyMarkerLayout } from "../domain/selectors/mazeSelectors/markerLayout";
import {
  mergeScenarioNodeEvents, overriddenScenarioFields, SCENARIO_MARKER_FIELDS, SCENARIO_OVERRIDE_FIELDS, resolveScenarioStyle, resolveScenarioVariable, withoutScenarioOverride, withScenarioOverride,
} from "../store/scenarioNodeEventStyle";
import { DEFAULT_SCENARIO_NODE_EVENT_SETTINGS, DEFAULT_VECTOR_BY_WALLS_SETTINGS } from "../store/slices/imageExportDefaults";
import { validateScenarioNodeEventSettings } from "../store/projectExport/validateImageExport";
import { buildScenarioDrawables, footprintsOfEvents, scenarioFootprintRadius } from "../pixi/imageExport/scenarioNodeEventData";
import { computeScenarioWarnings } from "../pixi/selectors/exportScenarioWarnings";
import { scenarioLabelFrame, scenarioLabelPlateWidth, scenarioMarkerBoxRadius } from "../pixi/renderers/ScenarioNodeEventRenderer";
import { maxFittingFontSize, minFittingPlateWidth, textOverflows, UNBOUNDED_PLATE_WIDTH, type TextFitItem } from "../pixi/textFit";
import { plainLabelFont } from "../domain/renderers/fontChoice";
import { buildColorVisibility } from "../pixi/selectors/colorFieldRegistry";
import { isPathActive } from "../store/parameterLinksActivity";
import { explicitPathData, pictogramSvg } from "../pixi/renderers/scenarioPictogramSvg";
import { SCENARIO_PICTOGRAMS } from "../domain/scenarioPictograms";
import type { ScenarioNodeEventSettings, VectorByWallsSettings } from "../store/imageExportTypes";
import { isSignShownByColor, isSignTargetDrawn, scenarioElementColors, scenarioVariableSignColored, SCENARIO_SIGN_TARGETS, type ScenarioSignTarget, type SignTargetView } from "../domain/scenarioSignTargets";

const node = (id: number, x: number, y: number, level = 0) => ({ id, x, y, level }) as NodeDto;
const event = (nodeId: number, variable: number, delta: number, repeatable = false): ScenarioNodeEvent => ({ nodeId, variable, delta, repeatable });
const D = DEFAULT_SCENARIO_NODE_EVENT_SETTINGS;
const by = (...targets: ScenarioSignTarget[]): ScenarioSignTarget[] => targets;

describe("listScenarioNodeEvents", () => {
  it("lists every node event of every entry in order, repeatable for every_visit only, without resolving nodes", () => {
    const scenario: ScenarioConfig = {
      variables: [{ id: 0, initial: 0 }, { id: 1, initial: 0 }],
      node_events: [
        { node: { point: [9, 9] }, events: [{ var: 0, delta: 2, apply: "every_visit" }, { var: 1, delta: -1, apply: "first_visit" }] },
        { node: { point: [0, 0], level: 1 }, events: [{ var: 0, delta: 1, apply: "first_visit" }] },
      ],
    };
    expect(listScenarioNodeEvents(scenario)).toEqual([
      { variable: 0, delta: 2, repeatable: true }, { variable: 1, delta: -1, repeatable: false }, { variable: 0, delta: 1, repeatable: false },
    ]);
  });

  it("is empty without a scenario or without node events, and ignores passage events", () => {
    expect(listScenarioNodeEvents(null)).toEqual([]);
    expect(listScenarioNodeEvents(undefined)).toEqual([]);
    const onlyPassage = { variables: [{ id: 0, initial: 0 }], passage_events: [{ from: { point: [0, 0] }, to: { point: [1, 0] }, events: [{ var: 0, delta: 5, apply: "every_visit" }] }] } as unknown as ScenarioConfig;
    expect(listScenarioNodeEvents(onlyPassage)).toEqual([]);
  });
});

describe("resolveScenarioNodeEvents", () => {
  const nodes = [node(1, 0, 0), node(2, 1, 0), node(3, 0, 0, 1)];

  it("resolves the node events of the scenario to events on nodes, one event per scenario event, repeatable for every_visit only", () => {
    const scenario: ScenarioConfig = {
      variables: [{ id: 0, initial: 0 }],
      node_events: [
        { node: { point: [0, 0] }, events: [{ var: 0, delta: 2, apply: "every_visit" }, { var: 0, delta: -1, apply: "first_visit" }] },
        { node: { point: [0, 0], level: 1 }, events: [{ var: 0, delta: 1, apply: "first_visit" }] },
      ],
    };
    expect(resolveScenarioNodeEvents(scenario, nodes, {})).toEqual([
      event(1, 0, 2, true), event(1, 0, -1, false), event(3, 0, 1, false),
    ]);
  });

  it("skips an endpoint that is not in the maze and ignores passage events", () => {
    const scenario = {
      variables: [{ id: 0, initial: 0 }],
      node_events: [{ node: { point: [9, 9] }, events: [{ var: 0, delta: 1, apply: "every_visit" }] }],
      passage_events: [{ from: { point: [0, 0] }, to: { point: [1, 0] }, events: [{ var: 0, delta: 5, apply: "every_visit" }] }],
    } as unknown as ScenarioConfig;
    expect(resolveScenarioNodeEvents(scenario, nodes, {})).toEqual([]);
    expect(resolveScenarioNodeEvents(null, nodes, {})).toEqual([]);
  });
});

describe("scenario labels", () => {
  const options = { signInText: true, hideSingleSign: false, hideSingleValue: false, showValue: true, showRepeat: true };
  const of = (variable: number, delta: number, repeatable = false) => ({ variable, delta, repeatable });

  it("scenarioSign counts zero as positive", () => {
    expect([scenarioSign(-1), scenarioSign(0), scenarioSign(3)]).toEqual(["negative", "positive", "positive"]);
  });

  it("plan: single sign / single value (exactly 1) over the events of each variable", () => {
    expect([...scenarioLabelPlan([])]).toEqual([]);
    expect(scenarioLabelPlan([of(0, 1), of(0, 1)]).get(0)).toEqual({ singleSign: true, singleValue: true });
    expect(scenarioLabelPlan([of(0, 2), of(0, 2)]).get(0)).toEqual({ singleSign: true, singleValue: false });
    expect(scenarioLabelPlan([of(0, 1), of(0, -1)]).get(0)).toEqual({ singleSign: false, singleValue: true });
  });

  it("each variable is judged by its own events", () => {
    const plan = scenarioLabelPlan([of(0, 1), of(0, 2), of(1, -1), of(1, -3), of(2, 1), of(2, -1)]);
    expect(plan.get(0)).toEqual({ singleSign: true, singleValue: false });
    expect(plan.get(1)).toEqual({ singleSign: true, singleValue: false });
    expect(plan.get(2)).toEqual({ singleSign: false, singleValue: true });
    const hide = { ...options, hideSingleSign: true, hideSingleValue: true };
    expect(scenarioMarkerLabels(of(0, 2), plan, hide).value).toBe("2");
    expect(scenarioMarkerLabels(of(1, -3), plan, hide).value).toBe("3");
    expect(scenarioMarkerLabels(of(2, -1), plan, hide).value).toBe("-");
  });

  it("a variable with only positive events hides its sign although another one has negative events", () => {
    const plan = scenarioLabelPlan([of(0, 2), of(0, 3), of(1, 2), of(1, -2)]);
    const hide = { ...options, hideSingleSign: true };
    expect(scenarioMarkerLabels(of(0, 2), plan, hide).value).toBe("2");
    expect(scenarioMarkerLabels(of(1, 2), plan, hide).value).toBe("+2");
    expect(scenarioMarkerLabels(of(1, -2), plan, hide).value).toBe("-2");
  });

  it("text shows sign and value; the sign in text can be turned off", () => {
    const plan = scenarioLabelPlan([of(0, 3), of(0, -2)]);
    expect(scenarioMarkerLabels(of(0, 3), plan, options)).toEqual({ value: "+3", signed: true, repeat: null });
    expect(scenarioMarkerLabels(of(0, -2, true), plan, options)).toEqual({ value: "-2", signed: true, repeat: "∞" });
    expect(scenarioMarkerLabels(of(0, -2), plan, { ...options, signInText: false })).toEqual({ value: "2", signed: false, repeat: null });
  });

  it("hide single sign / value drop only what is single across the variable's events", () => {
    const same = scenarioLabelPlan([of(0, 1), of(0, 1)]);
    const hide = { ...options, hideSingleSign: true, hideSingleValue: true };
    expect(scenarioMarkerLabels(of(0, 1), same, hide)).toEqual({ value: null, signed: false, repeat: null });
    expect(scenarioMarkerLabels(of(0, 1), same, { ...hide, hideSingleValue: false })).toEqual({ value: "1", signed: false, repeat: null });
    expect(scenarioMarkerLabels(of(0, 1), same, { ...hide, hideSingleSign: false })).toEqual({ value: "+", signed: true, repeat: null });
    const mixed = scenarioLabelPlan([of(0, 1), of(0, -1)]);
    expect(scenarioMarkerLabels(of(0, -1), mixed, hide)).toEqual({ value: "-", signed: true, repeat: null });
  });

  it("the value and repeat switches drop their label; a hidden value writes no sign", () => {
    const plan = scenarioLabelPlan([of(0, 2)]);
    expect(scenarioMarkerLabels(of(0, 2, true), plan, { ...options, showValue: false })).toEqual({ value: null, signed: false, repeat: "∞" });
    expect(scenarioMarkerLabels(of(0, 2, true), plan, { ...options, showRepeat: false }).repeat).toBeNull();
  });

  it("anchoredBoxCenter puts the label's center on the corner, side middle or center of the marker's square", () => {
    expect(anchoredBoxCenter("bottom_right", [10, 10], 5)).toEqual([15, 15]);
    expect(anchoredBoxCenter("top_left", [10, 10], 5)).toEqual([5, 5]);
    expect(anchoredBoxCenter("top_center", [10, 10], 5)).toEqual([10, 5]);
    expect(anchoredBoxCenter("center_right", [10, 10], 5)).toEqual([15, 10]);
    expect(anchoredBoxCenter("center", [10, 10], 5)).toEqual([10, 10]);
  });

  it("scenarioLabelTexts lists each distinct text a label shows", () => {
    const events = [of(0, 2, true), of(0, 2), of(0, -1, true)];
    expect(scenarioLabelTexts(events, options)).toEqual({ value: ["+2", "-1"], repeat: ["∞"] });
    expect(scenarioLabelTexts(events, { ...options, signInText: false })).toEqual({ value: ["2", "1"], repeat: ["∞"] });
    expect(scenarioLabelTexts([], options)).toEqual({ value: [], repeat: [] });
  });
});

describe("scenario marker style", () => {
  const settings = { scenarioNodeEvents: D, links: DEFAULT_VECTOR_BY_WALLS_SETTINGS.links };

  it("mergeScenarioNodeEvents merges the labels field by field and replaces the overrides", () => {
    const merged = mergeScenarioNodeEvents(D, { shape: "circle", value: { position: "center" }, variableOverrides: { "1": { size: 9 } } });
    expect(merged.shape).toBe("circle");
    expect(merged.value.position).toBe("center");
    expect(merged.value.textSize).toBe(D.value.textSize);
    expect(merged.repeat).toEqual(D.repeat);
    expect(merged.variableOverrides).toEqual({ "1": { size: 9 } });
    expect(mergeScenarioNodeEvents(merged, {}).variableOverrides).toEqual({ "1": { size: 9 } });
  });

  it("a variable without overrides gets the common marker group", () => {
    const style = resolveScenarioStyle(settings, 0);
    expect(style.shape).toBe(D.shape);
    expect(style.fillColor).toBe(D.fillColor);
    expect(style.pictogram).toBe("none");
  });

  it("an override wins; a field linked to an overridden source derives from the variable's own source", () => {
    const withOverride = { ...settings, scenarioNodeEvents: { ...D, variableOverrides: { "2": { fillColor: 0xff0000, size: 30, shape: "star" as const } } } };
    const style = resolveScenarioStyle(withOverride, 2);
    expect(style.shape).toBe("star");
    expect(style.fillColor).toBe(0xff0000);
    expect(style.borderColor).not.toBe(D.borderColor);
    expect(style.pictogramSize).toBe(28);
    expect(resolveScenarioStyle(withOverride, 1).fillColor).toBe(D.fillColor);
  });
});

describe("validateScenarioNodeEventSettings", () => {
  it("falls back on junk and keeps valid fields", () => {
    expect(validateScenarioNodeEventSettings(undefined, "p", D)).toEqual(D);
    const read = validateScenarioNodeEventSettings({
      shape: "circle", pictogram: "nope", value: { position: "center", signInText: false, signColored: ["valueText", "nope", "markerBorder"], textSize: 12, enabled: false }, repeat: { enabled: false, position: "bad" },
      variableOverrides: { "1": { fillColor: 0x112233, pictogram: "key", size: "x" }, "2": 7 },
    }, "p", D);
    expect(read.shape).toBe("circle");
    expect(read.pictogram).toBe(D.pictogram);
    expect(read.value.position).toBe("center");
    expect(read.value.signInText).toBe(false);
    expect(read.value.signColored).toEqual(["markerBorder", "valueText"]);
    expect(validateScenarioNodeEventSettings({ value: { signColored: "valueText" } }, "p", D).value.signColored).toEqual(D.value.signColored);
    expect(read.value.enabled).toBe(false);
    expect(read.repeat.enabled).toBe(false);
    expect(read.repeat.position).toBe(D.repeat.position);
    expect(read.variableOverrides["1"]).toEqual({ fillColor: 0x112233, pictogram: "key" });
    expect(validateScenarioNodeEventSettings({ pictogramFilled: true }, "p", D).pictogramFilled).toBe(true);
    expect(validateScenarioNodeEventSettings({ pictogramFilled: "yes" }, "p", D).pictogramFilled).toBe(D.pictogramFilled);
    expect(validateScenarioNodeEventSettings({ pictogramStrokeWidth: 3 }, "p", D).pictogramStrokeWidth).toBe(3);
    expect(validateScenarioNodeEventSettings({ pictogramStrokeWidth: -1 }, "p", D).pictogramStrokeWidth).toBeGreaterThan(0);
    expect(validateScenarioNodeEventSettings({ pictogramStrokeWidth: "x" }, "p", D).pictogramStrokeWidth).toBe(D.pictogramStrokeWidth);
    expect(validateScenarioNodeEventSettings({ showBody: false }, "p", D).showBody).toBe(false);
    expect(validateScenarioNodeEventSettings({ showBody: 0 }, "p", D).showBody).toBe(D.showBody);
    expect(validateScenarioNodeEventSettings({ variableOverrides: { "1": { showBody: false } } }, "p", D).variableOverrides["1"]).toEqual({ showBody: false });
    expect(read.variableOverrides["2"]).toBeUndefined();
  });
});

describe("event markers in the marker layout", () => {
  it("two events on one node get their own slots, shrunk like vertical markers", () => {
    const events = [{ ...event(1, 0, 1), pos: [5, 5] as [number, number] }, { ...event(1, 1, 1), pos: [5, 5] as [number, number] }];
    const result = applyMarkerLayout(
      { markers: [], teleportEdges: [], verticalMarkers: [], teleportRadius: 4, verticalRadius: () => 4, eventMarkers: events, eventRadius: () => 6 },
      { mode: "auto", spacing: 2 },
    );
    const [a, b] = result.eventMarkers;
    expect(Math.hypot(a.pos[0] - b.pos[0], a.pos[1] - b.pos[1])).toBeGreaterThan(6);
    expect(a.scale ?? 1).toBeLessThanOrEqual(1);
  });

  it("a lone event stays where it is", () => {
    const events = [{ ...event(1, 0, 1), pos: [5, 5] as [number, number] }];
    const result = applyMarkerLayout(
      { markers: [], teleportEdges: [], verticalMarkers: [], teleportRadius: 4, verticalRadius: () => 4, eventMarkers: events, eventRadius: () => 6 },
      { mode: "auto", spacing: 2 },
    );
    expect(result.eventMarkers[0].pos).toEqual([5, 5]);
  });
});

describe("progress drawables", () => {
  const withValue = (value: Partial<typeof D.value>, rest: Partial<typeof D> = {}) =>
    ({ ...DEFAULT_VECTOR_BY_WALLS_SETTINGS, scenarioNodeEvents: { ...D, borderWidth: 2, ...rest, value: { ...D.value, hideSingleSign: false, ...value } } });
  const settings = withValue({ signColored: by("markerBorder") });
  const markers = [{ ...event(1, 0, 2), pos: [0, 0] as [number, number] }, { ...event(2, 0, -3), pos: [10, 0] as [number, number] }];

  it("a sign-colored border takes the sign's color; the value keeps its sign in the text", () => {
    const [plus, minus] = buildScenarioDrawables(markers, scenarioLabelPlan(markers), settings);
    expect(plus.style.borderColor).toBe(D.value.positiveColor);
    expect(minus.style.borderColor).toBe(D.value.negativeColor);
    expect(plus.style.borderWidth).toBe(2);
    expect(plus.borderBySign).toBe(true);
    expect(plus.style.fillColor).toBe(D.fillColor);
    expect(minus.labels.value).toBe("-3");
  });

  it("without sign colors every element keeps its own color", () => {
    const [plus] = buildScenarioDrawables(markers, scenarioLabelPlan(markers), withValue({}));
    expect(plus.borderBySign).toBe(false);
    expect(plus.style.borderColor).toBe(resolveScenarioStyle(withValue({}), 0).borderColor);
    expect(plus.colors).toEqual(scenarioElementColors(D, plus.style, "positive"));
  });

  it("each sign-colored element gets the color of the event's sign, the others stay", () => {
    const all = withValue({ signColored: by(...SCENARIO_SIGN_TARGETS) });
    const [plus, minus] = buildScenarioDrawables(markers, scenarioLabelPlan(markers), all);
    for (const target of SCENARIO_SIGN_TARGETS) {
      expect(plus.colors[target], target).toBe(D.value.positiveColor);
      expect(minus.colors[target], target).toBe(D.value.negativeColor);
    }
    expect([plus.style.fillColor, plus.style.borderColor, plus.style.pictogramColor]).toEqual([D.value.positiveColor, D.value.positiveColor, D.value.positiveColor]);
    const some = buildScenarioDrawables(markers, scenarioLabelPlan(markers), withValue({ signColored: by("valueText", "repeatPlateFill") }))[1];
    expect(some.colors.valueText).toBe(D.value.negativeColor);
    expect(some.colors.repeatPlateFill).toBe(D.value.negativeColor);
    expect(some.colors.valuePlateFill).toBe(D.value.fillColor);
    expect(some.colors.repeatPlateBorder).toBe(D.repeat.borderColor);
    expect(some.style.fillColor).toBe(D.fillColor);
  });

  it("a hidden single sign hides it in the text only: the sign colors stay", () => {
    const hidden = withValue({ signColored: by("markerBorder"), hideSingleSign: true });
    const same = markers.map((marker) => ({ ...marker, delta: Math.abs(marker.delta) }));
    const [first] = buildScenarioDrawables(same, scenarioLabelPlan(same), hidden);
    expect(first.labels.signed).toBe(false);
    expect(first.style.borderColor).toBe(D.value.positiveColor);
    expect(first.borderBySign).toBe(true);
  });

  it("footprints cover fill, border and gap and scale as a whole", () => {
    const drawables = buildScenarioDrawables(markers, scenarioLabelPlan(markers), settings);
    expect(scenarioFootprintRadius(drawables[0])).toBe(drawables[0].style.size / 2 + 2 + drawables[0].style.gapWidth);
    const [footprint] = footprintsOfEvents(drawables, markers);
    expect(footprint.outsetScales).toBe(true);
    expect(footprint.outset).toBe(2 + drawables[0].style.gapWidth);
  });
});

describe("per-variable marker group", () => {
  const settingsOf = (variableOverrides: ScenarioNodeEventSettings["variableOverrides"], value: Partial<typeof D.value> = {}) =>
    ({ ...DEFAULT_VECTOR_BY_WALLS_SETTINGS, scenarioNodeEvents: { ...D, borderWidth: 2, gapWidth: 3, variableOverrides, value: { ...D.value, ...value } } });

  it("the gap ring is common: a variable's own gap width is ignored", () => {
    const settings = settingsOf({ "1": { fillColor: 0x112233, gapWidth: 9 } as never });
    expect(resolveScenarioStyle(settings, 1).gapWidth).toBe(3);
    expect(resolveScenarioStyle(settings, 1).fillColor).toBe(0x112233);
    expect(resolveScenarioStyle(settings, 0).gapWidth).toBe(3);
    const read = validateScenarioNodeEventSettings({ variableOverrides: { "1": { gapWidth: 9, fillColor: 0x112233 } } }, "p", D);
    expect(read.variableOverrides["1"]).toEqual({ fillColor: 0x112233 });
    expect(SCENARIO_MARKER_FIELDS).not.toContain("gapWidth");
  });

  it("a variable decides on its own whether the sign colors a marker color; absent, it follows the common list", () => {
    const common = settingsOf({}, { signColored: by("markerFill", "valueText") }).scenarioNodeEvents;
    expect(scenarioVariableSignColored(common, 1)).toEqual(by("markerFill", "valueText"));
    const decided = settingsOf({ "1": { signColored: { markerFill: false, pictogram: true } } }, { signColored: by("markerFill", "valueText") }).scenarioNodeEvents;
    expect(scenarioVariableSignColored(decided, 1)).toEqual(by("pictogram", "valueText"));
    expect(scenarioVariableSignColored(decided, 2)).toEqual(by("markerFill", "valueText"));
    // A variable decides on the colors of the labels as well.
    expect(scenarioVariableSignColored(settingsOf({ "1": { signColored: { markerBorder: true } } }).scenarioNodeEvents, 1)).toEqual(by("markerBorder"));
  });

  it("the drawables of a variable take its own decision: its own color where the common group is by sign, the sign's where it is not", () => {
    const markers = [{ ...event(1, 0, 2), pos: [0, 0] as [number, number] }, { ...event(2, 1, 2), pos: [0, 0] as [number, number] }];
    const plan = scenarioLabelPlan(markers);
    const own = 0x123456;
    const [first, second] = buildScenarioDrawables(markers, plan, settingsOf({ "1": { fillColor: own, signColored: { markerFill: false, markerBorder: true } } }, { signColored: by("markerFill") }));
    expect(first.style.fillColor).toBe(D.value.positiveColor);
    expect(first.borderBySign).toBe(false);
    expect(second.style.fillColor).toBe(own);
    expect(second.style.borderColor).toBe(D.value.positiveColor);
    expect(second.borderBySign).toBe(true);
  });

  it("the sign of a variable shown only by its own sign-colored element is not undetermined, a variable without one is", () => {
    const events = [event(1, 0, 2), event(2, 0, -1), event(3, 1, 2), event(4, 1, -1)];
    const settings = settingsOf({ "1": { signColored: { markerFill: true } } }, { signInText: false, signColored: [] });
    const colors = buildColorVisibility({ nodes: [], edges: [], floors: [], hasGlues: false, scenarioVariableCount: 2 } as never, settings);
    const warned = computeScenarioWarnings(events, new Set([1, 2, 3, 4]), settings, colors).find((w) => w.id === "scenario_sign_undetermined");
    expect(warned?.nodes).toEqual([1, 2]);
  });

  it("variables that differ only in whether the sign colors a marker color are told apart", () => {
    const events = [event(1, 0, 2), event(2, 1, 2)];
    const warned = (variableOverrides: ScenarioNodeEventSettings["variableOverrides"]) => {
      const settings = settingsOf(variableOverrides);
      const colors = buildColorVisibility({ nodes: [], edges: [], floors: [], hasGlues: false, scenarioVariableCount: 2 } as never, settings);
      return computeScenarioWarnings(events, new Set([1, 2]), settings, colors).some((w) => w.id === "scenario_markers_indistinguishable");
    };
    expect(warned({})).toBe(true);
    expect(warned({ "1": { signColored: { markerFill: true } } })).toBe(false);
  });

  it("the sign colors' rows exist while some variable colors an element by the sign, whatever the common group says", () => {
    const active = (variableOverrides: object, signColored: string[] = []) =>
      isPathActive("scenarioNodeEvents.value.positiveColor" as never, "walls", { hasScenarioVariables: true } as never, { scenarioNodeEvents: { ...D, variableOverrides, value: { ...D.value, signColored } } } as never);
    expect(active({})).toBe(false);
    expect(active({ "1": { signColored: { markerFill: true } } })).toBe(true);
    expect(active({ "1": { signColored: { markerFill: false } } })).toBe(false);
    expect(active({ "1": { signColored: { markerFill: false } } }, ["markerFill"])).toBe(true);
  });

  it("is read from a saved project: known targets (all eight elements) with boolean decisions only", () => {
    const read = validateScenarioNodeEventSettings({ variableOverrides: { "1": { signColored: { markerFill: true, pictogram: "yes", valueText: true, markerBorder: false } }, "2": { signColored: 5 } } }, "p", D);
    expect(read.variableOverrides["1"]).toEqual({ signColored: { markerFill: true, markerBorder: false, valueText: true } });
    expect(read.variableOverrides["2"]).toBeUndefined();
  });
});

describe("per-variable label overrides", () => {
  const settingsOf = (variableOverrides: ScenarioNodeEventSettings["variableOverrides"], patch: Partial<ScenarioNodeEventSettings> = {}) =>
    ({ ...DEFAULT_VECTOR_BY_WALLS_SETTINGS, scenarioNodeEvents: { ...D, ...patch, variableOverrides } });

  it("a variable's override of a label field wins and the other variables keep the common label", () => {
    const settings = settingsOf({ "1": { value: { textSize: 21, position: "center" }, repeat: { fillColor: 0x445566 } } });
    const look = resolveScenarioVariable(settings, 1);
    expect(look.value.textSize).toBe(21);
    expect(look.value.position).toBe("center");
    expect(look.repeat.fillColor).toBe(0x445566);
    expect(look.value.enabled).toBe(D.value.enabled);
    const other = resolveScenarioVariable(settings, 0);
    expect(other.value).toEqual(D.value);
    expect(other.repeat).toEqual(D.repeat);
  });

  it("the repeatability label follows the variable's own value label through the enabled links", () => {
    const settings = settingsOf({ "1": { value: { textSize: 21 } } });
    expect(resolveScenarioVariable(settings, 1).repeat.textSize).toBe(21);
    expect(resolveScenarioVariable(settings, 0).repeat.textSize).toBe(D.repeat.textSize);
    const unlinked = { ...settings, links: settings.links.map((link) => (link.target === "scenarioNodeEvents.repeat.textSize" ? { ...link, enabled: false } : link)) };
    expect(resolveScenarioVariable(unlinked, 1).repeat.textSize).toBe(D.repeat.textSize);
  });

  it("the resolved value label carries the variable's own sign decisions, the drawables its own labels", () => {
    const settings = settingsOf({ "1": { value: { position: "top_left" }, signColored: { valueText: true } } });
    expect(resolveScenarioVariable(settings, 1).value.signColored).toEqual(by("valueText"));
    expect(resolveScenarioVariable(settings, 0).value.signColored).toEqual(D.value.signColored);
    const markers = [{ ...event(1, 0, 2), pos: [0, 0] as [number, number] }, { ...event(2, 1, 2), pos: [0, 0] as [number, number] }];
    const [first, second] = buildScenarioDrawables(markers, scenarioLabelPlan(markers), settings);
    expect(first.valueLabel.position).toBe(D.value.position);
    expect(second.valueLabel.position).toBe("top_left");
    expect(second.colors.valueText).toBe(D.value.positiveColor);
  });

  it("adding an override puts a field in, removing it takes the field, its group and the sign decision out", () => {
    const added = withScenarioOverride(withScenarioOverride(undefined, "value.fillColor", 0x112233), "borderWidth", 3);
    expect(added).toEqual({ borderWidth: 3, value: { fillColor: 0x112233 } });
    expect(overriddenScenarioFields(added)).toEqual(["borderWidth", "value.fillColor"]);
    const decided = { ...added, signColored: { valuePlateFill: true, markerFill: false } };
    expect(withoutScenarioOverride(decided, "value.fillColor")).toEqual({ borderWidth: 3, signColored: { markerFill: false } });
    expect(withoutScenarioOverride({ borderWidth: 3 }, "borderWidth")).toEqual({});
    expect(SCENARIO_OVERRIDE_FIELDS).toContain("repeat.skew");
    expect(SCENARIO_OVERRIDE_FIELDS).not.toContain("value.enabled");
  });

  it("a saved project's label overrides keep the present fields of the overridable ones only", () => {
    const read = validateScenarioNodeEventSettings({
      variableOverrides: { "1": { value: { textSize: 11, enabled: false, position: "center" }, repeat: { fillColor: 0x445566, bogus: 1 }, "x": 1 }, "2": { value: { enabled: false } } },
    }, "p", D);
    expect(read.variableOverrides["1"]).toEqual({ value: { textSize: 11, position: "center" }, repeat: { fillColor: 0x445566 } });
    expect(read.variableOverrides["2"]).toBeUndefined();
  });

  it("the overlap of the two labels is judged per variable", () => {
    const settings = settingsOf({ "1": { repeat: { position: "center" }, value: { position: "center" } } }, { repeat: { ...D.repeat, position: "top_left" }, value: { ...D.value, position: "bottom_right" }, size: 40 });
    const events = [event(1, 0, 2, true), event(2, 1, 2, true)];
    const colors = buildColorVisibility({ nodes: [], edges: [], floors: [], hasGlues: false, scenarioVariableCount: 2 } as never, settings);
    const overlap = computeScenarioWarnings(events, new Set([1, 2]), settings, colors).find((w) => w.id === "scenario_labels_overlap");
    expect(overlap?.nodes).toEqual([2]);
  });
});

describe("sign-colored elements", () => {
  const style = { fillColor: 0x111111, borderColor: 0x222222, pictogramColor: 0x333333 };
  const progress = (signColored: ScenarioSignTarget[], value: Partial<typeof D.value> = {}) =>
    ({ value: { ...D.value, signColored, positiveColor: 0xaa0000, negativeColor: 0x00bb00, ...value }, repeat: D.repeat });
  const view = (patch: Partial<SignTargetView> = {}): SignTargetView => ({
    showBody: true, borderWidth: 2, pictogram: "key", pictogramSize: 10,
    value: { enabled: true, backgroundShape: "capsule", borderWidth: 1 }, repeat: { enabled: true, backgroundShape: "capsule", borderWidth: 1 }, ...patch,
  });
  const labels = { value: "+2", repeat: null as string | null };

  it("only the listed targets take the sign's color, each its own sign's", () => {
    const colors = scenarioElementColors(progress(by("markerFill", "valuePlateBorder")), style, "negative");
    expect(colors).toMatchObject({ markerFill: 0x00bb00, valuePlateBorder: 0x00bb00, markerBorder: 0x222222, pictogram: 0x333333, valueText: D.value.textColor, repeatPlateFill: D.repeat.fillColor });
    expect(scenarioElementColors(progress(by("markerFill")), style, "positive").markerFill).toBe(0xaa0000);
    expect(scenarioElementColors(progress([]), style, "positive")).toEqual({
      markerFill: 0x111111, markerBorder: 0x222222, pictogram: 0x333333, valueText: D.value.textColor,
      valuePlateFill: D.value.fillColor, valuePlateBorder: D.value.borderColor, repeatPlateFill: D.repeat.fillColor, repeatPlateBorder: D.repeat.borderColor,
    });
  });

  it("an element is drawn only while what it needs is on", () => {
    const drawn = (target: ScenarioSignTarget, patch?: Partial<SignTargetView>) => isSignTargetDrawn(target, view(patch));
    for (const target of SCENARIO_SIGN_TARGETS) expect(drawn(target), target).toBe(true);
    expect(drawn("markerFill", { showBody: false })).toBe(false);
    expect(drawn("markerBorder", { showBody: false })).toBe(true);
    expect(drawn("markerBorder", { borderWidth: 0 })).toBe(false);
    expect(drawn("pictogram", { pictogram: "none" })).toBe(false);
    expect(drawn("pictogram", { pictogramSize: 0 })).toBe(false);
    const hiddenValue = { value: { enabled: false, backgroundShape: "capsule" as const, borderWidth: 1 } };
    for (const target of ["valueText", "valuePlateFill", "valuePlateBorder"] as const) expect(drawn(target, hiddenValue), target).toBe(false);
    expect(drawn("valueText", { value: { enabled: true, backgroundShape: "none", borderWidth: 1 } })).toBe(true);
    expect(drawn("valuePlateFill", { value: { enabled: true, backgroundShape: "none", borderWidth: 1 } })).toBe(false);
    expect(drawn("valuePlateBorder", { value: { enabled: true, backgroundShape: "capsule", borderWidth: 0 } })).toBe(false);
    expect(drawn("repeatPlateFill", { repeat: { enabled: false, backgroundShape: "capsule", borderWidth: 1 } })).toBe(false);
    expect(drawn("repeatPlateBorder", { repeat: { enabled: true, backgroundShape: "capsule", borderWidth: 0 } })).toBe(false);
  });

  it("the sign reaches the viewer through a color only when a colored element is drawn and the two colors differ", () => {
    const shown = (signColored: ScenarioSignTarget[], patch?: Partial<SignTargetView>, text = labels, value: Partial<typeof D.value> = {}) =>
      isSignShownByColor(progress(signColored, value), view(patch), text);
    expect(shown([])).toBe(false);
    expect(shown(by("markerFill"))).toBe(true);
    expect(shown(by("markerFill"), { showBody: false })).toBe(false);
    expect(shown(by("markerFill", "markerBorder"), { showBody: false })).toBe(true);
    expect(shown(by("markerBorder"), { borderWidth: 0 })).toBe(false);
    expect(shown(by("markerFill"), undefined, labels, { positiveColor: 0xaa0000, negativeColor: 0xaa0000 })).toBe(false);
  });

  it("a label's element counts only for an event that has that label", () => {
    const shown = (target: ScenarioSignTarget, text: { value: string | null; repeat: string | null }) => isSignShownByColor(progress(by(target)), view(), text);
    expect(shown("valueText", { value: "+2", repeat: null })).toBe(true);
    expect(shown("valueText", { value: null, repeat: "∞" })).toBe(false);
    expect(shown("repeatPlateFill", { value: "+2", repeat: null })).toBe(false);
    expect(shown("repeatPlateFill", { value: "+2", repeat: "∞" })).toBe(true);
  });
});

describe("pictograms", () => {
  it("path data is spelled out command by command: extra argument sets of a moveto become linetos (the stray lines of the package icon)", () => {
    expect(explicitPathData("M3.29 7 12 12l8.71-5")).toBe("M3.29 7L12 12l8.71 -5");
    expect(explicitPathData("m7.5 4.27 9 5.15")).toBe("m7.5 4.27l9 5.15");
    expect(explicitPathData("M11 21.73a2 2 0 0 0 2 0l7-4z")).toBe("M11 21.73a2 2 0 0 0 2 0l7 -4z");
    expect(explicitPathData("M12 22V12")).toBe("M12 22V12");
    expect(explicitPathData("M4 4h2 3")).toBe("M4 4h2h3");
  });

  it("no pictogram path leaves a command with more than one argument set", () => {
    for (const id of SCENARIO_PICTOGRAMS.filter((p) => p !== "none")) {
      const svg = pictogramSvg(id, 0x336699)!;
      for (const [, d] of svg.matchAll(/ d="([^"]*)"/g)) {
        for (const [, letter, rest] of d.matchAll(/([a-zA-Z])([^a-zA-Z]*)/g)) {
          const count = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 }[letter.toUpperCase() as "M"];
          const numbers = rest.match(/-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) ?? [];
          expect(numbers.length, `${id}: ${letter}${rest}`).toBe(count);
        }
      }
    }
  });

  it("a filled pictogram fills its shapes with the color, an unfilled one leaves them empty", () => {
    expect(pictogramSvg("key", 0x336699)).toContain('fill="none"');
    expect(pictogramSvg("key", 0x336699, true)).not.toContain('fill="none"');
    expect(pictogramSvg("key", 0x336699, true)).toContain('fill="#336699"');
  });

  it("an unfilled pictogram is stroked with the given line width, a filled one keeps the default width", () => {
    expect(pictogramSvg("key", 0x336699, false, 3.5)).toContain('stroke-width="3.5"');
    expect(pictogramSvg("key", 0x336699, false, 3.5)).not.toContain('stroke-width="2"');
    expect(pictogramSvg("key", 0x336699, true, 3.5)).toContain('stroke-width="2"');
    expect(pictogramSvg("key", 0x336699)).toContain('stroke-width="2"');
  });

  it("the line width row is active only for a stroked, chosen icon", () => {
    const active = (patch: Partial<typeof D>) => isPathActive("scenarioNodeEvents.pictogramStrokeWidth", "walls", { hasScenarioVariables: true } as never, { scenarioNodeEvents: { ...D, ...patch } } as never);
    expect(active({ pictogram: "none" })).toBe(false);
    expect(active({ pictogram: "key", pictogramFilled: true })).toBe(false);
    expect(active({ pictogram: "key", pictogramFilled: false })).toBe(true);
  });

  it("every pictogram but none has SVG source in the given color", () => {
    expect(pictogramSvg("none", 0)).toBeNull();
    for (const id of SCENARIO_PICTOGRAMS.filter((p) => p !== "none")) {
      expect(pictogramSvg(id, 0x336699), id).toContain("#336699");
    }
  });

  it("no pictogram leaves currentColor or repeats an attribute on an element (the Pixi SVG parser cannot read them)", () => {
    for (const id of SCENARIO_PICTOGRAMS.filter((p) => p !== "none")) {
      for (const filled of [false, true]) {
        const svg = pictogramSvg(id, 0x336699, filled)!;
        expect(svg, id).not.toContain("currentColor");
        for (const element of svg.match(/<(?!svg)[^>]*>/g) ?? []) {
          const names = [...element.matchAll(/\s([\w-]+)="/g)].map((match) => match[1]);
          expect(new Set(names).size, `${id}: ${element}`).toBe(names.length);
        }
      }
    }
  });
});

describe("computeScenarioWarnings", () => {
  const settingsWith = (patch: Partial<VectorByWallsSettings["scenarioNodeEvents"]>): VectorByWallsSettings => ({
    ...DEFAULT_VECTOR_BY_WALLS_SETTINGS, scenarioNodeEvents: { ...D, ...patch },
  });
  const colorsOf = (settings: VectorByWallsSettings) =>
    buildColorVisibility({ nodes: [], edges: [], floors: [], hasGlues: false, scenarioVariableCount: 2 } as never, settings);
  const run = (events: ScenarioNodeEvent[], settings: VectorByWallsSettings, floorNodes: number[] = events.map((e) => e.nodeId)) =>
    computeScenarioWarnings(events, new Set(floorNodes), settings, colorsOf(settings));
  const ids = (warnings: { id: string }[]) => warnings.map((w) => w.id);
  const mixed = [event(1, 0, 2), event(2, 0, -1)];

  const computeScenarioWarningsOf = (events: ScenarioNodeEvent[], settings: VectorByWallsSettings) => run(events, settings);

  it("a hidden label raises no label warnings", () => {
    const repeating = [event(1, 0, 2, true), event(2, 0, -1, true)];
    const fillEqText = (patch: Partial<VectorByWallsSettings["scenarioNodeEvents"]>) => ids(run(repeating, settingsWith({ value: { ...D.value, textColor: D.value.fillColor }, repeat: { ...D.repeat, textColor: D.repeat.fillColor }, ...patch })));
    expect(fillEqText({})).toEqual(expect.arrayContaining(["scenario_value_low_contrast", "scenario_repeat_low_contrast"]));
    const hidden = fillEqText({ value: { ...D.value, textColor: D.value.fillColor, enabled: false }, repeat: { ...D.repeat, textColor: D.repeat.fillColor, enabled: false } });
    expect(hidden).not.toContain("scenario_value_low_contrast");
    expect(hidden).not.toContain("scenario_repeat_low_contrast");
  });
  it("no events, no warnings", () => {
    expect(run([], settingsWith({}))).toEqual([]);
  });

  it("labels at the same position overlap, at distant positions they do not", () => {
    const repeatable = [event(1, 0, 2, true)];
    const same = settingsWith({ repeat: { ...D.repeat, position: D.value.position } });
    expect(ids(run(repeatable, same))).toContain("scenario_labels_overlap");
    const apart = settingsWith({ repeat: { ...D.repeat, position: "top_left" }, value: { ...D.value, position: "bottom_right" }, size: 40 });
    expect(ids(run(repeatable, apart))).not.toContain("scenario_labels_overlap");
    expect(ids(run([event(1, 0, 2)], same))).not.toContain("scenario_labels_overlap");
  });

  it("the labels overlap when their texts do, not when only their plates do", () => {
    const repeatable = [event(1, 0, 2, true)];
    const wide = { backgroundShape: "capsule" as const, autoWidth: false, width: 80, height: 30, textSize: 6 };
    const apartTexts = settingsWith({ value: { ...D.value, ...wide, position: "top_left" }, repeat: { ...D.repeat, ...wide, position: "top_right" } });
    expect(ids(run(repeatable, apartTexts))).not.toContain("scenario_labels_overlap");
    // The same plates at the same place overlap, texts included.
    const sameSpot = settingsWith({ value: { ...D.value, ...wide, position: "top_left" }, repeat: { ...D.repeat, ...wide, position: "top_left" } });
    expect(ids(run(repeatable, sameSpot))).toContain("scenario_labels_overlap");
  });

  it("variables with the same marker style are indistinguishable, whatever their events say; a variable's own look tells them apart", () => {
    const warnedNodes = (events: ScenarioNodeEvent[], settings: VectorByWallsSettings) => run(events, settings).find((w) => w.id === "scenario_markers_indistinguishable")?.nodes;
    const twoVariables = [event(1, 0, 2), event(2, 1, 2)];
    expect(warnedNodes(twoVariables, settingsWith({}))).toEqual([1, 2]);
    // The labels are common to all variables, so different values do not help.
    expect(warnedNodes([event(1, 0, 2), event(2, 1, -3, true)], settingsWith({}))).toEqual([1, 2]);
    expect(warnedNodes(twoVariables, settingsWith({ variableOverrides: { "1": { fillColor: 0x112233 } } }))).toBeUndefined();
    expect(warnedNodes(twoVariables, settingsWith({ variableOverrides: { "1": { shape: "square" } } }))).toBeUndefined();
    // One variable never clashes with itself.
    expect(warnedNodes([event(1, 0, 2), event(2, 0, 3)], settingsWith({}))).toBeUndefined();
    expect(warnedNodes([event(1, 0, 2), event(2, 0, 2)], settingsWith({}))).toBeUndefined();
  });

  it("a label larger than its plate overflows; a label without a plate never does", () => {
    expect(ids(run(mixed, settingsWith({ value: { ...D.value, backgroundShape: "capsule", textSize: 40 } })))).toContain("scenario_label_overflow");
    expect(ids(run(mixed, settingsWith({ value: { ...D.value, backgroundShape: "capsule", textSize: 6 } })))).not.toContain("scenario_label_overflow");
    expect(ids(run(mixed, settingsWith({ value: { ...D.value, backgroundShape: "none", textSize: 40 } })))).not.toContain("scenario_label_overflow");
  });

  it("warns only for the nodes of the judged floor", () => {
    const warned = run([event(1, 0, 2), event(2, 1, 2)], settingsWith({}), [2]);
    expect(warned.find((w) => w.id === "scenario_markers_indistinguishable")?.nodes).toEqual([2]);
  });

  it("a marker without a border is judged against the floor, with one against its border, and the border against the floor", () => {
    const floor = DEFAULT_VECTOR_BY_WALLS_SETTINGS.floorColor;
    const warned = (patch: Parameters<typeof settingsWith>[0]) => ids(run(mixed, settingsWith(patch)));
    const noBorder = warned({ fillColor: floor, borderWidth: 0 });
    expect(noBorder).toContain("scenario_marker_low_contrast");
    expect(noBorder).not.toContain("scenario_marker_border_low_contrast");
    expect(noBorder).not.toContain("scenario_border_floor_low_contrast");
    const bordered = warned({ fillColor: floor, borderColor: floor, borderWidth: 2 });
    expect(bordered).not.toContain("scenario_marker_low_contrast");
    expect(bordered).toContain("scenario_marker_border_low_contrast");
    expect(bordered).toContain("scenario_border_floor_low_contrast");
    const fillOnly = warned({ fillColor: 0x336699, borderColor: 0x336699, borderWidth: 2 });
    expect(fillOnly).toContain("scenario_marker_border_low_contrast");
    expect(fillOnly).not.toContain("scenario_border_floor_low_contrast");
    const borderOnly = warned({ fillColor: 0x336699, borderColor: floor, borderWidth: 2 });
    expect(borderOnly).not.toContain("scenario_marker_border_low_contrast");
    expect(borderOnly).toContain("scenario_border_floor_low_contrast");
    // Without the body there is no fill to judge.
    const noBody = warned({ showBody: false, pictogram: "key", fillColor: floor, borderColor: floor, borderWidth: 2 });
    expect(noBody).not.toContain("scenario_marker_border_low_contrast");
    expect(noBody).not.toContain("scenario_border_floor_low_contrast");
  });

  it("a sign-colored border is judged by the sign's colors instead of its own: against the marker fill and against the floor", () => {
    const floor = DEFAULT_VECTOR_BY_WALLS_SETTINGS.floorColor;
    const fill = D.fillColor;
    const warned = (patch: Partial<typeof D.value>, rest: Parameters<typeof settingsWith>[0] = {}) =>
      ids(run(mixed, settingsWith({ borderWidth: 2, borderColor: floor, fillColor: fill, ...rest, value: { ...D.value, signColored: by("markerBorder"), hideSingleSign: false, ...patch } })));
    const onFloor = warned({ positiveColor: floor, negativeColor: floor });
    expect(onFloor).toContain("scenario_border_floor_low_contrast");
    expect(onFloor).not.toContain("scenario_marker_border_low_contrast");
    expect(onFloor).not.toContain("scenario_marker_low_contrast");
    const onFill = warned({ positiveColor: fill, negativeColor: fill });
    expect(onFill).toContain("scenario_marker_border_low_contrast");
    expect(onFill).not.toContain("scenario_border_floor_low_contrast");
    // Each sign's color is judged: one bad color is enough.
    expect(warned({ positiveColor: 0x336699, negativeColor: floor })).toContain("scenario_border_floor_low_contrast");
    // The border's own color (the floor's) is not what is drawn.
    expect(warned({ positiveColor: 0x336699, negativeColor: 0x336699 })).not.toContain("scenario_border_floor_low_contrast");
    // Without the body the sign ring still meets the floor.
    expect(warned({ positiveColor: floor, negativeColor: floor }, { showBody: false, pictogram: "key" })).toContain("scenario_border_floor_low_contrast");
    // A hidden value does not touch the marker's sign colors.
    expect(warned({ enabled: false, positiveColor: floor, negativeColor: floor })).toContain("scenario_border_floor_low_contrast");
  });

  it("sign-colored fill, icon and label elements are judged by the sign's colors too", () => {
    const floor = DEFAULT_VECTOR_BY_WALLS_SETTINGS.floorColor;
    const fillByFloor = ids(run(mixed, settingsWith({ borderWidth: 0, value: { ...D.value, signColored: by("markerFill"), positiveColor: floor, negativeColor: floor } })));
    expect(fillByFloor).toContain("scenario_marker_low_contrast");
    const iconOnFill = ids(run(mixed, settingsWith({ pictogram: "key", pictogramColor: 0xffffff, value: { ...D.value, signColored: by("pictogram"), positiveColor: D.fillColor, negativeColor: D.fillColor } })));
    expect(iconOnFill).toContain("scenario_pictogram_low_contrast");
    // The value's text by sign against its own plate: only the event whose sign color equals the plate warns.
    const plate = 0x112233;
    const textBySign = computeScenarioWarningsOf(mixed, settingsWith({ value: { ...D.value, signColored: by("valueText"), fillColor: plate, positiveColor: plate, negativeColor: 0xfedcba } }));
    expect(textBySign.find((w) => w.id === "scenario_value_low_contrast")?.nodes).toEqual([1]);
    // The plate by sign against its own text color.
    const plateBySign = computeScenarioWarningsOf(mixed, settingsWith({ value: { ...D.value, signColored: by("valuePlateFill"), textColor: 0x112233, positiveColor: 0x112233, negativeColor: 0xfedcba } }));
    expect(plateBySign.find((w) => w.id === "scenario_value_low_contrast")?.nodes).toEqual([1]);
  });

  it("without the body the marker color is not judged, the icon, the sign border and the labels sit on the floor", () => {
    const floor = DEFAULT_VECTOR_BY_WALLS_SETTINGS.floorColor;
    const hidden = settingsWith({ showBody: false, fillColor: floor, pictogram: "key", pictogramColor: floor });
    const warned = ids(run(mixed, hidden));
    expect(warned).not.toContain("scenario_marker_low_contrast");
    expect(warned).toContain("scenario_pictogram_floor_low_contrast");
    expect(warned).not.toContain("scenario_pictogram_low_contrast");
    expect(ids(run(mixed, settingsWith({ showBody: true, borderWidth: 0, fillColor: floor, pictogram: "key", pictogramColor: floor })))).toContain("scenario_marker_low_contrast");
  });

  it("warns about a marker with neither body nor icon, even with a sign-colored border", () => {
    const invisible = (patch: Parameters<typeof settingsWith>[0]) => ids(run(mixed, settingsWith(patch))).includes("scenario_marker_invisible");
    expect(invisible({ showBody: true })).toBe(false);
    expect(invisible({ showBody: false })).toBe(true);
    expect(invisible({ showBody: false, pictogram: "key" })).toBe(false);
    expect(invisible({ showBody: false, borderWidth: 2, value: { ...D.value, signColored: by("markerBorder"), hideSingleSign: false } })).toBe(true);
    expect(invisible({ showBody: false, borderWidth: 2, pictogram: "key", value: { ...D.value, signColored: by("markerBorder"), hideSingleSign: false } })).toBe(false);
  });

  it("labels of a marker without a body are anchored to the icon", () => {
    const style = { size: 20, showBody: false, pictogram: "key" as const, pictogramSize: 10 };
    expect(scenarioMarkerBoxRadius(style, 3, 1)).toBe(5);
    expect(scenarioMarkerBoxRadius({ ...style, pictogram: "none" }, 3, 1)).toBe(13);
    expect(scenarioMarkerBoxRadius({ ...style, showBody: true }, 3, 2)).toBe(26);
  });

  it("an icon close to the marker fill warns about the marker, one close to the floor (no body) about the floor", () => {
    const fill = D.fillColor;
    const onBody = ids(run(mixed, settingsWith({ pictogram: "key", pictogramColor: fill })));
    expect(onBody).toContain("scenario_pictogram_low_contrast");
    expect(onBody).not.toContain("scenario_pictogram_floor_low_contrast");
  });

  it("a label's text color close to its plate warns per label, without a plate about the floor", () => {
    const repeating = [event(1, 0, 2, true), event(2, 0, -1, true)];
    const floor = DEFAULT_VECTOR_BY_WALLS_SETTINGS.floorColor;
    const plated = (label: "value" | "repeat") => ({ ...D[label], backgroundShape: "capsule" as const, textColor: 0x123456, fillColor: 0x123456 });
    const both = ids(run(repeating, settingsWith({ value: { ...D.value, ...plated("value") }, repeat: { ...D.repeat, ...plated("repeat") } })));
    expect(both).toContain("scenario_value_low_contrast");
    expect(both).not.toContain("scenario_value_floor_low_contrast");
    expect(both).toContain("scenario_repeat_low_contrast");
    const repeatOnly = ids(run(repeating, settingsWith({ value: { ...D.value, textColor: 0x123456, fillColor: 0xffffff }, repeat: { ...D.repeat, ...plated("repeat") } })));
    expect(repeatOnly).not.toContain("scenario_value_low_contrast");
    expect(repeatOnly).toContain("scenario_repeat_low_contrast");
    const plateless = ids(run(repeating, settingsWith({
      value: { ...D.value, backgroundShape: "none", textColor: floor }, repeat: { ...D.repeat, backgroundShape: "none", textColor: floor },
    })));
    expect(plateless).toContain("scenario_value_floor_low_contrast");
    expect(plateless).toContain("scenario_repeat_floor_low_contrast");
    expect(plateless).not.toContain("scenario_value_low_contrast");
    expect(plateless).not.toContain("scenario_repeat_low_contrast");
  });

  describe("the text of a label without a plate is compared with what is under it", () => {
    type Backdrop = "floor" | "marker" | "pictogram";
    const floor = DEFAULT_VECTOR_BY_WALLS_SETTINGS.floorColor;
    const luma = (c: number) => ((c >> 16) & 255) * 0.299 + ((c >> 8) & 255) * 0.587 + (c & 255) * 0.114;
    // A text color far from the floor, so only a backdrop set to the text's own color is close to it.
    const far = luma(floor) > 127 ? 0x000000 : 0xffffff;
    const repeating = [event(1, 0, 2, true), event(2, 0, -1, true)];
    /** The backdrops the label's text raises a warning against, each tried by being given the text's own color while the others get the floor's. */
    const warnedBackdrops = (label: "value" | "repeat", spot: { position: string; showBody: boolean; pictogram: "none" | "key"; pictogramFilled: boolean }): Backdrop[] =>
      (["floor", "marker", "pictogram"] as const).filter((backdrop) => {
        const text = backdrop === "floor" ? floor : far;
        const settings = settingsWith({
          showBody: spot.showBody, pictogram: spot.pictogram, pictogramFilled: spot.pictogramFilled,
          fillColor: backdrop === "marker" ? text : floor, pictogramColor: backdrop === "pictogram" ? text : floor,
          [label]: { ...D[label], backgroundShape: "none", position: spot.position, textColor: text },
        });
        return ids(run(repeating, settings)).includes(`scenario_${label}_${backdrop}_low_contrast` as never);
      });
    const key = { pictogram: "key" as const };

    it("off the center the text is on the floor, whatever the marker is", () => {
      for (const label of ["value", "repeat"] as const) {
        expect(warnedBackdrops(label, { position: "top_left", showBody: true, ...key, pictogramFilled: false }), label).toEqual(["floor"]);
        expect(warnedBackdrops(label, { position: "bottom_right", showBody: false, pictogram: "none", pictogramFilled: false }), label).toEqual(["floor"]);
      }
    });

    it("on the center: the fill under a shown body, the icon's color when it is filled or there is no body, the floor when nothing covers it", () => {
      for (const label of ["value", "repeat"] as const) {
        const at = (showBody: boolean, pictogram: "none" | "key", pictogramFilled: boolean) => warnedBackdrops(label, { position: "center", showBody, pictogram, pictogramFilled });
        expect(at(true, "none", false), label).toEqual(["marker"]);
        expect(at(true, "key", false), label).toEqual(["marker", "pictogram"]);
        expect(at(true, "key", true), label).toEqual(["pictogram"]);
        expect(at(false, "none", false), label).toEqual(["floor"]);
        expect(at(false, "key", false), label).toEqual(["floor", "pictogram"]);
        expect(at(false, "key", true), label).toEqual(["pictogram"]);
      }
    });

    it("with a plate only the text and the plate are compared", () => {
      const settings = settingsWith({
        fillColor: far, pictogramColor: far, pictogram: "key",
        value: { ...D.value, backgroundShape: "capsule", position: "center", textColor: far, fillColor: floor },
      });
      const warned = ids(run(repeating, settings));
      for (const backdrop of ["floor", "marker", "pictogram"]) expect(warned).not.toContain(`scenario_value_${backdrop}_low_contrast`);
    });
  });

  it("a marker color equal to the floor warns", () => {
    const floor = DEFAULT_VECTOR_BY_WALLS_SETTINGS.floorColor;
    expect(ids(run(mixed, settingsWith({ fillColor: floor, borderWidth: 0 })))).toContain("scenario_marker_low_contrast");
  });
});

describe("repeat label defaults", () => {
  it("repeats the value label's text and plate, and follows it through enabled links", () => {
    const { value, repeat } = DEFAULT_VECTOR_BY_WALLS_SETTINGS.scenarioNodeEvents;
    const shared = ["textColor", "textFont", "textSize", "textMargin", "backgroundShape", "autoWidth", "width", "height", "cornerRadius", "skew", "gap", "borderWidth", "fillColor", "borderColor"] as const;
    for (const field of shared) {
      expect(repeat[field], field).toEqual(value[field]);
      const link = DEFAULT_VECTOR_BY_WALLS_SETTINGS.links.find((l) => l.target === `scenarioNodeEvents.repeat.${field}`);
      expect(link?.source, field).toBe(`scenarioNodeEvents.value.${field}`);
      expect(link?.enabled, field).toBe(true);
    }
    expect(repeat.position).not.toBe(value.position);
  });
});

describe("label plate auto width", () => {
  const plate: typeof D.value = { ...D.value, backgroundShape: "capsule", autoWidth: true, height: 12, textSize: 10 };
  const itemOf = (text: string, label: typeof plate): TextFitItem => ({
    text, font: plainLabelFont(label.textFont), shape: "square", plateSize: 0, plateWidth: label.width, plateHeight: label.height, plateShape: label.backgroundShape === "none" ? undefined : label.backgroundShape, plateSkew: label.skew, margin: label.textMargin,
  });

  it("the plate is the narrowest that holds the text, never narrower than it is high", () => {
    const widthOf = (text: string) => scenarioLabelPlateWidth(text, plate);
    expect(widthOf("+")).toBeGreaterThanOrEqual(plate.height);
    expect(widthOf("+12")).toBeGreaterThan(widthOf("+"));
    expect(widthOf("+123")).toBeGreaterThan(widthOf("+12"));
    for (const text of ["+", "-12", "+123"]) {
      const width = widthOf(text);
      expect(textOverflows({ ...itemOf(text, plate), plateWidth: width }, plate.textSize), text).toBe(false);
      if (width > plate.height) expect(textOverflows({ ...itemOf(text, plate), plateWidth: width - 1 }, plate.textSize), `${text} one px narrower`).toBe(true);
    }
  });

  it("without auto width, or without a plate, the configured width is kept", () => {
    expect(scenarioLabelPlateWidth("+123", { ...plate, autoWidth: false, width: 33 })).toBe(33);
    expect(scenarioLabelPlateWidth("+123", { ...plate, backgroundShape: "none", width: 33 })).toBe(33);
  });

  it("works for every plate shape and the frame carries the width through the marker scale", () => {
    for (const backgroundShape of ["rectangle", "parallelogram", "capsule"] as const) {
      const label = { ...plate, backgroundShape };
      const width = scenarioLabelPlateWidth("+12", label);
      expect(textOverflows({ ...itemOf("+12", label), plateWidth: width }, label.textSize), backgroundShape).toBe(false);
      expect(scenarioLabelFrame("+12", label, 2)).toEqual({ width: width * 2, height: label.height * 2 });
    }
  });

  it("a text the plate is too low for still keeps its margin horizontally: the width grows with the margin, the height's margin is given up", () => {
    const widthAt = (textMargin: number, backgroundShape: typeof plate.backgroundShape = "capsule") => {
      const label = { ...plate, backgroundShape, textMargin };
      return minFittingPlateWidth(itemOf("+12", label), label.textSize, label.height);
    };
    // Height 12, text size 10: a margin of 3 leaves no room by height, yet the plate still widens with the margin.
    for (const shape of ["capsule", "rectangle", "parallelogram"] as const) {
      expect(widthAt(3, shape), shape).toBeGreaterThanOrEqual(widthAt(2, shape));
      expect(widthAt(4, shape), shape).toBeGreaterThanOrEqual(widthAt(3, shape));
      expect(widthAt(6, shape), shape).toBeGreaterThan(widthAt(3, shape));
      expect(widthAt(3, shape), shape).toBeGreaterThan(widthAt(0, shape));
    }
    const low = { ...plate, height: 4, textSize: 40 };
    expect(minFittingPlateWidth(itemOf("+12", low), low.textSize, low.height)).toBeGreaterThan(low.height);
    // The width is exactly what scenarioLabelPlateWidth gives for the label.
    const label = { ...plate, textMargin: 3 };
    const width = scenarioLabelPlateWidth("+12", label);
    expect(widthAt(3)).toBe(width);
  });

  it("a text-size auto-fit with an unbounded width is limited by the height only", () => {
    const fit = (width: number) => maxFittingFontSize([{ ...itemOf("+123", plate), plateWidth: width }]);
    expect(fit(UNBOUNDED_PLATE_WIDTH)).toBe(fit(UNBOUNDED_PLATE_WIDTH * 2));
    expect(fit(UNBOUNDED_PLATE_WIDTH)!).toBeGreaterThan(fit(16)!);
  });

  it("an automatic width never overflows by width; a fixed narrow one does", () => {
    const events = [event(1, 0, 123)];
    const run = (value: typeof D.value) => {
      const settings = { ...DEFAULT_VECTOR_BY_WALLS_SETTINGS, scenarioNodeEvents: { ...D, value } } as VectorByWallsSettings;
      return computeScenarioWarnings(events, new Set([1]), settings, buildColorVisibility({ nodes: [], edges: [], floors: [], hasGlues: false, scenarioVariableCount: 2 } as never, settings)).map((w) => w.id);
    };
    expect(run({ ...D.value, autoWidth: true })).not.toContain("scenario_label_overflow");
    expect(run({ ...D.value, autoWidth: false, width: 16 })).toContain("scenario_label_overflow");
  });

  it("the width row is shown only while the width is not automatic", () => {
    const active = (path: string, patch: object) =>
      isPathActive(path as never, "walls", { hasScenarioVariables: true } as never, { scenarioNodeEvents: { ...D, value: { ...D.value, ...patch }, repeat: { ...D.repeat, ...patch } } } as never);
    for (const label of ["value", "repeat"]) {
      expect(active(`scenarioNodeEvents.${label}.width`, { autoWidth: true }), label).toBe(false);
      expect(active(`scenarioNodeEvents.${label}.width`, { autoWidth: false }), label).toBe(true);
      expect(active(`scenarioNodeEvents.${label}.autoWidth`, { autoWidth: true }), label).toBe(true);
      expect(active(`scenarioNodeEvents.${label}.autoWidth`, { backgroundShape: "none" }), label).toBe(false);
      expect(active(`scenarioNodeEvents.${label}.height`, { autoWidth: true }), label).toBe(true);
    }
  });

  it("is on by default and read from a saved project", () => {
    expect(D.value.autoWidth).toBe(true);
    expect(D.repeat.autoWidth).toBe(true);
    const read = validateScenarioNodeEventSettings({ value: { autoWidth: false }, repeat: { autoWidth: "yes" } }, "p", D);
    expect(read.value.autoWidth).toBe(false);
    expect(read.repeat.autoWidth).toBe(true);
  });
});

describe("sign indication", () => {
  const of = (variable: number, delta: number, repeatable = false) => ({ variable, delta, repeatable });

  it("the sign in text is independent of the sign colors", () => {
    const options = { signInText: true, hideSingleSign: false, hideSingleValue: false, showValue: true, showRepeat: true };
    const plan = scenarioLabelPlan([of(0, 2), of(0, -2)]);
    expect(scenarioMarkerLabels(of(0, -2), plan, options)).toMatchObject({ value: "-2", signed: true });
    expect(scenarioMarkerLabels(of(0, -2), plan, { ...options, signInText: false })).toMatchObject({ value: "2", signed: false });
    expect(scenarioMarkerLabels(of(0, 2), plan, { ...options, showValue: false })).toMatchObject({ value: null, signed: false });
    const single = scenarioLabelPlan([of(0, 2), of(0, 3)]);
    expect(scenarioMarkerLabels(of(0, 2), single, { ...options, hideSingleSign: true })).toMatchObject({ value: "2", signed: false });
  });

  describe("scenario_sign_undetermined", () => {
    const run = (events: ScenarioNodeEvent[], value: Partial<typeof D.value>, rest: Partial<typeof D> = {}) => {
      const settings = { ...DEFAULT_VECTOR_BY_WALLS_SETTINGS, scenarioNodeEvents: { ...D, borderWidth: 2, ...rest, value: { ...D.value, ...value } } } as VectorByWallsSettings;
      return computeScenarioWarnings(events, new Set(events.map((e) => e.nodeId)), settings, buildColorVisibility({ nodes: [], edges: [], floors: [], hasGlues: false, scenarioVariableCount: 2 } as never, settings));
    };
    const nodes = (events: ScenarioNodeEvent[], value: Partial<typeof D.value>, rest: Partial<typeof D> = {}) => run(events, value, rest).find((w) => w.id === "scenario_sign_undetermined")?.nodes;
    const mixedSigns = [event(1, 0, 2), event(2, 0, -1)];
    const off = { signInText: false, signColored: [] as ScenarioSignTarget[] };

    it("warns when the sign is neither in the text nor shown by a color and the signs differ", () => {
      expect(nodes(mixedSigns, off)).toEqual([1, 2]);
    });

    it("the sign in text clears it, and so does any drawn sign-colored element", () => {
      expect(nodes(mixedSigns, { ...off, signInText: true })).toBeUndefined();
      for (const target of ["markerFill", "markerBorder", "valueText", "valuePlateFill"] as const) expect(nodes(mixedSigns, { ...off, signColored: by(target) }), target).toBeUndefined();
      expect(nodes(mixedSigns, { ...off, signColored: by("pictogram") }, { pictogram: "key" })).toBeUndefined();
      const repeating = [event(1, 0, 2, true), event(2, 0, -1, true)];
      expect(nodes(repeating, { ...off, signColored: by("repeatPlateFill") })).toBeUndefined();
    });

    it("a sign color counts only where its element is drawn and the sign colors differ", () => {
      expect(nodes(mixedSigns, { ...off, signColored: by("markerBorder") }, { borderWidth: 0 })).toEqual([1, 2]);
      expect(nodes(mixedSigns, { ...off, signColored: by("markerFill") }, { showBody: false })).toEqual([1, 2]);
      expect(nodes(mixedSigns, { ...off, signColored: by("pictogram") })).toEqual([1, 2]);
      expect(nodes(mixedSigns, { ...off, signColored: by("valuePlateFill"), backgroundShape: "none" })).toEqual([1, 2]);
      expect(nodes(mixedSigns, { ...off, signColored: by("markerFill"), positiveColor: 0x336699, negativeColor: 0x336699 })).toEqual([1, 2]);
      // The events have no repeat label to carry the sign.
      expect(nodes(mixedSigns, { ...off, signColored: by("repeatPlateFill") })).toEqual([1, 2]);
    });

    it("a hidden value writes no sign, and its sign-colored elements are not drawn", () => {
      expect(nodes(mixedSigns, { signInText: true, signColored: [], enabled: false })).toEqual([1, 2]);
      expect(nodes(mixedSigns, { signInText: true, signColored: by("valueText"), enabled: false })).toEqual([1, 2]);
      expect(nodes(mixedSigns, { signInText: true, signColored: by("markerFill"), enabled: false })).toBeUndefined();
    });

    it("is judged per variable: one with a single sign needs none", () => {
      expect(nodes([event(1, 0, 2), event(2, 0, 3)], off)).toBeUndefined();
      expect(nodes([event(1, 0, 2), event(2, 0, -3), event(3, 1, 1), event(4, 1, 2)], off)).toEqual([1, 2]);
    });

    it("a hidden single sign leaves the sign colors alone", () => {
      expect(nodes([event(1, 0, 2), event(2, 0, -3)], { signInText: false, hideSingleSign: true, signColored: by("markerFill") })).toBeUndefined();
    });
  });

  describe("rows that lose their meaning are hidden", () => {
    const active = (path: string, value: object = {}, rest: object = {}, repeat: object = {}) =>
      isPathActive(path as never, "walls", { hasScenarioVariables: true } as never, { scenarioNodeEvents: { ...D, ...rest, value: { ...D.value, ...value }, repeat: { ...D.repeat, ...repeat } } } as never);

    it("an element's own color is hidden while the sign colors it", () => {
      const cases: [string, ScenarioSignTarget, object, object][] = [
        ["scenarioNodeEvents.fillColor", "markerFill", {}, {}],
        ["scenarioNodeEvents.borderColor", "markerBorder", {}, {}],
        ["scenarioNodeEvents.pictogramColor", "pictogram", {}, { pictogram: "key" }],
        ["scenarioNodeEvents.value.textColor", "valueText", {}, {}],
        ["scenarioNodeEvents.value.fillColor", "valuePlateFill", {}, {}],
        ["scenarioNodeEvents.value.borderColor", "valuePlateBorder", { borderWidth: 1 }, {}],
        ["scenarioNodeEvents.repeat.fillColor", "repeatPlateFill", {}, {}],
        ["scenarioNodeEvents.repeat.borderColor", "repeatPlateBorder", {}, {}],
      ];
      for (const [path, target, value, rest] of cases) {
        const repeat = target.startsWith("repeat") ? { borderWidth: 1 } : {};
        expect(active(path, { ...value, signColored: [] }, rest, repeat), path).toBe(true);
        expect(active(path, { ...value, signColored: [target] }, rest, repeat), path).toBe(false);
        // The other targets leave it alone.
        const other = target === "markerFill" ? "markerBorder" : "markerFill";
        expect(active(path, { ...value, signColored: [other] }, rest, repeat), path).toBe(true);
      }
    });

    it("the repeatability text color is never the sign's", () => {
      expect(active("scenarioNodeEvents.repeat.textColor", { signColored: [...SCENARIO_SIGN_TARGETS] })).toBe(true);
    });

    it("the positive and negative colors exist while a drawn element is colored by the sign", () => {
      for (const path of ["positiveColor", "negativeColor"]) {
        expect(active("scenarioNodeEvents.value." + path, { signColored: [] }), path).toBe(false);
        expect(active("scenarioNodeEvents.value." + path, { signColored: ["markerBorder"] }), path).toBe(true);
        expect(active("scenarioNodeEvents.value." + path, { signColored: ["valuePlateFill"] }), path).toBe(true);
        expect(active("scenarioNodeEvents.value." + path, { signColored: ["valuePlateFill"], backgroundShape: "none" }), path).toBe(false);
        expect(active("scenarioNodeEvents.value." + path, { signColored: ["valuePlateBorder"], borderWidth: 0 }), path).toBe(false);
        expect(active("scenarioNodeEvents.value." + path, { signColored: ["pictogram"] }), path).toBe(false);
        expect(active("scenarioNodeEvents.value." + path, { signColored: ["pictogram"] }, { pictogram: "key" }), path).toBe(true);
        expect(active("scenarioNodeEvents.value." + path, { signColored: ["markerFill"], enabled: false }), path).toBe(true);
        expect(active("scenarioNodeEvents.value." + path, { signColored: ["valueText"], enabled: false }), path).toBe(false);
      }
    });

    it("hide single sign needs the sign written in the text", () => {
      expect(active("scenarioNodeEvents.value.hideSingleSign", { signInText: false })).toBe(false);
      expect(active("scenarioNodeEvents.value.hideSingleSign", { signInText: true })).toBe(true);
      expect(active("scenarioNodeEvents.value.hideSingleSign", { signInText: true, enabled: false })).toBe(false);
      expect(active("scenarioNodeEvents.value.hideSingleSign", { signInText: false, signColored: ["markerFill"] })).toBe(false);
    });
  });

  it("sign in text is on, no color is the sign's by default; both are read from a saved project", () => {
    expect(D.value.signInText).toBe(true);
    expect(D.value.signColored).toEqual([]);
    const read = validateScenarioNodeEventSettings({ value: { signInText: false, signColored: ["pictogram", "markerFill", "pictogram", 5] } }, "p", D);
    expect(read.value.signInText).toBe(false);
    expect(read.value.signColored).toEqual(["markerFill", "pictogram"]);
  });
});

describe("label switches", () => {
  const active = (path: string, patch: { value?: Partial<typeof D.value>; repeat?: Partial<typeof D.repeat> }) =>
    isPathActive(path as never, "walls", { hasScenarioVariables: true } as never, { scenarioNodeEvents: { ...D, value: { ...D.value, ...patch.value }, repeat: { ...D.repeat, ...patch.repeat } } } as never);

  it("a hidden value label hides all its rows but the switch, the sign ones included", () => {
    const off = { value: { enabled: false, signColored: by("valueText", "valuePlateFill") } };
    for (const path of ["position", "hideSingleValue", "hideSingleSign", "signInText", "positiveColor", "negativeColor", "textSize", "textColor", "backgroundShape", "fillColor", "width"]) {
      expect(active(`scenarioNodeEvents.value.${path}`, off), path).toBe(false);
    }
    expect(active("scenarioNodeEvents.value.enabled", off)).toBe(true);
    expect(active("scenarioNodeEvents.value.textSize", { value: { enabled: true } })).toBe(true);
    expect(active("scenarioNodeEvents.value.positiveColor", { value: { enabled: true, signColored: ["valueText"] } })).toBe(true);
  });

  it("a hidden value label leaves the marker's sign-colored elements alone", () => {
    expect(active("scenarioNodeEvents.borderColor", { value: { enabled: false, signColored: ["markerBorder"] } })).toBe(false);
    expect(active("scenarioNodeEvents.borderColor", { value: { enabled: false, signColored: [] } })).toBe(true);
    expect(active("scenarioNodeEvents.value.positiveColor", { value: { enabled: false, signColored: ["markerBorder"] } })).toBe(true);
  });

  it("a hidden repeat label hides all its rows but the switch", () => {
    const off = { repeat: { enabled: false } };
    for (const path of ["position", "textSize", "textColor", "backgroundShape", "fillColor", "borderColor"]) expect(active(`scenarioNodeEvents.repeat.${path}`, off), path).toBe(false);
    expect(active("scenarioNodeEvents.repeat.enabled", off)).toBe(true);
    expect(active("scenarioNodeEvents.repeat.position", { repeat: { enabled: true } })).toBe(true);
  });
});
