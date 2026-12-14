import { describe, expect, it } from "vitest";
import { useMazeStore } from "../store/mazeStore";
import { createLinkIconBuilder } from "../pixi/imageExport/walkthroughLinkIcon";
import { kindFieldConfig } from "../fieldConfig";
import { TESSELLATION_UI } from "../domain/geometry/tessellationUi";
import { walkthroughSteps, type WalkthroughNode } from "../composition/walkthroughSteps";
import { ambiguousSteps, walkthroughProblem } from "../composition/walkthroughRoute";
import type { WalkthroughMode, WalkthroughOrientation } from "../composition/walkthroughData";
import { WALKTHROUGH_TYPE_ID, defaultWalkthroughData, validateWalkthroughData, walkthroughLayout } from "../composition/walkthroughData";
import { DEFAULT_MAZE_RENDER_STYLE } from "../domain/defaultMazeRenderStyle";
import { resolveElementType } from "../composition/elementTypes";
import { shapeScales, type TileView } from "../pixi/imageExport/walkthroughDisplay";
import { COMPOSITION_ELEMENT_DISPLAYS } from "../pixi/imageExport/compositionElementDisplays";
import { fieldOf } from "./fieldConfigFixtures";
import { warmCartesianCache } from "../domain/cartesianCache";
import type { WireTopology } from "../wasm/types";

const cfg = kindFieldConfig("square");

function run(cells: [number, number][], choices: Record<number, number> = {}, mode?: WalkthroughMode, orientation?: WalkthroughOrientation) {
  const nodes = new Map<number, WalkthroughNode>(cells.map(([x, y], id) => [id, { id, x, y, level: 0 }]));
  return walkthroughSteps({
    path: cells.map((_, id) => id),
    node: (id) => nodes.get(id),
    cfgOf: () => cfg,
    forwardChoices: (id) => choices[id] ?? 1,
    mode,
    orientation,
  });
}

describe("walkthroughSteps, relative orientation (GitHub issue #1135)", () => {
  it("measures turns from the player's heading, the start heading being canvas up", () => {
    // Core is Y-up: (0,0) to (1,0) is canvas right, then (1,0) to (1,1) is canvas up, a left turn for a player heading right.
    const steps = run([[0, 0], [1, 0], [1, 1], [1, 2]], { 0: 2, 1: 2 }, "full", "relative");
    expect(steps.map((s) => s.direction)).toEqual(["right", "left", "up"]);
  });

  it("reads a turn back as down and a right turn as right", () => {
    // Heading right, then canvas down (core y-1) is a right turn for the player.
    const steps = run([[0, 1], [1, 1], [1, 0]], {}, "full", "relative");
    expect(steps.map((s) => s.direction)).toEqual(["right", "right"]);
    const back = run([[0, 0], [1, 0], [0, 0]], {}, "full", "relative");
    expect(back.map((s) => s.direction)).toEqual(["right", "down"]);
  });

  it("marks the start and a jump's landing as ambiguous only when they lead on in more than one way", () => {
    const fork = run([[0, 0], [1, 0], [2, 0]], { 0: 2 }, "compact", "relative");
    expect(fork.map((s) => s.ambiguous)).toEqual([true]);
    const deadEnd = run([[0, 0], [1, 0], [2, 0]], {}, "compact", "relative");
    expect(deadEnd.map((s) => s.ambiguous)).toEqual([false]);
    // The jump's entrance at a fork is no problem: the heading there is known. Its exit at a fork is.
    const jump = run([[0, 0], [1, 0], [5, 5], [6, 5]], { 1: 2, 2: 2 }, "compact", "relative");
    expect(jump.map((s) => [s.nodeId, s.ambiguous])).toEqual([[0, false], [1, false], [2, true]]);
  });

  it("leaves absolute directions as they were", () => {
    const steps = run([[0, 0], [1, 0], [1, 1]], {}, "full", "absolute");
    expect(steps.map((s) => s.direction)).toEqual(["right", "up"]);
  });
});

