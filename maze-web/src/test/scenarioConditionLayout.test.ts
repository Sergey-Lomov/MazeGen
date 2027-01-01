import { describe, expect, it } from "vitest";
import { conditionEventInput, conditionObstacles, doorOneWayShifts, fitConditionTextSize, layoutScenarioConditions, wallsConditionLayoutInput, withoutConditionedOneWays, withoutConditionedOneWaySegments, oneWaySidesOfSegments } from "../pixi/imageExport/scenarioConditionData";
import { doorGeometry, doorPadlock, doorReach } from "../pixi/renderers/ScenarioConditionRenderer";
import { oneWayIndicatorCenter } from "../domain/renderers/oneWayShift";
import { DEFAULT_VECTOR_BY_CORRIDORS_SETTINGS, DEFAULT_VECTOR_BY_WALLS_SETTINGS } from "../store/slices/imageExportDefaults";
import { oneWayIndicatorRearReach } from "../pixi/renderers/wallUtils";
import { corridorsOneWayObstacles, wallsDoorOneWayShifts } from "../pixi/imageExport/navigationObstacles";
import { validateVectorByWallsSettings } from "../store/projectExport/validateImageExport";
import type { ScenarioCondition } from "../scenario/scenarioModel";
import type { ScenarioConditionSettings, VectorByWallsSettings } from "../store/imageExportTypes";
import type { WallEdge } from "../domain/renderers/types";
import { isAboveZero } from "../domain/selectors/mazeSelectors/scenarioPassageConditions";
import { fieldOf } from "./fieldConfigFixtures";

// The layout of the passage conditions (GitHub issue #1173) on a two-cell row: the one passage's side is the vertical wall between the cells.
const cfg = fieldOf("square", { shape: "rect", cols: 2, rows: 1 });
const nodeById = new Map([[1, { x: 0, y: 0 }], [2, { x: 1, y: 0 }]]);
const cmp = (variable: number, op: "gt" | "ge" | "lt" = "gt", value = 0): ScenarioCondition => ({ type: "compare", variable, op, value });

const layout = (condition: ScenarioCondition, patch: Partial<ScenarioConditionSettings> = {}, wallEdges: WallEdge[] = []) => {
  const settings: VectorByWallsSettings = { ...DEFAULT_VECTOR_BY_WALLS_SETTINGS, scenarioConditions: { ...DEFAULT_VECTOR_BY_WALLS_SETTINGS.scenarioConditions, ...patch } };
  return layoutScenarioConditions({ conditions: [{ fromNode: 1, nodeId: 2, condition }], nodeById, cfg, settings, ...wallsConditionLayoutInput(wallEdges) });
};
const texts = (drawable: { pieces: { kind: string; text?: string }[] }) => drawable.pieces.filter((p) => p.kind === "text").map((p) => p.text);

