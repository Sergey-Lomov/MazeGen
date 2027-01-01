import type { NodeDto } from "../../wasm/types";
import type { FieldConfig } from "../../fieldConfig";
import type { ScenarioConditionSettings, ScenarioStyleSource } from "../../store/imageExportTypes";
import type { WallEdge } from "../../domain/renderers/types";
import type { CorridorSegment } from "../../domain/selectors/mazeSelectors/corridors";
import type { ScenarioPictogram } from "../../domain/scenarioPictograms";
import { faceIndexTo } from "../../domain/faceNeighbors";
import { getCellCenter, getFaceEdgeSegment } from "../../domain/tessellationGeometry";
import {
  COMPARE_OP_SYMBOLS, conditionLines, doorVariable, isAboveZero, type ScenarioPassageCondition,
} from "../../domain/selectors/mazeSelectors/scenarioPassageConditions";
import { resolveScenarioVariable } from "../../store/scenarioNodeEventStyle";
import type { ScenarioDoorStyle } from "../../store/imageExportTypes";
import { plateSkewPx, measureText } from "../textFit";
import type { NavigationObstacle } from "../../domain/selectors/mazeSelectors/navigationMarkers";
import { doorGeometry, doorReach } from "../renderers/ScenarioConditionRenderer";

// Passage conditions of the scenario (GitHub issue #1173) as vector-by-walls draws them: a wall across the passage's side with a plate of text
// on it. This is the layout: where the plate sits and what stands on it, in sheet coordinates. See `Specs/scenario-passage-conditions.md`.

/** The icon is this many times the text size wide (and high). */
const CONDITION_ICON_SCALE = 1.2;
/** The gap between the pieces of a line, as a share of the text size. */
const PART_GAP_SCALE = 0.4;
/** The extra space between two lines of a wrapped condition, as a share of the text size. */
const LINE_GAP_SCALE = 0.2;

/** One piece of a condition's plate, centered on `x` relative to the plate's center. `textColored`: the color mode draws it in the text color (the one the text color field edits),
 *  not in a variable's own color; the contrast warnings judge such a piece as the text. */
export type ConditionPiece =
  | { kind: "icon"; x: number; y: number; size: number; pictogram: ScenarioPictogram; color: number; textColored: boolean; filled: boolean; strokeWidth: number }
  | { kind: "text"; x: number; y: number; text: string; color: number; textColored: boolean };

/** A passage condition placed on its side and laid out. */
export interface ScenarioConditionDrawable {
  fromNode: number;
  nodeId: number;
  /** The passage's side, as `sideKey` of its two cells: what a wall edge on this side is matched by. */
  key: string;
  /** The passage is one-way: its indicator is not drawn, the direction arrows stand for it (without them a warning says the direction is lost). */
  oneWay: boolean;
  /** The wall the condition is drawn on: the passage's side. */
  side: [number, number][];
  /** The unit direction of the side. */
  along: [number, number];
  /** The plate's center: the side's contact point. */
  center: [number, number];
  /** Plate size. */
  width: number;
  height: number;
  /** The pieces on the plate, positioned relative to `center`; empty for a door. */
  pieces: ConditionPiece[];
  /** Set for a door: the wall in the variable's color with the symbol of `style` and `size` (`ScenarioConditionSettings.doorSize`) on its middle. A padlock is always upright, whatever the wall's direction. */
  door: { color: number; style: ScenarioDoorStyle; size: number; /** A one-way door: the unit directions from the door toward the cell the passage leads to (`passDir`) and toward the cell it leads out of (`backDir`): the legs of the corridor from the side's contact to the center, or the anchor, of each cell, so an indicator stands on the corridor and follows it through a turn. */ passDir?: [number, number]; backDir?: [number, number] } | null;
  /** The variables the condition checks that have no icon: a question mark stands in for each. */
  variablesWithoutIcon: number[];
  /** The direction arrows: triangles (tip first) in sheet coordinates; empty for a door or with arrows off. */
  arrows: [number, number][][];
  /** The plate's box in sheet coordinates (a door has none: it is a wall). */
  box: { x: number; y: number; w: number; h: number } | null;
}

