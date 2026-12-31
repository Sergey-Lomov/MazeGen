import { describe, it, expect, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import * as m from "~/paraglide/messages";

const { DigitalExportSettingsPanel } = await import("../components/features/DigitalExportSettingsPanel");
const { useMazeStore } = await import("../store/mazeStore");
const { DEFAULT_PNG_EXPORT_SETTINGS, DEFAULT_VECTOR_BY_WALLS_SETTINGS } = await import("../store/slices/imageExportSlice");
const { baseStoreState } = await import("./storeTestHelpers");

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
});

describe("DigitalExportSettingsPanel", () => {
  it("defaults to digital mode with a one-cell margin", () => {
    render(<DigitalExportSettingsPanel />);
    expect(screen.getByText(m["image_export.format.png.digital.quality"]())).toBeInTheDocument();
    expect(screen.getByText(m["image_export.format.png.digital.margin"]())).toBeInTheDocument();
    expect(useMazeStore.getState().pngExportSettings.digital).toMatchObject({ canvasMode: "margin_cells", marginValue: 1 });
    expect(screen.queryByText(m["image_export.format.png.digital.width"]())).not.toBeInTheDocument();
  });

  it("offers only the fixed qualities x1/x2/x4/x8, writes the picked one and explains it in an info modal", () => {
    render(<DigitalExportSettingsPanel />);
    const select = screen.getByDisplayValue("x4") as HTMLSelectElement;
    expect(Array.from(select.options).map((o) => o.text)).toEqual(["x1", "x2", "x4", "x8"]);

    fireEvent.change(select, { target: { value: "8" } });
    expect(useMazeStore.getState().pngExportSettings.digital.scale).toBe(8);

    fireEvent.click(screen.getByRole("button", { name: /info/i }));
    expect(screen.getByText(m["image_export.format.png.digital.quality_info"]())).toBeInTheDocument();
  });

  it("shows margin input only for margin_px/margin_cells canvas modes, and sets default margin value on switch", () => {
    render(<DigitalExportSettingsPanel />);
    const select = screen.getByDisplayValue(m["image_export.format.png.digital.canvas_margin_cells"]()) as HTMLSelectElement;
    fireEvent.change(select, { target: { value: "margin_px" } });
    expect(useMazeStore.getState().pngExportSettings.digital.marginValue).toBe(20);
    expect(screen.getByText(m["image_export.format.png.digital.margin"]())).toBeInTheDocument();

    fireEvent.change(select, { target: { value: "margin_cells" } });
    expect(useMazeStore.getState().pngExportSettings.digital.marginValue).toBe(1);
  });

  it("shows fixed width/height inputs only for fixed_size canvas mode", () => {
    render(<DigitalExportSettingsPanel />);
    const select = screen.getByDisplayValue(m["image_export.format.png.digital.canvas_margin_cells"]()) as HTMLSelectElement;
    fireEvent.change(select, { target: { value: "fixed_size" } });
    expect(screen.getByText(m["image_export.format.png.digital.width"]())).toBeInTheDocument();
    expect(screen.getByText(m["image_export.format.png.digital.height"]())).toBeInTheDocument();
  });

  it("keeps empty digital fields out of the store and clamps negative values on blur", () => {
    render(<DigitalExportSettingsPanel />);
    const select = screen.getByDisplayValue(m["image_export.format.png.digital.canvas_margin_cells"]()) as HTMLSelectElement;
    fireEvent.change(select, { target: { value: "margin_px" } });
    const input = screen.getByDisplayValue("20") as HTMLInputElement;

    fireEvent.change(input, { target: { value: "" } });
    expect(useMazeStore.getState().pngExportSettings.digital.marginValue).toBe(20);
    fireEvent.change(input, { target: { value: "-5" } });
    fireEvent.blur(input);
    expect(useMazeStore.getState().pngExportSettings.digital.marginValue).toBe(0);
    expect(screen.getByTestId("field-hint")).toHaveTextContent(
      m["input_hint.clamped_min_only"]({ min: "0" }),
    );
  });

  it("shows a result-info section (image size + cell size) below a divider in digital mode", () => {
    render(<DigitalExportSettingsPanel />);
    const imageSizeMatch = screen.getAllByText((_, el) => !!el?.textContent?.includes("Image size"));
    expect(imageSizeMatch.length).toBeGreaterThan(0);
    const cellSizeMatch = screen.getAllByText((_, el) => !!el?.textContent?.includes("Cell size"));
    expect(cellSizeMatch.length).toBeGreaterThan(0);
  });

});
