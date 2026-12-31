import type { ScenarioConfig } from "../../wasm/types";
import type { ScenarioConditionSettings, ScenarioDoorStyle, ScenarioRepeatSettings, ScenarioValueSettings, ScenarioStyleSource } from "../../store/imageExportTypes";
import { anchoredBoxCenter, mixedSignVariables, type ScenarioNodeEvent } from "../../domain/selectors/mazeSelectors/scenarioNodeEvents";
import { isSignColored, isSignShownByColor, type ScenarioSignTarget } from "../../domain/scenarioSignTargets";
import { buildScenarioDrawables } from "../imageExport/scenarioNodeEventData";
import { scenarioLabelPlateWidth, scenarioMarkerBoxRadius, type ScenarioNodeEventDrawable } from "../renderers/ScenarioEventRenderer";
import { plainLabelFont } from "../../domain/renderers/fontChoice";
import { measureText, textOverflows } from "../textFit";
import { visibleColor, unownedColor, type ColorVisibilityContext, type VisibleColor } from "./colorFieldRegistry";
import type { ColorFieldKey } from "../colorFieldKeys";
import { pushContrastWarningEntries, type ContrastEntry, type WarningEdge } from "./exportContrastWarnings";
import type { ExportWarning, ExportWarningId } from "./exportWarnings";
import type { NavigationObstacle } from "../../domain/selectors/mazeSelectors/navigationMarkers";
import { boxOverlapsObstacle, type ScenarioConditionDrawable } from "../imageExport/scenarioConditionData";

// The export warnings of the scenario variables' event markers (GitHub issue #1157). See `Specs/export-warnings.md`.

/** What the scenario warnings read besides the settings: the maze's scenario and the split points that resolve their endpoints. */
export interface ScenarioWarningInput {
  scenario: ScenarioConfig | null;
  splitPoints: Readonly<Record<string, number[]>>;
}

export const SCENARIO_WARNING_IDS: readonly ExportWarningId[] = [
  "scenario_sign_undetermined", "scenario_callout_no_available_cell", "scenario_labels_overlap", "scenario_markers_indistinguishable", "scenario_label_overflow", "scenario_marker_invisible",
  "scenario_marker_low_contrast", "scenario_marker_border_low_contrast", "scenario_border_floor_low_contrast", "scenario_pictogram_low_contrast", "scenario_pictogram_floor_low_contrast",
  "scenario_value_low_contrast", "scenario_value_floor_low_contrast", "scenario_value_marker_low_contrast", "scenario_value_pictogram_low_contrast",
  "scenario_repeat_low_contrast", "scenario_repeat_floor_low_contrast", "scenario_repeat_marker_low_contrast", "scenario_repeat_pictogram_low_contrast",
];

/** The warnings of the passage conditions (GitHub issue #1173), judged by `computeScenarioConditionWarnings`. */
export const SCENARIO_CONDITION_WARNING_IDS: readonly ExportWarningId[] = ["scenario_condition_no_icon", "scenario_condition_overlap", "scenario_condition_one_way_unclear",
  "scenario_condition_text_low_contrast", "scenario_condition_text_floor_low_contrast", "scenario_condition_fill_floor_low_contrast", "scenario_condition_border_floor_low_contrast", "scenario_condition_border_fill_low_contrast", "scenario_condition_arrow_low_contrast", "scenario_condition_door_low_contrast", "scenario_condition_door_too_small", "scenario_condition_icon_low_contrast", "scenario_condition_icon_floor_low_contrast",
];

/** The least a door symbol may be before it is hard to tell apart (`scenario_condition_door_too_small`): a padlock this wide (px), an opening this wide between the visible ends of the wall (px), a bar this many wall widths long. */
const MIN_LOCK_SIZE = 10;
const MIN_DOOR_OPENING = 5;
const MIN_DOOR_BAR_WALLS = 1.5;