export interface ScenarioConditionLayoutInput {
  conditions: readonly ScenarioPassageCondition[];
  /** The nodes of the drawn floor: a condition whose nodes are not both here is not drawn. */
  nodeById: ReadonlyMap<number, Pick<NodeDto, "x" | "y">>;
  cfg: FieldConfig;
  settings: Pick<ScenarioStyleSource, "scenarioNodeEvents" | "scenarioConditions" | "links">;
  /** The one-way passages by side (`oneWaySidesOfWalls` / `oneWaySidesOfSegments`): the direction each leads in. */
  oneWaySides: ReadonlyMap<string, readonly [number, number]>;
  /** "Vector by corridors" (GitHub issue #1174): there is no wall across a passage, so a door is a wall of this length laid across the corridor at the side's contact
   *  point (the corridor's width), and `side` of every drawable is that cross line. Absent in "Vector by walls": a wall is the passage's side itself. */
  corridorWidth?: number;
  /** "Vector by corridors": where the corridor line passes through each node's cell (`corridorLineAnchors`). The arrows of a passage point from the plate to the two anchors,
   *  so they follow the corridor even where it bends inside a cell instead of aiming at the cell center. A node without an anchor falls back to its cell center. */
  lineAnchors?: ReadonlyMap<number, { x: number; y: number }>;
}

/** The color of a variable's icon: the marker's color while its body is shown, else the pictogram's own (per-variable overrides respected). Also a door's color. */
function variableColor(settings: Pick<ScenarioStyleSource, "scenarioNodeEvents" | "links">, variable: number): number {
  const { style } = resolveScenarioVariable(settings, variable);
  return style.showBody ? style.fillColor : style.pictogramColor;
}

/** What the lines of a condition are made of, measured: `width` of each line and the pieces in it, `x` from the line's left edge. */
function layoutLines(condition: ScenarioPassageCondition["condition"], style: ScenarioConditionSettings, settings: Pick<ScenarioStyleSource, "scenarioNodeEvents" | "links">) {
  const { textSize, textFont } = style;
  const iconSize = textSize * CONDITION_ICON_SCALE;
  const gap = textSize * PART_GAP_SCALE;
  const withoutIcon: number[] = [];
  const lines = conditionLines(condition, { wrap: style.wrap, upperCase: style.upperCase }).map((parts) => {
    type Draft = { kind: "icon"; variable: number; width: number } | { kind: "text"; text: string; width: number; variable?: number };
    const drafts: Draft[] = [];
    for (const part of parts) {
      if (part.kind === "text") {
        drafts.push({ kind: "text", text: part.text, width: measureText(part.text, textFont, textSize).width });
        continue;
      }
      drafts.push({ kind: "icon", variable: part.variable, width: iconSize });
      // With the abbreviation, an "above 0" check reads as the icon alone (having it is the condition), alone or among the parts of a complex condition.
      if (style.abbreviate && isAboveZero(part.op, part.value)) continue;
      const op = `${COMPARE_OP_SYMBOLS[part.op]} ${part.value}`;
      drafts.push({ kind: "text", text: op, width: measureText(op, textFont, textSize).width, variable: part.variable });
    }
    const width = drafts.reduce((sum, d) => sum + d.width, 0) + gap * Math.max(0, drafts.length - 1);
    return { drafts, width };
  });
  for (const variable of lines.flatMap((line) => line.drafts)) {
    if (variable.kind === "icon" && resolveScenarioVariable(settings, variable.variable).style.pictogram === "none" && !withoutIcon.includes(variable.variable)) withoutIcon.push(variable.variable);
  }
  return { lines, iconSize, gap, withoutIcon };
}

/** The plate's size for `contentWidth` x `lines` lines: auto width holds the content (the shape's rounded or slanted ends and the margin included), never narrower than high.
 *  A capsule's side takes the larger of the text margin and what the content block (`blockHeight` high) needs of the end arc: a flat block reaches into the arc, so the arc may leave the margin room already. */
function plateSize(style: ScenarioConditionSettings, contentWidth: number, lineCount: number, lineStep: number, blockHeight: number): { width: number; height: number } {
  const height = style.height + (lineCount - 1) * lineStep;
  if (!style.autoWidth) return { width: style.width, height };
  const margin = Math.max(style.textMargin, 0);
  const radius = height / 2;
  const blockHalf = Math.min(blockHeight / 2, radius);
  const arcReach = radius - Math.sqrt(radius * radius - blockHalf * blockHalf);
  const sides = style.backgroundShape === "capsule" ? 2 * Math.max(arcReach, margin)
    : 2 * margin + (style.backgroundShape === "parallelogram" ? 2 * plateSkewPx(Infinity, height, style.skew) : 0);
  return { width: Math.max(height, contentWidth + sides), height };
}

