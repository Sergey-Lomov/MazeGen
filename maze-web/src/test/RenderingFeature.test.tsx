import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, act } from "@testing-library/react";
import { RenderingFeature } from "../components/features/RenderingFeature";
import { useMazeStore } from "../store/mazeStore";
import { baseStoreState } from "./storeTestHelpers";
import { serializeProject, serializeVisualPreset, serializeQualityPreset } from "../store/projectExport";
import * as m from "~/paraglide/messages";
import { resetNotifications } from "../notifications/notificationStore";
import { errorCards, errorDetails } from "./notificationTestHelpers";

vi.mock("../wasm/mazeService", async (importActual) => ({
  getFieldPreset: (await importActual<typeof import("../wasm/mazeService")>()).getFieldPreset,
  getFieldCapabilities: (await importActual<typeof import("../wasm/mazeService")>()).getFieldCapabilities,
  translateFieldCells: (await importActual<typeof import("../wasm/mazeService")>()).translateFieldCells,
  reflectFieldCells: (await importActual<typeof import("../wasm/mazeService")>()).reflectFieldCells,
  getGeometrySnapshot: (await importActual<typeof import("../wasm/mazeService")>()).getGeometrySnapshot,
  getCellAt: (await importActual<typeof import("../wasm/mazeService")>()).getCellAt,
  getCellsInRegion: (await importActual<typeof import("../wasm/mazeService")>()).getCellsInRegion,
  generateMaze: vi.fn(),
  computeAnalytics: vi.fn(),
  getAvailableChecks: vi.fn(() => []),
  getAvailableStrategies: vi.fn(() => []),
}));
vi.mock("../wasm/wasmLoader", async (importActual) => ({
  ...(await importActual<typeof import("../wasm/wasmLoader")>()),
  initWasm: vi.fn(() => Promise.resolve()),
}));

beforeEach(() => {
  resetNotifications();
  useMazeStore.setState({
    ...baseStoreState(), activeRenderMode: null, openRenderModeSettings: null, openExportModeSettings: null,
    exportModeSettingsCovered: false,
  });
});

