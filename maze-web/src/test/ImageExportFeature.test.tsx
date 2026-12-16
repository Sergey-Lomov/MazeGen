import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { ImageExportFeature } from "../components/features/ImageExportFeature";
import { SidePanel } from "../components/SidePanel";
import { useMazeStore } from "../store/mazeStore";
import { baseStoreState } from "./storeTestHelpers";
import * as m from "~/paraglide/messages";
import { DEFAULT_PNG_EXPORT_SETTINGS } from "../store/slices/imageExportSlice";
import { resetNotifications, useNotificationStore } from "../notifications/notificationStore";
import { notificationMessage } from "../notifications/notificationRegistry";
import { downloadPngExport } from "../components/features/pngExport";
import { IMAGE_EXPORT_CODES } from "../notifications/imageExportNotifications";

const getErrorCards = () => useNotificationStore.getState().errors;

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
vi.mock("../components/features/pngExport", () => ({ downloadPngExport: vi.fn() }));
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

  it("shows the progress dialog before the export starts and keeps it until the export ends (GitHub issue #1131)", async () => {
    useMazeStore.setState({ activeRenderMode: "vector_by_walls" });
    let finish!: (blob: Blob | null) => void;
    const onExportPng = vi.fn(() => new Promise<Blob | null>((resolve) => { finish = resolve; }));
    render(<ImageExportFeature onExportPng={onExportPng} />);
    fireEvent.click(screen.getByRole("button", { name: m["image_export.format.png.label"]() }));
    fireEvent.click(screen.getByRole("button", { name: m["file_name.save"]() }));
    // Painted already when the export starts.
    expect(screen.getByRole("dialog", { name: m["image_export.progress_title"]() })).toBeInTheDocument();
    await waitFor(() => expect(onExportPng).toHaveBeenCalled());
    expect(screen.getByRole("dialog", { name: m["image_export.progress_title"]() })).toBeInTheDocument();
    finish(null);
    await waitFor(() => expect(screen.queryByRole("dialog", { name: m["image_export.progress_title"]() })).not.toBeInTheDocument(), { timeout: 3000 });
  });

  it("reports a thrown export as an error toast and dismisses the progress dialog (GitHub issue #1146)", async () => {
    useMazeStore.setState({ activeRenderMode: "vector_by_walls" });
    const onExportPng = vi.fn(() => Promise.reject(new Error("texture too large")));
    render(<ImageExportFeature onExportPng={onExportPng} />);
    fireEvent.click(screen.getByRole("button", { name: m["image_export.format.png.label"]() }));
    fireEvent.click(screen.getByRole("button", { name: m["file_name.save"]() }));
    await waitFor(() => expect(getErrorCards().map((c) => c.code)).toEqual([IMAGE_EXPORT_CODES.failed]), { timeout: 3000 });
    expect(getErrorCards()[0].occurrences[0].details).toBe("texture too large");
    await waitFor(() => expect(screen.queryByRole("dialog", { name: m["image_export.progress_title"]() })).not.toBeInTheDocument(), { timeout: 3000 });
  });

  it("reports an export that produced no blob as an error toast (GitHub issue #1146)", async () => {
    useMazeStore.setState({ activeRenderMode: "vector_by_walls" });
    render(<ImageExportFeature onExportPng={() => Promise.resolve(null)} />);
    fireEvent.click(screen.getByRole("button", { name: m["image_export.format.png.label"]() }));
    fireEvent.click(screen.getByRole("button", { name: m["file_name.save"]() }));
    await waitFor(() => expect(getErrorCards().map((c) => c.code)).toEqual([IMAGE_EXPORT_CODES.empty]), { timeout: 3000 });
  });

  it("raises no toast when the export yields a file (GitHub issue #1146)", async () => {
    useMazeStore.setState({ activeRenderMode: "vector_by_walls" });
    const onExportPng = vi.fn(() => Promise.resolve(new Blob(["png"], { type: "image/png" })));
    render(<ImageExportFeature onExportPng={onExportPng} />);
    fireEvent.click(screen.getByRole("button", { name: m["image_export.format.png.label"]() }));
    fireEvent.click(screen.getByRole("button", { name: m["file_name.save"]() }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: m["image_export.progress_title"]() })).not.toBeInTheDocument(), { timeout: 3000 });
    expect(downloadPngExport).toHaveBeenCalled();
    expect(getErrorCards()).toEqual([]);
  });

  it("the failure codes resolve to localized text, not the raw code (GitHub issue #1146)", () => {
    expect(notificationMessage(IMAGE_EXPORT_CODES.failed, {})).toBe(m["image_export.failed"]());
    expect(notificationMessage(IMAGE_EXPORT_CODES.empty, {})).toBe(m["image_export.empty"]());
  });

  it("ignores a second confirm while an export runs and raises no toast for it (GitHub issue #1146)", async () => {
    useMazeStore.setState({ activeRenderMode: "vector_by_walls" });
    let finish!: (blob: Blob | null) => void;
    const onExportPng = vi.fn(() => new Promise<Blob | null>((resolve) => { finish = resolve; }));
    render(<ImageExportFeature onExportPng={onExportPng} />);
    const confirm = () => {
      fireEvent.click(screen.getByRole("button", { name: m["image_export.format.png.label"]() }));
      fireEvent.click(screen.getByRole("button", { name: m["file_name.save"]() }));
    };
    confirm();
    await waitFor(() => expect(onExportPng).toHaveBeenCalledTimes(1));
    confirm();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(onExportPng).toHaveBeenCalledTimes(1);
    expect(getErrorCards()).toEqual([]);
    finish(null);
    await waitFor(() => expect(getErrorCards().map((c) => c.code)).toEqual([IMAGE_EXPORT_CODES.empty]), { timeout: 3000 });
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
