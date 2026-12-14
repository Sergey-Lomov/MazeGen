import { describe, it, expect } from "vitest";
import {
  buildNavigationGraph, buildNavigationLabels, navigationRunsOutOfSymbols, groupNavigationHosts,
} from "../domain/selectors/mazeSelectors/navigationMarkers";
import { edgeForks, navigationSides, assignSideIndices } from "../domain/selectors/mazeSelectors/navigationEdges";
import { DEFAULT_EDGE_MARKER_STYLE, DEFAULT_NAVIGATION_SETTINGS } from "../store/slices/imageExportDefaults";
import { computeNavigationEdgeMarkerWarnings } from "../pixi/selectors/navigationEdgeMarkerWarnings";
import type { TopologyWarningState } from "../pixi/selectors/topologyWarnings";
import type { NavigationSettings } from "../store/imageExportTypes";
import { validateNavigationSettings } from "../store/projectExport/validateImageExport";
import { navigationColorOf, navigationIndexColor, navigationShapeOf, NAVIGATION_SYMBOL_SHAPES } from "../domain/selectors/mazeSelectors/navigationMarkers";
import { DEFAULT_VECTOR_BY_WALLS_LINKS, DEFAULT_VECTOR_BY_CORRIDORS_LINKS } from "../store/slices/parameterLinksDefaults";
import type { NodeDto, EdgeDto } from "../wasm/types";
import { getCellCenter } from "../domain/tessellationGeometry";
import { fieldOf } from "./fieldConfigFixtures";

const cfg = fieldOf("square", { shape: "rect", cols: 8, rows: 8 });
const node = (id: number, x: number, y: number, level = 0): NodeDto => ({ id, x, y, i: 0, level });
const both = (a: number, b: number): EdgeDto[] => [
  { from: a, to: b, kind: "basic" } as EdgeDto,
  { from: b, to: a, kind: "basic" } as EdgeDto,
];
const hop = (a: number, b: number): EdgeDto[] => [
  { from: a, to: b, kind: "teleport" } as EdgeDto,
  { from: b, to: a, kind: "teleport" } as EdgeDto,
];
const BASE: Partial<NavigationSettings> = { indexing: "continuous", marking: "decimal", width: 18, height: 16, gap: 2, borderWidth: 1, size: 14, edgeOffset: 0, positioning: "offset" };
const style = (patch: Partial<NavigationSettings> = {}): NavigationSettings => ({ ...DEFAULT_NAVIGATION_SETTINGS, mode: "edge", ...BASE, ...patch });
const center = (n: NodeDto) => getCellCenter(n.x, n.y, cfg);

// Two adjacent forks 0 and 1 sharing one side; 0 has leaves 2, 3 and 1 has leaves 4, 5.
const twinNodes = [node(0, 2, 2), node(1, 3, 2), node(2, 2, 3), node(3, 1, 2), node(4, 3, 3), node(5, 4, 2)];
const twinEdges = [...both(0, 1), ...both(0, 2), ...both(0, 3), ...both(1, 4), ...both(1, 5)];

// Fork 0 with a corridor 0-1-2-5 (1 and 2 are passages) and leaves 3, 4.
const foldNodes = [node(0, 2, 2), node(1, 3, 2), node(2, 4, 2), node(3, 2, 3), node(4, 1, 2), node(5, 5, 2)];
const foldEdges = [...both(0, 1), ...both(1, 2), ...both(2, 5), ...both(0, 3), ...both(0, 4)];

