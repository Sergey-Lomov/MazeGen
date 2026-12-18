import type { NodeDto, EdgeDto } from "../../../wasm/types";
import type { FieldConfig } from "../../../fieldConfig";
import type { NavigationSettings } from "../../../store/imageExportTypes";
import type { MarkerShape } from "../../renderers/types";
import { glueColor, AUTO_COLOR_COUNT } from "../../glueColor";
import { toLetters } from "../../renderers/indexLabel";
import { getCellCenter } from "../../tessellationGeometry";
import { isMinimalIndexing } from "../../navigationOptions";
import { buildNodePositions } from "../../splitNodeGeometry";
import { edgeForks, navigationSides, assignSideIndices, sideExits, sidePieces, placeOnOrbits, type SidePiece, type OrbitMarker } from "./navigationEdges";
import { computeLayoutOffsets, HOST_EXTENT_CELL, MARKER_LAYOUT_SPACING, MIN_LAYOUT_SCALE } from "./markerLayout";

/** Navigation markers (GitHub issue #1137) — a label on every node of the navigation graph (or on the
 *  forks only), so a route through a complex topology can be followed. See `Specs/navigation-markers.md`. */

/** How many distinct colors the "Color" marking offers: three rounds of the automatic palette (`glueColor`), the most it hands out
 *  without squeezing. The colors spread the hue of the marking's base color (`symbolColor`) round the wheel, later rounds shift in lightness. */
export const NAVIGATION_COLOR_COUNT = AUTO_COLOR_COUNT * 3;

/** The color of index `index` of the "Color" marking with base color `base`. */
export function navigationIndexColor(index: number, base: number): number {
  return glueColor(index % NAVIGATION_COLOR_COUNT, false, base);
}

/** Distinct shapes of the "Symbol" marking (minimal indexing): every shape the marker shapes offer. */
export const NAVIGATION_SYMBOL_SHAPES: readonly MarkerShape[] = ["circle", "triangle", "square", "diamond", "pentagon", "star", "hexagon", "cross"];

/** The navigation graph reduced to what labelling needs: its nodes and who neighbors whom. Mirrors
 *  `maze_core::graph::nav` (`Specs/nav-graph.md`): a node with exactly two symmetric neighbors that is no teleport,
 *  elevator, vertical-passage or pinned endpoint is a passage node and folds into the corridor between two junctions. */
export interface NavigationGraph {
  /** Node ids of the junction nodes (plus one anchor per pure ring), ascending. */
  nodes: number[];
  /** Neighboring navigation nodes, undirected. */
  neighbors: Map<number, Set<number>>;
  /** Every corridor between two navigation nodes, one entry each: parallel corridors between the same pair stay separate
   *  (`neighbors` merges them). Edge navigation labels these. */
  links: NavigationLink[];
}

/** One corridor of the navigation graph: `path` lists the maze nodes from `from` to `to` (the folded passage nodes between), `hop` marks a
 *  teleport / elevator / vertical edge (its ends are not next to each other). */
export interface NavigationLink {
  from: number;
  to: number;
  path: number[];
  hop: boolean;
}

