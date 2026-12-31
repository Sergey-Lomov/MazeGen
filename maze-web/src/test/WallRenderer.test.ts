import { describe, it, expect, vi } from "vitest";


vi.mock("pixi.js", () => {
  class FakeGraphics {
    calls: { fn: string; args: unknown[] }[] = [];
    moveTo(...args: unknown[]) { this.calls.push({ fn: "moveTo", args }); return this; }
    lineTo(...args: unknown[]) { this.calls.push({ fn: "lineTo", args }); return this; }
    stroke(...args: unknown[]) { this.calls.push({ fn: "stroke", args }); return this; }
    poly(...args: unknown[]) { this.calls.push({ fn: "poly", args }); return this; }
    roundPoly(...args: unknown[]) { this.calls.push({ fn: "roundPoly", args }); return this; }
    circle(...args: unknown[]) { this.calls.push({ fn: "circle", args }); return this; }
    closePath(...args: unknown[]) { this.calls.push({ fn: "closePath", args }); return this; }
    fill(...args: unknown[]) { this.calls.push({ fn: "fill", args }); return this; }
    clear() { this.calls = []; return this; }
  }
  class FakeContainer {
    addChild() {}
    destroy() {}
  }
  return { Container: FakeContainer, Graphics: FakeGraphics };
});

const { WallRenderer } = await import("../pixi/renderers/WallRenderer");
const { Container, Graphics } = await import("pixi.js");
import type { WallEdge, OneWayStyleOverride } from "../domain/renderers/types";
import { fieldOf } from "./fieldConfigFixtures";

const squareCfg = fieldOf("square", { shape: "rect", cols: 3, rows: 3 });

// Two solid edges sharing a vertex: (0,0)-(1,0)'s east wall and (1,0)-(1,1)'s south wall meet at
// the cell corner between them, forming an ordinary corridor corner.
function cornerEdges(): WallEdge[] {
  return [
    { a: [0, 0], b: [1, 0], kind: "none", style: "solid" },
    { a: [1, 0], b: [1, 1], kind: "none", style: "solid" },
  ];
}