/** The passage conditions of the drawn floor laid out (GitHub issue #1173): one per passage whose two nodes are on the floor and whose cells share a side. */
export function layoutScenarioConditions(input: ScenarioConditionLayoutInput): ScenarioConditionDrawable[] {
  const { cfg, settings } = input;
  const style = settings.scenarioConditions;
  const { oneWaySides, corridorWidth } = input;
  const out: ScenarioConditionDrawable[] = [];
  const seen = new Set<string>();
  for (const entry of input.conditions) {
    const from = input.nodeById.get(entry.fromNode);
    const to = input.nodeById.get(entry.nodeId);
    if (!from || !to) continue;
    const a: [number, number] = [from.x, from.y];
    const b: [number, number] = [to.x, to.y];
    const key = sideKey(a, b);
    if ((a[0] === b[0] && a[1] === b[1]) || seen.has(key)) continue;
    const face = faceIndexTo(cfg, a, b);
    const edge = face < 0 ? null : getFaceEdgeSegment(a, face, cfg);
    if (!edge) continue;
    seen.add(key);
    let side = edge.polyline.map(([x, y]): [number, number] => [x, y]);
    const dx = side[side.length - 1][0] - side[0][0];
    const dy = side[side.length - 1][1] - side[0][1];
    const norm = Math.hypot(dx, dy);
    let along: [number, number] = norm > 0 ? [dx / norm, dy / norm] : [1, 0];
    // The passage runs from cell center to cell center, whichever way the side lies: the direction arrows point along it.
    const fromCenter = getCellCenter(a[0], a[1], cfg);
    const toCenter = getCellCenter(b[0], b[1], cfg);
    const reach = Math.hypot(toCenter.x - fromCenter.x, toCenter.y - fromCenter.y);
    const dir: [number, number] = reach > 0 ? [(toCenter.x - fromCenter.x) / reach, (toCenter.y - fromCenter.y) / reach] : [-along[1], along[0]];
    const contact: [number, number] = [edge.contact.x, edge.contact.y];
    // The arrows' directions: toward the second and the first node. A corridor's line may bend inside a cell, so there they aim at its anchors.
    const towards = (id: number, fallback: readonly [number, number]): [number, number] => {
      const anchor = corridorWidth === undefined ? undefined : input.lineAnchors?.get(id);
      const length = anchor ? Math.hypot(anchor.x - contact[0], anchor.y - contact[1]) : 0;
      return anchor && length > 1e-6 ? [(anchor.x - contact[0]) / length, (anchor.y - contact[1]) / length] : [fallback[0], fallback[1]];
    };
    const toward: [[number, number], [number, number]] = [towards(entry.nodeId, dir), towards(entry.fromNode, [-dir[0], -dir[1]])];
    if (corridorWidth !== undefined) {
      // A corridor runs along the passage: its cross line (the door's wall) is perpendicular to it.
      const run = Math.hypot(toward[0][0] - toward[1][0], toward[0][1] - toward[1][1]);
      const tangent: [number, number] = run > 1e-6 ? [(toward[0][0] - toward[1][0]) / run, (toward[0][1] - toward[1][1]) / run] : dir;
      along = [-tangent[1], tangent[0]];
      const half = corridorWidth / 2;
      side = [[contact[0] - along[0] * half, contact[1] - along[1] * half], [contact[0] + along[0] * half, contact[1] + along[1] * half]];
    }
    const door = style.doors ? doorVariable(entry.condition) : null;
    const oneWayDir = oneWaySides.get(key) ?? null;
    if (door !== null) {
      // The symbol's size is its own setting: it may exceed the wall (a corridor's cross line is only as long as the corridor is wide).
      const size = style.doorSize;
      out.push({
        fromNode: entry.fromNode, nodeId: entry.nodeId, key, oneWay: oneWayDir !== null, side, along, center: contact, width: 0, height: 0, pieces: [],
        door: { color: variableColor(settings, door), style: style.doorStyle, size, ...(oneWayDir ? doorDirections(toward, oneWayDir) : {}) }, variablesWithoutIcon: [],
        arrows: [], box: null,
      });
      continue;
    }
    const { lines, iconSize, gap, withoutIcon } = layoutLines(entry.condition, style, settings);
    const lineStep = Math.max(style.textSize, iconSize) + style.textSize * LINE_GAP_SCALE;
    const contentWidth = Math.max(...lines.map((line) => line.width), 0);
    const plate = plateSize(style, contentWidth, lines.length, lineStep, (lines.length - 1) * lineStep + Math.max(style.textSize, iconSize));
    const center = contact;
    const arrows = style.arrows ? directionArrows(center, plate, oneWayDir, toward, style) : [];
    const pieces: ConditionPiece[] = [];
    lines.forEach((line, row) => {
      const y = (row - (lines.length - 1) / 2) * lineStep;
      let x = -line.width / 2;
      for (const draft of line.drafts) {
        if (draft.kind === "icon") {
          const look = resolveScenarioVariable(settings, draft.variable).style;
          const textColored = style.colorMode === "constant";
          const color = textColored ? style.textColor : variableColor(settings, draft.variable);
          pieces.push({ kind: "icon", x: x + draft.width / 2, y, size: iconSize, pictogram: look.pictogram, color, textColored, filled: look.pictogramFilled, strokeWidth: look.pictogramStrokeWidth });
        } else {
          // The comparison's operator and value follow its icon's color in "icons" mode; AND / OR and parentheses keep the text color.
          const textColored = !(style.colorMode === "icons" && draft.variable !== undefined);
          const color = textColored ? style.textColor : variableColor(settings, draft.variable!);
          pieces.push({ kind: "text", x: x + draft.width / 2, y, text: draft.text, color, textColored });
        }
        x += draft.width + gap;
      }
    });
    out.push({
      fromNode: entry.fromNode, nodeId: entry.nodeId, key, oneWay: oneWayDir !== null, side, along, center, width: plate.width, height: plate.height, pieces, door: null, variablesWithoutIcon: withoutIcon, arrows,
      box: { x: center[0] - plate.width / 2, y: center[1] - plate.height / 2, w: plate.width, h: plate.height },
    });
  }
  return out;
}