export function buildNavigationGraph(nodes: readonly NodeDto[], edges: readonly EdgeDto[], pinned: readonly (number | null)[] = []): NavigationGraph {
  const ids = new Set(nodes.map((n) => n.id));
  const out = new Map<number, Set<number>>();
  const inc = new Map<number, Set<number>>();
  const special = new Set<number>(pinned.filter((p): p is number => p !== null));
  for (const id of ids) { out.set(id, new Set()); inc.set(id, new Set()); }
  for (const e of edges) {
    if (!ids.has(e.from) || !ids.has(e.to) || e.from === e.to) continue;
    if (e.kind !== "basic") { special.add(e.from); special.add(e.to); continue; }
    out.get(e.from)!.add(e.to);
    inc.get(e.to)!.add(e.from);
  }
  // Teleport / elevator / vertical edges still count as hops of the graph, they only make their endpoints junctions.
  const hops = new Map<number, Set<number>>();
  for (const id of ids) hops.set(id, new Set());
  for (const e of edges) {
    if (e.kind === "basic" || !ids.has(e.from) || !ids.has(e.to) || e.from === e.to) continue;
    hops.get(e.from)!.add(e.to);
    hops.get(e.to)!.add(e.from);
  }
  const isPassage = (id: number): boolean => {
    if (special.has(id)) return false;
    const o = out.get(id)!;
    const i = inc.get(id)!;
    if (o.size !== 2 || i.size !== 2) return false;
    for (const n of o) if (!i.has(n)) return false;
    return true;
  };

  const sortedIds = [...ids].sort((a, b) => a - b);
  const junctions = sortedIds.filter((id) => !isPassage(id));
  const neighbors = new Map<number, Set<number>>();
  const link = (a: number, b: number) => {
    if (a === b) return;
    (neighbors.get(a) ?? neighbors.set(a, new Set()).get(a)!).add(b);
    (neighbors.get(b) ?? neighbors.set(b, new Set()).get(b)!).add(a);
  };
  const walked = new Set<number>();
  const links: NavigationLink[] = [];
  const linkKeys = new Set<string>();
  const addLink = (path: number[], hop: boolean) => {
    const ordered = path[0] <= path[path.length - 1] ? path : [...path].reverse();
    const key = `${hop ? "h" : "b"}:${ordered.join(",")}`;
    if (linkKeys.has(key)) return;
    linkKeys.add(key);
    links.push({ from: ordered[0], to: ordered[ordered.length - 1], path: ordered, hop });
  };
  for (const j of junctions) {
    neighbors.set(j, neighbors.get(j) ?? new Set());
    for (const [first, hop] of [...[...out.get(j)!].map((n) => [n, false] as const), ...[...hops.get(j)!].map((n) => [n, true] as const)]) {
      let prev = j;
      let cur = first;
      const path = [j];
      for (let guard = 0; isPassage(cur) && guard <= ids.size; guard++) {
        walked.add(cur);
        path.push(cur);
        const next = [...out.get(cur)!].find((n) => n !== prev);
        if (next === undefined) break;
        prev = cur;
        cur = next;
      }
      if (!isPassage(cur)) {
        link(j, cur);
        if (cur !== j) addLink([...path, cur], hop);
      }
    }
  }
  // A ring without a junction keeps one anchor (the lowest id) so it is still a node of the graph.
  const anchors: number[] = [];
  const seen = new Set<number>();
  for (const id of sortedIds) {
    if (!isPassage(id) || walked.has(id) || seen.has(id)) continue;
    anchors.push(id);
    const stack = [id];
    while (stack.length > 0) {
      const cur = stack.pop()!;
      if (seen.has(cur)) continue;
      seen.add(cur);
      for (const n of out.get(cur)!) if (isPassage(n)) stack.push(n);
    }
    neighbors.set(id, new Set());
  }
  return { nodes: [...junctions, ...anchors].sort((a, b) => a - b), neighbors, links };
}

/** A fork: a navigation node with three or more neighbors. */
export function isFork(graph: NavigationGraph, id: number): boolean {
  return (graph.neighbors.get(id)?.size ?? 0) >= 3;
}

/** The nodes that get a label: every navigation node, or the forks only. */
export function navigationDisplayedNodes(graph: NavigationGraph, coverage: NavigationSettings["coverage"]): number[] {
  return coverage === "forks" ? graph.nodes.filter((id) => isFork(graph, id)) : graph.nodes;
}

/** Neighbors among the displayed nodes: a navigation node that is not displayed is looked through. */
export function displayedNeighbors(graph: NavigationGraph, displayed: readonly number[]): Map<number, Set<number>> {
  const shown = new Set(displayed);
  const result = new Map<number, Set<number>>();
  for (const start of displayed) {
    const found = new Set<number>();
    const visited = new Set<number>([start]);
    const queue = [...(graph.neighbors.get(start) ?? [])];
    while (queue.length > 0) {
      const cur = queue.pop()!;
      if (visited.has(cur)) continue;
      visited.add(cur);
      if (shown.has(cur)) { found.add(cur); continue; }
      for (const n of graph.neighbors.get(cur) ?? []) queue.push(n);
    }
    result.set(start, found);
  }
  return result;
}

/** Index per displayed node (0-based). `continuous`: each node its own, in `order`. `minimal`: the lowest index no node
 *  within two hops uses, so a node and all its neighbors are pairwise different while indices repeat elsewhere. */
