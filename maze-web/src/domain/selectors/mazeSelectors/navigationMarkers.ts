import type { NodeDto, EdgeDto } from "../../../wasm/types";
import type { FieldConfig } from "../../../fieldConfig";
import type { NavigationSettings } from "../../../store/imageExportTypes";
import type { MarkerShape } from "../../renderers/types";
import { glueColor, AUTO_COLOR_COUNT } from "../../glueColor";
import { toLetters } from "../../renderers/indexLabel";
import { getCellCenter } from "../../tessellationGeometry";
import { buildNodePositions } from "../../splitNodeGeometry";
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
  for (const j of junctions) {
    neighbors.set(j, neighbors.get(j) ?? new Set());
    for (const first of [...out.get(j)!, ...hops.get(j)!]) {
      let prev = j;
      let cur = first;
      for (let guard = 0; isPassage(cur) && guard <= ids.size; guard++) {
        walked.add(cur);
        const next = [...out.get(cur)!].find((n) => n !== prev);
        if (next === undefined) break;
        prev = cur;
        cur = next;
      }
      if (!isPassage(cur)) link(j, cur);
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
  return { nodes: [...junctions, ...anchors].sort((a, b) => a - b), neighbors };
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
  return (style.marking === "color" || style.marking === "symbol") && style.indexing !== "minimal" ? { ...style, marking: "decimal" } : style;
}

/** One marker footprint hosted by a node: what a navigation label has to keep clear of. */
export interface NavigationHostMarker {
  nodeId: number;
  /** Footprint radius (fill, border and the marker's own gap) before the marker layout shrinks it: the size its layout slot has. */
  radius: number;
  /** The marker's own gap ring (px, part of `radius`). It is empty space, so a label over it covers nothing: absent means none. */
  gap?: number;
}

/** One marker a node hosts, as the label checks see it. */
export interface NavigationHost {
  radius: number;
  gap: number;
}

/** Marker footprints per node: a node hosting several markers arranges them with the marker layout. */
export type NavigationHosts = Map<number, NavigationHost[]>;

export function groupNavigationHosts(markers: readonly NavigationHostMarker[]): NavigationHosts {
  const hosts: NavigationHosts = new Map();
  for (const m of markers) {
    if (m.radius <= 0) continue;
    (hosts.get(m.nodeId) ?? hosts.set(m.nodeId, []).get(m.nodeId)!).push({ radius: m.radius, gap: Math.min(Math.max(0, m.gap ?? 0), m.radius) });
  }
  return hosts;
}

export interface NavigationLayoutInput {
  markerLayout: Parameters<typeof computeLayoutOffsets>[1];
  markerScale: number;
}

/** Centers and radii of the markers of one host after the marker layout (GitHub issue #735). The layout slots have the whole
 *  footprint, but `r` is what a label can cover: fill and border, without the marker's own gap. */
export function laidOutHostMarkers(hosts: readonly NavigationHost[], layout: NavigationLayoutInput): { x: number; y: number; r: number }[] {
  if (hosts.length === 0) return [];
  const scale = Math.max(hosts.length > 1 ? layout.markerScale : 1, MIN_LAYOUT_SCALE);
  const base = hosts.map((h) => h.radius * scale);
  const offsets = computeLayoutOffsets(base, layout.markerLayout, MARKER_LAYOUT_SPACING, HOST_EXTENT_CELL);
  return hosts.map((h, i) => ({ x: offsets[i][0], y: offsets[i][1], r: (h.radius - h.gap) * scale }));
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
  /** Where the label is drawn (its center): the anchor, moved by the positioning mode. */
  pos: [number, number];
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

/** Vertical shift of a label (px, positive down): `style.offset`, the one and only shift. */
export function navigationLabelShift(style: NavigationSettings): number {
  return style.offset;
}

/** What the labels depend on besides the positioning and marking: the graph, which nodes show, their indices and anchors. It is the
 *  costly part and unchanged while only the label look (offset, marking, plate, ...) is edited, so the last one is kept. */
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

function navigationStructure(nodes: readonly NodeDto[], edges: readonly EdgeDto[], cfg: FieldConfig, style: NavigationSettings, pinned: readonly (number | null)[]): NavigationStructure {
  const pinnedKey = pinned.join(",");
  const last = lastStructure;
  if (last && last.nodes === nodes && last.edges === edges && last.cfg === cfg && last.coverage === style.coverage && last.indexing === style.indexing && last.pinned === pinnedKey) return last.value;
  const levelOf = new Map(nodes.map((n) => [n.id, n.level ?? 0]));
  const graph = buildNavigationGraph(nodes, edges, pinned);
  const displayed = navigationDisplayedNodes(graph, style.coverage)
    .sort((a, b) => ((levelOf.get(a) ?? 0) - (levelOf.get(b) ?? 0)) || a - b);
  const index = assignNavigationIndices(displayed, displayedNeighbors(graph, displayed), style.indexing);
  const positions = new Map<number, { x: number; y: number }>();
  for (const level of new Set(levelOf.values())) {
    const floorNodes = nodes.filter((n) => (n.level ?? 0) === level);
    const floorPositions = buildNodePositions(floorNodes, cfg, edges.filter((e) => e.kind !== "teleport").map(({ from, to }) => ({ from, to })));
    for (const [id, p] of floorPositions) positions.set(id, p);
  }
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
  options: { pinned?: readonly (number | null)[]; hosts?: NavigationHosts; lineAnchors?: ReadonlyMap<number, { x: number; y: number }> } = {},
): NavigationLabelSet {
  const style = effectiveNavigation(rawStyle);
  const { nodeById, displayed, index, distinct, positions, splitNodes } = navigationStructure(nodes, edges, cfg, style, options.pinned ?? []);
  const available = style.marking === "color" ? NAVIGATION_COLOR_COUNT : style.marking === "symbol" ? NAVIGATION_SYMBOL_SHAPES.length : null;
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
    const label: NavigationLabel = {
      nodeId: id, level: node.level ?? 0, anchor: [anchor.x, anchor.y], pos: [anchor.x, anchor.y + dy], index: i, text: "",
    };
    if (style.marking === "color") {
      label.color = navigationIndexColor(i, style.symbolColor);
      label.shape = style.shape;
    } else if (style.marking === "symbol") {
      label.shape = NAVIGATION_SYMBOL_SHAPES[i % NAVIGATION_SYMBOL_SHAPES.length];
    } else {
      label.text = navigationIndexText(i, style.marking);
    }
    all.push(label);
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
    const radii = hosts.get(label.nodeId);
    if (!radii || radii.length === 0) continue;
    const dx = label.pos[0] - label.anchor[0];
    const dy = label.pos[1] - label.anchor[1];
    const hit = laidOutHostMarkers(radii, layout).some((m) => {
      const nearestX = Math.max(dx - w / 2, Math.min(m.x, dx + w / 2));
      const nearestY = Math.max(dy - h / 2, Math.min(m.y, dy + h / 2));
      return Math.hypot(m.x - nearestX, m.y - nearestY) < m.r;
    });
    if (hit) flagged.push(label.nodeId);
  }
  return flagged;
}
