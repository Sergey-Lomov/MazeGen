import { describe, it, expect, vi } from "vitest";
import { computeVectorByWallsWarningsAcrossFloors } from "../pixi/selectors/exportWarnings";
import type { ScenarioConfig } from "../wasm/types";
import { DEFAULT_SCENARIO_NODE_EVENT_SETTINGS as D } from "../store/slices/imageExportDefaults";
import { useMazeStore } from "../store/mazeStore";
import { squareCfg, twoFloorMaze, wallsSettings } from "./exportWarningFixtures";

// GitHub issue #1157 — the scenario warnings reach the export warnings of a maze that has scenario variables.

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
const scenario: ScenarioConfig = {
  variables: [{ id: 0, initial: 0 }],
  node_events: [
    { node: { point: [2, 2] }, events: [{ var: 0, delta: 2, apply: "every_visit" }] },
    { node: { point: [3, 2] }, events: [{ var: 0, delta: -1, apply: "every_visit" }] },
  ],
};

const idsOf = (settings: ReturnType<typeof wallsSettings>, warningInput?: { scenario: ScenarioConfig | null; splitPoints: Record<string, number[]> }) =>
  computeVectorByWallsWarningsAcrossFloors(maze.nodes, maze.edges, maze.floors, squareCfg, settings, maze.start, maze.finish, new Set(), false, warningInput).map((warning) => warning.id);

describe("scenario warnings in the walls export warnings", () => {
  const unsigned = wallsSettings({ scenarioNodeEvents: { ...D, value: { ...D.value, signInText: false, signColored: [], hideSingleSign: false } } });

  it("events of both signs with the sign shown nowhere warn", () => {
    expect(idsOf(unsigned, { scenario, splitPoints: {} })).toContain("scenario_sign_undetermined");
  });

  it("the sign in the text, or a drawn sign-colored element, clears it", () => {
    const withText = wallsSettings({ scenarioNodeEvents: { ...D, value: { ...D.value, signInText: true, signColored: [], hideSingleSign: false } } });
    const withFill = wallsSettings({ scenarioNodeEvents: { ...D, value: { ...D.value, signInText: false, signColored: ["markerFill"], hideSingleSign: false } } });
    expect(idsOf(withText, { scenario, splitPoints: {} })).not.toContain("scenario_sign_undetermined");
    expect(idsOf(withFill, { scenario, splitPoints: {} })).not.toContain("scenario_sign_undetermined");
  });

  it("a maze without scenario variables has no scenario warnings", () => {
    expect(idsOf(unsigned, { scenario: null, splitPoints: {} }).filter((id) => id.startsWith("scenario_"))).toEqual([]);
    expect(idsOf(unsigned).filter((id) => id.startsWith("scenario_"))).toEqual([]);
  });

  it("a value text set to its plate color through the store warns, whichever of the two is set last", () => {
    const store = useMazeStore.getState();
    const warningInput = { scenario, splitPoints: {} };
    const warned = () => computeVectorByWallsWarningsAcrossFloors(maze.nodes, maze.edges, maze.floors, squareCfg, useMazeStore.getState().vectorByWallsSettings, maze.start, maze.finish, new Set(), false, warningInput)
      .filter((warning) => warning.id === "scenario_value_low_contrast");
    const value = () => useMazeStore.getState().vectorByWallsSettings.scenarioNodeEvents.value;
    expect(warned()).toEqual([]);
    store.patchVectorByWallsScenarioNodeEvents({ value: { ...value(), textColor: 0x123456 } });
    expect(warned()).toEqual([]);
    store.patchVectorByWallsScenarioNodeEvents({ value: { ...value(), fillColor: 0x123456 } });
    expect(warned().map((warning) => warning.fields)).toEqual([["scenarioValueText", "scenarioValueFill"]]);
    store.patchVectorByWallsScenarioNodeEvents({ value: { ...value(), textColor: 0xfedcba } });
    expect(warned()).toEqual([]);
    store.patchVectorByWallsScenarioNodeEvents({ value: { ...value(), fillColor: 0xfedcba } });
    expect(warned()).toHaveLength(1);
  });
});