describe("edge navigation sides", () => {
  const graph = buildNavigationGraph(twinNodes, twinEdges);
  const forks = edgeForks(graph);
  const sides = navigationSides(graph, forks, () => 0);

  it("every side with a fork at an end, the shared side once", () => {
    expect([...forks].sort()).toEqual([0, 1]);
    expect(sides.map((side) => [side.from, side.to])).toEqual([[0, 1], [0, 2], [0, 3], [1, 4], [1, 5]]);
  });

  it("the sides of one fork differ, the shared side has one index valid for both forks", () => {
    const index = assignSideIndices(sides, forks);
    for (const fork of forks) {
      const own = sides.flatMap((side, i) => (side.from === fork || side.to === fork ? [index[i]] : []));
      expect(new Set(own).size).toBe(own.length);
    }
    expect(Math.max(...index)).toBe(2);
  });

  it("always indexes minimally, whatever the indexing setting says", () => {
    const labels = (indexing: "continuous" | "minimal") => buildNavigationLabels(twinNodes, twinEdges, cfg, style({ indexing })).all.map((l) => l.index);
    expect(labels("continuous")).toEqual(labels("minimal"));
    expect(Math.max(...labels("continuous"))).toBe(2);
  });

  it("color and symbol marking work in edge mode with any indexing setting", () => {
    const set = buildNavigationLabels(twinNodes, twinEdges, cfg, style({ indexing: "continuous", marking: "color" }));
    expect(set.all.every((l) => l.color !== undefined)).toBe(true);
  });

  it("a passage folds into one side that keeps the passage nodes", () => {
    const g = buildNavigationGraph(foldNodes, foldEdges);
    const folded = navigationSides(g, edgeForks(g), () => 0).find((side) => side.to === 5);
    expect(folded?.path).toEqual([0, 1, 2, 5]);
  });

  it("two corridors between the same pair of nodes are two sides", () => {
    const nodes = [node(0, 2, 2), node(1, 4, 2), node(2, 3, 2), node(3, 3, 3), node(4, 1, 2), node(5, 5, 2)];
    const edges = [...both(0, 2), ...both(2, 1), ...both(0, 3), ...both(3, 1), ...both(0, 4), ...both(1, 5)];
    const g = buildNavigationGraph(nodes, edges);
    const between = g.links.filter((link) => link.from === 0 && link.to === 1);
    expect(between).toHaveLength(2);
    expect(edgeForks(g).has(0)).toBe(true);
  });
});