describe("RenderingFeature", () => {
  describe("renderer settings dialog (GitHub issues #1096, #1121)", () => {
    const gearName = () => m["image_export.vector_by_walls.section_settings"]();
    const dialogTitle = () => screen.queryByText(m["image_export.settings_dialog.section_links"]());

    function openDialog(resetAction = vi.fn(), panelOpen = true) {
      useMazeStore.setState({ activeRenderMode: "vector_by_walls", openRenderModeSettings: panelOpen ? "vector_by_walls" : null, resetVectorByWallsSettings: resetAction });
      render(<RenderingFeature />);
      expect(dialogTitle()).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: gearName() }));
      expect(dialogTitle()).toBeInTheDocument();
      return resetAction;
    }

    it("the card's Settings button opens the dialog, and closing the panel closes it", () => {
      openDialog();
      act(() => useMazeStore.getState().setOpenRenderModeSettings(null));
      act(() => useMazeStore.getState().setOpenRenderModeSettings("vector_by_walls"));
      expect(dialogTitle()).toBeNull();
    });

    it("opens the active mode's panel with the dialog when the panel is closed", () => {
      useMazeStore.setState({ activeRenderMode: "vector_by_walls", openRenderModeSettings: null });
      render(<RenderingFeature />);
      // The mount effect opens the panel; closing it leaves the button to bring it back with the dialog.
      act(() => useMazeStore.getState().setOpenRenderModeSettings(null));
      fireEvent.click(screen.getByRole("button", { name: gearName() }));
      expect(useMazeStore.getState().openRenderModeSettings).toBe("vector_by_walls");
      expect(dialogTitle()).toBeInTheDocument();
    });

    it("is disabled while no render mode is active", () => {
      render(<RenderingFeature />);
      expect(screen.getByRole("button", { name: gearName() })).toBeDisabled();
    });

    it("stays enabled inside a zone context", () => {
      useMazeStore.setState({ showZoneOverrideButtons: true, exportOverrideContext: { kind: "zone", id: 1 } });
      openDialog();
      expect(screen.getByRole("button", { name: gearName() })).toBeEnabled();
    });

    it("Reset all parameters resets only after the confirmation", () => {
      const reset = openDialog();
      fireEvent.click(screen.getByRole("button", { name: m["image_export.vector_by_walls.shared_style_reset_all"]() }));
      fireEvent.click(screen.getByRole("button", { name: m["common.cancel"]() }));
      expect(reset).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole("button", { name: m["image_export.vector_by_walls.shared_style_reset_all"]() }));
      fireEvent.click(screen.getByRole("button", { name: m["common.ok"]() }));
      expect(reset).toHaveBeenCalledTimes(1);
    });
  });

  it("opens the active renderer's settings panel when the feature opens, unless there is no active mode", () => {
    useMazeStore.setState({ activeRenderMode: "vector_by_walls", openRenderModeSettings: null });
    const first = render(<RenderingFeature />);
    expect(useMazeStore.getState().openRenderModeSettings).toBe("vector_by_walls");
    first.unmount();
    useMazeStore.setState({ activeRenderMode: null, openRenderModeSettings: null });
    render(<RenderingFeature />);
    expect(useMazeStore.getState().openRenderModeSettings).toBeNull();
  });

  it("first click on an inactive mode both activates it AND opens its settings panel", () => {
    render(<RenderingFeature />);
    fireEvent.click(screen.getByRole("button", { name: m["image_export.mode.vector_by_walls.label"]() }));
    expect(useMazeStore.getState().activeRenderMode).toBe("vector_by_walls");
    expect(useMazeStore.getState().openRenderModeSettings).toBe("vector_by_walls");
    // Panel content itself renders (Vector by walls's settings panel).
    expect(screen.getByText(m["image_export.vector_by_walls.section_background"]())).toBeInTheDocument();
  });

  it("clicking the active mode's switcher item keeps its settings panel open", () => {
    useMazeStore.setState({ activeRenderMode: "vector_by_walls", openRenderModeSettings: "vector_by_walls" });
    render(<RenderingFeature />);
    fireEvent.click(screen.getByRole("button", { name: m["image_export.mode.vector_by_walls.label"]() }));
    expect(useMazeStore.getState().openRenderModeSettings).toBe("vector_by_walls");
    expect(useMazeStore.getState().activeRenderMode).toBe("vector_by_walls");
  });

  it("clicking the active mode's switcher item again reopens its settings panel", () => {
    useMazeStore.setState({ activeRenderMode: "vector_by_walls", openRenderModeSettings: null });
    render(<RenderingFeature />);
    fireEvent.click(screen.getByRole("button", { name: m["image_export.mode.vector_by_walls.label"]() }));
    expect(useMazeStore.getState().openRenderModeSettings).toBe("vector_by_walls");
  });

  it("uses discoverable icon controls for visual preset actions", () => {
    render(<RenderingFeature />);
    const save = screen.getByRole("button", { name: m["image_export.visual_preset.save"]() });
    const load = screen.getByRole("button", { name: m["image_export.visual_preset.load"]() });

    expect(save.querySelector("svg.lucide-save")).toBeInTheDocument();
    expect(load.querySelector("svg.lucide-folder-open")).toBeInTheDocument();
    expect(load.parentElement?.parentElement).toBe(save.parentElement?.parentElement);
  });

  it("offers a timestamped immutable-extension file name before saving a style", () => {
    render(<RenderingFeature />);
    fireEvent.click(screen.getByRole("button", { name: m["image_export.visual_preset.save"]() }));

    expect((screen.getByRole("textbox", { name: m["file_name.label"]() }) as HTMLInputElement).value).toMatch(/^maze-style-\d{8}$/);
    expect(screen.getByText(".mazestyle")).toBeInTheDocument();
  });

  describe("style preset load (GitHub issue #750)", () => {
    function pickPresetFile(content: unknown, container: HTMLElement) {
      const input = container.querySelector('input[name="visual-preset-file"]') as HTMLInputElement;
      const file = new File([JSON.stringify(content)], "style.mazestyle");
      fireEvent.change(input, { target: { files: [file] } });
    }

    it("applies a picked style preset", async () => {
      const preset = serializeVisualPreset({ ...useMazeStore.getState(), showColorWarnings: false });
      useMazeStore.setState({ showColorWarnings: true });
      const { container } = render(<RenderingFeature />);
      pickPresetFile(preset, container);
      await waitFor(() => expect(useMazeStore.getState().showColorWarnings).toBe(false));
      expect(errorCards()).toEqual([]);
    });

    it("raises a dedicated error toast and changes nothing when a project file is picked", async () => {
      useMazeStore.setState({ showColorWarnings: true });
      const { container } = render(<RenderingFeature />);
      pickPresetFile(serializeProject({ ...useMazeStore.getState(), showColorWarnings: false }), container);
      await waitFor(() => expect(errorCards()).toEqual(["visual_preset_load/image_export.visual_preset.load_error_project_file"]));
      expect(useMazeStore.getState().showColorWarnings).toBe(true);
    });

    it("raises a dedicated error toast when a quality preset is picked", async () => {
      const { container } = render(<RenderingFeature />);
      pickPresetFile(serializeQualityPreset(useMazeStore.getState()), container);
      await waitFor(() => expect(errorCards()).toEqual(["visual_preset_load/image_export.visual_preset.load_error_quality_preset"]));
    });

    it("raises an error toast with details and changes nothing for a malformed style preset", async () => {
      const preset = serializeVisualPreset({ ...useMazeStore.getState(), showColorWarnings: false });
      useMazeStore.setState({ showColorWarnings: true });
      const { container } = render(<RenderingFeature />);
      pickPresetFile({ ...preset, version: 999 }, container);
      await waitFor(() => expect(errorCards()).toEqual(["visual_preset_load/image_export.visual_preset.load_error"]));
      expect(errorDetails("image_export.visual_preset.load_error")).toBeTruthy();
      expect(useMazeStore.getState().showColorWarnings).toBe(true);
    });
  });
});
