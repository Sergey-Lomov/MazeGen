import { describe, expect, it } from "vitest";
import { computeScenarioConditionWarnings } from "../pixi/selectors/exportScenarioWarnings";
import type { ScenarioConditionDrawable } from "../pixi/imageExport/scenarioConditionData";
import { buildColorVisibility } from "../pixi/selectors/colorFieldRegistry";
import { DEFAULT_VECTOR_BY_WALLS_SETTINGS } from "../store/slices/imageExportDefaults";
import type { NavigationObstacle } from "../domain/selectors/mazeSelectors/navigationMarkers";
import type { ScenarioConditionSettings, VectorByWallsSettings } from "../store/imageExportTypes";

const emptyMaze = { nodes: [], edges: [], floors: [{ id: "f", title: "F" }], scenarioVariableCount: 1 } as never;

const drawable = (over: Partial<ScenarioConditionDrawable>): ScenarioConditionDrawable => ({
  fromNode: 1, nodeId: 2, key: "k", oneWay: false, arrows: [[[0, 0], [1, 0], [0, 1]]], side: [[0, 0], [10, 0]], along: 0.5, center: [5, 0], width: 10, height: 6, pieces: [], door: null, variablesWithoutIcon: [], box: { x: 0, y: -3, w: 10, h: 6 }, ...over,
} as ScenarioConditionDrawable);

/** The ids raised for `drawables` under the default settings, `conditions` patched over the conditions' own and `floorColor` over the floor's. */
const warn = (drawables: ScenarioConditionDrawable[], conditions: Partial<ScenarioConditionSettings> = {}, obstacles: NavigationObstacle[] = [], floorColor?: number) => {
  const base = DEFAULT_VECTOR_BY_WALLS_SETTINGS;
  const settings: VectorByWallsSettings = { ...base, floorColor: floorColor ?? base.floorColor, scenarioConditions: { ...base.scenarioConditions, ...conditions } };
  return computeScenarioConditionWarnings(drawables, obstacles, settings, buildColorVisibility(emptyMaze, settings));
};
const ids = (...args: Parameters<typeof warn>) => warn(...args).map((w) => w.id);

const BLACK = 0x000000;
const WHITE = 0xffffff;
/** A plate with one text piece in the text color and one icon in `iconColor` (the text color's own when `iconColor` is `textColor`: the constant mode), both centered. */
const pieces = (textColor: number, iconColor: number): ScenarioConditionDrawable["pieces"] => [
  { kind: "text", x: 0, y: 0, text: "AND", color: textColor, textColored: true },
  { kind: "icon", x: 5, y: 0, size: 6, pictogram: "key", color: iconColor, textColored: iconColor === textColor, filled: false, strokeWidth: 1 },
] as ScenarioConditionDrawable["pieces"];

describe("computeScenarioConditionWarnings", () => {
  it("raises nothing for a clean plate", () => {
    expect(ids([drawable({})])).toEqual([]);
  });

  it("flags a plate showing a question mark", () => {
    const out = warn([drawable({ variablesWithoutIcon: [4] })]);
    expect(out.map((w) => w.id)).toEqual(["scenario_condition_no_icon"]);
    expect(out[0].edges).toEqual([[1, 2]]);
  });

  it("flags a one-way passage whose direction arrows are off", () => {
    expect(ids([drawable({ oneWay: true, arrows: [] })])).toEqual(["scenario_condition_one_way_unclear"]);
    expect(ids([drawable({ oneWay: true })])).toEqual([]);
  });

  it("flags a plate over an obstacle and not one away from it", () => {
    expect(ids([drawable({})], {}, [{ x: 5, y: 0, r: 2 }])).toEqual(["scenario_condition_overlap"]);
    expect(ids([drawable({})], {}, [{ x: 50, y: 50, r: 2 }])).toEqual([]);
  });
});