export function assignNavigationIndices(order: readonly number[], neighbors: Map<number, Set<number>>, indexing: NavigationSettings["indexing"]): Map<number, number> {
  const index = new Map<number, number>();
  if (indexing === "continuous") {
    order.forEach((id, i) => index.set(id, i));
    return index;
  }
  for (const id of order) {
    const used = new Set<number>();
    const near = neighbors.get(id) ?? new Set<number>();
    for (const n of near) {
      const ni = index.get(n);
      if (ni !== undefined) used.add(ni);
      for (const nn of neighbors.get(n) ?? []) {
        const nni = index.get(nn);
        if (nni !== undefined && nn !== id) used.add(nni);
      }
    }
    let next = 0;
    while (used.has(next)) next++;
    index.set(id, next);
  }
  return index;
}

/** Text of an index for the text markings. */
export function navigationIndexText(index: number, marking: NavigationSettings["marking"]): string {
  const n = index + 1;
  if (marking === "hex") return n.toString(16).toUpperCase();
  if (marking === "alpha") return toLetters(n);
  return String(n);
}

/** The settings as they act: color and symbol marking need minimal indexing, with continuous indexing the marking is `decimal`. */
export function effectiveNavigation(style: NavigationSettings): NavigationSettings {
  return (style.marking === "color" || style.marking === "symbol") && !isMinimalIndexing(style) ? { ...style, marking: "decimal" } : style;
}

/** One marker footprint hosted by a node: what a navigation label has to keep clear of. */
export interface NavigationHostMarker {
  nodeId: number;
  /** Footprint radius (fill, border and the marker's own gap) before the marker layout shrinks it: the size its layout slot has. */
  radius: number;
  /** The marker's own gap ring (px, part of `radius`). It is empty space, so a label over it covers nothing: absent means none. */
  gap?: number;
  /** Edge navigation: what the marker is, which decides how the labels of a fork's hops sit on its orbit. Absent: `marker` (start / finish). */
  kind?: "marker" | "teleport" | "vertical";

  partners?: readonly number[];
  /** Elevator: one marker for a fan of hops to several floors, which edge navigation labels once. */
  fan?: boolean;
  /** Teleport: the line of the drawn connector to each partner node, from this marker outward (`[x0, y0, x1, y1, ...]`). A hop label sits where it crosses the orbit. */
  partnerPaths?: ReadonlyMap<number, readonly number[]>;
  /** Elevator: where its floor badges stand, as offsets from the marker's center for a marker of the given (laid-out) radius. Edge navigation keeps the labels of the marker clear of them. */
  badgeSpots?: (markerRadius: number) => readonly [number, number][];
}

/** One marker a node hosts, as the label checks see it. */
export interface NavigationHost {
  radius: number;
  gap: number;
  kind: "marker" | "teleport" | "vertical";
  partners: readonly number[];
  fan?: boolean;
  /** Teleport: the line of the drawn connector to each partner node, from this marker outward (`[x0, y0, x1, y1, ...]`). A hop label sits where it crosses the orbit. */
  partnerPaths?: ReadonlyMap<number, readonly number[]>;
  badgeSpots?: (markerRadius: number) => readonly [number, number][];
}

/** Marker footprints per node: a node hosting several markers arranges them with the marker layout. */
export type NavigationHosts = Map<number, NavigationHost[]>;

export function groupNavigationHosts(markers: readonly NavigationHostMarker[]): NavigationHosts {
  const hosts: NavigationHosts = new Map();
  for (const m of markers) {
    if (m.radius <= 0) continue;
    (hosts.get(m.nodeId) ?? hosts.set(m.nodeId, []).get(m.nodeId)!).push({ radius: m.radius, gap: Math.min(Math.max(0, m.gap ?? 0), m.radius), kind: m.kind ?? "marker", partners: m.partners ?? [], badgeSpots: m.badgeSpots, fan: m.fan, partnerPaths: m.partnerPaths });
  }
  return hosts;
}

export interface NavigationLayoutInput {
  markerLayout: Parameters<typeof computeLayoutOffsets>[1];
  markerScale: number;
}

/** Centers and radii of the markers of one host after the marker layout (GitHub issue #735). The layout slots have the whole
 *  footprint, but `r` is what a label can cover: fill and border, without the marker's own gap. */
