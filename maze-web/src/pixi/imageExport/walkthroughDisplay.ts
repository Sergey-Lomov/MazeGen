import { Container, Graphics } from "pixi.js";
import * as m from "~/paraglide/messages";
import { useMazeStore } from "../../store/mazeStore";
import type { MazeStore } from "../../store/storeTypes";
import { floorView } from "../floorView";
import { getTileDiagram } from "../../domain/tessellationGeometry";
import type { WalkthroughData } from "../../composition/walkthroughData";
import { walkthroughLayout } from "../../composition/walkthroughData";
import { alphaOf } from "../../composition/colorAlpha";
import { lettersSupported, projectWalkthroughSteps } from "../../composition/walkthroughRoute";
import type { WalkthroughDirection, WalkthroughStep } from "../../composition/walkthroughSteps";
import { createLinkIconBuilder } from "./walkthroughLinkIcon";
import { makeCenteredLabel } from "../renderers/msdfFont";
import { NavigationRenderer } from "../renderers/NavigationRenderer";
import { navigationLabelFootprint } from "../../domain/selectors/mazeSelectors/navigationMarkers";
import { projectWalkthroughMarks, walkthroughMarksText } from "../../composition/walkthroughMarks";
import { layoutText } from "./textLayout";
import { makeTextMeasure } from "./textMeasure";
import { addTextLines } from "./textLines";

/** The arrow's stroke width as a share of the symbol's side. */
const ARROW_WIDTH_RATIO = 0.1;
/** Half the length of an arrow and its head, as shares of the symbol's side: the arrow spans the whole symbol. */
const ARROW_HALF = 0.5;
const ARROW_HEAD = 0.3;
const JUMP_RADIUS = 0.18;
/** The ellipsis dots' radius and spacing as shares of the symbol's side. */
const ELLIPSIS_RADIUS = 0.07;
const ELLIPSIS_STEP = 0.25;

const LETTER_KEYS: Record<WalkthroughDirection, () => string> = {
  up: () => m["composition.walkthrough.letter.up"](),
  right: () => m["composition.walkthrough.letter.right"](),
  down: () => m["composition.walkthrough.letter.down"](),
  left: () => m["composition.walkthrough.letter.left"](),
};

/** The letters of the relative orientation: ahead and back instead of up and down. */
const RELATIVE_LETTER_KEYS: Record<WalkthroughDirection, () => string> = {
  ...LETTER_KEYS,
  up: () => m["composition.walkthrough.letter.forward"](),
  down: () => m["composition.walkthrough.letter.back"](),
};

/** Builds the icon of a jump's connection, or `null` when it has none to draw. */
type LinkIcons = (step: WalkthroughStep) => Container | null;

/** The connection's entry icon, drawn by the maze's own renderers in the look of the active render mode (`createLinkIconBuilder`),
 *  scaled to fit the symbol and centred on it. A jump of unknown kind, or one with no marker to show, gets a ring. */
function linkSymbol(step: WalkthroughStep, size: number, color: number, alpha: number, icons: LinkIcons): Container {
  const icon = icons(step);
  if (!icon) {
    const ring = new Graphics();
    ring.circle(0, 0, size * JUMP_RADIUS).stroke({ width: size * ARROW_WIDTH_RATIO, color, alpha });
    return ring;
  }
  const b = icon.getLocalBounds();
  const extent = Math.max(b.width, b.height);
  icon.position.set(-(b.x + b.width / 2), -(b.y + b.height / 2));
  const holder = new Container();
  holder.addChild(icon);
  if (extent > 0) holder.scale.set(size / extent);
  return holder;
}

function arrowSymbol(step: WalkthroughStep, size: number, color: number, alpha: number, icons: LinkIcons): Container {
  const { angle } = step;
  if (angle === null) return linkSymbol(step, size, color, alpha, icons);
  const g = new Graphics();
  const half = size * ARROW_HALF;
  const head = size * ARROW_HEAD;
  // A translucent shaft stops at the head's base, so it does not lie over the head.
  g.moveTo(-half, 0).lineTo(alpha < 1 ? half - head : half - head * 0.6, 0).stroke({ width: size * ARROW_WIDTH_RATIO, color, alpha });
  g.poly([half, 0, half - head, -head * 0.6, half - head, head * 0.6]).fill({ color, alpha });
  g.rotation = angle;
  return g;
}

/** A cell's tile in the symbol's frame: its vertices and sides around the middle of its bounding box, the bounding box's longer
 *  side, and a key that tells the shape apart from the others whatever its turn. */
export interface TileView {
  diagram: NonNullable<ReturnType<typeof getTileDiagram>>;
  cx: number;
  cy: number;
  extent: number;
  shape: string;
}