describe("edge navigation labels", () => {
  const labelsAt = (id: number, patch: Partial<NavigationSettings> = {}) => buildNavigationLabels(twinNodes, twinEdges, cfg, style(patch)).all.filter((l) => l.nodeId === id);

  it("every fork gets a label on each of its sides, where the side leaves its cell, shifted along the side by the offset", () => {
    const a = center(twinNodes[0]);
    const b = center(twinNodes[1]);
    const below = center(twinNodes[2]);
    expect(labelsAt(0)).toHaveLength(3);
    expect(labelsAt(1)).toHaveLength(3);
    const labels = labelsAt(0, { edgeOffset: 5 });
    // The offset runs along the cell edge the side crosses: down for a horizontal side, right for a vertical one.
    const right = labels.find((l) => Math.abs(l.anchor[0] - (a.x + b.x) / 2) < 1e-6 && Math.abs(l.anchor[1] - a.y) < 1e-6)!;
    expect(right.pos[0]).toBeCloseTo(right.anchor[0]);
    expect(right.pos[1]).toBeCloseTo(right.anchor[1] + 5);
    const down = labels.find((l) => Math.abs(l.anchor[0] - a.x) < 1e-6 && Math.abs(l.anchor[1] - (a.y + below.y) / 2) < 1e-6)!;
    expect(down.pos[0]).toBeCloseTo(down.anchor[0] + 5);
    expect(down.pos[1]).toBeCloseTo(down.anchor[1]);
  });

  describe("hop labels on the orbit of their marker", () => {
    const nodes = [node(0, 2, 2), node(1, 3, 2), node(2, 2, 3), node(3, 1, 2), node(4, 6, 6), node(5, 6, 2)];
    const layout = { markerLayout: "auto" as const, markerScale: 1 };
    const hopLabels = (hostList: Parameters<typeof groupNavigationHosts>[0], edges: EdgeDto[], patch: Partial<NavigationSettings> = {}) =>
      buildNavigationLabels(nodes, edges, cfg, style({ ignoreUniqueMarkers: false, ...patch }), { hosts: groupNavigationHosts(hostList), layout }).all.filter((l) => l.hop);
    const a = center(nodes[0]);
    const polar = (pos: [number, number]) => ({ r: Math.hypot(pos[0] - a.x, pos[1] - a.y), angle: Math.atan2(pos[1] - a.y, pos[0] - a.x) });

    it("a teleport label takes the direction farthest from the other labels of the fork, not the direction of its partner", () => {
      const [label] = hopLabels([{ nodeId: 0, radius: 24, kind: "teleport", partners: [4] }], [...both(0, 1), ...both(0, 2), ...both(0, 3), ...hop(0, 4)]);
      const { r, angle } = polar(label.pos);
      expect(r).toBeCloseTo(24);
      expect(angle).toBeCloseTo(Math.PI / 2);
    });

    it("merged teleports: every connector has its own label on the one orbit, as far from each other as possible", () => {
      const labels = hopLabels([{ nodeId: 0, radius: 24, kind: "teleport", partners: [4, 5] }], [...both(0, 1), ...both(0, 2), ...both(0, 3), ...hop(0, 4), ...hop(0, 5)]);
      expect(labels).toHaveLength(2);
      for (const l of labels) expect(polar(l.pos).r).toBeCloseTo(24);
      const [x, y] = labels.map((l) => polar(l.pos).angle);
      expect(Math.abs(x - y)).toBeGreaterThan(0.3);
    });

    it("a vertical label takes the direction farthest from the other labels of the fork", () => {
      // The basic sides leave to the right, to the left and toward the row above on the display (y points down): the free direction is down.
      const [label] = hopLabels([{ nodeId: 0, radius: 24, kind: "vertical" }], [...both(0, 1), ...both(0, 2), ...both(0, 3), ...hop(0, 4)]);
      const { r, angle } = polar(label.pos);
      expect(r).toBeCloseTo(24);
      expect(angle).toBeCloseTo(Math.PI / 2);
    });

    it("a fork whose only marker is a unique one gets no hop labels while unique markers are off", () => {
      const edges = [...both(0, 1), ...both(0, 2), ...both(0, 3), ...hop(0, 4)];
      const hosts = [{ nodeId: 0, radius: 24, kind: "vertical" as const }];
      expect(hopLabels(hosts, edges, { ignoreUniqueMarkers: true })).toHaveLength(0);
      expect(hopLabels(hosts, edges)).toHaveLength(1);
      expect(hopLabels([...hosts, { nodeId: 0, radius: 24, kind: "vertical" as const }], edges, { ignoreUniqueMarkers: true })).toHaveLength(1);
    });

    it("a lone teleport joined to several exits is labelled by each connector even while unique markers are off", () => {
      const edges = [...both(0, 1), ...both(0, 2), ...both(0, 3), ...hop(0, 4), ...hop(0, 5)];
      expect(hopLabels([{ nodeId: 0, radius: 24, kind: "teleport", partners: [4, 5] }], edges, { ignoreUniqueMarkers: true })).toHaveLength(2);
      expect(hopLabels([{ nodeId: 0, radius: 24, kind: "teleport", partners: [4] }], [...both(0, 1), ...both(0, 2), ...both(0, 3), ...hop(0, 4)], { ignoreUniqueMarkers: true })).toHaveLength(0);
    });

    it("an elevator gets one label for all its floors, a lone one is hidden while unique markers are off", () => {
      const edges = [...both(0, 1), ...both(0, 2), ...both(0, 3), ...hop(0, 4), ...hop(0, 5)];
      const elevator = [{ nodeId: 0, radius: 24, kind: "vertical" as const, fan: true }];
      expect(hopLabels(elevator, edges)).toHaveLength(1);
      expect(hopLabels(elevator, edges, { ignoreUniqueMarkers: true })).toHaveLength(0);
      expect(hopLabels([{ nodeId: 0, radius: 24, kind: "vertical" as const }], edges)).toHaveLength(2);
    });

    it("a teleport label sits where its connector crosses the orbit, so parallel connectors get labels side by side", () => {
      const edges = [...both(0, 1), ...both(0, 2), ...both(0, 3), ...hop(0, 4), ...hop(0, 5)];
      const paths = new Map([[4, [a.x, a.y - 6, a.x + 100, a.y - 6]], [5, [a.x, a.y + 6, a.x + 100, a.y + 6]]]);
      const labels = hopLabels([{ nodeId: 0, radius: 24, kind: "teleport", partners: [4, 5], partnerPaths: paths }], edges);
      const [up, down] = labels.map((l) => l.pos).sort((p, q) => p[1] - q[1]);
      expect(up[1]).toBeCloseTo(a.y - 6);
      expect(down[1]).toBeCloseTo(a.y + 6);
      expect(up[0]).toBeCloseTo(a.x + Math.sqrt(24 * 24 - 36));
      expect(down[0]).toBeCloseTo(up[0]);
    });


    it("a teleport connector that starts outside the orbit puts its label on the orbit, toward the line's start", () => {
      const edges = [...both(0, 1), ...both(0, 2), ...both(0, 3), ...hop(0, 4)];
      const [label] = hopLabels([{ nodeId: 0, radius: 24, kind: "teleport", partners: [4], partnerPaths: new Map([[4, [a.x + 60, a.y, a.x + 100, a.y]]]) }], edges);
      const { r, angle } = polar(label.pos);
      expect(r).toBeCloseTo(24);
      expect(angle).toBeCloseTo(0);
    });

    it("a teleport hop with no known connector line takes the farthest direction, after the hops that have one", () => {
      const edges = [...both(0, 1), ...both(0, 2), ...both(0, 3), ...hop(0, 4), ...hop(0, 5)];
      const paths = new Map([[5, [a.x, a.y, a.x, a.y + 100]]]);
      const labels = hopLabels([{ nodeId: 0, radius: 24, kind: "teleport", partners: [4, 5], partnerPaths: paths }], edges);
      expect(labels).toHaveLength(2);
      const angles = labels.map((l) => polar(l.pos).angle);
      expect(angles.some((angle) => Math.abs(angle - Math.PI / 2) < 1e-6)).toBe(true);
      expect(Math.abs(angles[0] - angles[1])).toBeGreaterThan(0.3);
    });

    it("an elevator's one label takes the lowest free index: the floors it reaches do not use up indices", () => {
      const edges = [...both(0, 1), ...both(0, 2), ...both(0, 3), ...hop(0, 4), ...hop(0, 5)];
      const set = buildNavigationLabels(nodes, edges, cfg, style({ ignoreUniqueMarkers: false }), { hosts: groupNavigationHosts([{ nodeId: 0, radius: 24, kind: "vertical", fan: true }]), layout });
      expect(set.distinct).toBe(4);
      expect(set.all.filter((l) => l.hop).map((l) => l.index)).toEqual([3]);
    });

    it("a vertical label keeps away from the floor badges of its elevator", () => {
      const [label] = hopLabels([{ nodeId: 0, radius: 24, kind: "vertical", badgeSpots: () => [[0, 40]] }], [...both(0, 1), ...both(0, 2), ...both(0, 3), ...hop(0, 4)]);
      const { r, angle } = polar(label.pos);
      expect(r).toBeCloseTo(24);
      expect(Math.abs(angle - Math.PI / 2)).toBeGreaterThan(0.5);
    });

    it("the angle of an orbit label does not depend on the shift of the other labels", () => {
      const edges = [...both(0, 1), ...both(0, 2), ...both(0, 3), ...hop(0, 4)];
      const at = (edgeOffset: number) => hopLabels([{ nodeId: 0, radius: 24, kind: "vertical" }], edges, { edgeOffset })[0].pos;
      expect(at(15)).toEqual(at(0));
    });

    it("the positioning never shifts an orbit label", () => {
      const [label] = hopLabels([{ nodeId: 0, radius: 24, kind: "vertical" }], [...both(0, 1), ...both(0, 2), ...both(0, 3), ...hop(0, 4)], { edgeOffset: 7 });
      expect(label.pos[0]).toBeCloseTo(a.x);
      expect(label.pos[1]).toBeCloseTo(a.y + 24);
    });

    it("each of several markers in a cell carries its own label on its own laid-out orbit", () => {
      const labels = hopLabels(
        [{ nodeId: 0, radius: 12, kind: "vertical" }, { nodeId: 0, radius: 12, kind: "vertical" }],
        [...both(0, 1), ...both(0, 2), ...both(0, 3), ...hop(0, 4), ...hop(0, 5)],
      );
      expect(labels).toHaveLength(2);
      expect(labels[0].pos).not.toEqual(labels[1].pos);
    });

    it("a hop with no marker keeps the fork's point", () => {
      const [label] = hopLabels([], [...both(0, 1), ...both(0, 2), ...both(0, 3), ...hop(0, 4)]);
      expect(label.pos).toEqual([a.x, a.y]);
    });
  });

  it("a side between two forks shows the same index at both ends", () => {
    const [a, b] = [center(twinNodes[0]), center(twinNodes[1])];
    const atMiddle = (id: number) => labelsAt(id).find((l) => Math.abs(l.anchor[0] - (a.x + b.x) / 2) < 1e-6 && Math.abs(l.anchor[1] - a.y) < 1e-6)!;
    expect(atMiddle(0).index).toBe(atMiddle(1).index);
    for (const id of [0, 1]) expect(new Set(labelsAt(id).map((l) => l.index)).size).toBe(3);
  });

  it("a folded corridor is marked where it leaves the fork, not along its length or at its far end", () => {
    const labels = buildNavigationLabels(foldNodes, foldEdges, cfg, style()).all;
    const expected = (center(foldNodes[0]).x + center(foldNodes[1]).x) / 2;
    expect(labels.some((l) => l.nodeId === 0 && Math.abs(l.anchor[0] - expected) < 1e-6)).toBe(true);
    expect(labels.every((l) => l.nodeId === 0)).toBe(true);
  });

  it("a hop is marked at the fork only, with an index of its own", () => {
    const nodes = [node(0, 2, 2), node(1, 3, 2), node(2, 2, 3), node(3, 1, 2), node(4, 6, 6)];
    const edges = [...both(0, 1), ...both(0, 2), ...both(0, 3), ...hop(0, 4)];
    const labels = buildNavigationLabels(nodes, edges, cfg, style()).all;
    expect(labels.every((l) => l.nodeId === 0)).toBe(true);
    expect(new Set(labels.map((l) => l.index)).size).toBe(4);
  });

  it("an incoming one-way side has no label at the fork it only enters", () => {
    // 3 enters fork 0 through a one-way passage: no label for it at 0, the other three sides keep theirs.
    const oneWay = [...both(0, 1), ...both(0, 2), ...both(0, 4), { from: 3, to: 0, kind: "basic" } as EdgeDto];
    const labels = buildNavigationLabels([node(0, 2, 2), node(1, 3, 2), node(2, 2, 3), node(3, 1, 2), node(4, 2, 1)], oneWay, cfg, style()).all;
    expect(labels.filter((l) => l.nodeId === 0)).toHaveLength(3);
    expect(labels.some((l) => l.nodeId === 3)).toBe(false);
  });

  it("does not depend on coverage", () => {
    const base = buildNavigationLabels(twinNodes, twinEdges, cfg, style());
    const other = buildNavigationLabels(twinNodes, twinEdges, cfg, style({ coverage: "all" }));
    expect(other.all.map((l) => l.pos)).toEqual(base.all.map((l) => l.pos));
  });

  describe("positioning", () => {
    const a = center(twinNodes[0]);
    const b = center(twinNodes[1]);
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const shared = (set: ReturnType<typeof buildNavigationLabels>) => set.all.find((l) => l.nodeId === 0 && Math.abs(l.anchor[0] - mid.x) < 1e-6 && Math.abs(l.anchor[1] - mid.y) < 1e-6)!;
    it("center never shifts, offset always does", () => {
      expect(shared(buildNavigationLabels(twinNodes, twinEdges, cfg, style({ positioning: "center", edgeOffset: 9 }))).pos).toEqual([mid.x, mid.y]);
      expect(shared(buildNavigationLabels(twinNodes, twinEdges, cfg, style({ positioning: "offset", edgeOffset: 9 }))).pos[1]).not.toBeCloseTo(mid.y);
    });
    it("adaptive shifts only a label whose edge is occupied", () => {
      const occupied = { x: mid.x, y: mid.y, r: 4 };
      const far = { x: mid.x + 200, y: mid.y + 200, r: 4 };
      const adaptive = style({ positioning: "adaptive", edgeOffset: 9 });
      expect(shared(buildNavigationLabels(twinNodes, twinEdges, cfg, adaptive, { obstacles: [far] })).pos).toEqual([mid.x, mid.y]);
      expect(shared(buildNavigationLabels(twinNodes, twinEdges, cfg, adaptive, { obstacles: [occupied] })).pos).not.toEqual([mid.x, mid.y]);
    });
    it("adaptive shifts a label a teleport connector passes through, within the reach of its line and gap", () => {
      const adaptive = style({ positioning: "adaptive", edgeOffset: 9 });
      const line = (x: number, reach: number) => ({ points: [x, mid.y - 100, x, mid.y + 100], reach });
      expect(shared(buildNavigationLabels(twinNodes, twinEdges, cfg, adaptive, { obstacles: [line(mid.x + 3, 1)] })).pos).not.toEqual([mid.x, mid.y]);
      // The label is 18 + 2 * (gap 2 + border 1) = 24 wide: a line 12 + reach away just clears it.
      expect(shared(buildNavigationLabels(twinNodes, twinEdges, cfg, adaptive, { obstacles: [line(mid.x + 20, 2)] })).pos).toEqual([mid.x, mid.y]);
      expect(shared(buildNavigationLabels(twinNodes, twinEdges, cfg, adaptive, { obstacles: [line(mid.x + 13, 2)] })).pos).not.toEqual([mid.x, mid.y]);
    });
  });

  it("runs out of symbols when one fork has more sides than there are shapes", () => {
    const nodes = [node(0, 4, 4), ...Array.from({ length: 9 }, (_, i) => node(i + 1, i % 8, 0))];
    const edges = nodes.slice(1).flatMap((n) => hop(0, n.id));
    expect(navigationRunsOutOfSymbols(buildNavigationLabels(nodes, edges, cfg, style({ indexing: "minimal", marking: "symbol" })))).toBe(true);
    expect(navigationRunsOutOfSymbols(buildNavigationLabels(nodes, edges, cfg, style({ indexing: "minimal", marking: "color" })))).toBe(false);
  });
});