describe("layoutScenarioConditions", () => {
  it("lays out one plate with an icon and its operator and value, centered on the side", () => {
    const [drawable] = layout(cmp(0, "gt", 1));
    expect(drawable.door).toBeNull();
    expect(drawable.pieces.map((p) => p.kind)).toEqual(["icon", "text"]);
    expect(texts(drawable)).toEqual(["> 1"]);
    expect(drawable.box).toMatchObject({ w: drawable.width, h: drawable.height });
  });

  it("sizes an automatic capsule's sides by the larger of the text margin and the content block's reach into the end arc", () => {
    const widthOf = (textMargin: number, height: number) => layout(cmp(0, "gt", 1), { backgroundShape: "capsule", autoWidth: true, height, textMargin })[0].width;
    // A tall capsule's arc leaves the block almost no reach: the margin sets the sides.
    expect(widthOf(15, 40) - widthOf(3, 40)).toBeCloseTo(2 * (15 - 3), 5);
    // A low capsule's arc reaches far in: a margin below it changes nothing.
    expect(widthOf(0, 14)).toBeCloseTo(widthOf(1, 14), 5);
  });

  it("shortens an above-zero check to its icon only with the abbreviation", () => {
    expect(texts(layout(cmp(0, "gt", 0), { abbreviate: false })[0])).toEqual(["> 0"]);
    expect(texts(layout(cmp(0, "gt", 0), { abbreviate: true })[0])).toEqual([]);
    expect(texts(layout(cmp(0, "gt", 1), { abbreviate: true })[0])).toEqual(["> 1"]);
  });

  it("shortens the above-zero parts of a complex condition too and keeps the others whole", () => {
    const condition: ScenarioCondition = { type: "all", children: [cmp(0, "gt", 0), cmp(1, "lt", 3)] };
    expect(texts(layout(condition, { abbreviate: true, upperCase: true })[0])).toEqual(["AND", "< 3"]);
    expect(texts(layout(condition, { abbreviate: false, upperCase: true })[0])).toEqual(["> 0", "AND", "< 3"]);
  });

  it("colors the pieces by the color mode", () => {
    const condition: ScenarioCondition = { type: "all", children: [cmp(0, "gt", 1), cmp(1, "lt", 3)] };
    const flags = (colorMode: ScenarioConditionSettings["colorMode"]) => layout(condition, { colorMode })[0].pieces.map((p) => `${p.kind}:${p.textColored}`);
    expect(new Set(flags("constant"))).toEqual(new Set(["icon:true", "text:true"]));
    expect(new Set(flags("combined"))).toEqual(new Set(["icon:false", "text:true"]));
    expect(new Set(flags("icons"))).toEqual(new Set(["icon:false", "text:false", "text:true"]));
  });

  it("draws an above-zero check as a door when doors are on, with no plate", () => {
    const [door] = layout(cmp(0), { doors: true });
    expect(door.door).not.toBeNull();
    expect(door.pieces).toEqual([]);
    expect(door.box).toBeNull();
    expect(layout(cmp(0, "gt", 1), { doors: true })[0].door).toBeNull();
  });

  it("gives a two-way passage two arrows, a one-way passage one and none with arrows off", () => {
    expect(layout(cmp(0), { arrows: true })[0].arrows).toHaveLength(2);
    expect(layout(cmp(0), { arrows: false })[0].arrows).toHaveLength(0);
    const wall = { a: [0, 0], b: [1, 0], kind: "one_way", oneWayDir: { dx: 1, dy: 0 } } as unknown as WallEdge;
    const [oneWay] = layout(cmp(0), { arrows: true }, [wall]);
    expect(oneWay.oneWay).toBe(true);
    expect(oneWay.arrows).toHaveLength(1);
  });

  it("points the arrows along the passage and roots their bases in the plate", () => {
    const [drawable] = layout(cmp(0), { arrows: true });
    const [forward, backward] = drawable.arrows;
    // Square cells in a row: the passage runs along x, the tips lie on that line past the plate.
    expect(forward[0][1]).toBeCloseTo(drawable.center[1]);
    expect(forward[0][0]).toBeGreaterThan(drawable.box!.x + drawable.box!.w);
    expect(backward[0][0]).toBeLessThan(drawable.box!.x);
    // Base points buried in the plate: the arrow has more than a triangle's three points, the inner ones inside the box.
    expect(forward.length).toBeGreaterThan(3);
    const inner = forward.slice(2, 4);
    for (const [x, y] of inner) {
      expect(x).toBeGreaterThan(drawable.box!.x);
      expect(x).toBeLessThan(drawable.box!.x + drawable.box!.w);
      expect(Math.abs(y - drawable.center[1])).toBeLessThanOrEqual(drawable.box!.h / 2);
    }
  });

  it("slants the arrows along the passage of a triangular tessellation", () => {
    const triCfg = fieldOf("tri", { shape: "rect", cols: 3, rows: 2 });
    const settings: VectorByWallsSettings = { ...DEFAULT_VECTOR_BY_WALLS_SETTINGS, scenarioConditions: { ...DEFAULT_VECTOR_BY_WALLS_SETTINGS.scenarioConditions, arrows: true } };
    const drawables = [[0, 0, 1, 0], [0, 0, 0, 1], [1, 0, 1, 1]].flatMap(([ax, ay, bx, by]) => {
      const nodes = new Map([[1, { x: ax, y: ay }], [2, { x: bx, y: by }]]);
      return layoutScenarioConditions({ conditions: [{ fromNode: 1, nodeId: 2, condition: cmp(0) }], nodeById: nodes, cfg: triCfg, settings, ...wallsConditionLayoutInput([]) });
    });
    const slanted = drawables.filter((d) => d.arrows.length === 2 && Math.abs(d.arrows[0][0][0] - d.center[0]) > 1e-6 && Math.abs(d.arrows[0][0][1] - d.center[1]) > 1e-6);
    expect(slanted.length).toBeGreaterThan(0);
  });

  it("takes a conditioned one-way passage's indicator off the walls", () => {
    const wall = { a: [0, 0], b: [1, 0], kind: "one_way", oneWayDir: { dx: 1, dy: 0 } } as unknown as WallEdge;
    const drawables = layout(cmp(0), {}, [wall]);
    expect(withoutConditionedOneWays([wall], drawables)).toEqual([]);
    expect(withoutConditionedOneWays([wall], layout(cmp(0)))).toEqual([wall]);
  });
});

