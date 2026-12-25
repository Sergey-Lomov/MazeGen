import { describe, it, expect, vi } from "vitest";
import { computeVectorByWallsWarningsAcrossFloors } from "../pixi/selectors/exportWarnings";
import type { ConditionsConfig } from "../wasm/types";
import { DEFAULT_PROGRESS_EFFECT_SETTINGS as D } from "../store/slices/imageExportDefaults";
import { useMazeStore } from "../store/mazeStore";
import { squareCfg, twoFloorMaze, wallsSettings } from "./exportWarningFixtures";

// GitHub issue #1157 — the progress warnings reach the export warnings of a maze that has progress variables.

vi.mock("../wasm/mazeService", async (importActual) => ({
  getFieldPreset: (await importActual<typeof import("../wasm/mazeService")>()).getFieldPreset,
  getFieldCapabilities: (await importActual<typeof import("../wasm/mazeService")>()).getFieldCapabilities,
  translateFieldCells: (await importActual<typeof import("../wasm/mazeService")>()).translateFieldCells,
  reflectFieldCells: (await importActual<typeof import("../wasm/mazeService")>()).reflectFieldCells,
  getGeometrySnapshot: (await importActual<typeof import("../wasm/mazeService")>()).getGeometrySnapshot,
  getCellAt: (await importActual<typeof import("../wasm/mazeService")>()).getCellAt,
  getCellsInRegion: (await importActual<typeof import("../wasm/mazeService")>()).getCellsInRegion,
}));

const maze = twoFloorMaze();
const conditions: ConditionsConfig = {
  variables: [{ id: 0, initial: 0 }],
  node_effects: [
    { node: { point: [2, 2] }, effects: [{ var: 0, delta: 2, apply: "every_visit" }] },
    { node: { point: [3, 2] }, effects: [{ var: 0, delta: -1, apply: "every_visit" }] },
  ],
};

const idsOf = (settings: ReturnType<typeof wallsSettings>, progress?: { conditions: ConditionsConfig | null; splitPoints: Record<string, number[]> }) =>
  computeVectorByWallsWarningsAcrossFloors(maze.nodes, maze.edges, maze.floors, squareCfg, settings, maze.start, maze.finish, new Set(), false, progress).map((warning) => warning.id);

describe("progress warnings in the walls export warnings", () => {
  const unsigned = wallsSettings({ scenarioNodeEvents: { ...D, value: { ...D.value, signInText: false, signColored: [], hideSingleSign: false } } });

  it("events of both signs with the sign shown nowhere warn", () => {
    expect(idsOf(unsigned, { conditions, splitPoints: {} })).toContain("progress_sign_undetermined");
  });

  it("the sign in the text, or a drawn sign-colored element, clears it", () => {
    const withText = wallsSettings({ scenarioNodeEvents: { ...D, value: { ...D.value, signInText: true, signColored: [], hideSingleSign: false } } });
    const withFill = wallsSettings({ scenarioNodeEvents: { ...D, value: { ...D.value, signInText: false, signColored: ["markerFill"], hideSingleSign: false } } });
    expect(idsOf(withText, { conditions, splitPoints: {} })).not.toContain("progress_sign_undetermined");
    expect(idsOf(withFill, { conditions, splitPoints: {} })).not.toContain("progress_sign_undetermined");
  });

  it("a maze without progress variables has no progress warnings", () => {
    expect(idsOf(unsigned, { conditions: null, splitPoints: {} }).filter((id) => id.startsWith("progress_"))).toEqual([]);
    expect(idsOf(unsigned).filter((id) => id.startsWith("progress_"))).toEqual([]);
  });

  it("a value text set to its plate color through the store warns, whichever of the two is set last", () => {
    const store = useMazeStore.getState();
    const progress = { conditions, splitPoints: {} };
    const warned = () => computeVectorByWallsWarningsAcrossFloors(maze.nodes, maze.edges, maze.floors, squareCfg, useMazeStore.getState().vectorByWallsSettings, maze.start, maze.finish, new Set(), false, progress)
      .filter((warning) => warning.id === "progress_value_low_contrast");
    const value = () => useMazeStore.getState().vectorByWallsSettings.scenarioNodeEvents.value;
    expect(warned()).toEqual([]);
    store.patchVectorByWallsScenarioNodeEvents({ value: { ...value(), textColor: 0x123456 } });
    expect(warned()).toEqual([]);
    store.patchVectorByWallsScenarioNodeEvents({ value: { ...value(), fillColor: 0x123456 } });
    expect(warned().map((warning) => warning.fields)).toEqual([["progressValueText", "progressValueFill"]]);
    store.patchVectorByWallsScenarioNodeEvents({ value: { ...value(), textColor: 0xfedcba } });
    expect(warned()).toEqual([]);
    store.patchVectorByWallsScenarioNodeEvents({ value: { ...value(), fillColor: 0xfedcba } });
    expect(warned()).toHaveLength(1);
  });
});
