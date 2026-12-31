import { describe, it, expect, beforeEach } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import * as m from "~/paraglide/messages";

const { ExportWarningsCardSection } = await import("../components/features/ExportWarningsCardSection");
const { PrintExportSettingsPanel } = await import("../components/features/PrintExportSettingsPanel");
const { DigitalExportSettingsPanel } = await import("../components/features/DigitalExportSettingsPanel");
const { ImageExportFeature } = await import("../components/features/ImageExportFeature");
const { pngTextureLimitExcess } = await import("../components/features/usePngExportFit");
const { useMazeStore } = await import("../store/mazeStore");
const { DEFAULT_PNG_EXPORT_SETTINGS, DEFAULT_VECTOR_BY_WALLS_SETTINGS } = await import("../store/slices/imageExportSlice");
const { baseStoreState } = await import("./storeTestHelpers");
const { setDeviceMaxTextureSizeForTest } = await import("../domain/imageExport/textureLimit");

function setBaseState(overrides: Record<string, unknown> = {}) {
  useMazeStore.setState({
    ...baseStoreState(),
    activeRenderMode: "vector_by_walls",
    vectorByWallsSettings: DEFAULT_VECTOR_BY_WALLS_SETTINGS,
    pngExportSettings: DEFAULT_PNG_EXPORT_SETTINGS,
    nodes: [{ id: 0, x: 0, y: 0, i: 0 }, { id: 1, x: 1, y: 0, i: 0 }],
    ...overrides,
  });
}

beforeEach(() => {
  setBaseState();
  setDeviceMaxTextureSizeForTest(null);
});

function renderExpanded() {
  const view = render(<ExportWarningsCardSection />);
  fireEvent.click(screen.getByText(/^Warnings \(\d+\)$/));
  return view;
}