/** Whether a door symbol is too small for a door `wallWidth` thick (`doorThickness`). The strokes end in a cap (round or square, both) that reaches half the width into an opening on each side, so an opening or an open door shows only `size - wallWidth`. */
export function doorTooSmall(door: { style: ScenarioDoorStyle; size: number }, wallWidth: number): boolean {
  if (door.style === "lock") return door.size < MIN_LOCK_SIZE;
  if (door.style === "tick") return door.size < MIN_DOOR_BAR_WALLS * wallWidth;
  return door.size - wallWidth < MIN_DOOR_OPENING;
}

type Box = { left: number; right: number; top: number; bottom: number };

/** Whether the two boxes share area; touching edges do not count. */
function overlaps(a: Box, b: Box): boolean {
  return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
}

/** The box of the text of `label` as it is placed inside the marker `drawable` (marker at the origin, unscaled): the text itself, centered on the label's anchor
 *  like its plate, so plates that overlap while their texts keep apart do not count. */
function labelTextBox(drawable: ScenarioNodeEventDrawable, text: string, label: ScenarioValueSettings | ScenarioRepeatSettings): Box {
  const extent = measureText(text, plainLabelFont(label.textFont), label.textSize);
  const [x, y] = anchoredBoxCenter(label.position, [0, 0], scenarioMarkerBoxRadius(drawable.style, drawable.style.borderWidth, 1));
  return { left: x - extent.width / 2, right: x + extent.width / 2, top: y - extent.height / 2, bottom: y + extent.height / 2 };
}

/** Whether the label's text does not fit its own plate (a label without a plate has nothing to overflow). */
function labelOverflows(text: string, label: ScenarioValueSettings | ScenarioRepeatSettings): boolean {
  const plateShape = label.backgroundShape;
  return plateShape !== "none" && textOverflows({
    text, font: plainLabelFont(label.textFont), shape: "square", plateSize: 0,
    plateWidth: scenarioLabelPlateWidth(text, label), plateHeight: label.height, plateShape, plateSkew: label.skew, margin: label.textMargin,
  }, label.textSize);
}

/** What a variable's markers look like, as one string: the marker group and the look of the labels that are shown (their texts say nothing about which variable
 *  an event changes, but a label of its own color, plate or place does), with the colors the sign takes over. Two variables with the same look cannot be told apart. */
function lookKey(drawable: ScenarioNodeEventDrawable, labelsOn: { value: boolean; repeat: boolean }): string {
  const { style } = drawable;
  return JSON.stringify([
    style.shape, style.cornerStyle, style.size, style.fillColor, style.borderColor, style.borderWidth, style.gapWidth, style.showBody,
    style.pictogram, style.pictogramFilled, style.pictogramStrokeWidth, style.pictogramColor, style.pictogramSize,
    drawable.valueLabel.signColored,
    labelsOn.value ? drawable.valueLabel : null, labelsOn.repeat ? drawable.repeatLabel : null,
  ]);
}

/** What a warning about an event highlights by default: the node of a node event, the side of a passage event (not either of its cells: the marker may sit in another one).
 *  A passage event whose marker sits in a callout cell is highlighted by that cell instead (`targetOf` of `computeScenarioWarnings`). */
export interface WarningTarget { nodes: number[]; edges: WarningEdge[] }

export function warningTarget(event: Pick<ScenarioNodeEvent, "nodeId" | "fromNode">): WarningTarget {
  return event.fromNode === undefined ? { nodes: [event.nodeId], edges: [] } : { nodes: [], edges: [[event.fromNode, event.nodeId]] };
}

function uniqueEdges(edges: readonly WarningEdge[]): WarningEdge[] {
  return Array.from(new Map(edges.map((edge) => [`${edge[0]}:${edge[1]}`, edge])).values());
}

/** The warnings of the scenario events on the floor whose nodes are `floorNodes`. `events` are the events of the whole maze: what is
 *  single across it (the sign, the value) and which markers can be told apart is judged over all floors, a warning highlights the nodes of this floor. */