export function laidOutHostMarkers(hosts: readonly NavigationHost[], layout: NavigationLayoutInput): { x: number; y: number; r: number; orbit: number }[] {
  if (hosts.length === 0) return [];
  const scale = Math.max(hosts.length > 1 ? layout.markerScale : 1, MIN_LAYOUT_SCALE);
  const base = hosts.map((h) => h.radius * scale);
  const offsets = computeLayoutOffsets(base, layout.markerLayout, MARKER_LAYOUT_SPACING, HOST_EXTENT_CELL);
  return hosts.map((h, i) => ({ x: offsets[i][0], y: offsets[i][1], r: (h.radius - h.gap) * scale, orbit: (h.radius - h.gap) * scale }));
}

/** Width and height of one label: the plate of a text marking, the symbol of a color or symbol marking. */
export function navigationLabelSize(raw: NavigationSettings): { w: number; h: number } {
  const style = effectiveNavigation(raw);
  return style.marking === "color" || style.marking === "symbol" ? { w: style.size, h: style.size } : { w: style.width, h: style.height };
}

export interface NavigationLabel {
  nodeId: number;
  level: number;
  /** The node's anchor before the positioning shift: the cell center, the hub point on a split tile, or (a node without a marker, in
   *  "Vector by corridors" contour style) the point the drawn corridor passes through. */
  anchor: [number, number];
  /** Where the label is drawn (its center): the anchor, moved by the positioning mode (node mode) or along its side (edge mode). */
  pos: [number, number];
  /** Edge mode: the nodes whose hosted markers the label has to keep clear of, with their points (the label sits on a side, not on a
   *  node). Absent in node mode: the label's own node. */
  hostNodes?: { nodeId: number; anchor: [number, number] }[];
  /** Edge mode: the label is of a hop (teleport / elevator / vertical passage) and sits on its marker's orbit. */
  hop?: boolean;
  /** Edge mode, a hop label: the node at the other end of the hop. */
  hopTo?: number;
  index: number;
  /** Text of a text marking; empty for color and symbol markings. */
  text: string;
  /** Fill of a color marking. */
  color?: number;
  /** Shape of a color marking (the setting) or symbol marking (by index). */
  shape?: MarkerShape;
}

export interface NavigationLabelSet {
  /** Labels of every floor, by node id. */
  all: NavigationLabel[];
  /** Number of distinct indices used. */
  distinct: number;
  /** How many distinct values the marking can show: palette or shape count; `null` when unlimited (text). */
  available: number | null;
  /** The displayed nodes and their displayed neighbors. */
  displayed: number[];
}

/** Whether a node's label moves off the cell center: `offset`, or `adaptive` with a marker on the node. */
function shiftsOffCenter(style: NavigationSettings, hosted: boolean): boolean {
  return style.positioning === "offset" || (style.positioning === "adaptive" && hosted);
}

/** Vertical shift of a label (px, positive down): `style.nodeOffset`, the one and only shift. */
export function navigationLabelShift(style: NavigationSettings): number {
  return style.nodeOffset;
}

/** What the labels depend on besides the positioning and marking: the graph, which nodes show, their indices and anchors. It is the
 *  costly part and unchanged while only the label look (offsets, marking, plate, ...) is edited, so the last one is kept. */
interface NavigationStructure {
  nodeById: Map<number, NodeDto>;
  displayed: number[];
  index: Map<number, number>;
  distinct: number;
  positions: Map<number, { x: number; y: number }>;
  /** Nodes sharing their tile with another node of the floor: their point is the split-tile hub point, the one the markers use. */
  splitNodes: Set<number>;
}
let lastStructure: { nodes: readonly NodeDto[]; edges: readonly EdgeDto[]; cfg: FieldConfig; coverage: string; indexing: string; pinned: string; value: NavigationStructure } | null = null;

/** The point of every node on its floor: the cell center, or the hub point on a split tile. */
function nodePositionsOf(nodes: readonly NodeDto[], edges: readonly EdgeDto[], cfg: FieldConfig): Map<number, { x: number; y: number }> {
  const positions = new Map<number, { x: number; y: number }>();
  for (const level of new Set(nodes.map((n) => n.level ?? 0))) {
    const floorNodes = nodes.filter((n) => (n.level ?? 0) === level);
    const floorPositions = buildNodePositions(floorNodes, cfg, edges.filter((e) => e.kind !== "teleport").map(({ from, to }) => ({ from, to })));
    for (const [id, p] of floorPositions) positions.set(id, p);
  }
  return positions;
}