describe("layoutScenarioConditions in vector by corridors", () => {
  const corridorsLayout = (patch: Partial<ScenarioConditionSettings> = {}, oneWaySides = new Map<string, readonly [number, number]>()) => {
    const settings = { ...DEFAULT_VECTOR_BY_CORRIDORS_SETTINGS, scenarioConditions: { ...DEFAULT_VECTOR_BY_CORRIDORS_SETTINGS.scenarioConditions, ...patch } };
    return layoutScenarioConditions({ conditions: [{ fromNode: 1, nodeId: 2, condition: cmp(0) }], nodeById, cfg, settings, oneWaySides, corridorWidth: 10 });
  };

  it("replaces the side with a cross line of the corridor width through the contact point, perpendicular to the passage", () => {
    const [drawable] = corridorsLayout({ doors: true });
    const [a, b] = drawable.side;
    expect(Math.hypot(b[0] - a[0], b[1] - a[1])).toBeCloseTo(10, 5);
    expect((a[0] + b[0]) / 2).toBeCloseTo(drawable.center[0], 5);
    expect((a[1] + b[1]) / 2).toBeCloseTo(drawable.center[1], 5);
    // The cross line runs along the side's direction, so it is perpendicular to the passage between the cell centers.
    expect(Math.abs((b[0] - a[0]) * drawable.along[0] + (b[1] - a[1]) * drawable.along[1])).toBeCloseTo(10, 5);
    expect(Math.abs((b[0] - a[0]) * (nodeById.get(2)!.x - nodeById.get(1)!.x))).toBeCloseTo(0, 5);
  });

  it("points each arrow at the corridor line's anchor of its node, not at the cell center", () => {
    const settings = { ...DEFAULT_VECTOR_BY_CORRIDORS_SETTINGS, scenarioConditions: { ...DEFAULT_VECTOR_BY_CORRIDORS_SETTINGS.scenarioConditions, arrows: true } };
    const run = (lineAnchors?: Map<number, { x: number; y: number }>) => layoutScenarioConditions({
      conditions: [{ fromNode: 1, nodeId: 2, condition: cmp(0) }], nodeById, cfg, settings, oneWaySides: new Map(), corridorWidth: 10, lineAnchors,
    })[0];
    const [cx, cy] = run().center;
    // The corridor bends: it leaves the passage downward toward the second node's anchor and straight back toward the first one's.
    const drawable = run(new Map([[2, { x: cx, y: cy + 30 }], [1, { x: cx - 30, y: cy }]]));
    const [forward, backward] = drawable.arrows;
    expect(forward[0][0]).toBeCloseTo(cx, 5);
    expect(forward[0][1]).toBeGreaterThan(cy);
    expect(backward[0][1]).toBeCloseTo(cy, 5);
    expect(backward[0][0]).toBeLessThan(cx);
  });

  it("drops the indicator of a conditioned one-way corridor segment only", () => {
    const segment = (fromNode: number, toNode: number) => ({ fromNode, toNode, oneWayDir: { dx: 1, dy: 0 } }) as never;
    const segments = [segment(1, 2), segment(2, 3)];
    const [drawable] = corridorsLayout({}, oneWaySidesOfSegments([segments[0]], nodeById));
    expect(drawable.oneWay).toBe(true);
    expect(withoutConditionedOneWaySegments(segments, [drawable])).toEqual([segments[1]]);
  });
});