/** Whether `(x, y)` (relative to the plate's center) lies inside the plate's body: a rounded rectangle (a capsule is one rounded as far as it goes), a parallelogram, or the plain box without a plate. */
function plateContains(plate: { width: number; height: number }, style: ScenarioConditionSettings, x: number, y: number): boolean {
  const hw = plate.width / 2;
  const hh = plate.height / 2;
  if (style.backgroundShape === "parallelogram") {
    const skew = plateSkewPx(plate.width, plate.height, style.skew);
    const corners: [number, number][] = [[-hw + skew, -hh], [hw, -hh], [hw - skew, hh], [-hw, hh]];
    return corners.every(([x1, y1], i) => {
      const [x2, y2] = corners[(i + 1) % corners.length];
      return (x2 - x1) * (y - y1) - (y2 - y1) * (x - x1) >= -1e-9;
    });
  }
  if (Math.abs(x) > hw || Math.abs(y) > hh) return false;
  const radius = style.backgroundShape === "capsule" ? Math.min(hw, hh)
    : style.backgroundShape === "rectangle" ? Math.min(Math.max(0, style.cornerRadius), hw, hh) : 0;
  const cx = Math.abs(x) - (hw - radius);
  const cy = Math.abs(y) - (hh - radius);
  return cx <= 0 || cy <= 0 || Math.hypot(cx, cy) <= radius;
}

/** Where the ray from `from` (inside the plate) along the unit `dir` leaves it, as a distance (bisection: the plate is convex). */
function plateExitDistance(plate: { width: number; height: number }, style: ScenarioConditionSettings, from: readonly [number, number], dir: readonly [number, number]): number {
  let lo = 0;
  let hi = Math.hypot(plate.width, plate.height) + Math.abs(from[0]) + Math.abs(from[1]);
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2;
    if (plateContains(plate, style, from[0] + dir[0] * mid, from[1] + dir[1] * mid)) lo = mid;
    else hi = mid;
  }
  return lo;
}

/** The arrows of a passage's plate centered on `center`: a one-way passage has one, at the end it leads to; a two-way passage one at each end, along the line between the two cell centers
 *  (not the side's normal: a side need not be square to the passage). Each arrow grows out of the plate's frame: its base follows the plate's outline (rounded ends included) and is buried
 *  in the plate, which is drawn over the arrows, so no gap shows between the two whatever the angle. Without a plate (`backgroundShape` none, a door) the base is the box's edge. */
