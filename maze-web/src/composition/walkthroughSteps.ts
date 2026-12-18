import type { FieldConfig } from "../fieldConfig";
import { getCellCenter, getFaceEdgeSegment, getNeighborData } from "../domain/tessellationGeometry";
import { faceIndexTo } from "../domain/faceNeighbors";
import type { WalkthroughMode, WalkthroughOrientation } from "./walkthroughData";

/** What the solution walkthrough reads of the maze: the route's node ids and, per node, its cell and floor. */
export interface WalkthroughNode {
  id: number;
  x: number;
  y: number;
  level?: number;
}

export interface WalkthroughInput {
  /** `RouteInfoDto.path`: every maze node from start to finish. */
  path: readonly number[];
  node: (id: number) => WalkthroughNode | undefined;
  /** The field config of a floor, by the node's `level`. */
  cfgOf: (level: number) => FieldConfig | undefined;
  /** How many ways forward a node offers besides the way back it was entered by (`null` entry for the start). A node with more than
   *  one is a decision, so it is a step even when the route goes straight on. */
  forwardChoices: (id: number, enteredFrom: number | null) => number;
  /** The kind of connection a jump from node `from` to node `to` goes through; `null` when it is none of the known kinds. */
  linkOf?: (from: number, to: number) => WalkthroughLink | null;
  /** How much of the route is written down, `compact` when omitted. */
  mode?: WalkthroughMode;
  /** What directions are measured from, `absolute` when omitted (see `WalkthroughOrientation`). */
  orientation?: WalkthroughOrientation;
}

/** What a jump goes through, as the app's own tool icons name it: a teleport or a vertical passage (each two-way or one-way) or an
 *  elevator. */
export type WalkthroughLink =
  | "teleport_two_way" | "teleport_one_way" | "vertical_passage_two_way" | "vertical_passage_one_way" | "elevator";

export type WalkthroughDirection = "up" | "right" | "down" | "left";

/** One symbol of the walkthrough. `angle` is the direction of the exit in canvas space (radians, screen Y down, 0 is to the right):
 *  from the centre of the cell to the centre of the side the route leaves it through. In the relative orientation it is the turn
 *  from the player's heading instead, with straight ahead drawn as up. `null` for a jump (teleport, vertical
 *  passage, elevator), which has no side on the canvas. `direction` is the screen direction of the exit, only for a square cell (four
 *  sides, exit on a screen axis), where the letters style is defined. */
export interface WalkthroughStep {
  nodeId: number;
  angle: number | null;
  direction: WalkthroughDirection | null;
  /** The cell the step is made in, so a step can be drawn as its cell (icons style). */
  cell: { x: number; y: number; level: number };
  /** The player's heading on entering the cell, in canvas space (up at the start and after a jump, where there is no way in). */
  heading: number;
  /** The relative direction of this step is not unique: the heading is unknown (the start, or the landing of a jump) and the cell
   *  leads on in more than one way, so a player cannot tell which way they face. Dead ends and bends have one way on and are never ambiguous. */
  ambiguous: boolean;
  /** Exit side's index in the cell's faces (`getNeighborData` order); `null` for a jump. */
  face: number | null;
  /** The connection a jump goes through, for its icon; `null` for a move to a neighbouring cell and for a jump of unknown kind. */
  link: WalkthroughLink | null;
  /** The node a jump lands on (`null` for a move), so its icon can show where the connection leads (an elevator's floor badge). */
  toNode: number | null;
}

/** An exit closer than this (radians) to a screen axis lies on it. */
const SAME_HEADING = 1e-3;

/** The screen direction of an exit, only for a four-sided cell whose exit lies on a screen axis: that is a square cell as the
 *  canvas shows it (the letters style is defined for squares only). Decided by the cell's shape, not by the tessellation's kind. */
function axisDirection(angle: number, faces: number): WalkthroughDirection | null {
  if (faces !== 4) return null;
  const quarter = angle / (Math.PI / 2);
  if (Math.abs(quarter - Math.round(quarter)) > SAME_HEADING) return null;
  switch (((Math.round(quarter) % 4) + 4) % 4) {
    case 0: return "right";
    case 1: return "down";
    case 2: return "left";
    default: return "up";
  }
}

/** The exit of `from` towards the adjacent cell `to` of the same floor: the face index and the heading from the cell's centre to
 *  that face's contact point, or `null` when the cells are not neighbours. */
