import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, act } from "@testing-library/react";
import { openAsChild } from "../components/sidePanelStack";
import { ImageExportFeature } from "../components/features/ImageExportFeature";
import { SidePanel } from "../components/SidePanel";
import { useMazeStore } from "../store/mazeStore";
import { defaultCompositionState } from "../store/slices/compositionSlice";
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
  // `openExportFormatSettings` reset alongside the render-mode fields (GitHub issue #629's tests
  // added a case that sets it and never explicitly clears it — without resetting it here too, a
  // later test would inherit that leftover "png" and misread its own gear click as a close-toggle
  // instead of an open).
  useMazeStore.setState({
    ...baseStoreState(), activeRenderMode: null, openRenderModeSettings: null, openExportFormatSettings: null,
    // Same leftover-state hazard as `openExportFormatSettings` above (GitHub issue #629 follow-up).
    exportFormatSettingsCovered: false,
  });
});

describe("ImageExportFeature", () => {
  it("opens the active renderer's settings panel when the feature opens, unless a panel is already open", () => {
    useMazeStore.setState({ activeRenderMode: "vector_by_walls", openRenderModeSettings: null, openExportFormatSettings: null });
    const first = render(<ImageExportFeature onExportPng={() => Promise.resolve(null)} />);
    expect(useMazeStore.getState().openRenderModeSettings).toBe("vector_by_walls");
    first.unmount();
    useMazeStore.setState({ openRenderModeSettings: null, openExportFormatSettings: "png" });
    render(<ImageExportFeature onExportPng={() => Promise.resolve(null)} />);
    expect(useMazeStore.getState().openRenderModeSettings).toBeNull();
    useMazeStore.setState({ activeRenderMode: null, openExportFormatSettings: null });
    render(<ImageExportFeature onExportPng={() => Promise.resolve(null)} />);
    expect(useMazeStore.getState().openRenderModeSettings).toBeNull();
  });

  it("first click on an inactive mode both activates it AND opens its settings panel", () => {
    render(<ImageExportFeature onExportPng={() => Promise.resolve(null)} />);
    fireEvent.click(screen.getByRole("button", { name: m["image_export.mode.vector_by_walls.label"]() }));
    expect(useMazeStore.getState().activeRenderMode).toBe("vector_by_walls");
    expect(useMazeStore.getState().openRenderModeSettings).toBe("vector_by_walls");
    // Panel content itself renders (Vector by walls's settings panel).
    expect(screen.getByText(m["image_export.vector_by_walls.section_background"]())).toBeInTheDocument();
  });

  it("clicking the active mode's switcher item keeps its settings panel open", () => {
    useMazeStore.setState({ activeRenderMode: "vector_by_walls", openRenderModeSettings: "vector_by_walls" });
    render(<ImageExportFeature onExportPng={() => Promise.resolve(null)} />);
    fireEvent.click(screen.getByRole("button", { name: m["image_export.mode.vector_by_walls.label"]() }));
    expect(useMazeStore.getState().openRenderModeSettings).toBe("vector_by_walls");
    expect(useMazeStore.getState().activeRenderMode).toBe("vector_by_walls");
  });

  it("a render-mode button replaces an open format settings panel (GitHub issue #1111)", () => {
    useMazeStore.setState({ activeRenderMode: "vector_by_walls", openRenderModeSettings: "vector_by_walls", openExportFormatSettings: "png" });
    render(<ImageExportFeature onExportPng={() => Promise.resolve(null)} />);
    const wallsBackground = screen.getByText(m["image_export.vector_by_walls.section_background"]());
    expect(wallsBackground).not.toBeVisible();

    fireEvent.click(screen.getByRole("button", { name: m["image_export.mode.vector_by_walls.label"]() }));

    expect(wallsBackground).toBeVisible();
    expect(screen.queryByText(m["image_export.format.png.digital.scale"]())).not.toBeInTheDocument();
    expect(useMazeStore.getState().openExportFormatSettings).toBeNull();
  });

  it("clicking the active mode's switcher item again reopens its settings panel", () => {
    useMazeStore.setState({ activeRenderMode: "vector_by_walls", openRenderModeSettings: null });
    render(<ImageExportFeature onExportPng={() => Promise.resolve(null)} />);
    fireEvent.click(screen.getByRole("button", { name: m["image_export.mode.vector_by_walls.label"]() }));
    expect(useMazeStore.getState().openRenderModeSettings).toBe("vector_by_walls");
  });

  it("export format's button is disabled when no render mode is active", () => {
    render(<ImageExportFeature onExportPng={() => Promise.resolve(null)} />);
    const btn = screen.getByRole("button", { name: m["image_export.format.png.label"]() });
    expect(btn).toBeDisabled();
  });

  it("places PNG export settings above the export action", () => {
    render(<ImageExportFeature onExportPng={() => Promise.resolve(null)} />);
    const settings = screen.getByRole("button", { name: m["image_export.format.settings"]() });
    const exportButton = screen.getByRole("button", { name: m["image_export.format.png.label"]() });
    expect(settings.compareDocumentPosition(exportButton) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
  });

  it("uses discoverable icon controls for visual preset actions", () => {
    render(<ImageExportFeature onExportPng={() => Promise.resolve(null)} />);
    const save = screen.getByRole("button", { name: m["image_export.visual_preset.save"]() });
    const load = screen.getByRole("button", { name: m["image_export.visual_preset.load"]() });

    expect(save.querySelector("svg.lucide-save")).toBeInTheDocument();
    expect(load.querySelector("svg.lucide-folder-open")).toBeInTheDocument();
    expect(load.parentElement?.parentElement).toBe(save.parentElement?.parentElement);
  });

  it("offers a timestamped immutable-extension file name before saving a style", () => {
    render(<ImageExportFeature onExportPng={() => Promise.resolve(null)} />);
    fireEvent.click(screen.getByRole("button", { name: m["image_export.visual_preset.save"]() }));

    expect((screen.getByRole("textbox", { name: m["file_name.label"]() }) as HTMLInputElement).value).toMatch(/^maze-style-\d{8}$/);
    expect(screen.getByText(".mazestyle")).toBeInTheDocument();
  });

  it("confirms the PNG file name before calling onExportPng with the current settings", async () => {
    useMazeStore.setState({ activeRenderMode: "vector_by_walls" });
    const onExportPng = vi.fn(() => Promise.resolve(null));
    render(<ImageExportFeature onExportPng={onExportPng} />);
    fireEvent.click(screen.getByRole("button", { name: m["image_export.format.png.label"]() }));
    expect((screen.getByRole("textbox", { name: m["file_name.label"]() }) as HTMLInputElement).value).toMatch(/^maze-export-\d{8}$/);
    expect(screen.getByText(".png")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: m["file_name.save"]() }));
    await waitFor(() => expect(onExportPng).toHaveBeenCalledWith(useMazeStore.getState().pngExportSettings));
  });

  // GitHub issue #629: opening one settings panel no longer clears the other — both may stay open
  // at once, and `SidePanel`'s own mount-order stack decides which is shown. Closing the top one
  // (PNG format settings here) must reveal the render-mode panel underneath, not leave it cleared.
  it("clicking PNG export settings replaces the render-mode panel (GitHub issue #1111)", () => {
    useMazeStore.setState({ activeRenderMode: "vector_by_walls", openRenderModeSettings: "vector_by_walls" });
    render(<ImageExportFeature onExportPng={() => Promise.resolve(null)} />);
    fireEvent.click(screen.getByRole("button", { name: m["image_export.format.settings"]() }));
    expect(useMazeStore.getState().openExportFormatSettings).toBe("png");
    expect(useMazeStore.getState().openRenderModeSettings).toBeNull();
    expect(screen.getByText(m["image_export.format.png.digital.scale"]())).toBeInTheDocument();
  });

  it("clicking a render mode's switcher item closes an open format settings panel (GitHub issue #1111)", () => {
    useMazeStore.setState({ activeRenderMode: "vector_by_walls", openExportFormatSettings: "png" });
    render(<ImageExportFeature onExportPng={() => Promise.resolve(null)} />);
    fireEvent.click(screen.getByRole("button", { name: m["image_export.mode.vector_by_walls.label"]() }));
    expect(useMazeStore.getState().openExportFormatSettings).toBeNull();
  });

  // GitHub issue #629 end-to-end: with both panels mounted, the PNG format settings panel (opened
  // later) sits on top; closing it via its own header ✕ must reveal the render-mode panel
  // underneath again, not leave the slot empty. Exercises `SidePanel`'s mount-order stack through
  // a real DOM close-button click, not just store-state assertions.
  it("closing a child format panel reveals the render-mode panel underneath", () => {
    useMazeStore.setState({ activeRenderMode: "vector_by_walls", openRenderModeSettings: "vector_by_walls" });
    render(<ImageExportFeature onExportPng={() => Promise.resolve(null)} />);

    act(() => openAsChild(() => useMazeStore.getState().setOpenExportFormatSettings("png")));
    const wallsBackground = screen.getByText(m["image_export.vector_by_walls.section_background"]());
    expect(screen.getByText(m["image_export.format.png.digital.scale"]())).toBeVisible();
    expect(wallsBackground).not.toBeVisible();

    // Close via the PNG panel's own header ✕ button, same as a real user closing the top panel —
    // not by calling `setOpenExportFormatSettings` directly. Both `SidePanel`s share the same
    // portal slot and render in mount order, so the PNG panel (opened after the render-mode one)
    // is the last one in the DOM; its close button is the last accessible "Close" action.
    const closeButtons = screen.getAllByRole("button", { name: "Close" }).filter((btn) => btn.querySelector("svg.lucide-x"));
    fireEvent.click(closeButtons[closeButtons.length - 1]);

    expect(screen.queryByText(m["image_export.format.png.digital.scale"]())).not.toBeInTheDocument();
    expect(wallsBackground).toBeVisible();
  });

  // GitHub issue #629 follow-up: the PNG format panel's on-canvas frame overlay must know when
  // it's covered by another SidePanel (e.g. the color picker), not just when it's closed — driven
  // by `SidePanel.onTopChange` into `exportFormatSettingsCovered`.
  it("marks exportFormatSettingsCovered while another SidePanel opens on top of the PNG panel", () => {
    useMazeStore.setState({ activeRenderMode: "vector_by_walls", openExportFormatSettings: "png" });
    const { rerender } = render(<ImageExportFeature onExportPng={() => Promise.resolve(null)} />);
    expect(useMazeStore.getState().exportFormatSettingsCovered).toBe(false);

    rerender(
      <>
        <ImageExportFeature onExportPng={() => Promise.resolve(null)} />
        <SidePanel title="Overlay" onClose={() => {}} overlay>overlay content</SidePanel>
      </>,
    );
    expect(useMazeStore.getState().exportFormatSettingsCovered).toBe(true);

    rerender(<ImageExportFeature onExportPng={() => Promise.resolve(null)} />);
    expect(useMazeStore.getState().exportFormatSettingsCovered).toBe(false);
  });

  describe("renderer settings dialog (GitHub issue #1096)", () => {
    const gearName = () => m["image_export.vector_by_walls.section_settings"]();
    const dialogTitle = () => screen.queryByText(m["image_export.settings_dialog.section_links"]());

    function openDialog(resetAction = vi.fn()) {
      useMazeStore.setState({ activeRenderMode: "vector_by_walls", openRenderModeSettings: "vector_by_walls", resetVectorByWallsSettings: resetAction });
      render(<ImageExportFeature onExportPng={() => Promise.resolve(null)} />);
      expect(dialogTitle()).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: gearName() }));
      expect(dialogTitle()).toBeInTheDocument();
      return resetAction;
    }

    it("the panel header gear opens the dialog and closing the panel resets it", () => {
      openDialog();
      act(() => useMazeStore.getState().setOpenRenderModeSettings(null));
      act(() => useMazeStore.getState().setOpenRenderModeSettings("vector_by_walls"));
      expect(dialogTitle()).toBeNull();
    });

    it("the gear stays enabled inside a zone context", () => {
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

  describe("style preset load (GitHub issue #750)", () => {
    function pickPresetFile(content: unknown, container: HTMLElement) {
      const input = container.querySelector('input[name="visual-preset-file"]') as HTMLInputElement;
      const file = new File([JSON.stringify(content)], "style.mazestyle");
      fireEvent.change(input, { target: { files: [file] } });
    }

    it("applies a picked style preset", async () => {
      const preset = serializeVisualPreset({ ...useMazeStore.getState(), showColorWarnings: false });
      useMazeStore.setState({ showColorWarnings: true });
      const { container } = render(<ImageExportFeature onExportPng={() => Promise.resolve(null)} />);
      pickPresetFile(preset, container);
      await waitFor(() => expect(useMazeStore.getState().showColorWarnings).toBe(false));
      expect(errorCards()).toEqual([]);
    });

    it("raises a dedicated error toast and changes nothing when a project file is picked", async () => {
      useMazeStore.setState({ showColorWarnings: true });
      const { container } = render(<ImageExportFeature onExportPng={() => Promise.resolve(null)} />);
      pickPresetFile(serializeProject({ ...useMazeStore.getState(), showColorWarnings: false }), container);
      await waitFor(() => expect(errorCards()).toEqual(["visual_preset_load/image_export.visual_preset.load_error_project_file"]));
      expect(useMazeStore.getState().showColorWarnings).toBe(true);
    });

    it("raises a dedicated error toast when a quality preset is picked", async () => {
      const { container } = render(<ImageExportFeature onExportPng={() => Promise.resolve(null)} />);
      pickPresetFile(serializeQualityPreset(useMazeStore.getState()), container);
      await waitFor(() => expect(errorCards()).toEqual(["visual_preset_load/image_export.visual_preset.load_error_quality_preset"]));
    });

    it("raises an error toast with details and changes nothing for a malformed style preset", async () => {
      const preset = serializeVisualPreset({ ...useMazeStore.getState(), showColorWarnings: false });
      useMazeStore.setState({ showColorWarnings: true });
      const { container } = render(<ImageExportFeature onExportPng={() => Promise.resolve(null)} />);
      pickPresetFile({ ...preset, version: 999 }, container);
      await waitFor(() => expect(errorCards()).toEqual(["visual_preset_load/image_export.visual_preset.load_error"]));
      expect(errorDetails("image_export.visual_preset.load_error")).toBeTruthy();
      expect(useMazeStore.getState().showColorWarnings).toBe(true);
    });
  });
});