/** The edge mode's counterpart of `NavigationStructure`: the sides of the forks, their indices and where each is drawn. */
interface EdgeStructure {
  pieces: SidePiece[];
  index: number[];
  distinct: number;
}
let lastEdgeStructure: { nodes: readonly NodeDto[]; edges: readonly EdgeDto[]; cfg: FieldConfig; pinned: string; hostsKey: string; value: EdgeStructure } | null = null;

/** `hidden`: forks whose hop gets no label (their only marker is a unique one). `fans`: forks with an elevator, whose hops to the other floors
 *  share one label: the elevator is one marker, so one label names it. */
function edgeStructure(nodes: readonly NodeDto[], edges: readonly EdgeDto[], cfg: FieldConfig, pinned: readonly (number | null)[], hidden: ReadonlySet<number>, fans: ReadonlySet<number>): EdgeStructure {
  const key = [[...hidden], [...fans]].map((ids) => ids.sort((a, b) => a - b).join(",")).join("|");
  const pinnedKey = pinned.join(",");
  const last = lastEdgeStructure;
  if (last && last.nodes === nodes && last.edges === edges && last.cfg === cfg && last.pinned === pinnedKey && last.hostsKey === key) return last.value;
  const nodeById = new Map(nodes.map((n) => [n.id, n]));
  const graph = buildNavigationGraph(nodes, edges, pinned);
  const forks = edgeForks(graph);
  const sides = navigationSides(graph, forks, (id) => nodeById.get(id)?.level ?? 0);
  const exits = sideExits(sides, edges);
  const labelled = new Set<number>();
  sides.forEach((side, i) => {
    if (!side.hop) return;
    for (const [k, end] of [side.from, side.to].entries()) {
      if (!exits[i][k]) continue;
      if (hidden.has(end) || (fans.has(end) && labelled.has(end))) exits[i][k] = false;
      else labelled.add(end);
    }
  });
  const index = assignSideIndices(sides, forks, exits);
  const pieces = sidePieces(sides, forks, nodeById, nodePositionsOf(nodes, edges, cfg), cfg, exits);
  const value = { pieces, index, distinct: new Set(pieces.map((piece) => index[piece.side])).size };
  lastEdgeStructure = { nodes, edges, cfg, pinned: pinnedKey, hostsKey: key, value };
  return value;
}

/** Distance from the point to the segment. */
function segmentDistance(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const [dx, dy] = [bx - ax, by - ay];
  const length2 = dx * dx + dy * dy;
  const t = length2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / length2));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

/** Whether the segment touches the axis-aligned rectangle within `reach`: it crosses the rectangle, or the closest of the corners / end points is near enough. */
function segmentNearRect(ax: number, ay: number, bx: number, by: number, left: number, top: number, right: number, bottom: number, reach: number): boolean {
  const inside = (x: number, y: number) => x >= left && x <= right && y >= top && y <= bottom;
  if (inside(ax, ay) || inside(bx, by)) return true;
  const corners: [number, number][] = [[left, top], [right, top], [right, bottom], [left, bottom]];
  if (corners.some(([x, y], i) => {
    const [nx, ny] = corners[(i + 1) % 4];
    return segmentsCross(ax, ay, bx, by, x, y, nx, ny);
  })) return true;
  return corners.some(([x, y]) => segmentDistance(x, y, ax, ay, bx, by) < reach)
    || [[ax, ay], [bx, by]].some(([x, y]) => Math.hypot(x - Math.max(left, Math.min(x, right)), y - Math.max(top, Math.min(y, bottom))) < reach);
}

function segmentsCross(ax: number, ay: number, bx: number, by: number, cx: number, cy: number, dx: number, dy: number): boolean {
  const side = (px: number, py: number, qx: number, qy: number, rx: number, ry: number) => Math.sign((qx - px) * (ry - py) - (qy - py) * (rx - px));
  return side(ax, ay, bx, by, cx, cy) !== side(ax, ay, bx, by, dx, dy) && side(cx, cy, dx, dy, ax, ay) !== side(cx, cy, dx, dy, bx, by);
}