describe("walkthroughSteps", () => {
  it("makes a step at the start only: a bend of a corridor is no step", () => {
    const steps = run([[0, 0], [1, 0], [2, 0], [2, 1], [2, 2]]);
    expect(steps.map((s) => s.nodeId)).toEqual([0]);
    expect(steps.map((s) => s.direction)).toEqual(["right"]);
  });

  it("makes a step at a fork where the route turns", () => {
    const steps = run([[0, 0], [1, 0], [1, 1], [1, 2]], { 1: 2 });
    expect(steps.map((s) => s.direction)).toEqual(["right", "up"]);
  });

  it("makes a step at a decision even when the route goes straight on", () => {
    const steps = run([[0, 0], [1, 0], [2, 0], [3, 0]], { 1: 2 });
    expect(steps.map((s) => s.nodeId)).toEqual([0, 1]);
  });

  it("gives the exit angle from the cell centre to the side centre", () => {
    const [step] = run([[0, 0], [0, 1]]);
    // Core is Y-up and the screen Y-down: the next row is above on the canvas.
    expect(step.angle).toBeCloseTo(-Math.PI / 2, 5);
    expect(step.face).not.toBeNull();
  });

  it("makes a jump step with no angle between cells that are not neighbours", () => {
    const steps = run([[0, 0], [1, 0], [5, 5]]);
    expect(steps.at(-1)).toMatchObject({ nodeId: 1, angle: null, direction: null });
  });

  it("starts with a move from the start even when the route begins inside a split tile", () => {
    // Nodes 0 and 1 share one cell: one visit, left through node 1, so the first step is the move right.
    const steps = run([[0, 0], [0, 0], [1, 0], [2, 0]]);
    expect(steps).toHaveLength(1);
    expect(steps[0]).toMatchObject({ nodeId: 1, direction: "right" });
  });

  it("starts with a move from a dead-end start", () => {
    const steps = run([[0, 0], [0, 1], [0, 2]], { 0: 1 });
    expect(steps[0]).toMatchObject({ nodeId: 0, direction: "up" });
  });

  it("names the connection a jump goes through", () => {
    const nodes = new Map<number, WalkthroughNode>([[0, { id: 0, x: 0, y: 0, level: 0 }], [1, { id: 1, x: 5, y: 5, level: 0 }]]);
    const steps = walkthroughSteps({
      path: [0, 1], node: (id) => nodes.get(id), cfgOf: () => cfg, forwardChoices: () => 1, linkOf: () => "teleport_one_way",
    });
    expect(steps).toEqual([expect.objectContaining({ angle: null, link: "teleport_one_way", toNode: 1 })]);
  });

  it("has no landing node for a move", () => {
    expect(run([[0, 0], [1, 0]])[0].toNode).toBeNull();
  });

  describe("modes", () => {
    // A jump from (1,0) to (5,5) lands in a dead end of the same kind as the start: no decision anywhere on the route.
    const jumpRoute: [number, number][] = [[0, 0], [1, 0], [5, 5], [6, 5], [7, 5]];
    const linkOf = () => "teleport_two_way" as const;
    const ids = (mode: WalkthroughMode, choices: Record<number, number> = {}) => {
      const nodes = new Map<number, WalkthroughNode>(jumpRoute.map(([x, y], id) => [id, { id, x, y, level: 0 }]));
      return walkthroughSteps({
        path: jumpRoute.map((_, id) => id), node: (id) => nodes.get(id), cfgOf: () => cfg, forwardChoices: (id) => choices[id] ?? 1, linkOf, mode,
      }).map((st) => st.nodeId);
    };

    it("compact marks the start, every jump and the move after it, though none was a decision", () => {
      expect(ids("compact")).toEqual([0, 1, 2]);
    });

    it("minimal writes only decisions: a dead-end teleport and a dead-end start are not mentioned", () => {
      expect(ids("minimal")).toEqual([]);
      expect(ids("minimal", { 3: 2 })).toEqual([3]);
    });

    it("full writes every move: three cells right along a straight corridor are three steps", () => {
      const corridor: [number, number][] = [[0, 0], [1, 0], [2, 0], [3, 0], [3, 1]];
      expect(run(corridor, {}, "full").map((st) => st.direction)).toEqual(["right", "right", "right", "up"]);
      expect(run(corridor, {}, "compact").map((st) => st.nodeId)).toEqual([0]);
      expect(run(corridor, {}, "minimal")).toEqual([]);
    });

    it("keeps a fork in every mode, and the first symbol of minimal is the first fork", () => {
      const route: [number, number][] = [[0, 0], [1, 0], [2, 0], [3, 0]];
      for (const mode of ["full", "compact", "minimal"] as const) expect(run(route, { 2: 2 }, mode).map((st) => st.nodeId)).toContain(2);
      expect(run(route, { 2: 2 }, "minimal").map((st) => st.nodeId)).toEqual([2]);
    });
  });

  it("has no steps for a route of one node", () => {
    expect(run([[0, 0]])).toEqual([]);
  });
});