/** The tile turned by `rotation` radians around its centre (the origin of the diagram). */
function rotatedDiagram(diagram: TileView["diagram"], rotation: number): TileView["diagram"] {
  if (rotation === 0) return diagram;
  const cos = Math.cos(rotation);
  const sin = Math.sin(rotation);
  const turn = (p: { x: number; y: number }) => ({ x: p.x * cos - p.y * sin, y: p.x * sin + p.y * cos });
  return {
    vertices: diagram.vertices.map(turn),
    sides: diagram.sides.map((side) => ({ ...side, v0: turn(side.v0), v1: turn(side.v1), contact: turn(side.contact), polyline: side.polyline.map(turn) })),
  };
}

/** The step's cell as a tile. `rotation` turns it around its centre: in the relative orientation the player's heading points up. */
function tileView(step: WalkthroughStep, state: MazeStore, rotation: number): TileView | null {
  const floor = state.floors[step.cell.level];
  const cfg = floor ? floorView(state, floor.id)?.activeFieldConfig : undefined;
  const raw = cfg ? getTileDiagram(step.cell.x, step.cell.y, cfg) : null;
  if (!raw || raw.vertices.length === 0) return null;
  const diagram = rotatedDiagram(raw, rotation);
  const xs = diagram.vertices.map((v) => v.x);
  const ys = diagram.vertices.map((v) => v.y);
  const sides = diagram.vertices.map((v, i) => {
    const w = diagram.vertices[(i + 1) % diagram.vertices.length];
    return Math.hypot(w.x - v.x, w.y - v.y).toFixed(2);
  }).sort();
  return {
    diagram,
    // Centred on the tile's bounding box, not its centroid: a triangle's centroid sits off the middle of its box, so it would look
    // shifted up or down in a row.
    cx: (Math.min(...xs) + Math.max(...xs)) / 2,
    cy: (Math.min(...ys) + Math.max(...ys)) / 2,
    extent: Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys), 1e-6),
    shape: `${diagram.vertices.length}:${sides.join(",")}`,
  };
}

/** The scale of each shape among the walkthrough's tiles: the smallest that fits one of its turns into the symbol, so cells of one
 *  shape are one size in every rotation (a triangle up or down, the squares of 3.4.6.4) and none outgrows the symbol. */
export function shapeScales(tiles: readonly (TileView | null)[], size: number): Map<string, number> {
  const scales = new Map<string, number>();
  for (const t of tiles) if (t) scales.set(t.shape, Math.min(scales.get(t.shape) ?? Infinity, size / t.extent));
  return scales;
}

/** The step's cell drawn as its tile, side by side: the side the route leaves through in the target colour, the others in the
 *  non-target colour, all at `lineWidth`. A jump has no tile: it is the connection's icon alone, with no cell frame (a ring when its
 *  kind is unknown). */
function iconSymbol(
  step: WalkthroughStep, size: number, color: number, alpha: number, otherColor: number, otherAlpha: number, lineWidth: number, tile: TileView | null, scales: Map<string, number>, icons: LinkIcons,
): Container {
  if (step.face === null) return linkSymbol(step, size, color, alpha, icons);
  const root = new Container();
  const g = new Graphics();
  root.addChild(g);
  if (!tile) return root;
  const { diagram, cx, cy } = tile;
  const k = scales.get(tile.shape) ?? size / tile.extent;
  const drawSide = (index: number, sideColor: number, sideAlpha: number): void => {
    const polyline = diagram.sides[index]?.polyline;
    if (!polyline || polyline.length === 0) return;
    g.moveTo((polyline[0].x - cx) * k, (polyline[0].y - cy) * k);
    for (const p of polyline.slice(1)) g.lineTo((p.x - cx) * k, (p.y - cy) * k);
    g.stroke({ width: lineWidth, color: sideColor, alpha: sideAlpha, cap: "round", join: "round" });
  };
  // The target side goes last, over the corners it shares with its neighbours.
  diagram.sides.forEach((_, i) => { if (i !== step.face) drawSide(i, otherColor, otherAlpha); });
  drawSide(step.face, color, alpha);
  return root;
}

/** Three dots in a row, the mark of a walkthrough that did not fit: it stands in the last cell of the table. */
function ellipsisSymbol(size: number, color: number, alpha: number): Graphics {
  const g = new Graphics();
  const step = size * ELLIPSIS_STEP;
  for (const dx of [-step, 0, step]) g.circle(dx, 0, size * ELLIPSIS_RADIUS).fill({ color, alpha });
  return g;
}

/** The walkthrough as a string (GitHub issue #1141): the marks' texts with a separator between, wrapped and cut to the frame like the text
 *  element's text (`layoutText`), from its top-left corner, in the element's font, size and color. The lines are placed by the same
 *  rule as the text element's: a fixed ink correction from a reference glyph, so no line moves with its letters. */
