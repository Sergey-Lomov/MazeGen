import { describe, expect, it } from "vitest";
import { scenarioColorEntries, relatedScenarioColors, conditionColorEntries, relatedConditionColors, type ScenarioColorKey, type ConditionColorKey } from "../components/features/scenarioColorRelations";
import { PC, selectActiveProfileColors } from "../pixi/selectors/projectColorsSelector";
import { DEFAULT_VECTOR_BY_WALLS_SETTINGS } from "../store/slices/imageExportDefaults";

const source = {
  style: { fillColor: 1, borderColor: 2, pictogramColor: 3 },
  value: { textColor: 4, fillColor: 5, borderColor: 6, positiveColor: 7, negativeColor: 8 },
  repeat: { textColor: 9, fillColor: 10, borderColor: 11 },
  passage: { lineColor: 12 },
};
const entries = scenarioColorEntries(source);
const floor = PC.tilesFloor.at(100);
const background = PC.bgFill.at(101);
const keysOf = (self: ScenarioColorKey) => relatedScenarioColors(self, entries, [background, floor]).map((entry) => entry.key);
const key = (k: ScenarioColorKey) => entries[k].key;

describe("related colors of the scenario node event markers", () => {
  it("every color lists every other one, and never itself", () => {
    for (const self of Object.keys(entries) as ScenarioColorKey[]) {
      const listed = keysOf(self);
      expect(listed, self).not.toContain(key(self));
      for (const other of Object.keys(entries) as ScenarioColorKey[]) if (other !== self) expect(listed, `${self} lists ${other}`).toContain(key(other));
    }
  });

  it("a fill lists its border first, a border its fill first", () => {
    expect(keysOf("markerFill")[0]).toBe(key("markerBorder"));
    expect(keysOf("markerBorder")[0]).toBe(key("markerFill"));
  });

  it("a text lists its plate's fill, then the plate's border", () => {
    expect(keysOf("valueText").slice(0, 2)).toEqual([key("valuePlateFill"), key("valuePlateBorder")]);
    expect(keysOf("repeatText").slice(0, 2)).toEqual([key("repeatPlateFill"), key("repeatPlateBorder")]);
  });

  it("a plate's fill lists its text, then its border; a plate's border its fill, then its text", () => {
    expect(keysOf("valuePlateFill").slice(0, 2)).toEqual([key("valueText"), key("valuePlateBorder")]);
    expect(keysOf("valuePlateBorder").slice(0, 2)).toEqual([key("valuePlateFill"), key("valueText")]);
    expect(keysOf("repeatPlateFill").slice(0, 2)).toEqual([key("repeatText"), key("repeatPlateBorder")]);
    expect(keysOf("repeatPlateBorder").slice(0, 2)).toEqual([key("repeatPlateFill"), key("repeatText")]);
  });

  it("a passage's callout line lists the marker's fill, border and pictogram first", () => {
    expect(keysOf("passageLine").slice(0, 3)).toEqual([key("markerFill"), key("markerBorder"), key("pictogram")]);
  });

  it("the floor is always last", () => {
    for (const self of Object.keys(entries) as ScenarioColorKey[]) expect(keysOf(self).at(-1), self).toBe(floor.key);
  });
});

describe("related colors of the passage conditions", () => {
  const conditions = conditionColorEntries({ textColor: 21, fillColor: 22, borderColor: 23, arrowColor: 24 });
  const listed = (self: ConditionColorKey) => relatedConditionColors(self, conditions, [background, floor]).map((entry) => entry.key);
  const own = (k: ConditionColorKey) => conditions[k].key;

  it("every color lists every other of the conditions and never itself, none of the markers' colors", () => {
    for (const self of Object.keys(conditions) as ConditionColorKey[]) {
      const keys = listed(self);
      expect(keys, self).not.toContain(own(self));
      for (const other of Object.keys(conditions) as ConditionColorKey[]) if (other !== self) expect(keys, `${self} lists ${other}`).toContain(own(other));
      for (const marker of Object.keys(entries) as ScenarioColorKey[]) expect(keys, `${self} lists ${marker}`).not.toContain(key(marker));
    }
  });

  it("puts the colors read together first, the background and the floor last", () => {
    expect(listed("text").slice(0, 3)).toEqual([own("plateFill"), own("plateBorder"), own("arrow")]);
    expect(listed("plateFill").slice(0, 2)).toEqual([own("text"), own("plateBorder")]);
    expect(listed("plateBorder").slice(0, 2)).toEqual([own("plateFill"), own("text")]);
    expect(listed("arrow")[0]).toBe(own("plateBorder"));
    for (const self of Object.keys(conditions) as ConditionColorKey[]) expect(listed(self).slice(-2), self).toEqual([background.key, floor.key]);
  });
});

describe("the project colors list", () => {
  it("lists every color of the scenario node event markers while the maze has variables (the pickers' related colors come from it)", () => {
    const rows = selectActiveProfileColors({
      openRenderModeSettings: "vector_by_walls", vectorByWallsSettings: { ...DEFAULT_VECTOR_BY_WALLS_SETTINGS, scenarioNodeEvents: { ...DEFAULT_VECTOR_BY_WALLS_SETTINGS.scenarioNodeEvents, pictogram: "key", showBody: true, value: { ...DEFAULT_VECTOR_BY_WALLS_SETTINGS.scenarioNodeEvents.value, signColored: [] } } }, vectorByCorridorsSettings: DEFAULT_VECTOR_BY_WALLS_SETTINGS,
      nodes: [], edges: [], floors: [], floorTopology: {}, scenario: { variables: [{ id: 0 }, { id: 1 }] },
    } as never).map((row) => row.key);
    for (const field of ["scenarioFill", "scenarioBorder", "scenarioPictogram", "scenarioValueText", "scenarioValueFill", "scenarioRepeatText", "scenarioRepeatFill"] as const) {
      expect(rows, field).toContain(PC[field].key);
    }
  });
});