describe("edge navigation against edge alignment marks", () => {
  // A crease marker sits on the boundary between the cells of nodes 0 and 1: the midpoint of their side.
  const state = {
    activeFloorId: "f", activeFieldConfig: cfg, floorTopology: {}, floorCreases: { f: [{ id: 0, a: [3, 2] as const, b: [3, 3] as const }] },
    pngExportSettings: { cuts: { lines: {} } }, nodes: twinNodes, edges: twinEdges, floors: [{ id: "f" }],
  } as unknown as TopologyWarningState;
  const endpoints = { start: null, finish: null };
  const settings = (navigation: NavigationSettings) => ({ navigation, edgeMarkers: { ...DEFAULT_EDGE_MARKER_STYLE, mode: "all" as const, size: 12 }, links: [] });

  it("flags the labels that cover a mark, and the offset along the side moves them clear", () => {
    const hit = computeNavigationEdgeMarkerWarnings(state, settings(style()), endpoints);
    expect(hit.map((w) => w.id)).toEqual(["navigation_overlaps_edge_markers"]);
    expect(hit[0].nodes.length).toBeGreaterThan(0);
    expect(computeNavigationEdgeMarkerWarnings(state, settings(style({ edgeOffset: 20 })), endpoints)).toEqual([]);
  });

  it("is silent in node mode and while the marks are hidden", () => {
    expect(computeNavigationEdgeMarkerWarnings(state, settings(style({ mode: "node" })), endpoints)).toEqual([]);
    const hidden = { ...settings(style()), edgeMarkers: { ...DEFAULT_EDGE_MARKER_STYLE, mode: "hidden" as const } };
    expect(computeNavigationEdgeMarkerWarnings(state, hidden, endpoints)).toEqual([]);
  });
});

