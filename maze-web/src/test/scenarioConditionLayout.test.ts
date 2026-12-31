import { describe, expect, it } from "vitest";
import { conditionEventInput, fitConditionTextSize, layoutScenarioConditions, withoutConditionedOneWays } from "../pixi/imageExport/scenarioConditionData";
import { DEFAULT_VECTOR_BY_WALLS_SETTINGS } from "../store/slices/imageExportDefaults";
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
  return layoutScenarioConditions({ conditions: [{ fromNode: 1, nodeId: 2, condition }], nodeById, cfg, settings, wallEdges });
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

  it("takes a conditioned one-way passage's indicator off the walls", () => {
    const wall = { a: [0, 0], b: [1, 0], kind: "one_way", oneWayDir: { dx: 1, dy: 0 } } as unknown as WallEdge;
    const drawables = layout(cmp(0), {}, [wall]);
    expect(withoutConditionedOneWays([wall], drawables)).toEqual([]);
    expect(withoutConditionedOneWays([wall], layout(cmp(0)))).toEqual([wall]);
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