describe("fitConditionTextSize", () => {
  const base = DEFAULT_VECTOR_BY_WALLS_SETTINGS.scenarioConditions;
  const fit = (patch: Partial<ScenarioConditionSettings>) => fitConditionTextSize({ ...base, ...patch });

  it("has nothing to fit without a plate", () => {
    expect(fit({ backgroundShape: "none" })).toBeNull();
  });

  it("falls back to the smallest size when nothing fits", () => {
    expect(fit({ autoWidth: true, height: 1, textMargin: 3 })).toBe(1);
  });

  it("keeps the icon, which is taller than the text, inside the plate's height and margin", () => {
    const size = fit({ autoWidth: true, height: 24, textMargin: 2 })!;
    expect(size * 1.2).toBeLessThanOrEqual(24 - 2 * 2);
    expect((size + 1) * 1.2).toBeGreaterThan(24 - 2 * 2);
  });

  it("is bound by the width of the icon row with a fixed width, and grows with the plate", () => {
    const narrow = fit({ autoWidth: false, width: 50, height: 40 })!;
    const wide = fit({ autoWidth: false, width: 120, height: 40 })!;
    expect(narrow).toBeLessThan(wide);
    // The chosen size lays out within the fixed width, one size more would not.
    const widthAt = (textSize: number) => layout(cmp(0, "gt", 10), { autoWidth: true, textSize, height: 40 })[0].width;
    expect(widthAt(narrow)).toBeLessThanOrEqual(50 + 1);
  });
});

describe("conditionEventInput", () => {
  it("gives a plate a round footprint and points across its box, and a door nothing", () => {
    const [plate] = layout(cmp(0, "gt", 1));
    const { conditionObstacles, conditionPoints } = conditionEventInput([plate]);
    const { box } = plate;
    expect(conditionObstacles).toEqual([{ x: plate.center[0], y: plate.center[1], r: Math.max(box!.w, box!.h) / 2 }]);
    const xs = conditionPoints.map((p) => p[0]);
    const ys = conditionPoints.map((p) => p[1]);
    expect([Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]).toEqual([box!.x, box!.x + box!.w, box!.y, box!.y + box!.h]);
    const [door] = layout(cmp(0), { doors: true });
    expect(conditionEventInput([door])).toEqual({ conditionObstacles: [], conditionPoints: [] });
  });
});

describe("passage condition default links", () => {
  it("derives the arrow length from its width, the gap and the text margin from the common ones, and leaves the font unlinked", () => {
    const d = DEFAULT_VECTOR_BY_WALLS_SETTINGS;
    expect(d.scenarioConditions).toMatchObject({ arrowWidth: 10, arrowLength: 8, arrowOffset: 0 });
    expect(d.scenarioConditions.gap).toBe(d.gapWidth);
    expect(d.scenarioConditions.textMargin).toBe(d.markerTextMargin);
    expect(d.scenarioConditions.textMargin).toBe(1);
    expect(d.scenarioConditions.textSize).toBe(10);
    expect(fitConditionTextSize(d.scenarioConditions)).toBe(10);
  });
});

describe("isAboveZero", () => {
  it("is true for > 0 and >= 1 only", () => {
    expect(isAboveZero("gt", 0)).toBe(true);
    expect(isAboveZero("ge", 1)).toBe(true);
    expect(isAboveZero("gt", 1)).toBe(false);
    expect(isAboveZero("ge", 0)).toBe(false);
    expect(isAboveZero("lt", 0)).toBe(false);
  });
});

