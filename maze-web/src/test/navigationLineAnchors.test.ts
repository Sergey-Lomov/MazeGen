import { describe, it, expect } from "vitest";
import { buildCorridorSegments } from "../domain/selectors/mazeSelectors";
import { buildNavigationLabels, type NavigationHosts } from "../domain/selectors/mazeSelectors/navigationMarkers";
import { corridorLineAnchors } from "../pixi/imageExport/navigationData";
import { corridorTileTargets, type CorridorTargetCache } from "../pixi/imageExport/vectorByCorridorsContour";
import { buildNodePositions } from "../domain/splitNodeGeometry";
import { getCellCenter } from "../domain/tessellationGeometry";
import { DEFAULT_NAVIGATION_SETTINGS } from "../store/slices/imageExportDefaults";
import type { NavigationSettings } from "../store/imageExportTypes";
import type { NodeDto, EdgeDto } from "../wasm/types";
import { fieldOf } from "./fieldConfigFixtures";

const cfg = fieldOf("square", { shape: "rect", cols: 8, rows: 8 });
const node = (id: number, x: number, y: number): NodeDto => ({ id, x, y, i: 0, level: 0 });
const both = (a: number, b: number): EdgeDto[] => [
  { from: a, to: b, kind: "basic" } as EdgeDto,
  { from: b, to: a, kind: "basic" } as EdgeDto,
];
const style = (patch: Partial<NavigationSettings> = {}): NavigationSettings => ({
  ...DEFAULT_NAVIGATION_SETTINGS, mode: "node", coverage: "all", indexing: "continuous", marking: "decimal", positioning: "adaptive", ...patch,
});

// 0 - 1 - 2 in a row, then 2 turns down to 3.
const nodes = [node(0, 1, 1), node(1, 2, 1), node(2, 3, 1), node(3, 3, 2)];
const edges = [...both(0, 1), ...both(1, 2), ...both(2, 3)];
const segments = buildCorridorSegments(nodes, edges, cfg);
const centerOf = (n: NodeDto) => getCellCenter(n.x, n.y, cfg);

describe("corridor line anchors", () => {
  const anchors = corridorLineAnchors(nodes, segments, cfg, 10);

  it("a straight pass keeps the cell center, a bend moves it onto the curve", () => {
    expect(anchors.get(1)).toMatchObject({ x: centerOf(nodes[1]).x, y: centerOf(nodes[1]).y });
    const bend = anchors.get(2)!;
    const c = centerOf(nodes[2]);
    expect(Math.hypot(bend.x - c.x, bend.y - c.y)).toBeGreaterThan(1);
  });

  it("a label sits on the line unless a marker is hosted or the mode is the cell center", () => {
    // Node 2 is a bend, so only a pinned endpoint keeps it a navigation node.
    const at = (s: NavigationSettings, hosts?: NavigationHosts) =>
      buildNavigationLabels(nodes, edges, cfg, s, { pinned: [2], hosts, lineAnchors: anchors }).all.find((l) => l.nodeId === 2)!;
    const c = centerOf(nodes[2]);
    expect(at(style({ nodeOffset: 0 })).pos).toEqual([anchors.get(2)!.x, anchors.get(2)!.y]);
    expect(at(style({ nodeOffset: 0, positioning: "center" })).pos).toEqual([c.x, c.y]);
    const hosted = at(style({ nodeOffset: 0 }), new Map([[2, [{ radius: 5, gap: 0, kind: "marker" as const, partners: [] }]]]));
    expect(hosted.pos).toEqual([c.x, c.y]);
  });

  it("a node of a split tile keeps its hub point instead of the line anchor", () => {
    const splitNodes = [...nodes, node(4, 3, 1)];
    const splitEdges = [...edges, ...both(4, 3)];
    const fake = new Map([[2, { x: 1, y: 2 }], [4, { x: 3, y: 4 }]]);
    const set = buildNavigationLabels(splitNodes, splitEdges, cfg, style({ nodeOffset: 0 }), { pinned: [2, 4], lineAnchors: fake });
    const hub = buildNodePositions(splitNodes, cfg, splitEdges.map(({ from, to }) => ({ from, to })));
    for (const id of [2, 4]) {
      const label = set.all.find((l) => l.nodeId === id)!;
      expect(label.anchor).toEqual([hub.get(id)!.x, hub.get(id)!.y]);
    }
  });
});

describe("corridor tile targets", () => {
  it("a warm cache gives the same targets as a cold one, shared by tiles of one local shape", () => {
    const cache: CorridorTargetCache = new Map();
    const cold = corridorTileTargets(segments, 10, undefined, cache);
    const warm = corridorTileTargets(segments, 10, undefined, cache);
    expect([...warm]).toEqual([...cold]);
    expect(cache.size).toBeLessThanOrEqual(cold.size);
  });

  it("a dead end keeps a point on its own tile, not the face midpoint", () => {
    const end = corridorLineAnchors(nodes, segments, cfg, 10).get(0)!;
    const c = centerOf(nodes[0]);
    expect(Math.hypot(end.x - c.x, end.y - c.y)).toBeLessThan(25);
  });
});

describe("navigation structure cache", () => {
  it("is rebuilt when coverage, pinned endpoints or the nodes change, and reused otherwise", () => {
    const shown = (s: NavigationSettings, pinned: (number | null)[] = [], ns = nodes) =>
      buildNavigationLabels(ns, edges, cfg, s, { pinned }).all.map((l) => l.nodeId);
    expect(shown(style())).toEqual(shown(style({ nodeOffset: 7 })));
    expect(shown(style({ coverage: "forks" }))).toEqual([]);
    expect(shown(style(), [2])).toContain(2);
    expect(shown(style())).not.toContain(2);
    expect(shown(style(), [], [...nodes.slice(0, 3)])).not.toContain(3);
  });
});