export function computeScenarioWarnings(
  events: readonly ScenarioNodeEvent[],
  floorNodes: ReadonlySet<number>,
  settings: Pick<ScenarioStyleSource, "scenarioNodeEvents" | "links">,
  colors: ColorVisibilityContext,
  /** What a warning about `event` highlights; the default is `warningTarget`. */
  targetOf: (event: ScenarioNodeEvent) => WarningTarget = warningTarget,
): ExportWarning[] {
  if (events.length === 0) return [];
  const labelsOn = { value: settings.scenarioNodeEvents.value.enabled, repeat: settings.scenarioNodeEvents.repeat.enabled };
  const mixedSigns = mixedSignVariables(events);
  const drawables = buildScenarioDrawables(events.map((event) => ({ ...event, pos: [0, 0] as [number, number] })), settings);
  const onFloor = drawables.filter((drawable) => floorNodes.has(drawable.marker.nodeId));
  const eventOf = new Map(drawables.map((drawable, i) => [drawable, events[i]]));
  const targetOfDrawable = (drawable: ScenarioNodeEventDrawable): WarningTarget => targetOf(eventOf.get(drawable)!);
  const out: ExportWarning[] = [];
  const push = (id: ExportWarningId, list: readonly ScenarioNodeEventDrawable[]) => {
    if (list.length === 0) return;
    const targets = list.map(targetOfDrawable);
    out.push({ id, key: id, nodes: Array.from(new Set(targets.flatMap((target) => target.nodes))), edges: uniqueEdges(targets.flatMap((target) => target.edges)) });
  };

  // Only a variable whose events have different signs needs its sign told: in the text or by the color of an element that is drawn.
  push("scenario_sign_undetermined", onFloor.filter((d) => mixedSigns.has(d.marker.variable) && !d.labels.signed && !isSignShownByColor({ value: d.valueLabel, repeat: d.repeatLabel }, { ...d.style, value: d.valueLabel, repeat: d.repeatLabel }, d.labels, d.valueLabel.signColored)));
  push("scenario_labels_overlap", onFloor.filter((d) => d.labels.value !== null && d.labels.repeat !== null && overlaps(labelTextBox(d, d.labels.value, d.valueLabel), labelTextBox(d, d.labels.repeat, d.repeatLabel))));

  const variablesByLook = new Map<string, Set<number>>();
  for (const drawable of drawables) {
    const key = lookKey(drawable, labelsOn);
    (variablesByLook.get(key) ?? variablesByLook.set(key, new Set()).get(key)!).add(drawable.marker.variable);
  }
  push("scenario_markers_indistinguishable", onFloor.filter((d) => (variablesByLook.get(lookKey(d, labelsOn))?.size ?? 0) > 1));

  push("scenario_marker_invisible", onFloor.filter((d) => !d.style.showBody && d.style.pictogram === "none"));
  push("scenario_label_overflow", onFloor.filter((d) => (d.labels.value !== null && labelOverflows(d.labels.value, d.valueLabel)) || (d.labels.repeat !== null && labelOverflows(d.labels.repeat, d.repeatLabel))));

  pushContrastWarnings(out, onFloor, settings, colors, targetOfDrawable);
  return out;
}

/** What the text of a label without a plate may sit on: the floor, the marker's fill, the icon. */
type TextBackdrop = "floor" | "marker" | "pictogram";

/** The facts about a marker that decide what its label's text sits on. */
interface TextSpot {
  /** The label is anchored at the marker's center, so its text is over the marker; elsewhere it is on the floor. */
  centered: boolean;
  body: boolean;
  icon: boolean;
  filledIcon: boolean;
}

/** Each rule that holds adds its backdrop to the ones the text is compared with. A filled icon covers what is under the text, an unfilled one leaves it visible
 *  between its lines, so the icon's color is then one more thing to compare with, next to the fill (body shown) or the floor (body hidden). */
