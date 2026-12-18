import { describe, it, expect } from "vitest";
import {
  buildNavigationGraph, assignNavigationIndices, displayedNeighbors, navigationDisplayedNodes, isFork, navigationIndexText,
  effectiveNavigation, buildNavigationLabels, navigationRunsOutOfSymbols, navigationOverlaps, groupNavigationHosts,
  navigationLabelShift, navigationLabelFootprint, NAVIGATION_COLOR_COUNT, navigationIndexColor, NAVIGATION_SYMBOL_SHAPES,
} from "../domain/selectors/mazeSelectors/navigationMarkers";
import { validateNavigationSettings } from "../store/projectExport/validateImageExport";
import { DEFAULT_NAVIGATION_SETTINGS } from "../store/slices/imageExportDefaults";
import type { NavigationSettings } from "../store/imageExportTypes";
import type { NodeDto, EdgeDto } from "../wasm/types";
import { fieldOf } from "./fieldConfigFixtures";

const cfg = fieldOf("square", { shape: "rect", cols: 8, rows: 8 });
const node = (id: number, x: number, y: number, level = 0): NodeDto => ({ id, x, y, i: 0, level });
const both = (a: number, b: number): EdgeDto[] => [
  { from: a, to: b, kind: "basic" } as EdgeDto,
  { from: b, to: a, kind: "basic" } as EdgeDto,
];
// The tests pin their own geometry so they do not follow the defaults.
const BASE: Partial<NavigationSettings> = { positioning: "center", indexing: "continuous", marking: "decimal", nodeOffset: 18, width: 18, height: 16, gap: 2, borderWidth: 1, size: 14 };
const style = (patch: Partial<NavigationSettings> = {}): NavigationSettings => ({ ...DEFAULT_NAVIGATION_SETTINGS, mode: "node", ...BASE, ...patch });

// Star: hub 0 with leaves 2 and 3 and a corridor 0-1-4-5 (1 and 4 are passages).
const starNodes = [node(0, 2, 2), node(1, 3, 2), node(2, 2, 3), node(3, 1, 2), node(4, 4, 2), node(5, 5, 2)];
const starEdges = [...both(0, 1), ...both(0, 2), ...both(0, 3), ...both(1, 4), ...both(4, 5)];

describe("navigation graph", () => {
  it("folds passage nodes into the corridor between junctions", () => {
    const g = buildNavigationGraph(starNodes, starEdges);
    expect(g.nodes).toEqual([0, 2, 3, 5]);
    expect([...g.neighbors.get(0)!].sort()).toEqual([2, 3, 5]);
    expect([...g.neighbors.get(5)!]).toEqual([0]);
  });

  it("pinned endpoints stay nodes", () => {
    const g = buildNavigationGraph(starNodes, starEdges, [1, null]);
    expect(g.nodes).toContain(1);
    expect([...g.neighbors.get(1)!].sort()).toEqual([0, 5]);
  });

  it("forks are nodes with three or more neighbors", () => {
    const g = buildNavigationGraph(starNodes, starEdges);
    expect(isFork(g, 0)).toBe(true);
    expect(isFork(g, 2)).toBe(false);
    expect(navigationDisplayedNodes(g, "forks")).toEqual([0]);
    expect(navigationDisplayedNodes(g, "all")).toEqual(g.nodes);
  });

  it("keeps one anchor for a pure ring", () => {
    const ring = [node(0, 0, 0), node(1, 1, 0), node(2, 1, 1), node(3, 0, 1)];
    const edges = [...both(0, 1), ...both(1, 2), ...both(2, 3), ...both(3, 0)];
    expect(buildNavigationGraph(ring, edges).nodes).toEqual([0]);
  });

  it("looks through hidden nodes when only forks are shown", () => {
    const g = buildNavigationGraph(starNodes, starEdges);
    expect(displayedNeighbors(g, navigationDisplayedNodes(g, "forks")).get(0)!.size).toBe(0);
    expect([...displayedNeighbors(g, g.nodes).get(0)!].sort()).toEqual([2, 3, 5]);
  });
});