describe("walkthrough data", () => {
  it("lays symbols out left to right, then top to bottom", () => {
    const layout = walkthroughLayout({ width: 100, height: 50, cellSize: 20 }, 5);
    expect(layout.columns).toBe(5);
    expect(layout.rows).toBe(2);
    expect(layout.position(0)).toEqual({ x: 0, y: 0 });
    expect(layout.position(4)).toEqual({ x: 80, y: 0 });
    expect(layout.position(5)).toEqual({ x: 0, y: 20 });
    expect(layout.fits).toBe(true);
    expect(walkthroughLayout({ width: 100, height: 50, cellSize: 20 }, 11).fits).toBe(false);
  });

  it("reads lenient data and clamps the symbol size", () => {
    const d = validateWalkthroughData({ style: "bogus", symbolSize: 9999, cellSize: 1, width: -1, color: "red" }, "p");
    expect(d.style).toBe("arrows");
    expect(d.mode).toBe("compact");
    expect(d.orientation).toBe("absolute");
    expect(validateWalkthroughData({ orientation: "relative" }, "p").orientation).toBe("relative");
    expect(d.symbolSize).toBe(60);
    expect(d.cellSize).toBe(6);
    expect(d.width).toBe(defaultWalkthroughData(1).width);
    expect(d.color).toBe(defaultWalkthroughData(1).color);
    expect(() => validateWalkthroughData(5, "p")).toThrow();
  });

  it("defaults the non-target colour to the grid colour, the line width to 3 and the sizes to 32 and 40", () => {
    const d = defaultWalkthroughData(1);
    expect(d.otherColor).toBe(`#${DEFAULT_MAZE_RENDER_STYLE.grid.color.toString(16).padStart(6, "0")}`);
    expect([d.lineWidth, d.symbolSize, d.cellSize]).toEqual([3, 32, 40]);
    expect(validateWalkthroughData({ otherColor: "#123456", lineWidth: 99 }, "p")).toMatchObject({ otherColor: "#123456", lineWidth: 10 });
  });

  it("is registered with a display factory", () => {
    expect(resolveElementType(WALKTHROUGH_TYPE_ID)).not.toBeNull();
    expect(COMPOSITION_ELEMENT_DISPLAYS[WALKTHROUGH_TYPE_ID]).toBeTypeOf("function");
  });
});

describe("walkthrough link icons", () => {
  const teleport = (oneWay: boolean) => {
    const nodes = [{ id: 0, x: 0, y: 0, level: 0 }, { id: 1, x: 3, y: 3, level: 0 }] as never[];
    const edges = [{ from: 0, to: 1, kind: "teleport" }, ...(oneWay ? [] : [{ from: 1, to: 0, kind: "teleport" }])] as never[];
    useMazeStore.setState({ nodes, edges });
    return { nodeId: 0, angle: null, direction: null, heading: -Math.PI / 2, ambiguous: false, cell: { x: 0, y: 0, level: 0 }, face: null, link: oneWay ? "teleport_one_way" : "teleport_two_way", toNode: 1 } as const;
  };

  it("draws the entry end of a teleport with the maze's own renderer", () => {
    for (const oneWay of [true, false]) {
      const step = teleport(oneWay);
      const icon = createLinkIconBuilder(useMazeStore.getState())(step);
      expect(icon).not.toBeNull();
      expect(icon!.getLocalBounds().width).toBeGreaterThan(0);
    }
  });

  it("has no icon for a move, nor for a connection the maze does not have", () => {
    const step = teleport(true);
    const build = createLinkIconBuilder(useMazeStore.getState());
    expect(build({ ...step, angle: 0, link: null, toNode: null })).toBeNull();
    expect(build({ ...step, link: "elevator" })).toBeNull();
  });
});

describe("letters availability", () => {
  it("is offered for the square and curved quadrilateral tessellations only", () => {
    const kinds = Object.entries(TESSELLATION_UI).filter(([, ui]) => ui.axisCells).map(([kind]) => kind);
    expect(kinds.sort()).toEqual(["curved_quadrilateral", "square"]);
  });
});

describe("shapeScales", () => {
  const tile = (shape: string, extent: number) => ({ shape, extent }) as TileView;

  it("gives tiles of one shape the smallest scale among their turns, so none outgrows the symbol", () => {
    const scales = shapeScales([tile("square", 40), tile("square", 56.6), null, tile("hex", 80)], 32);
    expect(scales.get("square")).toBeCloseTo(32 / 56.6, 6);
    expect(scales.get("hex")).toBeCloseTo(32 / 80, 6);
  });

  it("fills the symbol when every tile of a shape is turned the same way", () => {
    expect(shapeScales([tile("square", 40), tile("square", 40)], 32).get("square")).toBeCloseTo(0.8, 6);
  });
});

