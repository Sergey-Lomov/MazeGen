import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { ImageExportFeature } from "../components/features/ImageExportFeature";
import { SidePanel } from "../components/SidePanel";
import { useMazeStore } from "../store/mazeStore";
import { defaultCompositionState } from "../store/slices/compositionSlice";
import { baseStoreState } from "./storeTestHelpers";
import * as m from "~/paraglide/messages";
import { DEFAULT_PNG_EXPORT_SETTINGS } from "../store/slices/imageExportSlice";
import { resetNotifications } from "../notifications/notificationStore";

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
  // `openExportModeSettings` reset alongside the render-mode fields, so a test that opens a panel never leaks it.
  useMazeStore.setState({
    ...baseStoreState(), activeRenderMode: null, openRenderModeSettings: null, openExportModeSettings: null,
    exportModeSettingsCovered: false, pngExportSettings: DEFAULT_PNG_EXPORT_SETTINGS,
  });
});

describe("ImageExportFeature", () => {
  it("export format's button is disabled when no render mode is active", () => {
    render(<ImageExportFeature onExportPng={() => Promise.resolve(null)} />);
    const btn = screen.getByRole("button", { name: m["image_export.format.png.label"]() });
    expect(btn).toBeDisabled();
  });

  it("places the output mode buttons above the export action", () => {
    render(<ImageExportFeature onExportPng={() => Promise.resolve(null)} />);
    const settings = screen.getByRole("button", { name: m["image_export.format.png.mode.print"]() });
    const exportButton = screen.getByRole("button", { name: m["image_export.format.png.label"]() });
    expect(settings.compareDocumentPosition(exportButton) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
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

  it("marks the current output mode as selected", () => {
    render(<ImageExportFeature onExportPng={() => Promise.resolve(null)} />);
    const digital = screen.getByRole("button", { name: m["image_export.format.png.mode.digital"]() });
    const print = screen.getByRole("button", { name: m["image_export.format.png.mode.print"]() });
    expect(useMazeStore.getState().pngExportSettings.outputMode).toBe("digital");
    fireEvent.click(print);
    expect(useMazeStore.getState().pngExportSettings.outputMode).toBe("print");
    expect(digital.className).not.toBe(print.className);
  });

  it("opens the saved mode's settings panel together with the card", () => {
    render(<ImageExportFeature onExportPng={() => Promise.resolve(null)} />);
    expect(useMazeStore.getState().openExportModeSettings).toBe("digital");
    expect(screen.getByText(m["image_export.format.png.digital.canvas"]())).toBeInTheDocument();
  });

  it("opens print when the print settings were already tuned", () => {
    useMazeStore.setState({
      pngExportSettings: { ...DEFAULT_PNG_EXPORT_SETTINGS, print: { ...DEFAULT_PNG_EXPORT_SETTINGS.print, scale: 3.3 } },
    });
    render(<ImageExportFeature onExportPng={() => Promise.resolve(null)} />);
    expect(useMazeStore.getState().pngExportSettings.outputMode).toBe("print");
    expect(useMazeStore.getState().openExportModeSettings).toBe("print");
  });

  it("clicking a mode selects it and opens its settings panel in place of the other one", () => {
    render(<ImageExportFeature onExportPng={() => Promise.resolve(null)} />);
    fireEvent.click(screen.getByRole("button", { name: m["image_export.format.png.mode.digital"]() }));
    expect(useMazeStore.getState().openExportModeSettings).toBe("digital");
    expect(screen.getByText(m["image_export.format.png.digital.canvas"]())).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: m["image_export.format.png.mode.print"]() }));
    expect(useMazeStore.getState().pngExportSettings.outputMode).toBe("print");
    expect(useMazeStore.getState().openExportModeSettings).toBe("print");
    expect(screen.getByText(m["image_export.format.png.print.density"]())).toBeInTheDocument();
    expect(screen.queryByText(m["image_export.format.png.digital.canvas"]())).toBeNull();
  });

  // GitHub issue #629 follow-up: the export mode panel's on-canvas frame overlay must know when
  // it's covered by another SidePanel (e.g. the color picker), not just when it's closed — driven
  // by `SidePanel.onTopChange` into `exportModeSettingsCovered`.
  it("marks exportModeSettingsCovered while another SidePanel opens on top of the export mode panel", () => {
    useMazeStore.setState({ activeRenderMode: "vector_by_walls", openExportModeSettings: "digital" });
    const { rerender } = render(<ImageExportFeature onExportPng={() => Promise.resolve(null)} />);
    expect(useMazeStore.getState().exportModeSettingsCovered).toBe(false);

    rerender(
      <>
        <ImageExportFeature onExportPng={() => Promise.resolve(null)} />
        <SidePanel title="Overlay" onClose={() => {}} overlay>overlay content</SidePanel>
      </>,
    );
    expect(useMazeStore.getState().exportModeSettingsCovered).toBe(true);

    rerender(<ImageExportFeature onExportPng={() => Promise.resolve(null)} />);
    expect(useMazeStore.getState().exportModeSettingsCovered).toBe(false);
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