describe("WallRenderer.render", () => {
  it("without a style override, draws each solid edge as its own isolated stroke (no vertex-chaining) — preserves every other feature-renderer's exact prior look", () => {
    const renderer = new WallRenderer(new Container());
    renderer.render({ edges: cornerEdges() }, squareCfg);
    const g = (renderer as unknown as { g: InstanceType<typeof Graphics> & { calls: { fn: string; args: unknown[] }[] } }).g;

    const strokeCalls = g.calls.filter((c) => c.fn === "stroke");
    // One stroke() per edge — never merged into a single chained path.
    expect(strokeCalls).toHaveLength(2);
  });

  it("with batchStrokes, merges the default-style solid walls into a single stroke while keeping one subpath per edge", () => {
    const renderer = new WallRenderer(new Container(), true);
    renderer.render({ edges: cornerEdges() }, squareCfg);
    const g = (renderer as unknown as { g: InstanceType<typeof Graphics> & { calls: { fn: string; args: unknown[] }[] } }).g;

    expect(g.calls.filter((c) => c.fn === "stroke")).toHaveLength(1);
    // Each edge keeps its own moveTo, so segments stay independent subpaths (no chaining or joins).
    expect(g.calls.filter((c) => c.fn === "moveTo")).toHaveLength(2);
    // The single stroke comes after every path was traced.
    expect(g.calls[g.calls.length - 1].fn).toBe("stroke");
  });

  it("with batchStrokes and no solid walls, issues no stroke at all", () => {
    const renderer = new WallRenderer(new Container(), true);
    renderer.render({ edges: [] }, squareCfg);
    const g = (renderer as unknown as { g: InstanceType<typeof Graphics> & { calls: { fn: string; args: unknown[] }[] } }).g;

    expect(g.calls.filter((c) => c.fn === "stroke")).toHaveLength(0);
  });

  it("with a style override, chains the two corner edges into one continuous path (single stroke call) so the join renders", () => {
    const renderer = new WallRenderer(new Container());
    renderer.render({ edges: cornerEdges() }, squareCfg, { color: 0x123456, width: 5, join: "miter", cap: "square" });
    const g = (renderer as unknown as { g: InstanceType<typeof Graphics> & { calls: { fn: string; args: unknown[] }[] } }).g;

    const strokeCalls = g.calls.filter((c) => c.fn === "stroke");
    expect(strokeCalls).toHaveLength(1);
    expect(strokeCalls[0].args[0]).toMatchObject({ color: 0x123456, width: 5, join: "miter", cap: "square" });

    // moveTo once, lineTo for each of the remaining chained points (3-point path -> 2 lineTo).
    const moveToCalls = g.calls.filter((c) => c.fn === "moveTo");
    const lineToCalls = g.calls.filter((c) => c.fn === "lineTo");
    expect(moveToCalls).toHaveLength(1);
    expect(lineToCalls).toHaveLength(2);
  });

  it("with a style override, an isolated (non-chainable) solid edge still draws as its own single-segment stroke", () => {
    const renderer = new WallRenderer(new Container());
    const isolated: WallEdge[] = [{ a: [0, 0], b: [1, 0], kind: "none", style: "solid" }];
    renderer.render({ edges: isolated }, squareCfg, { join: "miter", cap: "square" });
    const g = (renderer as unknown as { g: InstanceType<typeof Graphics> & { calls: { fn: string; args: unknown[] }[] } }).g;

    expect(g.calls.filter((c) => c.fn === "stroke")).toHaveLength(1);
  });

  // Three synthetic 2-point paths sharing one vertex, (10,0) — a T-junction/triple-point
  // (GitHub issue #319 follow-up), degree 3 there — fed via `extraWalls` (bypasses square-grid
  // wall lookup entirely, since `WallRenderer` treats `extraWalls` as opaque joinable geometry
  // regardless of its own tessellation).
  const triJunctionExtraWalls = [
    [{ x: 10, y: 0 }, { x: 0, y: 0 }],
    [{ x: 10, y: 0 }, { x: 20, y: 10 }],
    [{ x: 10, y: 0 }, { x: 20, y: -10 }],
  ];

  it("with a round-cap style override, every T-junction endpoint keeps its rounded cap", () => {
    const renderer = new WallRenderer(new Container());
    renderer.render({ edges: [] }, squareCfg, { color: 0x123456, width: 5, join: "round", cap: "round" }, undefined, triJunctionExtraWalls);
    const g = (renderer as unknown as { g: InstanceType<typeof Graphics> & { calls: { fn: string; args: unknown[] }[] } }).g;

    const strokeCalls = g.calls.filter((c) => c.fn === "stroke");
    expect(strokeCalls).toHaveLength(3);
    expect(strokeCalls.every((c) => (c.args[0] as { cap: string }).cap === "round")).toBe(true);
    expect(g.calls.filter((c) => c.fn === "circle")).toHaveLength(0);
  });

  it("with a square-cap style override, a T-junction's genuine free ends get a filled square-cap patch instead of a protruding native cap", () => {
    const renderer = new WallRenderer(new Container());
    renderer.render({ edges: [] }, squareCfg, { color: 0x123456, width: 5, join: "miter", cap: "square" }, undefined, triJunctionExtraWalls);
    const g = (renderer as unknown as { g: InstanceType<typeof Graphics> & { calls: { fn: string; args: unknown[] }[] } }).g;

    const strokeCalls = g.calls.filter((c) => c.fn === "stroke");
    expect(strokeCalls.every((c) => (c.args[0] as { cap: string }).cap === "butt")).toBe(true);

    // No circle patches for a square-cap style — free ends get a filled quad (closePath) instead.
    expect(g.calls.filter((c) => c.fn === "circle")).toHaveLength(0);
    const closePathCalls = g.calls.filter((c) => c.fn === "closePath");
    expect(closePathCalls).toHaveLength(3);
  });

  it.each([
    ["per_segment", 2],
    ["per_pass", 1],
  ] as const)("colors adjacent radial faces in %s mode", (mode, expectedStrokes) => {
    const renderer = new WallRenderer(new Container());
    const cfg = fieldOf("radial", { shape: "circle", radius: 4 });
    const edges: WallEdge[] = [
      { a: [0, 0], b: [1, 0], kind: "none", style: "solid" },
      { a: [0, 0], b: [1, 1], kind: "none", style: "solid" },
    ];
    renderer.render({ edges }, cfg, { width: 5, join: "round", cap: "round" }, undefined, undefined, undefined, mode,
      { prototype: 0xef8080, hueMin: 0, hueMax: 360 });
    const { calls } = (renderer as unknown as { g: { calls: { fn: string; args: unknown[] }[] } }).g;
    expect(calls.filter(c => c.fn === "lineTo").length).toBeGreaterThan(2);
    const colors = calls.filter(c => c.fn === "stroke").map(c => (c.args[0] as { color: number }).color);
    expect(colors).toHaveLength(expectedStrokes);
    expect(new Set(colors).size).toBe(expectedStrokes);
  });

  it("restores the square cap only at the uncut end in the face color", () => {
    const renderer = new WallRenderer(new Container());
    const path = [[{ x: 0, y: 0 }, { x: 5, y: 5 }, { x: 10, y: 5 }]];
    renderer.render({ edges: [] }, squareCfg, { color: 0x123456, width: 5, join: "miter", cap: "square" }, undefined, path, [{ x: 0, y: 0 }], "per_segment", { prototype: 0xef8080, hueMin: 0, hueMax: 360 });
    const g = (renderer as unknown as { g: InstanceType<typeof Graphics> & { calls: { fn: string; args: unknown[] }[] } }).g;
    const strokes = g.calls.filter(c => c.fn === "stroke");
    expect(strokes).toHaveLength(1);
    const stroke = strokes[0].args[0] as { cap: string; color: number };
    expect(stroke.cap).toBe("butt");
    expect(g.calls.filter(c => c.fn === "fill").map(c => c.args[0])).toEqual([stroke.color]);
    expect(g.calls.some(c => c.fn === "lineTo" && Number(c.args[0]) > 10)).toBe(true);
  });

  it("gives the faces of a random-colored wall different colors where they meet (GitHub issue #1171)", () => {
    const renderer = new WallRenderer(new Container());
    const path = [[{ x: 0, y: 0 }, { x: 10, y: 0 }], [{ x: 10, y: 0 }, { x: 10, y: 10 }]];
    renderer.render({ edges: [] }, squareCfg, { color: 0x123456, width: 5, join: "miter", cap: "square" }, undefined, path, undefined, "per_segment", { prototype: 0xef8080, hueMin: 0, hueMax: 360 });
    const g = (renderer as unknown as { g: InstanceType<typeof Graphics> & { calls: { fn: string; args: unknown[] }[] } }).g;
    const colors = g.calls.filter((c) => c.fn === "stroke").map((c) => (c.args[0] as { color: number }).color);
    expect(colors).toHaveLength(2);
    expect(colors[0]).not.toBe(colors[1]);
  });

  it("gives the passes of a random-colored wall different colors where they meet (GitHub issue #1171)", () => {
    const renderer = new WallRenderer(new Container());
    // Three walls meet at one vertex, so they stay three passes.
    const paths = [[{ x: 0, y: 0 }, { x: 10, y: 10 }], [{ x: 20, y: 0 }, { x: 10, y: 10 }], [{ x: 10, y: 30 }, { x: 10, y: 10 }]];
    renderer.render({ edges: [] }, squareCfg, { color: 0x123456, width: 5, join: "round", cap: "round" }, undefined, paths, undefined, "per_pass", { prototype: 0xef8080, hueMin: 0, hueMax: 360 });
    const g = (renderer as unknown as { g: InstanceType<typeof Graphics> & { calls: { fn: string; args: unknown[] }[] } }).g;
    const colors = g.calls.filter((c) => c.fn === "stroke").map((c) => (c.args[0] as { color: number }).color);
    expect(colors).toHaveLength(3);
    expect(new Set(colors).size).toBe(3);
  });

  it("draws a one-way indicator (roundPoly triangle, bordered) for an edge with oneWayDir, even without a style override", () => {
    const renderer = new WallRenderer(new Container());
    const oneWayEdges: WallEdge[] = [{ a: [0, 0], b: [1, 0], kind: "forward", style: "solid", oneWayDir: { dx: 1, dy: 0 } }];
    renderer.render({ edges: oneWayEdges }, squareCfg);
    const g = (renderer as unknown as { g: InstanceType<typeof Graphics> & { calls: { fn: string; args: unknown[] }[] } }).g;

    const roundPolyCalls = g.calls.filter((c) => c.fn === "roundPoly");
    // One roundPoly call for the fill, one for the border stroke (GitHub issue #292 follow-up:
    // the default look always has a border, so both passes always run).
    expect(roundPolyCalls).toHaveLength(2);
    const strokeAfterFill = g.calls.filter((c) => c.fn === "stroke");
    expect(strokeAfterFill.length).toBeGreaterThan(0);
    expect(strokeAfterFill[strokeAfterFill.length - 1].args[0]).toMatchObject({ width: 3 });
  });

  it("draws walls before the one-way indicator so the indicator renders on top", () => {
    const renderer = new WallRenderer(new Container());
    const oneWayEdges: WallEdge[] = [{ a: [0, 0], b: [1, 0], kind: "forward", style: "solid", oneWayDir: { dx: 1, dy: 0 } }];
    renderer.render({ edges: oneWayEdges }, squareCfg);
    const g = (renderer as unknown as { g: InstanceType<typeof Graphics> & { calls: { fn: string; args: unknown[] }[] } }).g;

    const wallStrokeIndex = g.calls.findIndex((c) => c.fn === "stroke");
    const roundPolyIndex = g.calls.findIndex((c) => c.fn === "roundPoly");
    expect(wallStrokeIndex).toBeGreaterThanOrEqual(0);
    expect(roundPolyIndex).toBeGreaterThan(wallStrokeIndex);
  });

  it("dispatches to the chevron/arrow pattern instead of the triangle when the override says so", () => {
    const renderer = new WallRenderer(new Container());
    const oneWayEdges: WallEdge[] = [{ a: [0, 0], b: [1, 0], kind: "forward", style: "solid", oneWayDir: { dx: 1, dy: 0 } }];
    const chevronStyle: OneWayStyleOverride = {
      pattern: "chevron", color: 0x1, gapColor: 0x2, gapWidth: 0, size: 10, thickness: 4, headWidth: 2, join: "round", cap: "round",
    };
    renderer.render({ edges: oneWayEdges }, squareCfg, undefined, chevronStyle);
    const g = (renderer as unknown as { g: InstanceType<typeof Graphics> & { calls: { fn: string; args: unknown[] }[] } }).g;

    // Chevron draws via moveTo/lineTo/stroke, never roundPoly/poly/fill.
    expect(g.calls.filter((c) => c.fn === "roundPoly")).toHaveLength(0);
    expect(g.calls.filter((c) => c.fn === "poly")).toHaveLength(0);
    expect(g.calls.filter((c) => c.fn === "fill")).toHaveLength(0);
    expect(g.calls.filter((c) => c.fn === "stroke").length).toBeGreaterThan(0);
  });

  it("passes the override's color/size/thickness/join/cap through to the triangle pattern", () => {
    const renderer = new WallRenderer(new Container());
    const oneWayEdges: WallEdge[] = [{ a: [0, 0], b: [1, 0], kind: "forward", style: "solid", oneWayDir: { dx: 1, dy: 0 } }];
    const triangleStyle: OneWayStyleOverride = {
      pattern: "triangle", color: 0xaaaaaa, gapColor: 0xbbbbbb, gapWidth: 5, size: 30, thickness: 4, headWidth: 2, join: "miter", cap: "square",
    };
    renderer.render({ edges: oneWayEdges }, squareCfg, undefined, triangleStyle);
    const g = (renderer as unknown as { g: InstanceType<typeof Graphics> & { calls: { fn: string; args: unknown[] }[] } }).g;

    const [fillCall] = g.calls.filter((c) => c.fn === "fill");
    expect(fillCall.args[0]).toBe(0xaaaaaa);
    const strokeCalls = g.calls.filter((c) => c.fn === "stroke");
    expect(strokeCalls[strokeCalls.length - 1].args[0]).toMatchObject({ width: 5, color: 0xbbbbbb, join: "miter" });
  });
});

describe("WallRenderer zone wall styles (GitHub issue #1040)", () => {
  it("strokes the walls a zone style reaches apart, with that style, and the rest with the base one", () => {
    const renderer = new WallRenderer(new Container());
    const base = { color: 0x111111, width: 4, join: "round" as const, cap: "round" as const };
    renderer.render({ edges: cornerEdges() }, squareCfg, base, undefined, undefined, undefined, "off", undefined, (edge) => (edge.a[0] === 1 ? { color: 0xff0000, width: 9 } : undefined));
    const g = (renderer as unknown as { g: { calls: { fn: string; args: unknown[] }[] } }).g;
    const strokes = g.calls.filter((c) => c.fn === "stroke").map((c) => c.args[0] as { color: number; width: number });
    expect(strokes).toHaveLength(2);
    expect(strokes).toContainEqual(expect.objectContaining({ color: 0x111111, width: 4 }));
    expect(strokes).toContainEqual(expect.objectContaining({ color: 0xff0000, width: 9 }));
  });
});