function textDisplay(d: WalkthroughData, text: string): Container {
  const root = new Container();
  root.position.set(d.x + d.width / 2, d.y + d.height / 2);
  const color = Number.parseInt(d.color.slice(1), 16);
  const measure = makeTextMeasure(d.font, d.fontSize);
  const lines = layoutText({ text, width: d.width, height: d.height, fontSize: d.fontSize, align: "top_left" }, measure);
  addTextLines(root, lines, d.font, d.fontSize, color, alphaOf(d.colorAlpha));
  return root;
}

/** The walkthrough by marks (GitHub issue #1141): each step is the renderer's own navigation mark, drawn by `NavigationRenderer` in the
 *  look the renderer's settings give it and scaled so that the mark with its border and gap fits the symbol size. */
function marksDisplay(d: WalkthroughData, state: MazeStore): Container {
  const root = new Container();
  const marks = projectWalkthroughMarks(state);
  if (!marks || marks.navigation === "none" || marks.steps.length === 0) return root;
  if (marks.representation === "text") return textDisplay(d, walkthroughMarksText(marks, d));
  root.position.set(d.x, d.y);
  const layout = walkthroughLayout(d, marks.steps.length);
  const overflow = !layout.fits;
  // The walkthrough's marks have no gap ring: they are table symbols, not markers over a maze.
  const style = { ...marks.style, gap: 0 };
  const { w, h } = navigationLabelFootprint(style);
  const scale = d.symbolSize / Math.max(w, h, 1e-6);
  const half = d.cellSize / 2;
  marks.steps.slice(0, layout.capacity).forEach((label, i) => {
    const { x, y } = layout.position(i);
    const symbol = new Container();
    if (overflow && i === layout.capacity - 1) {
      symbol.addChild(ellipsisSymbol(d.symbolSize, marks.style.textColor, 1));
    } else {
      new NavigationRenderer(symbol).render({ labels: [{ ...label, pos: [0, 0] }], style, floorColor: marks.floorColor });
      symbol.scale.set(scale);
    }
    symbol.position.set(x + half, y + half);
    root.addChild(symbol);
  });
  return root;
}

/** The solution walkthrough as a table of symbols, one per step, filling the frame left to right and top to bottom (GitHub issue
 *  #1103). Symbols that do not fit are not drawn and the last cell holds an ellipsis instead of its step, so it is clear that
 *  not everything fits; the layer also reports that as a warning (`walkthroughProblem`). A letters walkthrough
 *  on a field that is not square, or a project without a route, draws nothing. The steps are the project's: the display is built
 *  again when the route or the maze changes (`CompositionLayer`). */
export function walkthroughDisplay(d: WalkthroughData): Container {
  const root = new Container();
  const state = useMazeStore.getState();
  if (d.orientation === "marks") return marksDisplay(d, state);
  const icons = createLinkIconBuilder(state);
  const steps = projectWalkthroughSteps(state, d.mode, d.orientation);
  const relative = d.orientation === "relative";
  if (steps.length === 0 || (d.style === "letters" && !lettersSupported(steps))) return root;
  root.position.set(d.x, d.y);
  const color = Number.parseInt(d.color.slice(1), 16);
  const otherColor = Number.parseInt(d.otherColor.slice(1), 16);
  const alpha = alphaOf(d.colorAlpha);
  const otherAlpha = alphaOf(d.otherColorAlpha);
  const layout = walkthroughLayout(d, steps.length);
  const half = d.cellSize / 2;
  const overflow = !layout.fits;
  const shown = steps.slice(0, layout.capacity);
  const tiles = d.style === "icons" ? shown.map((step, i) => (step.face === null || (overflow && i === layout.capacity - 1) ? null : tileView(step, state, relative ? -Math.PI / 2 - step.heading : 0))) : [];
  const scales = shapeScales(tiles, d.symbolSize);
  shown.forEach((step, i) => {
    const { x, y } = layout.position(i);
    let symbol: Container;
    if (overflow && i === layout.capacity - 1) {
      symbol = ellipsisSymbol(d.symbolSize, color, alpha);
    } else if (d.style === "letters" && step.angle === null) {
      symbol = linkSymbol(step, d.symbolSize, color, alpha, icons);
    } else if (d.style === "letters") {
      const letter = step.direction ? (relative ? RELATIVE_LETTER_KEYS : LETTER_KEYS)[step.direction]() : m["composition.walkthrough.letter.jump"]();
      const label = makeCenteredLabel(letter, d.font, d.symbolSize, color);
      label.anchor.set(0.5, 0.5);
      label.alpha = alpha;
      symbol = label;
    } else if (d.style === "arrows") {
      symbol = arrowSymbol(step, d.symbolSize, color, alpha, icons);
    } else {
      symbol = iconSymbol(step, d.symbolSize, color, alpha, otherColor, otherAlpha, d.lineWidth, tiles[i], scales, icons);
    }
    symbol.position.set(x + half, y + half);
    root.addChild(symbol);
  });
  return root;
}
