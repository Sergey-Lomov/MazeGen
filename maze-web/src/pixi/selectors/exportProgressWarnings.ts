import type { ConditionsConfig } from "../../wasm/types";
import type { ProgressRepeatSettings, ProgressValueSettings, VectorByWallsSettings } from "../../store/imageExportTypes";
import { anchoredBoxCenter, progressLabelPlan, type ScenarioNodeEvent } from "../../domain/selectors/mazeSelectors/scenarioNodeEvents";
import { isSignColored, isSignShownByColor, type ProgressSignTarget } from "../../domain/progressSignTargets";
import { buildProgressDrawables } from "../imageExport/scenarioNodeEventData";
import { progressLabelPlateWidth, progressMarkerBoxRadius, type ScenarioNodeEventDrawable } from "../renderers/ScenarioNodeEventRenderer";
import { plainLabelFont } from "../../domain/renderers/fontChoice";
import { measureText, textOverflows } from "../textFit";
import { visibleColor, unownedColor, type ColorVisibilityContext, type VisibleColor } from "./colorFieldRegistry";
import type { ColorFieldKey } from "../colorFieldKeys";
import { pushContrastWarningEntries, type ContrastEntry } from "./exportContrastWarnings";
import type { ExportWarning, ExportWarningId } from "./exportWarnings";

// The export warnings of the progress variables' event markers (GitHub issue #1157). See `Specs/export-warnings.md`.

/** What the progress warnings read besides the settings: the maze's conditions and the split points that resolve their endpoints. */
export interface ProgressWarningInput {
  conditions: ConditionsConfig | null;
  splitPoints: Readonly<Record<string, number[]>>;
}

export const PROGRESS_WARNING_IDS: readonly ExportWarningId[] = [
  "progress_sign_undetermined", "progress_labels_overlap", "progress_markers_indistinguishable", "progress_label_overflow", "progress_marker_invisible",
  "progress_marker_low_contrast", "progress_marker_border_low_contrast", "progress_border_floor_low_contrast", "progress_pictogram_low_contrast", "progress_pictogram_floor_low_contrast",
  "progress_value_low_contrast", "progress_value_floor_low_contrast", "progress_value_marker_low_contrast", "progress_value_pictogram_low_contrast",
  "progress_repeat_low_contrast", "progress_repeat_floor_low_contrast", "progress_repeat_marker_low_contrast", "progress_repeat_pictogram_low_contrast",
];

type Box = { left: number; right: number; top: number; bottom: number };

/** Whether the two boxes share area; touching edges do not count. */
function overlaps(a: Box, b: Box): boolean {
  return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
}

/** The box of the text of `label` as it is placed inside the marker `drawable` (marker at the origin, unscaled): the text itself, centered on the label's anchor
 *  like its plate, so plates that overlap while their texts keep apart do not count. */
function labelTextBox(drawable: ScenarioNodeEventDrawable, text: string, label: ProgressValueSettings | ProgressRepeatSettings): Box {
  const extent = measureText(text, plainLabelFont(label.textFont), label.textSize);
  const [x, y] = anchoredBoxCenter(label.position, [0, 0], progressMarkerBoxRadius(drawable.style, drawable.style.borderWidth, 1));
  return { left: x - extent.width / 2, right: x + extent.width / 2, top: y - extent.height / 2, bottom: y + extent.height / 2 };
}