/** Whether a label of the style's size centered at `at` covers an obstacle, gap included. */
function coversObstacle(at: readonly [number, number], w: number, h: number, obstacles: readonly NavigationObstacle[]): boolean {
  return obstacles.some((o) => {
    if ("points" in o) {
      const [left, top, right, bottom] = [at[0] - w / 2, at[1] - h / 2, at[0] + w / 2, at[1] + h / 2];
      const near = { left: left - o.reach, top: top - o.reach, right: right + o.reach, bottom: bottom + o.reach };
      for (let i = 0; i + 3 < o.points.length; i += 2) {
        const ax = o.points[i], ay = o.points[i + 1], bx = o.points[i + 2], by = o.points[i + 3];
        // A segment whose bounding box misses the rectangle grown by the reach cannot touch it.
        if (Math.max(ax, bx) < near.left || Math.min(ax, bx) > near.right || Math.max(ay, by) < near.top || Math.min(ay, by) > near.bottom) continue;
        if (segmentNearRect(ax, ay, bx, by, left, top, right, bottom, o.reach)) return true;
      }
      return false;
    }
    const nearestX = Math.max(at[0] - w / 2, Math.min(o.x, at[0] + w / 2));
    const nearestY = Math.max(at[1] - h / 2, Math.min(o.y, at[1] + h / 2));
    return Math.hypot(o.x - nearestX, o.y - nearestY) < o.r;
  });
}

/** Where the edge labels are drawn. A label of a basic side starts at its anchor on the cell edge, and `positioning` decides the shift by
 *  `edgeOffset` along the edge: `center` never, `offset` always, `adaptive` only where the unshifted label covers an obstacle (a one-way
 *  indicator, an edge alignment mark). A label of a hop sits on the orbit of its marker (see `placeOnOrbits`) and is never shifted. */
function edgeLabelPositions(style: NavigationSettings, structure: EdgeStructure, options: { hosts?: NavigationHosts; layout?: NavigationLayoutInput; obstacles?: readonly NavigationObstacle[] }): [number, number][] {
  const { pieces } = structure;
  const { w, h } = navigationLabelFootprint(style);
  const shiftAt = (at: readonly [number, number]): number => {
    if (style.positioning === "center") return 0;
    if (style.positioning === "offset") return style.edgeOffset;
    return coversObstacle(at, w, h, options.obstacles ?? []) ? style.edgeOffset : 0;
  };
  const positions = pieces.map((piece): [number, number] => {
    const shift = shiftAt(piece.anchor);
    return [piece.anchor[0] + piece.dir[0] * shift, piece.anchor[1] + piece.dir[1] * shift];
  });
  const { hosts, layout } = options;
  if (!hosts || !layout) return positions;
  const markersOf = (nodeId: number): OrbitMarker[] => {
    const nodeHosts = hosts.get(nodeId) ?? [];
    return laidOutHostMarkers(nodeHosts, layout).map((m, i) => ({ x: m.x, y: m.y, orbit: m.orbit, kind: nodeHosts[i].kind, partners: nodeHosts[i].partners, paths: nodeHosts[i].partnerPaths, badges: nodeHosts[i].badgeSpots?.(m.orbit) ?? [] }));
  };
  return placeOnOrbits(pieces, positions, markersOf);
}

/** The color of index `i` of the color marking: the user's pick in the manual palette, else the automatic one. */
export function navigationColorOf(style: Pick<NavigationSettings, "paletteMode" | "manualColors" | "symbolColor">, i: number): number {
  return (style.paletteMode === "manual" ? style.manualColors[i] : undefined) ?? navigationIndexColor(i, style.symbolColor);
}

/** The shape of index `i` of the symbol marking: the user's pick in the manual layout, else the automatic one. */
export function navigationShapeOf(style: Pick<NavigationSettings, "shapeLayout" | "manualShapes">, i: number): MarkerShape {
  return (style.shapeLayout === "manual" ? style.manualShapes[i] : undefined) ?? NAVIGATION_SYMBOL_SHAPES[i % NAVIGATION_SYMBOL_SHAPES.length];
}