describe("navigation indices", () => {
  const g = buildNavigationGraph(starNodes, starEdges);
  const neighbors = displayedNeighbors(g, g.nodes);

  it("continuous: every node its own index", () => {
    expect(new Set(assignNavigationIndices(g.nodes, neighbors, "continuous").values()).size).toBe(g.nodes.length);
  });

  it("minimal: node and neighbors differ, indices repeat", () => {
    const idx = assignNavigationIndices(g.nodes, neighbors, "minimal");
    for (const [id, near] of neighbors) for (const n of near) expect(idx.get(n)).not.toBe(idx.get(id));
    // A path of five nodes: the ends are three hops apart and may share an index.
    const path = new Map<number, Set<number>>([[0, new Set([1])], [1, new Set([0, 2])], [2, new Set([1, 3])], [3, new Set([2, 4])], [4, new Set([3])]]);
    expect(new Set(assignNavigationIndices([0, 1, 2, 3, 4], path, "minimal").values()).size).toBe(3);
  });

  it("formats text markings", () => {
    expect(navigationIndexText(0, "decimal")).toBe("1");
    expect(navigationIndexText(15, "hex")).toBe("10");
    expect(navigationIndexText(0, "alpha")).toBe("A");
  });
});

describe("navigation labels", () => {
  it("color and symbol markings fall back to decimal without minimal indexing", () => {
    expect(effectiveNavigation(style({ marking: "color", indexing: "continuous" })).marking).toBe("decimal");
    expect(effectiveNavigation(style({ marking: "color", indexing: "minimal" })).marking).toBe("color");
  });

  it("color marking: one shape, colors generated from the base color", () => {
    const base = 0x2873bd;
    const set = buildNavigationLabels(starNodes, starEdges, cfg, style({ indexing: "minimal", marking: "color", shape: "star", symbolColor: base }));
    expect(set.available).toBe(NAVIGATION_COLOR_COUNT);
    for (const l of set.all) {
      expect(l.shape).toBe("star");
      expect(l.color).toBe(navigationIndexColor(l.index, base));
    }
    expect(navigationIndexColor(0, base)).toBe(base);
    expect(new Set(Array.from({ length: NAVIGATION_COLOR_COUNT }, (_, i) => navigationIndexColor(i, base))).size).toBe(NAVIGATION_COLOR_COUNT);
    expect(navigationIndexColor(1, 0xc0392b)).not.toBe(navigationIndexColor(1, base));
  });

  it("symbol marking: shape per index", () => {
    const set = buildNavigationLabels(starNodes, starEdges, cfg, style({ indexing: "minimal", marking: "symbol" }));
    expect(set.available).toBe(NAVIGATION_SYMBOL_SHAPES.length);
    for (const l of set.all) expect(l.shape).toBe(NAVIGATION_SYMBOL_SHAPES[l.index]);
  });

  it("flags a marking that runs out of distinct values", () => {
    const set = buildNavigationLabels(starNodes, starEdges, cfg, style({ indexing: "minimal", marking: "symbol" }));
    expect(navigationRunsOutOfSymbols(set)).toBe(false);
    expect(navigationRunsOutOfSymbols({ ...set, distinct: 99 })).toBe(true);
    expect(navigationRunsOutOfSymbols(buildNavigationLabels(starNodes, starEdges, cfg, style()))).toBe(false);
  });

  it("labels only forks with forks coverage", () => {
    const set = buildNavigationLabels(starNodes, starEdges, cfg, style({ coverage: "forks" }));
    expect(set.all.map((l) => l.nodeId)).toEqual([0]);
  });

  it("center positioning overlaps a marker; the offset moves the label clear", () => {
    const hosts = groupNavigationHosts([{ nodeId: 0, radius: 10 }]);
    const layout = { markerLayout: "auto" as const, markerScale: 1 };
    const centered = buildNavigationLabels(starNodes, starEdges, cfg, style(), { hosts });
    const label0 = centered.all.find((l) => l.nodeId === 0)!;
    expect(label0.pos).toEqual(label0.anchor);
    expect(navigationOverlaps(centered.all, style(), hosts, layout)).toEqual([0]);

    const moved = style({ positioning: "offset" });
    const offset = buildNavigationLabels(starNodes, starEdges, cfg, moved, { hosts });
    expect(offset.all.find((l) => l.nodeId === 0)!.pos[1] - label0.anchor[1]).toBe(18);
    // The default label with its gap is 22 px tall: its near edge is at 18 - 11 = 7, past a marker of radius 5 but not of 10.
    expect(navigationOverlaps(offset.all, moved, hosts, layout)).toEqual([0]);
    const small = groupNavigationHosts([{ nodeId: 0, radius: 5 }]);
    expect(navigationOverlaps(offset.all, moved, small, layout)).toEqual([]);
  });

  it("adaptive shifts only labels whose node hosts a marker", () => {
    const hosts = groupNavigationHosts([{ nodeId: 0, radius: 10 }]);
    const set = buildNavigationLabels(starNodes, starEdges, cfg, style({ positioning: "adaptive" }), { hosts });
    for (const l of set.all) expect(l.pos[1] !== l.anchor[1]).toBe(l.nodeId === 0);
  });

  it("the shift is the offset itself for offset positioning, zero for center", () => {
    expect(navigationLabelShift(style({ nodeOffset: 7 }))).toBe(7);
    expect(navigationLabelShift(style({ nodeOffset: -3 }))).toBe(-3);
  });
});