const TEXT_BACKDROP_RULES: readonly { backdrop: TextBackdrop; applies: (spot: TextSpot) => boolean }[] = [
  { backdrop: "floor", applies: (spot) => !spot.centered },
  { backdrop: "floor", applies: (spot) => spot.centered && !spot.body && !spot.filledIcon },
  { backdrop: "marker", applies: (spot) => spot.centered && spot.body && !spot.filledIcon },
  { backdrop: "pictogram", applies: (spot) => spot.centered && spot.icon },
];

function textBackdrops(spot: TextSpot): Set<TextBackdrop> {
  return new Set(TEXT_BACKDROP_RULES.filter((rule) => rule.applies(spot)).map((rule) => rule.backdrop));
}

/** The elements' colors against what they sit on. A color a variable overrides has no field to point at, so it is checked as an unowned value; a color the sign
 *  has taken over is the sign's color of the event, the positive or the negative one. */
function pushContrastWarnings(out: ExportWarning[], onFloor: readonly ScenarioNodeEventDrawable[], settings: Pick<ScenarioStyleSource, "scenarioNodeEvents" | "links">, colors: ColorVisibilityContext, targetOf: (drawable: ScenarioNodeEventDrawable) => WarningTarget): void {
  const { scenarioNodeEvents: e } = settings;
  const surface = visibleColor(colors, "tilesFloor");
  const common = (key: ColorFieldKey, resolved: number, commonValue: number): VisibleColor | null => (resolved === commonValue ? visibleColor(colors, key) : unownedColor(resolved));
  const marker: ContrastEntry[] = [];
  const markerBorder: ContrastEntry[] = [];
  const borderFloor: ContrastEntry[] = [];
  // What an element sits on decides the warning it raises: the icon on the marker's fill while the body is shown, else the floor. A label sits on its plate; without one
  // its text is compared with each backdrop textBackdrops finds under it.
  const pictogram = { fill: [] as ContrastEntry[], floor: [] as ContrastEntry[] };
  const emptyLabel = () => ({ plate: [] as ContrastEntry[], floor: [] as ContrastEntry[], marker: [] as ContrastEntry[], pictogram: [] as ContrastEntry[] });
  const value = emptyLabel();
  const repeat = emptyLabel();
  for (const drawable of onFloor) {
    const { style, valueLabel, repeatLabel } = drawable;
    const target = targetOf(drawable);
    const signField = visibleColor(colors, drawable.sign === "negative" ? "scenarioNegative" : "scenarioPositive");
    const signColored = valueLabel.signColored;
    const colorOf = (target: ScenarioSignTarget, own: () => VisibleColor | null): VisibleColor | null => (isSignColored(signColored, target) ? signField : own());
    const fill = colorOf("markerFill", () => common("scenarioFill", style.fillColor, e.fillColor));
    const border = colorOf("markerBorder", () => common("scenarioBorder", style.borderColor, e.borderColor));
    const behind = style.showBody ? fill : surface;
    const side = style.showBody ? "fill" : "floor";
    // A bordered body is judged against its border, and the border against the floor. Without a drawn border the fill meets the floor. Without the body a border
    // colored by the sign is still drawn, as a ring on the floor.
    const bordered = style.borderWidth > 0;
    if (style.showBody && !bordered) marker.push({ foreground: fill, background: surface, ...target });
    if (style.showBody && bordered) markerBorder.push({ foreground: fill, background: border, ...target });
    if (bordered && (style.showBody || isSignColored(signColored, "markerBorder"))) borderFloor.push({ foreground: border, background: surface, ...target });
    const pictogramColor = colorOf("pictogram", () => common("scenarioPictogram", style.pictogramColor, e.pictogramColor));
    if (style.pictogram !== "none") pictogram[side].push({ foreground: pictogramColor, background: behind, ...target });
    const backdropColor: Record<TextBackdrop, VisibleColor | null> = { floor: surface, marker: fill, pictogram: pictogramColor };
    const pushLabel = (bucket: ReturnType<typeof emptyLabel>, label: ScenarioValueSettings | ScenarioRepeatSettings, foreground: VisibleColor | null, plateFill: () => VisibleColor | null) => {
      if (label.backgroundShape !== "none") {
        bucket.plate.push({ foreground, background: plateFill(), ...target });
        return;
      }
      const icon = style.pictogram !== "none";
      const spot: TextSpot = { centered: label.position === "center", body: style.showBody, icon, filledIcon: icon && style.pictogramFilled };
      for (const backdrop of textBackdrops(spot)) bucket[backdrop].push({ foreground, background: backdropColor[backdrop], ...target });
    };
    if (drawable.labels.value !== null) {
      pushLabel(value, valueLabel, colorOf("valueText", () => common("scenarioValueText", valueLabel.textColor, e.value.textColor)),
        () => colorOf("valuePlateFill", () => common("scenarioValueFill", valueLabel.fillColor, e.value.fillColor)));
    }
    if (drawable.labels.repeat !== null) {
      pushLabel(repeat, repeatLabel, common("scenarioRepeatText", repeatLabel.textColor, e.repeat.textColor),
        () => colorOf("repeatPlateFill", () => common("scenarioRepeatFill", repeatLabel.fillColor, e.repeat.fillColor)));
    }
  }
  pushContrastWarningEntries(out, "scenario_marker_low_contrast", marker);
  pushContrastWarningEntries(out, "scenario_marker_border_low_contrast", markerBorder);
  pushContrastWarningEntries(out, "scenario_border_floor_low_contrast", borderFloor);
  pushContrastWarningEntries(out, "scenario_pictogram_low_contrast", pictogram.fill);
  pushContrastWarningEntries(out, "scenario_pictogram_floor_low_contrast", pictogram.floor);
  pushContrastWarningEntries(out, "scenario_value_low_contrast", value.plate);
  pushContrastWarningEntries(out, "scenario_value_floor_low_contrast", value.floor);
  pushContrastWarningEntries(out, "scenario_value_marker_low_contrast", value.marker);
  pushContrastWarningEntries(out, "scenario_value_pictogram_low_contrast", value.pictogram);
  pushContrastWarningEntries(out, "scenario_repeat_low_contrast", repeat.plate);
  pushContrastWarningEntries(out, "scenario_repeat_floor_low_contrast", repeat.floor);
  pushContrastWarningEntries(out, "scenario_repeat_marker_low_contrast", repeat.marker);
  pushContrastWarningEntries(out, "scenario_repeat_pictogram_low_contrast", repeat.pictogram);
}