/** The label of index `i` with the marking's own look: text, color or shape. */
function markedLabel(style: NavigationSettings, base: Pick<NavigationLabel, "nodeId" | "level" | "anchor" | "pos" | "hostNodes" | "hop" | "hopTo">, i: number): NavigationLabel {
  const label: NavigationLabel = { ...base, index: i, text: "" };
  if (style.marking === "color") {
    label.color = navigationColorOf(style, i);
    label.shape = style.shape;
  } else if (style.marking === "symbol") {
    label.shape = navigationShapeOf(style, i);
  } else {
    label.text = navigationIndexText(i, style.marking);
  }
  return label;
}

function navigationStructure(nodes: readonly NodeDto[], edges: readonly EdgeDto[], cfg: FieldConfig, style: NavigationSettings, pinned: readonly (number | null)[]): NavigationStructure {
  const pinnedKey = pinned.join(",");
  const last = lastStructure;
  if (last && last.nodes === nodes && last.edges === edges && last.cfg === cfg && last.coverage === style.coverage && last.indexing === style.indexing && last.pinned === pinnedKey) return last.value;
  const levelOf = new Map(nodes.map((n) => [n.id, n.level ?? 0]));
  const graph = buildNavigationGraph(nodes, edges, pinned);
  const displayed = navigationDisplayedNodes(graph, style.coverage)
    .sort((a, b) => ((levelOf.get(a) ?? 0) - (levelOf.get(b) ?? 0)) || a - b);
  const index = assignNavigationIndices(displayed, displayedNeighbors(graph, displayed), style.indexing);
  const positions = nodePositionsOf(nodes, edges, cfg);
  const tileCount = new Map<string, number>();
  const tileKey = (n: NodeDto) => `${n.level ?? 0}:${n.x}:${n.y}`;
  for (const n of nodes) tileCount.set(tileKey(n), (tileCount.get(tileKey(n)) ?? 0) + 1);
  const splitNodes = new Set(nodes.filter((n) => (tileCount.get(tileKey(n)) ?? 0) > 1).map((n) => n.id));
  const value = { nodeById: new Map(nodes.map((n) => [n.id, n])), displayed, index, distinct: new Set(index.values()).size, positions, splitNodes };
  lastStructure = { nodes, edges, cfg, coverage: style.coverage, indexing: style.indexing, pinned: pinnedKey, value };
  return value;
}

/** Builds the labels of the whole maze (indices run across floors; neighbors reach other floors through vertical
 *  passages, elevators and teleports). `pinned` are the route endpoints, which are always navigation nodes. */
export function buildNavigationLabels(
  nodes: readonly NodeDto[],
  edges: readonly EdgeDto[],
  cfg: FieldConfig,
  rawStyle: NavigationSettings,
  options: { pinned?: readonly (number | null)[]; hosts?: NavigationHosts; lineAnchors?: ReadonlyMap<number, { x: number; y: number }>; layout?: NavigationLayoutInput; obstacles?: readonly NavigationObstacle[] } = {},
): NavigationLabelSet {
  const style = effectiveNavigation(rawStyle);
  // A manual palette or layout has a slot per index in use, so it never runs out; clashes between the picks are warned about separately.
  const available = style.marking === "color" ? (style.paletteMode === "manual" ? null : NAVIGATION_COLOR_COUNT) : style.marking === "symbol" ? (style.shapeLayout === "manual" ? null : NAVIGATION_SYMBOL_SHAPES.length) : null;
  if (style.mode === "edge") {
    const hostsOf = [...(options.hosts ?? [])];
    // A teleport joined to several exits (merged teleports of one cell) is never hidden.
    const lonely = style.ignoreUniqueMarkers ? hostsOf.filter(([, nodeHosts]) => nodeHosts.length === 1 && nodeHosts[0].kind !== "marker" && !(nodeHosts[0].kind === "teleport" && nodeHosts[0].partners.length > 1)).map(([id]) => id) : [];
    const fans = hostsOf.filter(([, nodeHosts]) => nodeHosts.some((host) => host.fan)).map(([id]) => id);
    const structure = edgeStructure(nodes, edges, cfg, options.pinned ?? [], new Set(lonely), new Set(fans));
    const { pieces, index, distinct } = structure;
    const positions = edgeLabelPositions(style, structure, options);
    const all = pieces.map((piece, i) => markedLabel(style, {
      nodeId: piece.nodeId, level: piece.level, anchor: piece.anchor, pos: positions[i], hostNodes: piece.ends, hop: piece.hopTo !== undefined, hopTo: piece.hopTo,
    }, index[piece.side]));
    return { all, distinct, available, displayed: [...new Set(pieces.map((piece) => piece.nodeId))] };
  }
  const { nodeById, displayed, index, distinct, positions, splitNodes } = navigationStructure(nodes, edges, cfg, style, options.pinned ?? []);
  const all: NavigationLabel[] = [];
  for (const id of displayed) {
    const node = nodeById.get(id);
    const i = index.get(id);
    if (!node || i === undefined) continue;
    const hosted = (options.hosts?.get(id) ?? []).length > 0;
    // Without a marker on the node, the label goes where the drawn line passes (unless the mode asks for the cell center).
    // A node of a split tile keeps its hub point, the same one the markers use.
    const onLine = !hosted && style.positioning !== "center" && !splitNodes.has(id) ? options.lineAnchors?.get(id) : undefined;
    const anchor = onLine ?? positions.get(id) ?? getCellCenter(node.x, node.y, cfg);
    const dy = shiftsOffCenter(style, hosted) ? navigationLabelShift(style) : 0;
    all.push(markedLabel(style, { nodeId: id, level: node.level ?? 0, anchor: [anchor.x, anchor.y], pos: [anchor.x, anchor.y + dy] }, i));
  }
  return { all, distinct, available, displayed };
}