describe("passage condition settings validation", () => {
  it("falls back to the defaults for a file without the section and repairs malformed values", () => {
    const d = DEFAULT_VECTOR_BY_WALLS_SETTINGS.scenarioConditions;
    expect(validateVectorByWallsSettings({}, "x", []).scenarioConditions).toEqual(d);
    expect(validateVectorByWallsSettings({ scenarioConditions: { colorMode: "bogus", abbreviate: true, arrows: "yes", arrowOffset: 4 } }, "x", []).scenarioConditions)
      .toMatchObject({ colorMode: d.colorMode, abbreviate: true, arrows: d.arrows, arrowOffset: 4 });
  });
});

describe("doorPadlock", () => {
  it("stands upright around the point, its halo covering the body and the shackle", () => {
    for (const round of [true, false]) {
      const { body, haloBody, haloWidth, shackleWidth } = doorPadlock(100, 50, 10, round);
      expect(body.x + body.w / 2).toBeCloseTo(100);
      // The same clearance on the body's sides and below it, and around the shackle.
      const margin = body.x - haloBody.x;
      expect(haloBody.y + haloBody.h - (body.y + body.h)).toBeCloseTo(margin);
      expect((haloWidth - shackleWidth) / 2).toBeCloseTo(margin);
      expect(body.r > 0).toBe(round);
    }
  });
});

describe("doorGeometry", () => {
  const side: [number, number][] = [[0, 0], [40, 0]];
  const center: [number, number] = [20, 0];
  it("keeps the whole wall for a lock and adds a bar across it for a tick", () => {
    expect(doorGeometry(side, center, "lock", 10).lines).toEqual([[[0, 0], [40, 0]]]);
    const tick = doorGeometry(side, center, "tick", 10).lines;
    expect(tick).toHaveLength(2);
    expect(tick[1].map((p) => p[0])).toEqual([20, 20]);
    expect(Math.abs(tick[1][0][1] - tick[1][1][1])).toBeCloseTo(10);
  });
  it("breaks the wall by an opening of the symbol's size for a gap, and adds the open leaf for a swing", () => {
    const gap = doorGeometry(side, center, "gap", 10).lines;
    expect(gap).toHaveLength(2);
    expect(gap[0][1][0]).toBeCloseTo(15);
    expect(gap[1][0][0]).toBeCloseTo(25);
    const swing = doorGeometry(side, center, "swing", 10).lines;
    expect(swing).toHaveLength(3);
    const [hinge, tip] = swing[2];
    expect(hinge[0]).toBeCloseTo(15);
    expect(Math.hypot(tip[0] - hinge[0], tip[1] - hinge[1])).toBeCloseTo(10);
    expect(Math.abs(tip[1])).toBeGreaterThan(5);
  });
  it("leaves no stub when the opening is wider than the wall", () => {
    expect(doorGeometry(side, center, "gap", 60).lines).toEqual([]);
  });
});

describe("door size default link (GitHub issue #1174)", () => {
  it("is half the corridor's thickness in Vector by corridors and its own value in Vector by walls", () => {
    expect(DEFAULT_VECTOR_BY_CORRIDORS_SETTINGS.scenarioConditions.doorSize).toBe(DEFAULT_VECTOR_BY_CORRIDORS_SETTINGS.thickness * 0.5);
    expect(DEFAULT_VECTOR_BY_WALLS_SETTINGS.scenarioConditions.doorSize).toBe(12);
  });

  it("makes the door as thick as the walls in Vector by walls", () => {
    expect(DEFAULT_VECTOR_BY_WALLS_SETTINGS.scenarioConditions.doorThickness).toBe(DEFAULT_VECTOR_BY_WALLS_SETTINGS.wallThickness);
  });
});

