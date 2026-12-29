import type { NodeDto } from "../../wasm/types";
import type { FieldConfig } from "../../fieldConfig";
import type { ScenarioConditionSettings, VectorByWallsSettings } from "../../store/imageExportTypes";
import type { WallEdge } from "../../domain/renderers/types";
import type { ScenarioPictogram } from "../../domain/scenarioPictograms";
import { faceIndexTo } from "../../domain/faceNeighbors";
import { getFaceEdgeSegment } from "../../domain/tessellationGeometry";
import {
  COMPARE_OP_SYMBOLS, conditionLines, doorVariable, isAboveZero, type ScenarioPassageCondition,
} from "../../domain/selectors/mazeSelectors/scenarioPassageConditions";
import { resolveScenarioVariable } from "../../store/scenarioNodeEventStyle";
import { plateSkewPx, measureText } from "../textFit";
import type { NavigationObstacle } from "../../domain/selectors/mazeSelectors/navigationMarkers";

// Passage conditions of the scenario (GitHub issue #1173) as vector-by-walls draws them: a wall across the passage's side with a plate of text
// on it. This is the layout: where the plate sits and what stands on it, in sheet coordinates. See `Specs/scenario-passage-conditions.md`.

/** The icon is this many times the text size wide (and high). */
const CONDITION_ICON_SCALE = 1.2;
/** The gap between the pieces of a line, as a share of the text size. */
const PART_GAP_SCALE = 0.4;
/** The extra space between two lines of a wrapped condition, as a share of the text size. */
const LINE_GAP_SCALE = 0.2;
/** The length of a door's perpendicular tick, as a multiple of the wall's width (at least 6 px). */
const DOOR_TICK_SCALE = 3;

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
  /** Set for a door: the wall in the variable's color with a short perpendicular tick across its middle. */
  door: { color: number; tick: number } | null;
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
  settings: VectorByWallsSettings;
  wallEdges: readonly WallEdge[];
}

/** The color of a variable's icon: the marker's color while its body is shown, else the pictogram's own (per-variable overrides respected). Also a door's color. */
function variableColor(settings: VectorByWallsSettings, variable: number): number {
  const { style } = resolveScenarioVariable(settings, variable);
  return style.showBody ? style.fillColor : style.pictogramColor;
}

/** What the lines of a condition are made of, measured: `width` of each line and the pieces in it, `x` from the line's left edge. */
function layoutLines(condition: ScenarioPassageCondition["condition"], style: ScenarioConditionSettings, settings: VectorByWallsSettings) {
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
  const oneWaySides = new Map<string, readonly [number, number]>();
  for (const edge of input.wallEdges) {
    if (!edge.oneWayDir) continue;
    const norm = Math.hypot(edge.oneWayDir.dx, edge.oneWayDir.dy);
    if (norm > 0) oneWaySides.set(sideKey(edge.a, edge.b), [edge.oneWayDir.dx / norm, edge.oneWayDir.dy / norm]);
  }
  const wallWidth = settings.wallThickness;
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
    const side = edge.polyline.map(([x, y]): [number, number] => [x, y]);
    const dx = side[side.length - 1][0] - side[0][0];
    const dy = side[side.length - 1][1] - side[0][1];
    const norm = Math.hypot(dx, dy);
    const along: [number, number] = norm > 0 ? [dx / norm, dy / norm] : [1, 0];
    const contact: [number, number] = [edge.contact.x, edge.contact.y];
    const door = style.doors ? doorVariable(entry.condition) : null;
    const oneWayDir = oneWaySides.get(key) ?? null;
    if (door !== null) {
      const tick = Math.max(6, wallWidth * DOOR_TICK_SCALE);
      out.push({
        fromNode: entry.fromNode, nodeId: entry.nodeId, key, oneWay: oneWayDir !== null, side, along, center: contact, width: 0, height: 0, pieces: [],
        door: { color: variableColor(settings, door), tick }, variablesWithoutIcon: [],
        arrows: style.arrows ? directionArrows(contact, { width: tick, height: tick }, oneWayDir, along, style) : [], box: null,
      });
      continue;
    }
    const { lines, iconSize, gap, withoutIcon } = layoutLines(entry.condition, style, settings);
    const lineStep = Math.max(style.textSize, iconSize) + style.textSize * LINE_GAP_SCALE;
    const contentWidth = Math.max(...lines.map((line) => line.width), 0);
    const plate = plateSize(style, contentWidth, lines.length, lineStep, (lines.length - 1) * lineStep + Math.max(style.textSize, iconSize));
    const center = contact;
    const arrows = style.arrows ? directionArrows(center, plate, oneWayDir, along, style) : [];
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

/** The triangles that point along the passage from a plate centered on `center`: a one-way passage has one, at the end it leads to; a two-way passage one at each end, along the side's normal. */
function directionArrows(
  center: readonly [number, number], plate: { width: number; height: number }, oneWayDir: readonly [number, number] | null, along: readonly [number, number], style: ScenarioConditionSettings,
): [number, number][][] {
  const normal: [number, number] = [-along[1], along[0]];
  const dirs: (readonly [number, number])[] = oneWayDir ? [oneWayDir] : [normal, [-normal[0], -normal[1]]];
  return dirs.map(([dx, dy]) => {
    // Where the ray from the center along the direction leaves the plate's box.
    const exit = Math.min(dx === 0 ? Infinity : plate.width / 2 / Math.abs(dx), dy === 0 ? Infinity : plate.height / 2 / Math.abs(dy));
    const baseDistance = exit + style.arrowOffset;
    const base: [number, number] = [center[0] + dx * baseDistance, center[1] + dy * baseDistance];
    const half = style.arrowWidth / 2;
    return [
      [base[0] + dx * style.arrowLength, base[1] + dy * style.arrowLength],
      [base[0] - dy * half, base[1] + dx * half],
      [base[0] + dy * half, base[1] - dx * half],
    ] as [number, number][];
  });
}

/** The wall edges without the one-way passages a condition stands on: their indicator is not drawn (the direction arrows of the condition stand for it). */
export function withoutConditionedOneWays(wallEdges: readonly WallEdge[], drawables: readonly ScenarioConditionDrawable[]): WallEdge[] {
  const conditioned = new Set(drawables.filter((d) => d.oneWay).map((d) => d.key));
  return conditioned.size === 0 ? [...wallEdges] : wallEdges.filter((edge) => !(edge.oneWayDir && conditioned.has(sideKey(edge.a, edge.b))));
}

const sideKey = (a: readonly [number, number], b: readonly [number, number]): string => {
  const [low, high] = a[0] < b[0] || (a[0] === b[0] && a[1] < b[1]) ? [a, b] : [b, a];
  return `${low[0]},${low[1]}|${high[0]},${high[1]}`;
};

/** The plates as footprints the navigation labels keep clear of (edge mode, adaptive positioning): a thick line through the plate's horizontal middle. A door is a wall: no footprint. */
export function conditionObstacles(drawables: readonly ScenarioConditionDrawable[]): NavigationObstacle[] {
  return drawables.flatMap((d): NavigationObstacle[] => (d.box ? [{ points: [d.box.x, d.center[1], d.box.x + d.box.w, d.center[1]], reach: d.box.h / 2 }] : []));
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
