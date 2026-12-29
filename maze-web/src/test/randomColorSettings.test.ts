import { describe, expect, it } from "vitest";
import { validateVectorByCorridorsSettings, validateVectorByWallsSettings } from "../store/projectExport/validateImageExport";

describe("random color settings validation (GitHub issue #1171)", () => {
  const bad = { randomColorPrototype: 0x1ffffff, randomHueMin: -20, randomHueMax: 999 };

  it("clamps the prototype color and hue limits of both renderers", () => {
    const walls = validateVectorByWallsSettings(bad, "walls", []);
    const corridors = validateVectorByCorridorsSettings(bad, "corridors", []);
    for (const settings of [walls, corridors]) {
      expect(settings.randomColorPrototype).toBe(0xffffff);
      expect(settings.randomHueMin).toBe(0);
      expect(settings.randomHueMax).toBe(360);
    }
  });

  it("falls back to the defaults for a project saved before the settings existed", () => {
    const walls = validateVectorByWallsSettings({}, "walls", []);
    expect([walls.randomColorPrototype, walls.randomHueMin, walls.randomHueMax]).toEqual([0xef8080, 0, 360]);
  });
});