function directionArrows(
  center: readonly [number, number], plate: { width: number; height: number }, oneWayDir: readonly [number, number] | null, toward: readonly [readonly [number, number], readonly [number, number]],
  style: ScenarioConditionSettings, hasPlate = true,
): [number, number][][] {
  // `toward` holds the directions to the second and to the first node; a one-way passage keeps the one nearer to its own direction.
  const dirs: (readonly [number, number])[] = oneWayDir
    ? [oneWayDir[0] * toward[0][0] + oneWayDir[1] * toward[0][1] >= oneWayDir[0] * toward[1][0] + oneWayDir[1] * toward[1][1] ? toward[0] : toward[1]]
    : [toward[0], toward[1]];
  const shaped = hasPlate && style.backgroundShape !== "none";
  const body = shaped ? style : { ...style, backgroundShape: "rectangle" as const, cornerRadius: 0 };
  const half = style.arrowWidth / 2;
  return dirs.map(([dx, dy]) => {
    // The two long edges of the arrow's base run parallel to the direction, `half` to each side of the ray from the center; each leaves the plate at its own point.
    const edges = [-1, 1].map((sign): { out: [number, number]; inside: [number, number] } => {
      const origin: [number, number] = [-dy * half * sign, dx * half * sign];
      const from = plateContains(plate, body, origin[0], origin[1]) ? origin : ([0, 0] as [number, number]);
      const distance = plateExitDistance(plate, body, from, [dx, dy]) + style.arrowOffset;
      const exit: [number, number] = [from[0] + dx * distance, from[1] + dy * distance];
      const shift: [number, number] = from === origin ? [0, 0] : origin;
      const out: [number, number] = [center[0] + exit[0] + shift[0], center[1] + exit[1] + shift[1]];
      // A point deep in the plate (halfway to its center) buries the base.
      const inside: [number, number] = shaped ? [center[0] + exit[0] / 2, center[1] + exit[1] / 2] : out;
      return { out, inside };
    });
    const tip: [number, number] = [center[0] + dx * (plateExitDistance(plate, body, [0, 0], [dx, dy]) + style.arrowOffset + style.arrowLength), center[1] + dy * (plateExitDistance(plate, body, [0, 0], [dx, dy]) + style.arrowOffset + style.arrowLength)];
    return [tip, edges[0].out, edges[0].inside, edges[1].inside, edges[1].out];
  });
}

/** The wall-layout part of `ScenarioConditionLayoutInput` (the one-way sides). */
export const wallsConditionLayoutInput = (wallEdges: readonly WallEdge[]): Pick<ScenarioConditionLayoutInput, "oneWaySides"> =>
  ({ oneWaySides: oneWaySidesOfWalls(wallEdges) });

/** The one-way passages of a wall layout by side: the unit direction each leads in. */
export function oneWaySidesOfWalls(wallEdges: readonly WallEdge[]): Map<string, readonly [number, number]> {
  const sides = new Map<string, readonly [number, number]>();
  for (const edge of wallEdges) {
    if (!edge.oneWayDir) continue;
    const norm = Math.hypot(edge.oneWayDir.dx, edge.oneWayDir.dy);
    if (norm > 0) sides.set(sideKey(edge.a, edge.b), [edge.oneWayDir.dx / norm, edge.oneWayDir.dy / norm]);
  }
  return sides;
}

/** The one-way passages of a corridor layout by side (GitHub issue #1174): the unit direction each leads in. */
export function oneWaySidesOfSegments(segments: readonly CorridorSegment[], nodeById: ReadonlyMap<number, Pick<NodeDto, "x" | "y">>): Map<string, readonly [number, number]> {
  const sides = new Map<string, readonly [number, number]>();
  for (const seg of segments) {
    if (!seg.oneWayDir) continue;
    const from = nodeById.get(seg.fromNode);
    const to = nodeById.get(seg.toNode);
    if (!from || !to) continue;
    const norm = Math.hypot(seg.oneWayDir.dx, seg.oneWayDir.dy);
    if (norm > 0) sides.set(sideKey([from.x, from.y], [to.x, to.y]), [seg.oneWayDir.dx / norm, seg.oneWayDir.dy / norm]);
  }
  return sides;
}