describe("walkthroughSteps across a topology seam", () => {
  const columns = 6;
  const rows = 3;
  const cells: [number, number][] = [];
  for (let x = 0; x < columns; x++) for (let y = 0; y < rows; y++) cells.push([x, y]);
  const field = fieldOf("square", { shape: "custom", points: cells });
  const cylinder: WireTopology = {
    fingerprint: "square{}",
    folds: Array.from({ length: rows }, (_, y) => ({
      a: { cell: [columns - 1, y] as [number, number], face_idx: 0 }, b: { cell: [0, y] as [number, number], face_idx: 2 }, twist: false, group: 0,
    })),
    groups: [{ id: 0, folds: Array.from({ length: rows }, (_, i) => i) }],
  };

  it("makes a move, not a jump, of a hop through a glued face", () => {
    warmCartesianCache(field, cylinder);
    const route: [number, number][] = [[columns - 2, 1], [columns - 1, 1], [0, 1], [1, 1], [2, 1]];
    const nodes = new Map<number, WalkthroughNode>(route.map(([x, y], id) => [id, { id, x, y, level: 0 }]));
    const steps = walkthroughSteps({
      path: [0, 1, 2, 3, 4], node: (id) => nodes.get(id), cfgOf: () => field, forwardChoices: () => 1, mode: "full",
    });
    expect(steps.map((s) => s.nodeId)).toEqual([0, 1, 2, 3]);
    expect(steps.every((s) => s.angle !== null && s.link === null)).toBe(true);
    expect(steps[1].direction).toBe("right");
    expect(steps[1].face).toBe(0);
    // The crossing is a plain move: compact adds nothing to the start step, unlike a teleport.
    const compact = walkthroughSteps({
      path: [0, 1, 2, 3, 4], node: (id) => nodes.get(id), cfgOf: () => field, forwardChoices: () => 1, mode: "compact",
    });
    expect(compact.map((s) => s.nodeId)).toEqual([0]);
    warmCartesianCache(field, null);
  });

  it("keeps the heading across a glued face: going straight through the seam stays straight ahead", () => {
    warmCartesianCache(field, cylinder);
    const route: [number, number][] = [[columns - 2, 1], [columns - 1, 1], [0, 1], [1, 1], [2, 1]];
    const nodes = new Map<number, WalkthroughNode>(route.map(([x, y], id) => [id, { id, x, y, level: 0 }]));
    const steps = walkthroughSteps({
      path: [0, 1, 2, 3, 4], node: (id) => nodes.get(id), cfgOf: () => field, forwardChoices: () => 1, mode: "full", orientation: "relative",
    });
    // The start has no heading (canvas up), so its move right is a right turn; every later move goes straight on, through the seam too.
    expect(steps.map((s) => s.direction)).toEqual(["right", "up", "up", "up"]);
    warmCartesianCache(field, null);
  });
});

describe("walkthroughProblem, orientation warnings (GitHub issue #1135)", () => {
  const route = (path: number[], nodes: [number, number][], edges: [number, number][]) => {
    useMazeStore.setState({
      routeInfo: { path } as never,
      postEditAnalytics: null,
      nodes: nodes.map(([x, y], id) => ({ id, x, y, level: 0 })) as never[],
      edges: edges.map(([from, to]) => ({ from, to, kind: "basic" })) as never[],
    });
  };
  const data = (orientation: "absolute" | "relative") => ({ ...defaultWalkthroughData(1), orientation, width: 400, height: 400 });

  it("flags a relative walkthrough that starts at a fork, not one that starts in a dead end", () => {
    route([0, 1, 2], [[0, 1], [1, 1], [2, 1], [0, 2]], [[0, 1], [0, 3], [1, 2]]);
    expect(walkthroughProblem(useMazeStore.getState(), data("relative"))).toBe("relative_ambiguous");
    expect(ambiguousSteps(useMazeStore.getState(), data("relative")).map((s) => s.nodeId)).toEqual([0]);
    route([0, 1, 2], [[0, 1], [1, 1], [2, 1]], [[0, 1], [1, 2]]);
    expect(walkthroughProblem(useMazeStore.getState(), data("relative"))).toBeNull();
    expect(ambiguousSteps(useMazeStore.getState(), data("absolute"))).toEqual([]);
  });

  it("flags absolute orientation over topological gluings only", () => {
    route([0, 1, 2], [[0, 1], [1, 1], [2, 1]], [[0, 1], [1, 2]]);
    const floorId = useMazeStore.getState().activeFloorId;
    useMazeStore.setState({ floorTopology: { [floorId]: { groups: [{ id: 0, folds: [0] }], folds: [] } } as never });
    expect(walkthroughProblem(useMazeStore.getState(), data("absolute"))).toBe("absolute_with_gluings");
    expect(walkthroughProblem(useMazeStore.getState(), data("relative"))).toBeNull();
    useMazeStore.setState({ floorTopology: {} });
    expect(walkthroughProblem(useMazeStore.getState(), data("absolute"))).toBeNull();
  });
});