describe("passage condition contrast warnings", () => {
  const plate = { backgroundShape: "capsule", borderWidth: 0, fillColor: WHITE, textColor: BLACK, borderColor: BLACK, arrowColor: BLACK } as const;
  const textIn = (color: number) => [drawable({ arrows: [], pieces: pieces(color, color) })];

  it("compares the text with the plate's fill", () => {
    expect(ids(textIn(WHITE), { ...plate, textColor: WHITE })).toContain("scenario_condition_text_low_contrast");
    expect(ids(textIn(BLACK), plate)).not.toContain("scenario_condition_text_low_contrast");
  });

  it("compares the text with the floor when there is no plate", () => {
    const out = ids(textIn(WHITE), { ...plate, backgroundShape: "none", textColor: WHITE }, [], WHITE);
    expect(out).toContain("scenario_condition_text_floor_low_contrast");
    expect(out).not.toContain("scenario_condition_text_low_contrast");
  });

  it("compares the plate's fill with the floor without a border, and its border with the floor with one", () => {
    expect(ids(textIn(BLACK), { ...plate, fillColor: WHITE }, [], WHITE)).toContain("scenario_condition_fill_floor_low_contrast");
    const bordered = ids(textIn(BLACK), { ...plate, fillColor: WHITE, borderWidth: 2, borderColor: WHITE }, [], WHITE);
    expect(bordered).toContain("scenario_condition_border_floor_low_contrast");
    expect(bordered).not.toContain("scenario_condition_fill_floor_low_contrast");
  });

  it("compares the border with the plate's own fill when there is a border", () => {
    const same = { ...plate, borderWidth: 2, fillColor: 0x336699, borderColor: 0x336699 };
    expect(ids(textIn(BLACK), same, [], BLACK)).toContain("scenario_condition_border_fill_low_contrast");
    expect(ids(textIn(BLACK), { ...same, borderColor: WHITE }, [], BLACK)).not.toContain("scenario_condition_border_fill_low_contrast");
    expect(ids(textIn(BLACK), { ...same, borderWidth: 0 }, [], BLACK)).not.toContain("scenario_condition_border_fill_low_contrast");
  });

  it("compares the arrows with the floor", () => {
    const arrowed = [drawable({ pieces: pieces(BLACK, BLACK) })];
    expect(ids(arrowed, { ...plate, arrowColor: WHITE }, [], WHITE)).toContain("scenario_condition_arrow_low_contrast");
    expect(ids(arrowed, plate, [], WHITE)).not.toContain("scenario_condition_arrow_low_contrast");
  });

  it("compares the icon's actual color with the plate's fill, or with the floor without a plate", () => {
    const icons = [drawable({ arrows: [], pieces: pieces(BLACK, WHITE) })];
    expect(ids(icons, { ...plate, colorMode: "combined" }, [], BLACK)).toContain("scenario_condition_icon_low_contrast");
    const bare = ids(icons, { ...plate, colorMode: "combined", backgroundShape: "none" }, [], WHITE);
    expect(bare).toContain("scenario_condition_icon_floor_low_contrast");
    expect(bare).not.toContain("scenario_condition_icon_low_contrast");
  });

  it("judges an operator drawn in its icon's color like an icon", () => {
    const operator = [drawable({ arrows: [], pieces: [{ kind: "text", x: 0, y: 0, text: "> 1", color: WHITE, textColored: false }] })];
    const out = ids(operator, { ...plate, colorMode: "icons" }, [], BLACK);
    expect(out).toContain("scenario_condition_icon_low_contrast");
    expect(out).not.toContain("scenario_condition_text_low_contrast");
  });

  it("leaves an icon in the text color to the text's own check", () => {
    const same = [drawable({ arrows: [], pieces: pieces(WHITE, WHITE) })];
    const out = ids(same, { ...plate, textColor: WHITE, colorMode: "constant" }, [], BLACK);
    expect(out).toContain("scenario_condition_text_low_contrast");
    expect(out).not.toContain("scenario_condition_icon_low_contrast");
  });

  it("skips the text and the plate of a door but not its arrows", () => {
    const door = [drawable({ door: { color: WHITE, style: "lock", size: 10 }, width: 0, height: 0, box: null })];
    expect(ids(door, { ...plate, textColor: WHITE, fillColor: WHITE, arrowColor: WHITE }, [], WHITE)).toEqual(["scenario_condition_arrow_low_contrast", "scenario_condition_door_low_contrast"]);
  });

  it("flags a door whose color meets the floor's", () => {
    const door = (color: number) => [drawable({ arrows: [], door: { color, style: "lock", size: 10 }, width: 0, height: 0, box: null })];
    expect(ids(door(WHITE), plate, [], WHITE)).toEqual(["scenario_condition_door_low_contrast"]);
    expect(ids(door(BLACK), plate, [], WHITE)).toEqual([]);
  });
});

describe("door symbol size warning", () => {
  type Style = "lock" | "gap" | "swing" | "tick";
  const doorOf = (style: Style, size: number) => [drawable({ arrows: [], door: { color: BLACK, style, size }, width: 0, height: 0, box: null })];
  const small = (style: Style, size: number, doorThickness = 2) => ids(doorOf(style, size), { doorThickness }, [], WHITE).includes("scenario_condition_door_too_small");

  it("holds a padlock to 10 px", () => {
    expect(small("lock", 9)).toBe(true);
    expect(small("lock", 10)).toBe(false);
  });

  it("holds a bar to one and a half wall widths (the door is 2 px thick here)", () => {
    expect(small("tick", 2.9)).toBe(true);
    expect(small("tick", 3)).toBe(false);
  });

  it("holds an opening and a swing to 5 px between the visible ends: the caps take the wall's width off the size", () => {
    for (const style of ["gap", "swing"] as const) {
      expect(small(style, 6.9)).toBe(true);
      expect(small(style, 7)).toBe(false);
    }
  });
});

describe("door thickness in the size warning", () => {
  const small = (style: "gap" | "tick", size: number, doorThickness: number) =>
    ids([drawable({ arrows: [], door: { color: BLACK, style, size }, width: 0, height: 0, box: null })], { doorThickness }, [], WHITE).includes("scenario_condition_door_too_small");

  it("takes the door's own thickness: a thicker door needs a bigger opening and a longer bar", () => {
    expect(small("gap", 7, 2)).toBe(false);
    expect(small("gap", 7, 3)).toBe(true);
    expect(small("tick", 3, 2)).toBe(false);
    expect(small("tick", 3, 4)).toBe(true);
  });
});

describe("one-way door", () => {
  it("does not report an unclear direction: it keeps its own indicator", () => {
    const door = drawable({ oneWay: true, arrows: [], door: { color: BLACK, style: "lock", size: 12 }, width: 0, height: 0, box: null });
    expect(ids([door], { doorThickness: 2 }, [], WHITE)).not.toContain("scenario_condition_one_way_unclear");
    expect(ids([drawable({ oneWay: true, arrows: [] })], {}, [], WHITE)).toContain("scenario_condition_one_way_unclear");
  });
});