/** The corridor segments without the one-way passages a condition stands on (GitHub issue #1174): their indicator is not drawn, the direction arrows stand for it. A door keeps its indicator (`doorOneWayShifts`). */
export function withoutConditionedOneWaySegments(segments: readonly CorridorSegment[], drawables: readonly ScenarioConditionDrawable[]): CorridorSegment[] {
  const conditioned = new Set(drawables.filter((d) => d.oneWay && !d.door).map((d) => nodePairKey(d.fromNode, d.nodeId)));
  return conditioned.size === 0 ? [...segments] : segments.filter((seg) => !(seg.oneWayDir && conditioned.has(nodePairKey(seg.fromNode, seg.toNode))));
}

export const nodePairKey = (a: number, b: number): string => (a < b ? `${a}|${b}` : `${b}|${a}`);

/** The wall edges without the one-way passages a condition stands on: their indicator is not drawn (the direction arrows of the condition stand for it). A door keeps its indicator, moved clear of the door's symbol by `shifts` (`doorOneWayShifts`: by side key, an offset vector in px). */
export function withoutConditionedOneWays(wallEdges: readonly WallEdge[], drawables: readonly ScenarioConditionDrawable[], shifts: ReadonlyMap<string, DoorOneWayShift> = new Map()): WallEdge[] {
  const conditioned = new Set(drawables.filter((d) => d.oneWay && !d.door).map((d) => d.key));
  return wallEdges
    .filter((edge) => !(edge.oneWayDir && conditioned.has(sideKey(edge.a, edge.b))))
    .map((edge) => {
      const shift = edge.oneWayDir ? shifts.get(sideKey(edge.a, edge.b)) : undefined;
      // The wall under a door is not drawn (the door is the wall: its gaps must show the floor); only the passage's indicator is.
      return shift === undefined ? edge : { ...edge, oneWayDir: { dx: shift.dir[0], dy: shift.dir[1] }, oneWayOffset: shift.offset, wallHidden: true };
    });
}

/** The one-way doors by side key (`ScenarioConditionDrawable.key`, and `nodePairKey` of the nodes for corridors): the clearance (px) the passage's indicator keeps from the door's center along the passage
 *  (`passDir`), without the indicator's own extent: the symbol's reach, half the door's thickness and a small margin (`tight`: a smaller one). The open door ("swing") has its indicator before it
 *  (`before`: on the `backDir` side, pointing along the passage), the other styles behind it (on the `passDir` side). */
export function doorOneWayClearances(drawables: readonly ScenarioConditionDrawable[], doorThickness: number, byNodes = false, tight = false): Map<string, DoorOneWayClearance> {
  const clearances = new Map<string, DoorOneWayClearance>();
  for (const d of drawables) {
    if (!d.oneWay || !d.door || !d.door.passDir || !d.door.backDir) continue;
    const bar = d.door.style === "tick";
    const margin = tight ? (bar ? DOOR_BAR_INDICATOR_MARGIN_TIGHT : DOOR_INDICATOR_MARGIN_TIGHT) : (bar ? DOOR_BAR_INDICATOR_MARGIN : DOOR_INDICATOR_MARGIN);
    const before = d.door.style === "swing";
    // The open door's leaf lies to one side of the wall: before the door the indicator only has to clear what really reaches that side (nothing, when the leaf swings away from it).
    const reach = before ? Math.max(0, doorExtentAlong(d, d.door.backDir)) : doorReach(d.door.style, d.door.size);
    clearances.set(byNodes ? nodePairKey(d.fromNode, d.nodeId) : d.key, { clearance: reach + doorThickness / 2 + margin, flow: before ? [-d.door.backDir[0], -d.door.backDir[1]] : d.door.passDir, place: before ? d.door.backDir : d.door.passDir, before, center: d.center });
  }
  return clearances;
}

/** How far (px) the strokes of a door reach from its center along the unit vector `dir` (negative: all of them lie on the other side of it). */
function doorExtentAlong(d: ScenarioConditionDrawable, dir: readonly [number, number]): number {
  const door = d.door!;
  const { lines } = doorGeometry(d.side, d.center, door.style, door.size);
  return Math.max(...lines.flat().map(([x, y]) => (x - d.center[0]) * dir[0] + (y - d.center[1]) * dir[1]));
}