describe("ImageExportFeature auto compositions (GitHub issue #1106)", () => {
  const renderCard = () => render(<ImageExportFeature onExportPng={() => Promise.resolve(null)} />);
  const toggle = () => screen.getByRole("checkbox", { name: m["composition.auto_label"]() });

  it("disables the composition buttons while on, and enables them when off", () => {
    useMazeStore.setState({ ...defaultCompositionState(useMazeStore.getState().floors) });
    renderCard();
    const list = screen.getByRole("button", { name: m["composition.compositions_title"]() });
    expect((list as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: m["composition.title"]() }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(toggle());
    expect(useMazeStore.getState().autoCompositions).toBe(false);
    expect((screen.getByRole("button", { name: m["composition.title"]() }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("asks before replacing the user's compositions, and keeps them when cancelled", () => {
    useMazeStore.setState({ ...defaultCompositionState(), autoCompositions: false });
    useMazeStore.getState().addComposition();
    renderCard();
    fireEvent.click(toggle());
    expect(useMazeStore.getState().autoCompositions).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: m["common.cancel"]() }));
    expect(useMazeStore.getState().compositions).toHaveLength(2);
    fireEvent.click(toggle());
    fireEvent.click(screen.getByRole("button", { name: m["common.ok"]() }));
    expect(useMazeStore.getState().autoCompositions).toBe(true);
    expect(useMazeStore.getState().compositions).toHaveLength(useMazeStore.getState().floors.length);
  });

  it("explains auto compositions in a dialog opened by the info button", () => {
    renderCard();
    expect(screen.queryByText(m["composition.auto_info_p1"]())).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Info" }));
    expect(screen.getByText(m["composition.auto_info_p1"]())).toBeTruthy();
  });
});