describe("one-way doors", () => {
  const wall = { a: [0, 0], b: [0, 1], kind: "forward", style: "solid", oneWayDir: { dx: 2, dy: 0 } } as unknown as WallEdge;
  const door = { fromNode: 1, nodeId: 2, key: "0,0|0,1", oneWay: true, arrows: [], center: [0, 0], side: [[0, -5], [0, 5]], door: { color: 0, style: "lock", size: 10, passDir: [0.6, 0.8], backDir: [-1, 0] } } as unknown as Parameters<typeof withoutConditionedOneWays>[1][number];
  const styled = (style: string, passDir: [number, number] = [1, 0], backDir: [number, number] = [-1, 0]) => ({ ...door, door: { color: 0, style, size: 10, passDir, backDir } }) as typeof door;
  const offsetOf = (drawable: typeof door, extent = { front: 6, rear: 3 }, thickness = 2) => doorOneWayShifts([drawable], thickness, extent).get("0,0|0,1")!;

  it("keeps the indicator of a door, moved along the passage (also through a turn) clear of the symbol", () => {
    const shifts = doorOneWayShifts([door], 3, { front: 9, rear: 4 });
    const distance = doorReach("lock", 10) + 1.5 + 4 + 2;
    const shift = shifts.get("0,0|0,1")!;
    expect(shift.offset[0]).toBeCloseTo(0.6 * distance);
    expect(shift.offset[1]).toBeCloseTo(0.8 * distance);
    expect(shift.dir).toEqual([0.6, 0.8]);
    const [kept] = withoutConditionedOneWays([wall], [door], shifts);
    expect(oneWayIndicatorCenter(kept, { x: 5, y: 5 })).toEqual([5 + shift.offset[0], 5 + shift.offset[1]]);
  });

  it("leaves more room before a bar than before an opening", () => {
    const room = (style: string) => Math.hypot(...offsetOf(styled(style), { front: 0, rear: 0 }, 0).offset) - doorReach(style as "lock", 10);
    expect(room("tick")).toBeGreaterThan(room("gap"));
  });

  it("stands the indicator of an open door before it, on the leg toward the cell it comes from, pointing along the passage", () => {
    // The leaf swings toward -x: before the door when the passage leads along +x, away from it when it leads along -x (only the wall's thickness and the margin remain).
    const toward = offsetOf(styled("swing", [1, 0], [-1, 0]));
    expect(toward.offset[0]).toBeCloseTo(-(Math.sin((68 * Math.PI) / 180) * 10 + 1 + 2 + 6), 5);
    expect(toward.dir[0]).toBeCloseTo(1, 5);
    const away = offsetOf(styled("swing", [-1, 0], [1, 0]));
    expect(away.offset[0]).toBeCloseTo(1 + 2 + 6, 5);
    expect(away.dir[0]).toBeCloseTo(-1, 5);
    // A turn: the leg back toward the source cell bends downward; the indicator follows it and points along the passage there.
    const bent = offsetOf(styled("swing", [1, 0], [0, 1]));
    expect(bent.offset[0]).toBeCloseTo(0, 5);
    expect(bent.offset[1]).toBeGreaterThan(0);
    expect(bent.dir[0]).toBeCloseTo(0, 5);
    expect(bent.dir[1]).toBeCloseTo(-1, 5);
    expect(offsetOf(door).offset[0]).toBeGreaterThan(0);
  });

  it("hides the wall under a door but keeps its indicator", () => {
    const [kept] = withoutConditionedOneWays([wall], [door], doorOneWayShifts([door], 3, { front: 1, rear: 1 }));
    expect(kept.wallHidden).toBe(true);
    expect(kept.oneWayDir).toBeDefined();
  });

  it("leaves the indicator of an unshifted edge at the contact point", () => {
    expect(oneWayIndicatorCenter(wall, { x: 5, y: 5 })).toEqual([5, 5]);
  });
});