/** Where the indicator of a door stands, as an offset (px) from the door's center: along `place` (the corridor's leg toward the cell the passage leads to, or for the open door toward the one it leads out of), clear of the door by `clearance` and the indicator's own `extent` on the side that faces the door (its rear behind the door, its tip before it). */
export const doorIndicatorOffset = (c: DoorOneWayClearance, extent: { front: number; rear: number }): [number, number] => {
  const distance = c.clearance + (c.before ? extent.front : extent.rear);
  return [c.place[0] * distance, c.place[1] * distance];
};

/** `doorOneWayClearances` with an indicator of `extent`: where each indicator stands (`DoorOneWayShift`). */
export function doorOneWayShifts(drawables: readonly ScenarioConditionDrawable[], doorThickness: number, extent: { front: number; rear: number }, byNodes = false, tight = false): Map<string, DoorOneWayShift> {
  const shifts = new Map<string, DoorOneWayShift>();
  for (const [key, c] of doorOneWayClearances(drawables, doorThickness, byNodes, tight)) shifts.set(key, { offset: doorIndicatorOffset(c, extent), dir: c.flow });
  return shifts;
}

/** The room (px) between a door symbol and its passage's indicator; the bar gets more: its stroke is thin and long, and reads as one with a close indicator. */
const DOOR_INDICATOR_MARGIN = 2;
const DOOR_BAR_INDICATOR_MARGIN = 6;
/** The same in Vector by walls, whose indicators stand closer. */
const DOOR_INDICATOR_MARGIN_TIGHT = 1;
const DOOR_BAR_INDICATOR_MARGIN_TIGHT = 4;

/** How far an indicator stands from a door: `clearance` (px) from the door's `center` along the unit direction `place`, the indicator's own extent not counted; `flow` is the direction the indicator points in (that of the passage there), `before`: it stands on the side the passage comes from. */
export interface DoorOneWayClearance { clearance: number; flow: [number, number]; place: [number, number]; before: boolean; center: [number, number] }

/** Where a one-way door's indicator stands: `offset` (px) from the door's center, pointing along the unit direction `dir`. */
export interface DoorOneWayShift { offset: [number, number]; dir: [number, number] }

const sideKey = (a: readonly [number, number], b: readonly [number, number]): string => {
  const [low, high] = a[0] < b[0] || (a[0] === b[0] && a[1] < b[1]) ? [a, b] : [b, a];
  return `${low[0]},${low[1]}|${high[0]},${high[1]}`;
};

/** A one-way door's directions: toward the cell the passage leads to is the one of `toward` nearer to `oneWayDir`, the other leads back. */
function doorDirections(toward: readonly [readonly [number, number], readonly [number, number]], oneWayDir: readonly [number, number]): { passDir: [number, number]; backDir: [number, number] } {
  const score = (t: readonly [number, number]) => t[0] * oneWayDir[0] + t[1] * oneWayDir[1];
  const [pass, back] = score(toward[0]) >= score(toward[1]) ? [toward[0], toward[1]] : [toward[1], toward[0]];
  return { passDir: [pass[0], pass[1]], backDir: [back[0], back[1]] };
}

/** The plates and doors as footprints the navigation labels keep clear of (edge mode, adaptive positioning): a plate is a thick line through its horizontal middle, a door a round footprint around its symbol (`doorReach`) and its wall of `doorThickness`. */
export function conditionObstacles(drawables: readonly ScenarioConditionDrawable[], doorThickness: number): NavigationObstacle[] {
  return drawables.flatMap((d): NavigationObstacle[] => {
    if (d.door) return [{ x: d.center[0], y: d.center[1], r: doorReach(d.door.style, d.door.size) + doorThickness / 2 }];
    return d.box ? [{ points: [d.box.x, d.center[1], d.box.x + d.box.w, d.center[1]], reach: d.box.h / 2 }] : [];
  });
}

/** The text sizes the auto-fit tries, from the smallest legible to a generous cap. */
const FIT_SIZE_RANGE: { min: number; max: number } = { min: 1, max: 100 };
/** The widest comparison a plate holds on one line, measured by the auto-fit next to its icon. */
const FIT_SAMPLE = "≥ 10";

/** The auto-fit of the text size (the plate's `style` apart from `textSize`): the largest size at which one line, an icon and its widest comparison, fits the plate as the layout builds it.
 *  The icon is the tallest piece (`CONDITION_ICON_SCALE` times the text), so it binds the height; with a fixed width the line's width binds too, the shape's ends and the margin
 *  included (`plateSize`). A complex condition wraps into such lines (a taller plate), so one line stands for it. `null` without a plate. */