/** The warnings of the passage conditions laid out on the floor (GitHub issue #1173): `no_icon` for a plate that shows a question mark for a variable, `overlap` for a plate
 *  that covers one of `obstacles`. Both highlight the passage's side. */
export function computeScenarioConditionWarnings(
  drawables: readonly ScenarioConditionDrawable[], obstacles: readonly NavigationObstacle[], settings: Pick<ScenarioStyleSource, "scenarioConditions">, colors: ColorVisibilityContext,
): ExportWarning[] {
  const sideOf = (drawable: ScenarioConditionDrawable): WarningEdge => [drawable.fromNode, drawable.nodeId];
  const noIcon = drawables.filter((drawable) => drawable.variablesWithoutIcon.length > 0);
  const overlapping = drawables.filter((drawable) => drawable.box !== null && obstacles.some((obstacle) => boxOverlapsObstacle(drawable.box!, obstacle)));
  const out: ExportWarning[] = [];
  if (noIcon.length > 0) out.push({ id: "scenario_condition_no_icon", key: "scenario_condition_no_icon", nodes: [], edges: uniqueEdges(noIcon.map(sideOf)) });
  const unclear = drawables.filter((drawable) => drawable.oneWay && !drawable.door && drawable.arrows.length === 0);
  if (unclear.length > 0) out.push({ id: "scenario_condition_one_way_unclear", key: "scenario_condition_one_way_unclear", nodes: [], edges: uniqueEdges(unclear.map(sideOf)) });
  if (overlapping.length > 0) out.push({ id: "scenario_condition_overlap", key: "scenario_condition_overlap", nodes: [], edges: uniqueEdges(overlapping.map(sideOf)) });
  const small = drawables.filter((drawable) => drawable.door !== null && doorTooSmall(drawable.door, settings.scenarioConditions.doorThickness));
  if (small.length > 0) out.push({ id: "scenario_condition_door_too_small", key: "scenario_condition_door_too_small", nodes: [], edges: uniqueEdges(small.map(sideOf)) });
  pushConditionContrastWarnings(out, drawables, settings.scenarioConditions, colors);
  return out;
}