/** Whether the marking needs more distinct colors or shapes than it has (minimal indexing, color or symbol marking). */
export function navigationRunsOutOfSymbols(set: NavigationLabelSet): boolean {
  return set.available !== null && set.distinct > set.available;
}

/** The label's size with its border and gap ring, which also cover whatever lies under them. A text marking without a plate has neither. */
export function navigationLabelFootprint(raw: NavigationSettings): { w: number; h: number } {
  const style = effectiveNavigation(raw);
  const { w, h } = navigationLabelSize(style);
  const shape = style.marking === "color" || style.marking === "symbol";
  if (!shape && style.backgroundShape === "none") return { w, h };
  const reach = Math.max(0, style.gap) + (style.marking === "color" ? 0 : Math.max(0, style.borderWidth));
  return { w: w + reach * 2, h: h + reach * 2 };
}

/** Nodes whose label, gap included, overlaps a marker hosted by the same node (start/finish, teleport, vertical passage, elevator). */
export function navigationOverlaps(labels: readonly NavigationLabel[], style: NavigationSettings, hosts: NavigationHosts, layout: NavigationLayoutInput): number[] {
  const { w, h } = navigationLabelFootprint(style);
  const flagged: number[] = [];
  for (const label of labels) {
    const hit = (label.hostNodes ?? [{ nodeId: label.nodeId, anchor: label.anchor }]).some((host) => {
      const radii = hosts.get(host.nodeId);
      if (!radii || radii.length === 0) return false;
      const dx = label.pos[0] - host.anchor[0];
      const dy = label.pos[1] - host.anchor[1];
      return laidOutHostMarkers(radii, layout).some((m) => {
        const nearestX = Math.max(dx - w / 2, Math.min(m.x, dx + w / 2));
        const nearestY = Math.max(dy - h / 2, Math.min(m.y, dy + h / 2));
        return Math.hypot(m.x - nearestX, m.y - nearestY) < m.r;
      });
    });
    if (hit) flagged.push(label.nodeId);
  }
  return flagged;
}

/** A footprint on the sheet that an edge navigation label has to keep clear of: a round edge marker such as a one-way indicator, or a drawn
 *  line (a teleport connector: its polyline `points` as x, y pairs, `reach` = half its width plus its gap). */
export type NavigationObstacle = { x: number; y: number; r: number } | { points: readonly number[]; reach: number };

/** Nodes whose label, gap included, overlaps an edge marker (`NavigationObstacle`). */
export function navigationObstacleOverlaps(labels: readonly NavigationLabel[], style: NavigationSettings, obstacles: readonly NavigationObstacle[]): number[] {
  if (obstacles.length === 0) return [];
  const { w, h } = navigationLabelFootprint(style);
  return labels.filter((label) => coversObstacle(label.pos, w, h, obstacles)).map((label) => label.nodeId);
}