/** Whether the label's text does not fit its own plate (a label without a plate has nothing to overflow). */
function labelOverflows(text: string, label: ProgressValueSettings | ProgressRepeatSettings): boolean {
  const plateShape = label.backgroundShape;
  return plateShape !== "none" && textOverflows({
    text, font: plainLabelFont(label.textFont), shape: "square", plateSize: 0,
    plateWidth: progressLabelPlateWidth(text, label), plateHeight: label.height, plateShape, plateSkew: label.skew, margin: label.textMargin,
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

/** The warnings of the progress events on the floor whose nodes are `floorNodes`. `events` are the events of the whole maze: what is
 *  single across it (the sign, the value) and which markers can be told apart is judged over all floors, a warning highlights the nodes of this floor. */
export function computeProgressWarnings(
  events: readonly ScenarioNodeEvent[],
  floorNodes: ReadonlySet<number>,
  settings: Pick<VectorByWallsSettings, "scenarioNodeEvents" | "links">,
  colors: ColorVisibilityContext,
): ExportWarning[] {
  if (events.length === 0) return [];
  const labelsOn = { value: settings.scenarioNodeEvents.value.enabled, repeat: settings.scenarioNodeEvents.repeat.enabled };
  const plan = progressLabelPlan(events);
  const drawables = buildProgressDrawables(events.map((event) => ({ ...event, pos: [0, 0] as [number, number] })), plan, settings);
  const onFloor = drawables.filter((drawable) => floorNodes.has(drawable.marker.nodeId));
  const out: ExportWarning[] = [];
  const nodesOf = (list: readonly ScenarioNodeEventDrawable[]): number[] => Array.from(new Set(list.map((drawable) => drawable.marker.nodeId)));
  const push = (id: ExportWarningId, list: readonly ScenarioNodeEventDrawable[]) => {
    if (list.length > 0) out.push({ id, key: id, nodes: nodesOf(list), edges: [] });
  };

  // Only a variable whose events have different signs needs its sign told: in the text or by the color of an element that is drawn.
  push("progress_sign_undetermined", onFloor.filter((d) => plan.get(d.marker.variable)?.singleSign === false && !d.labels.signed && !isSignShownByColor({ value: d.valueLabel, repeat: d.repeatLabel }, { ...d.style, value: d.valueLabel, repeat: d.repeatLabel }, d.labels, d.valueLabel.signColored)));
  push("progress_labels_overlap", onFloor.filter((d) => d.labels.value !== null && d.labels.repeat !== null && overlaps(labelTextBox(d, d.labels.value, d.valueLabel), labelTextBox(d, d.labels.repeat, d.repeatLabel))));

  const variablesByLook = new Map<string, Set<number>>();
  for (const drawable of drawables) {
    const key = lookKey(drawable, labelsOn);
    (variablesByLook.get(key) ?? variablesByLook.set(key, new Set()).get(key)!).add(drawable.marker.variable);
  }
  push("progress_markers_indistinguishable", onFloor.filter((d) => (variablesByLook.get(lookKey(d, labelsOn))?.size ?? 0) > 1));

  push("progress_marker_invisible", onFloor.filter((d) => !d.style.showBody && d.style.pictogram === "none"));
  push("progress_label_overflow", onFloor.filter((d) => (d.labels.value !== null && labelOverflows(d.labels.value, d.valueLabel)) || (d.labels.repeat !== null && labelOverflows(d.labels.repeat, d.repeatLabel))));

  pushContrastWarnings(out, onFloor, settings, colors);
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
function pushContrastWarnings(out: ExportWarning[], onFloor: readonly ScenarioNodeEventDrawable[], settings: Pick<VectorByWallsSettings, "scenarioNodeEvents" | "links">, colors: ColorVisibilityContext): void {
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
    const nodes = [drawable.marker.nodeId];
    const signField = visibleColor(colors, drawable.sign === "negative" ? "progressNegative" : "progressPositive");
    const signColored = valueLabel.signColored;
    const colorOf = (target: ProgressSignTarget, own: () => VisibleColor | null): VisibleColor | null => (isSignColored(signColored, target) ? signField : own());
    const fill = colorOf("markerFill", () => common("progressFill", style.fillColor, e.fillColor));
    const border = colorOf("markerBorder", () => common("progressBorder", style.borderColor, e.borderColor));
    const behind = style.showBody ? fill : surface;
    const side = style.showBody ? "fill" : "floor";
    // A bordered body is judged against its border, and the border against the floor. Without a drawn border the fill meets the floor. Without the body a border
    // colored by the sign is still drawn, as a ring on the floor.
    const bordered = style.borderWidth > 0;
    if (style.showBody && !bordered) marker.push({ foreground: fill, background: surface, nodes });
    if (style.showBody && bordered) markerBorder.push({ foreground: fill, background: border, nodes });
    if (bordered && (style.showBody || isSignColored(signColored, "markerBorder"))) borderFloor.push({ foreground: border, background: surface, nodes });
    const pictogramColor = colorOf("pictogram", () => common("progressPictogram", style.pictogramColor, e.pictogramColor));
    if (style.pictogram !== "none") pictogram[side].push({ foreground: pictogramColor, background: behind, nodes });
    const backdropColor: Record<TextBackdrop, VisibleColor | null> = { floor: surface, marker: fill, pictogram: pictogramColor };
    const pushLabel = (bucket: ReturnType<typeof emptyLabel>, label: ProgressValueSettings | ProgressRepeatSettings, foreground: VisibleColor | null, plateFill: () => VisibleColor | null) => {
      if (label.backgroundShape !== "none") {
        bucket.plate.push({ foreground, background: plateFill(), nodes });
        return;
      }
      const icon = style.pictogram !== "none";
      const spot: TextSpot = { centered: label.position === "center", body: style.showBody, icon, filledIcon: icon && style.pictogramFilled };
      for (const backdrop of textBackdrops(spot)) bucket[backdrop].push({ foreground, background: backdropColor[backdrop], nodes });
    };
    if (drawable.labels.value !== null) {
      pushLabel(value, valueLabel, colorOf("valueText", () => common("progressValueText", valueLabel.textColor, e.value.textColor)),
        () => colorOf("valuePlateFill", () => common("progressValueFill", valueLabel.fillColor, e.value.fillColor)));
    }
    if (drawable.labels.repeat !== null) {
      pushLabel(repeat, repeatLabel, common("progressRepeatText", repeatLabel.textColor, e.repeat.textColor),
        () => colorOf("repeatPlateFill", () => common("progressRepeatFill", repeatLabel.fillColor, e.repeat.fillColor)));
    }
  }
  pushContrastWarningEntries(out, "progress_marker_low_contrast", marker);
  pushContrastWarningEntries(out, "progress_marker_border_low_contrast", markerBorder);
  pushContrastWarningEntries(out, "progress_border_floor_low_contrast", borderFloor);
  pushContrastWarningEntries(out, "progress_pictogram_low_contrast", pictogram.fill);
  pushContrastWarningEntries(out, "progress_pictogram_floor_low_contrast", pictogram.floor);
  pushContrastWarningEntries(out, "progress_value_low_contrast", value.plate);
  pushContrastWarningEntries(out, "progress_value_floor_low_contrast", value.floor);
  pushContrastWarningEntries(out, "progress_value_marker_low_contrast", value.marker);
  pushContrastWarningEntries(out, "progress_value_pictogram_low_contrast", value.pictogram);
  pushContrastWarningEntries(out, "progress_repeat_low_contrast", repeat.plate);
  pushContrastWarningEntries(out, "progress_repeat_floor_low_contrast", repeat.floor);
  pushContrastWarningEntries(out, "progress_repeat_marker_low_contrast", repeat.marker);
  pushContrastWarningEntries(out, "progress_repeat_pictogram_low_contrast", repeat.pictogram);
}