/** The colors of the passage conditions against what they sit on (GitHub issue #1173). The text sits on the plate's fill, or on the floor without a plate; a plate's fill meets the
 *  floor when it has no border, else its border does; the arrows always sit on the floor. The icons are judged by the colors they are drawn in (the color mode may give them their
 *  markers' colors, which no field edits), on the plate's fill or the floor. Doors have no plate and no text. */
function pushConditionContrastWarnings(out: ExportWarning[], drawables: readonly ScenarioConditionDrawable[], style: ScenarioConditionSettings, colors: ColorVisibilityContext): void {
  const floor = visibleColor(colors, "tilesFloor");
  const plated = style.backgroundShape !== "none";
  const fill = visibleColor(colors, "scenarioConditionFill");
  const border = visibleColor(colors, "scenarioConditionBorder");
  const text = visibleColor(colors, "scenarioConditionText");
  const arrow = visibleColor(colors, "scenarioConditionArrow");
  const behind = plated ? fill : floor;
  const entries = { text: [] as ContrastEntry[], plate: [] as ContrastEntry[], arrow: [] as ContrastEntry[], door: [] as ContrastEntry[], icon: [] as ContrastEntry[], borderFill: [] as ContrastEntry[] };
  for (const drawable of drawables) {
    const edges: WarningEdge[] = [[drawable.fromNode, drawable.nodeId]];
    if (drawable.arrows.length > 0) entries.arrow.push({ foreground: arrow, background: floor, edges });
    if (drawable.door) {
      // A door is a wall in its variable's color across the passage, on the floor.
      entries.door.push({ foreground: unownedColor(drawable.door.color), background: floor, edges });
      continue;
    }
    // A piece the color mode draws in the text color is the text (in the constant mode the icons too); the others are in a variable's own color.
    if (drawable.pieces.some((piece) => piece.textColored)) entries.text.push({ foreground: text, background: behind, edges });
    // The icons, and the operators and values the "icons" mode draws in their icon's color.
    for (const piece of drawable.pieces) {
      if (!piece.textColored) entries.icon.push({ foreground: unownedColor(piece.color), background: behind, edges });
    }
    if (plated) entries.plate.push(style.borderWidth > 0 ? { foreground: border, background: floor, edges } : { foreground: fill, background: floor, edges });
    if (plated && style.borderWidth > 0) entries.borderFill.push({ foreground: border, background: fill, edges });
  }
  pushContrastWarningEntries(out, plated ? "scenario_condition_text_low_contrast" : "scenario_condition_text_floor_low_contrast", entries.text);
  pushContrastWarningEntries(out, style.borderWidth > 0 ? "scenario_condition_border_floor_low_contrast" : "scenario_condition_fill_floor_low_contrast", entries.plate);
  pushContrastWarningEntries(out, "scenario_condition_border_fill_low_contrast", entries.borderFill);
  pushContrastWarningEntries(out, "scenario_condition_arrow_low_contrast", entries.arrow);
  pushContrastWarningEntries(out, "scenario_condition_door_low_contrast", entries.door);
  pushContrastWarningEntries(out, plated ? "scenario_condition_icon_low_contrast" : "scenario_condition_icon_floor_low_contrast", entries.icon);
}
