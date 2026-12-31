import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { VectorByWallsSettingsPanel } from "../components/features/VectorByWallsSettingsPanel";
import { useMazeStore } from "../store/mazeStore";
import { baseStoreState } from "./storeTestHelpers";
import * as m from "~/paraglide/messages";

vi.mock("../wasm/mazeService", async (importActual) => ({
  getFieldPreset: (await importActual<typeof import("../wasm/mazeService")>()).getFieldPreset,
  getFieldCapabilities: (await importActual<typeof import("../wasm/mazeService")>()).getFieldCapabilities,
  getGeometrySnapshot: (await importActual<typeof import("../wasm/mazeService")>()).getGeometrySnapshot,
  getCellAt: (await importActual<typeof import("../wasm/mazeService")>()).getCellAt,
  getCellsInRegion: (await importActual<typeof import("../wasm/mazeService")>()).getCellsInRegion,
  getAvailableChecks: vi.fn(() => []),
  getAvailableStrategies: vi.fn(() => []),
}));
vi.mock("../wasm/wasmLoader", async (importActual) => ({
  ...(await importActual<typeof import("../wasm/wasmLoader")>()),
  initWasm: vi.fn(() => Promise.resolve()),
}));

describe("navigation marker size slider (GitHub issue #1140)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    useMazeStore.setState(baseStoreState());
    const { vectorByWallsSettings, vectorByWallsSectionsExpanded } = useMazeStore.getState();
    useMazeStore.setState({
      navigationSizeDraft: null,
      vectorByWallsSettings: { ...vectorByWallsSettings, navigation: { ...vectorByWallsSettings.navigation, mode: "node", marking: "color" } },
      vectorByWallsSectionsExpanded: { ...vectorByWallsSectionsExpanded, navigation: true },
    });
  });
  afterEach(() => vi.useRealTimers());

  it("previews the dragged size for walls mode, then commits it once and clears the draft", () => {
    render(<VectorByWallsSettingsPanel />);
    const labels = screen.getAllByText(m["image_export.vector_by_walls.marker_size"]());
    const slider = labels[labels.length - 1].parentElement!.querySelector('input[type="range"]')!;
    const committedBefore = useMazeStore.getState().vectorByWallsSettings.navigation.size;

    fireEvent.change(slider, { target: { value: "17" } });
    fireEvent.change(slider, { target: { value: "19" } });
    expect(useMazeStore.getState().navigationSizeDraft).toEqual({ mode: "vector_by_walls", size: 19 });
    expect(useMazeStore.getState().vectorByWallsSettings.navigation.size).toBe(committedBefore);

    act(() => { vi.advanceTimersByTime(250); });
    expect(useMazeStore.getState().vectorByWallsSettings.navigation.size).toBe(19);
    expect(useMazeStore.getState().navigationSizeDraft).toBeNull();
  });
});
