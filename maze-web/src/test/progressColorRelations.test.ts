import { describe, expect, it } from "vitest";
import { progressColorEntries, relatedProgressColors, type ProgressColorKey } from "../components/features/progressColorRelations";
import { PC, selectActiveProfileColors } from "../pixi/selectors/projectColorsSelector";
import { DEFAULT_VECTOR_BY_WALLS_SETTINGS } from "../store/slices/imageExportDefaults";

const source = {
  style: { fillColor: 1, borderColor: 2, pictogramColor: 3 },
  value: { textColor: 4, fillColor: 5, borderColor: 6, positiveColor: 7, negativeColor: 8 },
  repeat: { textColor: 9, fillColor: 10, borderColor: 11 },
};
const entries = progressColorEntries(source);
const floor = PC.tilesFloor.at(100);
const background = PC.bgFill.at(101);
const keysOf = (self: ProgressColorKey) => relatedProgressColors(self, entries, [background, floor]).map((entry) => entry.key);
const key = (k: ProgressColorKey) => entries[k].key;

describe("related colors of the scenario node event markers", () => {
  it("every color lists every other one, and never itself", () => {
    for (const self of Object.keys(entries) as ProgressColorKey[]) {
      const listed = keysOf(self);
      expect(listed, self).not.toContain(key(self));
      for (const other of Object.keys(entries) as ProgressColorKey[]) if (other !== self) expect(listed, `${self} lists ${other}`).toContain(key(other));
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

  it("the floor is always last", () => {
    for (const self of Object.keys(entries) as ProgressColorKey[]) expect(keysOf(self).at(-1), self).toBe(floor.key);
  });
});

describe("the project colors list", () => {
  it("lists every color of the scenario node event markers while the maze has variables (the pickers' related colors come from it)", () => {
    const rows = selectActiveProfileColors({
      openRenderModeSettings: "vector_by_walls", vectorByWallsSettings: { ...DEFAULT_VECTOR_BY_WALLS_SETTINGS, scenarioNodeEvents: { ...DEFAULT_VECTOR_BY_WALLS_SETTINGS.scenarioNodeEvents, pictogram: "key" } }, vectorByCorridorsSettings: DEFAULT_VECTOR_BY_WALLS_SETTINGS,
      nodes: [], edges: [], floors: [], floorTopology: {}, progressConditions: { variables: [{ id: 0 }, { id: 1 }] },
    } as never).map((row) => row.key);
    for (const field of ["progressFill", "progressBorder", "progressPictogram", "progressValueText", "progressValueFill", "progressRepeatText", "progressRepeatFill"] as const) {
      expect(rows, field).toContain(PC[field].key);
    }
  });
});