/** The Export card's warnings section (GitHub issue #1121): the PNG output warnings moved here from the PNG settings panel. */
describe("ExportWarningsCardSection", () => {
  it("is absent while no render mode is selected", () => {
    setBaseState({ activeRenderMode: null });
    render(<ExportWarningsCardSection />);
    expect(screen.queryByTestId("export-warnings")).not.toBeInTheDocument();
  });

  it("shows a digital overflow warning bubble when content exceeds a fixed canvas", () => {
    setBaseState({
      pngExportSettings: {
        ...DEFAULT_PNG_EXPORT_SETTINGS,
        digital: { scale: 8, canvasMode: "fixed_size", marginValue: 0, fixedWidth: 10, fixedHeight: 10 },
      },
    });
    renderExpanded();
    const bubbleText = m["image_export.format.png.warning_overflows_canvas"]();
    const matches = screen.getAllByText((_, el) => el?.tagName === "SPAN" && !!el.textContent?.startsWith(bubbleText));
    expect(matches.length).toBeGreaterThan(0);
  });

  it("does not show a digital overflow warning when content fits the fixed canvas", () => {
    setBaseState({
      pngExportSettings: {
        ...DEFAULT_PNG_EXPORT_SETTINGS,
        digital: { scale: 1, canvasMode: "fixed_size", marginValue: 0, fixedWidth: 5000, fixedHeight: 5000 },
      },
    });
    renderExpanded();
    const bubbleText = m["image_export.format.png.warning_overflows_canvas"]();
    expect(screen.queryByText((_, el) => !!el?.textContent?.startsWith(bubbleText))).not.toBeInTheDocument();
  });

  it("shows print margin-zone warning when scale is large", () => {
    setBaseState({
      pngExportSettings: {
        ...DEFAULT_PNG_EXPORT_SETTINGS,
        outputMode: "print",
        print: { ...DEFAULT_PNG_EXPORT_SETTINGS.print, scale: 1000, scaleAutoFit: false },
      },
    });
    renderExpanded();
    const bubbleText = m["image_export.format.png.warning_in_margin_zone"]();
    const matches = screen.getAllByText((_, el) => el?.tagName === "SPAN" && !!el.textContent?.startsWith(bubbleText));
    expect(matches.length).toBeGreaterThan(0);
  });

  it("warns about a too small side with the print-sizing dialog's warning (GitHub issue #1006)", () => {
    setBaseState({ pngExportSettings: { ...DEFAULT_PNG_EXPORT_SETTINGS, outputMode: "print" as const, print: { ...DEFAULT_PNG_EXPORT_SETTINGS.print, scale: 0.2 } } });
    renderExpanded();
    expect(screen.getByText(/may be hard to print and to solve|может быть трудно печатать/)).toBeInTheDocument();
  });

  it("one-shot auto-fit never leaves a spurious margin-zone warning", () => {
    setBaseState({
      pngExportSettings: {
        ...DEFAULT_PNG_EXPORT_SETTINGS,
        outputMode: "print",
        print: { ...DEFAULT_PNG_EXPORT_SETTINGS.print, scale: 1000, scaleAutoFit: false },
      },
    });
    render(<><PrintExportSettingsPanel /><ExportWarningsCardSection /></>);
    fireEvent.click(screen.getByRole("button", { name: m["image_export.format.png.print.scale_auto_fit"]() }));
    fireEvent.click(screen.getByText(/^Warnings \(\d+\)$/));
    const bubbleText = m["image_export.format.png.warning_in_margin_zone"]();
    expect(screen.queryByText((_, el) => !!el?.textContent?.startsWith(bubbleText))).not.toBeInTheDocument();
  });

  it("shows a texture limit error naming the size and the limit (GitHub issue #1150)", () => {
    setDeviceMaxTextureSizeForTest(4096);
    setBaseState({
      pngExportSettings: {
        ...DEFAULT_PNG_EXPORT_SETTINGS,
        digital: { scale: 8, canvasMode: "fixed_size", marginValue: 0, fixedWidth: 4096, fixedHeight: 2048 },
      },
    });
    renderExpanded();
    expect(screen.getByText(m["image_export.format.png.error_texture_limit"]())).toBeInTheDocument();
  });

  it("shows no texture limit error while the output fits", () => {
    setDeviceMaxTextureSizeForTest(4096);
    setBaseState({
      pngExportSettings: {
        ...DEFAULT_PNG_EXPORT_SETTINGS,
        digital: { scale: 1, canvasMode: "fixed_size", marginValue: 0, fixedWidth: 4096, fixedHeight: 2048 },
      },
    });
    renderExpanded();
    expect(screen.queryByText(m["image_export.format.png.error_texture_limit"]())).not.toBeInTheDocument();
  });

  it("shows the texture limit error in the digital panel too (GitHub issue #1150)", () => {
    setDeviceMaxTextureSizeForTest(4096);
    setBaseState({
      pngExportSettings: {
        ...DEFAULT_PNG_EXPORT_SETTINGS,
        digital: { scale: 8, canvasMode: "fixed_size", marginValue: 0, fixedWidth: 4096, fixedHeight: 2048 },
      },
    });
    render(<DigitalExportSettingsPanel />);
    expect(screen.getByText(m["image_export.format.png.error_texture_limit"]())).toBeInTheDocument();
  });

  it("shows the texture limit error in the print panel too (GitHub issue #1150)", () => {
    setDeviceMaxTextureSizeForTest(100);
    setBaseState({ pngExportSettings: { ...DEFAULT_PNG_EXPORT_SETTINGS, outputMode: "print" as const } });
    render(<PrintExportSettingsPanel />);
    expect(screen.getByText(m["image_export.format.png.error_texture_limit"]())).toBeInTheDocument();
  });

  it("locks the export button while the output exceeds the texture limit and unlocks it once it fits (GitHub issue #1150)", () => {
    const fixed = (quality: 1 | 8) => ({
      pngExportSettings: {
        ...DEFAULT_PNG_EXPORT_SETTINGS,
        digital: { scale: quality, canvasMode: "fixed_size" as const, marginValue: 0, fixedWidth: 4096, fixedHeight: 2048 },
      },
    });
    setDeviceMaxTextureSizeForTest(4096);
    setBaseState(fixed(8));
    render(<ImageExportFeature onExportPng={async () => null} />);
    const exportButton = () => screen.getByRole("button", { name: m["image_export.format.png.label"]() });
    expect(exportButton()).toBeDisabled();
    act(() => setBaseState(fixed(1)));
    expect(exportButton()).toBeEnabled();
  });

  it("measures print by the sheet and digital by the canvas", () => {
    setDeviceMaxTextureSizeForTest(1000);
    const sheet = { sheetWidthPx: 2000, sheetHeightPx: 500 };
    expect(pngTextureLimitExcess("print", { width: 10, height: 10 }, sheet)).toEqual({ width: 2000, height: 500, limit: 1000 });
    expect(pngTextureLimitExcess("digital", { width: 10, height: 10 }, sheet)).toBeNull();
    expect(pngTextureLimitExcess("digital", null, null)).toBeNull();
  });
});