describe("navigation settings validation", () => {
  it("reads ignoreUniqueMarkers, migrates the old uniqueMarkers and falls back to the default (on) when absent", () => {
    const fallback = { ...DEFAULT_NAVIGATION_SETTINGS };
    expect(validateNavigationSettings({ ignoreUniqueMarkers: false }, "navigation", fallback).ignoreUniqueMarkers).toBe(false);
    expect(validateNavigationSettings({ uniqueMarkers: true }, "navigation", fallback).ignoreUniqueMarkers).toBe(false);
    expect(validateNavigationSettings({ uniqueMarkers: false }, "navigation", fallback).ignoreUniqueMarkers).toBe(true);
    expect(validateNavigationSettings({}, "navigation", fallback).ignoreUniqueMarkers).toBe(true);
  });

  it("reads the shape layout and corner style, rejecting unknown values (GitHub issue #1139)", () => {
    const fallback = { ...DEFAULT_NAVIGATION_SETTINGS };
    expect(validateNavigationSettings({ shapeLayout: "manual", cornerStyle: "miter" }, "navigation", fallback)).toMatchObject({ shapeLayout: "manual", cornerStyle: "miter" });
    expect(validateNavigationSettings({ shapeLayout: "nope", cornerStyle: 3 }, "navigation", fallback)).toMatchObject({ shapeLayout: fallback.shapeLayout, cornerStyle: fallback.cornerStyle });
  });
});