describe("validateNavigationSettings", () => {
  it("returns the fallback for a missing value", () => {
    expect(validateNavigationSettings(undefined, "p", DEFAULT_NAVIGATION_SETTINGS)).toBe(DEFAULT_NAVIGATION_SETTINGS);
  });

  it("falls back to decimal for color marking with continuous indexing", () => {
    const v = validateNavigationSettings({ mode: "node", indexing: "continuous", marking: "color" }, "p", DEFAULT_NAVIGATION_SETTINGS);
    expect(v.mode).toBe("node");
    expect(v.marking).toBe("decimal");
  });

  it("keeps a negative offset and validates the plate shape", () => {
    const v = validateNavigationSettings({ nodeOffset: -3, backgroundShape: "parallelogram" }, "p", DEFAULT_NAVIGATION_SETTINGS);
    expect(v.nodeOffset).toBe(-3);
    expect(v.backgroundShape).toBe("parallelogram");
    expect(validateNavigationSettings({ backgroundShape: "blob" }, "p", DEFAULT_NAVIGATION_SETTINGS).backgroundShape).toBe(DEFAULT_NAVIGATION_SETTINGS.backgroundShape);
  });

  it("keeps symbol marking with minimal indexing and recovers bad enums", () => {
    const v = validateNavigationSettings({ indexing: "minimal", marking: "symbol", coverage: "nope" }, "p", DEFAULT_NAVIGATION_SETTINGS);
    expect(v.marking).toBe("symbol");
    expect(v.coverage).toBe(DEFAULT_NAVIGATION_SETTINGS.coverage);
  });
});

describe("navigation overlap with the gap", () => {
  it("counts the gap ring as part of the label", () => {
    const tight = style({ gap: 0, borderWidth: 0 });
    const wide = style({ gap: 6, borderWidth: 0 });
    expect(navigationLabelFootprint(wide).w).toBe(navigationLabelFootprint(tight).w + 12);
    expect(navigationLabelFootprint(style({ backgroundShape: "none", gap: 6 })).w).toBe(DEFAULT_NAVIGATION_SETTINGS.width);
  });

  it("flags a label that overlaps a marker by its offset, with the gap and by marker size", () => {
    const layout = { markerLayout: "auto" as const, markerScale: 1 };
    const flagged = (radius: number, patch: Partial<NavigationSettings> = {}) => {
      const hosts = groupNavigationHosts([{ nodeId: 0, radius }]);
      const st = style({ positioning: "offset", gap: 0, borderWidth: 0, height: 16, ...patch });
      return navigationOverlaps(buildNavigationLabels(starNodes, starEdges, cfg, st, { hosts }).all, st, hosts, layout);
    };
    // The label's near edge is at offset - 8; the marker reaches radius.
    expect(flagged(10, { nodeOffset: 18 })).toEqual([]);
    expect(flagged(11, { nodeOffset: 18 })).toEqual([0]);
    expect(flagged(10, { nodeOffset: 17 })).toEqual([0]);
    expect(flagged(10, { nodeOffset: 18, gap: 1 })).toEqual([0]);
  });

  it("ignores the marker's own gap: only fill and border can be covered", () => {
    const layout = { markerLayout: "auto" as const, markerScale: 1 };
    const flagged = (gap: number) => {
      const hosts = groupNavigationHosts([{ nodeId: 0, radius: 10, gap }]);
      const st = style({ positioning: "offset", gap: 0, borderWidth: 0, height: 16, nodeOffset: 18 });
      return navigationOverlaps(buildNavigationLabels(starNodes, starEdges, cfg, st, { hosts }).all, st, hosts, layout);
    };
    // The label's near edge is at 10: it touches a 10 px marker, so a gap inside those 10 px leaves the marker body clear.
    expect(flagged(0)).toEqual([]);
    expect(flagged(3)).toEqual([]);
    const hosts = groupNavigationHosts([{ nodeId: 0, radius: 12, gap: 3 }]);
    const st = style({ positioning: "offset", gap: 0, borderWidth: 0, height: 16, nodeOffset: 18 });
    expect(navigationOverlaps(buildNavigationLabels(starNodes, starEdges, cfg, st, { hosts }).all, st, hosts, layout)).toEqual([]);
    const body = groupNavigationHosts([{ nodeId: 0, radius: 12, gap: 1 }]);
    expect(navigationOverlaps(buildNavigationLabels(starNodes, starEdges, cfg, st, { hosts: body }).all, st, body, layout)).toEqual([0]);
  });
});