export function exitOf(
  cfg: FieldConfig, from: { x: number; y: number }, to: { x: number; y: number },
): { face: number; angle: number; faces: number } | null {
  const { offsets } = getNeighborData(cfg, from.x, from.y);
  // Seam-aware: a glued face leads to its seam partner, which is no neighbour by offset.
  const face = faceIndexTo(cfg, [from.x, from.y], [to.x, to.y]);
  if (face === -1) return null;
  const edge = getFaceEdgeSegment([from.x, from.y], face, cfg);
  if (!edge) return null;
  const centre = getCellCenter(from.x, from.y, cfg);
  return { face, faces: offsets.length, angle: Math.atan2(edge.contact.y - centre.y, edge.contact.x - centre.x) };
}

/** The heading of a player who stepped from `from` into the adjacent cell `to`: from the contact point of the side it came in by to
 *  the cell's centre, in `to`'s own frame (so a hop through a glued face keeps the heading across the seam). `null` when it is no move. */
function entryHeading(cfg: FieldConfig, from: { x: number; y: number }, to: { x: number; y: number }): number | null {
  const face = faceIndexTo(cfg, [to.x, to.y], [from.x, from.y]);
  if (face === -1) return null;
  const edge = getFaceEdgeSegment([to.x, to.y], face, cfg);
  if (!edge) return null;
  const centre = getCellCenter(to.x, to.y, cfg);
  return Math.atan2(centre.y - edge.contact.y, centre.x - edge.contact.x);
}

/** Straight ahead on the canvas: up. */
const UP = -Math.PI / 2;

/** An angle brought into (-PI, PI]. */
function normalized(angle: number): number {
  return Math.atan2(Math.sin(angle), Math.cos(angle));
}

/** The steps of the walkthrough: the start (always a move from it, even out of a dead end), every decision (a cell with more than
 *  one way forward, whichever way the route goes) and every jump. The finish is not a step: nothing is done there. A bend of a
 *  corridor, where there is only one way on, adds nothing. */
export function walkthroughSteps(input: WalkthroughInput): WalkthroughStep[] {
  const steps: WalkthroughStep[] = [];
  const { path } = input;
  const cellKey = (id: number): string | null => {
    const n = input.node(id);
    return n ? `${n.level ?? 0}:${n.x}:${n.y}` : null;
  };
  // Consecutive nodes of one split tile are one visit of the cell: the route stays in it, so it is one place to move from, left
  // through the last of those nodes. Without this the start would be lost when the route begins inside such a tile.
  const visits: { first: number; last: number }[] = [];
  for (let i = 0; i < path.length; i++) {
    const key = cellKey(path[i]);
    const prev = visits[visits.length - 1];
    if (prev && key !== null && key === cellKey(path[prev.last])) prev.last = i;
    else visits.push({ first: i, last: i });
  }
  const mode = input.mode ?? "compact";
  const relative = input.orientation === "relative";
  let afterJump = false;
  // The player's heading entering the visit, `null` at the start and after a jump.
  let entry: number | null = null;
  for (let v = 0; v < visits.length - 1; v++) {
    const { first, last } = visits[v];
    const current = input.node(path[last]);
    const next = input.node(path[last + 1]);
    if (!current || !next) { afterJump = false; entry = null; continue; }
    const level = current.level ?? 0;
    const cfg = input.cfgOf(level);
    const exit = cfg && (next.level ?? 0) === level ? exitOf(cfg, current, next) : null;
    let choices = 0;
    for (let k = first; k <= last; k++) choices += input.forwardChoices(path[k], k > 0 ? path[k - 1] : null);
    const jump = exit === null;
    // `minimal`: only the decisions. `compact`: the decisions, the move from the start (even out of a dead end), every jump and the
    // move that follows it. `full`: every move, so a straight corridor of three cells is three steps.
    const heading = entry ?? UP;
    const angle = exit ? (relative ? normalized(exit.angle - heading + UP) : exit.angle) : null;
    const step = mode === "full" || choices > 1 || (mode === "compact" && (v === 0 || jump || afterJump));
    if (step) {
      steps.push({
        nodeId: path[last],
        angle,
        direction: exit && angle !== null ? axisDirection(angle, exit.faces) : null,
        heading,
        ambiguous: entry === null && choices > 1,
        cell: { x: current.x, y: current.y, level },
        face: exit ? exit.face : null,
        link: exit ? null : (input.linkOf?.(path[last], path[last + 1]) ?? null),
        toNode: exit ? null : path[last + 1],
      });
    }
    afterJump = jump;
    entry = cfg && exit ? entryHeading(cfg, current, next) : null;
  }
  return steps;
}