describe("manual navigation palette and layout (GitHub issue #1139)", () => {
  const base = DEFAULT_NAVIGATION_SETTINGS;

  it("takes a picked color only in the manual palette, an unpicked index keeps its automatic color", () => {
    expect(navigationColorOf({ ...base, paletteMode: "manual", manualColors: [0x123456] }, 0)).toBe(0x123456);
    expect(navigationColorOf({ ...base, paletteMode: "manual", manualColors: [0x123456] }, 1)).toBe(navigationIndexColor(1, base.symbolColor));
    expect(navigationColorOf({ ...base, paletteMode: "auto", manualColors: [0x123456] }, 0)).toBe(navigationIndexColor(0, base.symbolColor));
  });

  it("takes a picked shape only in the manual layout, an unpicked index keeps its automatic shape", () => {
    expect(navigationShapeOf({ ...base, shapeLayout: "manual", manualShapes: ["star"] }, 0)).toBe("star");
    expect(navigationShapeOf({ ...base, shapeLayout: "manual", manualShapes: ["star"] }, 1)).toBe(NAVIGATION_SYMBOL_SHAPES[1]);
    expect(navigationShapeOf({ ...base, shapeLayout: "auto", manualShapes: ["star"] }, 0)).toBe(NAVIGATION_SYMBOL_SHAPES[0]);
  });

  it("links the corner style to the shared one by default in both modes", () => {
    for (const links of [DEFAULT_VECTOR_BY_WALLS_LINKS, DEFAULT_VECTOR_BY_CORRIDORS_LINKS]) {
      expect(links.find((l) => l.target === "navigation.cornerStyle")).toMatchObject({ source: "cornerStyle", enabled: true });
    }
  });
});