describe("one-way door direction in vector by corridors", () => {
  it("leads the indicator toward the corridor line's anchor of the cell the passage leads to (a turn)", () => {
    const settings = { ...DEFAULT_VECTOR_BY_CORRIDORS_SETTINGS, scenarioConditions: { ...DEFAULT_VECTOR_BY_CORRIDORS_SETTINGS.scenarioConditions, doors: true } };
    const base = { conditions: [{ fromNode: 1, nodeId: 2, condition: cmp(0) }], nodeById, cfg, settings, corridorWidth: 10 };
    const [plain] = layoutScenarioConditions({ ...base, oneWaySides: new Map() });
    const [cx, cy] = plain.center;
    const sideKeyOf = plain.key;
    const bent = new Map([[2, { x: cx, y: cy + 30 }], [1, { x: cx - 30, y: cy }]]);
    const [door] = layoutScenarioConditions({ ...base, oneWaySides: new Map([[sideKeyOf, [1, 0] as const]]), lineAnchors: bent });
    expect(door.door!.passDir![0]).toBeCloseTo(0, 5);
    expect(door.door!.passDir![1]).toBeCloseTo(1, 5);
    expect(door.door!.backDir![0]).toBeCloseTo(-1, 5);
    expect(door.door!.backDir![1]).toBeCloseTo(0, 5);
  });
});

describe("wallsDoorOneWayShifts", () => {
  it("shifts a one-way door by the style's own indicator", () => {
    const door = { fromNode: 1, nodeId: 2, key: "k", oneWay: true, door: { color: 0, style: "lock", size: 10, passDir: [1, 0], backDir: [-1, 0] } } as never;
    const shifts = wallsDoorOneWayShifts([door], DEFAULT_VECTOR_BY_WALLS_SETTINGS);
    expect(shifts.get("k")!.offset[0]).toBeGreaterThan(doorReach("lock", 10));
  });
});

describe("oneWayIndicatorRearReach", () => {
  it("measures how far each pattern reaches behind its center", () => {
    expect(oneWayIndicatorRearReach({ pattern: "triangle", size: 20, gapWidth: 0 } as never)).toBeCloseTo(0.35 * 0.75 * 20, 5);
    expect(oneWayIndicatorRearReach({ pattern: "arrow", size: 20, thickness: 4, gapWidth: 1 } as never)).toBeCloseTo(7.5 + 2 + 1, 5);
    expect(oneWayIndicatorRearReach({ pattern: "chevron", size: 20, width: 5, thickness: 2, gapWidth: 0 } as never)).toBeCloseTo(0.6 * 20 + 1, 5);
  });
});

describe("corridorsOneWayObstacles with a one-way door", () => {
  const segment = { fromNode: 1, toNode: 2, v0: { x: 0, y: 0 }, v1: { x: 40, y: 0 }, oneWayDir: { dx: 1, dy: 0 } } as never;
  const door = { clearance: 10, flow: [1, 0], place: [1, 0], before: false, center: [20, 0] } as never;

  it("stands where the renderer puts the chevron, not on the segment's middle", () => {
    const settings = DEFAULT_VECTOR_BY_CORRIDORS_SETTINGS;
    const plain = corridorsOneWayObstacles([segment], settings);
    const moved = corridorsOneWayObstacles([segment], settings, new Map([["1|2", door]]));
    expect((plain[0] as { x: number }).x).toBe(20);
    const length = settings.oneWayLength * settings.oneWayWidth * settings.thickness;
    expect((moved[0] as { x: number }).x).toBeCloseTo(20 + 10 + 0.6 * length + settings.oneWayThickness / 2, 5);
    expect((moved[0] as { y: number }).y).toBeCloseTo(0, 5);
  });
});

describe("conditionObstacles", () => {
  it("gives a door a round footprint around its symbol and a plate a line", () => {
    const [door] = layout(cmp(0), { doors: true });
    const [obstacle] = conditionObstacles([door], 4);
    expect(obstacle).toEqual({ x: door.center[0], y: door.center[1], r: doorReach(door.door!.style, door.door!.size) + 2 });
    const [plate] = layout(cmp(0, "gt", 1));
    expect(conditionObstacles([plate], 4)[0]).toHaveProperty("points");
  });
});