export function fitConditionTextSize(style: ScenarioConditionSettings): number | null {
  if (style.backgroundShape === "none") return null;
  const fits = (textSize: number): boolean => {
    const iconSize = textSize * CONDITION_ICON_SCALE;
    if (iconSize > style.height - 2 * Math.max(style.textMargin, 0)) return false;
    if (style.autoWidth) return true;
    const content = iconSize + textSize * PART_GAP_SCALE + measureText(FIT_SAMPLE, style.textFont, textSize).width;
    return plateSize({ ...style, textSize, autoWidth: true }, content, 1, 0, iconSize).width <= style.width;
  };
  // A size that fits makes every smaller one fit: the largest is found by bisection (the width is measured through a canvas, so the tries stay few).
  let low = FIT_SIZE_RANGE.min;
  let high = FIT_SIZE_RANGE.max;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (fits(mid)) low = mid;
    else high = mid - 1;
  }
  return low;
}

/** What the plates give the passage events (`FloorScenarioInput`): round footprints (the larger half-side) that make a side carrying a plate crowded, so its events take a callout,
 *  and points across the plates' boxes, so a callout never sits in a cell a plate reaches into. A door has no plate. */
export function conditionEventInput(drawables: readonly ScenarioConditionDrawable[]): { conditionObstacles: { x: number; y: number; r: number }[]; conditionPoints: [number, number][] } {
  const boxes = drawables.flatMap((d) => (d.box ? [{ box: d.box, center: d.center }] : []));
  const conditionPoints: [number, number][] = [];
  for (const { box } of boxes) {
    // Three rows (top, middle, bottom): a plate is a thin strip, so a cell it reaches into is crossed by one of them.
    const rows = [box.y, box.y + box.h / 2, box.y + box.h];
    for (let x = box.x; x < box.x + box.w + PLATE_SAMPLE_STEP; x += PLATE_SAMPLE_STEP) {
      for (const y of rows) conditionPoints.push([Math.min(x, box.x + box.w), y]);
    }
  }
  return { conditionObstacles: boxes.map(({ box, center }) => ({ x: center[0], y: center[1], r: Math.max(box.w, box.h) / 2 })), conditionPoints };
}

/** The spacing of the points sampled along a plate's box, in pixels: finer than any cell. */
const PLATE_SAMPLE_STEP = 3;

/** The plates' centers: where a teleport connector avoids. */
export const conditionAvoidancePoints = (drawables: readonly ScenarioConditionDrawable[]): [number, number][] =>
  drawables.filter((d) => d.box).map((d) => [d.center[0], d.center[1]]);

/** Whether a plate's box and a round footprint (radius `r` at `x`,`y`) share area. */
export function boxOverlapsCircle(box: { x: number; y: number; w: number; h: number }, x: number, y: number, r: number): boolean {
  const nearX = Math.max(box.x, Math.min(x, box.x + box.w));
  const nearY = Math.max(box.y, Math.min(y, box.y + box.h));
  return Math.hypot(x - nearX, y - nearY) < r;
}

/** Whether a plate's box and a polyline (`points` as x, y pairs) with a half width `reach` share area. */
export function boxOverlapsPolyline(box: { x: number; y: number; w: number; h: number }, points: readonly number[], reach: number): boolean {
  const grown = { x: box.x - reach, y: box.y - reach, w: box.w + 2 * reach, h: box.h + 2 * reach };
  for (let i = 0; i + 3 < points.length; i += 2) {
    const [ax, ay, bx, by] = [points[i], points[i + 1], points[i + 2], points[i + 3]];
    const steps = Math.max(2, Math.ceil(Math.hypot(bx - ax, by - ay) / 2));
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const px = ax + (bx - ax) * t;
      const py = ay + (by - ay) * t;
      if (px >= grown.x && px <= grown.x + grown.w && py >= grown.y && py <= grown.y + grown.h) return true;
    }
  }
  return false;
}

/** Whether a plate's box shares area with an obstacle. */
export const boxOverlapsObstacle = (box: { x: number; y: number; w: number; h: number }, obstacle: NavigationObstacle): boolean =>
  "points" in obstacle ? boxOverlapsPolyline(box, obstacle.points, obstacle.reach) : boxOverlapsCircle(box, obstacle.x, obstacle.y, obstacle.r);
