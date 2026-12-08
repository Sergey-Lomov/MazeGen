import { describe, it, expect, beforeEach } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import * as m from "~/paraglide/messages";

const { PrintExportSettingsPanel } = await import("../components/features/PrintExportSettingsPanel");
const { useMazeStore } = await import("../store/mazeStore");
const { DEFAULT_PNG_EXPORT_SETTINGS, DEFAULT_VECTOR_BY_WALLS_SETTINGS } = await import("../store/slices/imageExportSlice");
const { baseStoreState } = await import("./storeTestHelpers");
const { fieldOf } = await import("./fieldConfigFixtures");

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

function getPrintScaleAction(): HTMLButtonElement {
  const title = m["image_export.format.png.print.scale_auto_fit"]();
  return screen.getByRole("button", { name: title });
}

describe("PrintExportSettingsPanel", () => {
  it("provides the shared bounded scale slider and click-to-edit print scale", () => {
    setBaseState({ pngExportSettings: { ...DEFAULT_PNG_EXPORT_SETTINGS, outputMode: "print" } });
    render(<PrintExportSettingsPanel />);

    const slider = screen.getByRole("slider");
    expect(slider).toHaveAttribute("min", "1");
    expect(slider).toHaveAttribute("max", "8");
    expect(slider).toHaveAttribute("step", "0.1");
    fireEvent.click(screen.getByRole("button", { name: m["common.exact_input"]() }));
    const input = screen.getByRole("spinbutton", { name: m["image_export.format.png.digital.scale"]() });
    expect(input).toHaveAttribute("min", "0.11");
    expect(input).not.toHaveAttribute("max");
    expect(document.body).toHaveTextContent(m["image_export.format.png.print.canvas_navigation_hint"]());
  });

  it("places the print scale row after positioning", () => {
    setBaseState({ pngExportSettings: { ...DEFAULT_PNG_EXPORT_SETTINGS, outputMode: "print" } });
    render(<PrintExportSettingsPanel />);

    const positionRow = screen.getByText(m["image_export.format.png.print.anchor"]()).parentElement!;
    const scaleRow = screen.getByRole("slider").parentElement!.parentElement!;
    expect(positionRow.compareDocumentPosition(scaleRow) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("clamps the exact scale input above 0.1", () => {
    setBaseState({ pngExportSettings: { ...DEFAULT_PNG_EXPORT_SETTINGS, outputMode: "print" } });
    render(<PrintExportSettingsPanel />);

    fireEvent.click(screen.getByRole("button", { name: m["common.exact_input"]() }));
    const input = screen.getByRole("spinbutton", { name: m["image_export.format.png.digital.scale"]() });
    fireEvent.change(input, { target: { value: "0.1" } });
    fireEvent.blur(input);
    expect(useMazeStore.getState().pngExportSettings.print.scale).toBe(0.11);
  });

  it("keeps print scale edits manual", () => {
    setBaseState({
      pngExportSettings: {
        ...DEFAULT_PNG_EXPORT_SETTINGS,
        outputMode: "print",
        print: { ...DEFAULT_PNG_EXPORT_SETTINGS.print, scaleAutoFit: false },
      },
    });
    render(<PrintExportSettingsPanel />);

    fireEvent.change(screen.getByRole("slider"), { target: { value: "2" } });
    expect(useMazeStore.getState().pngExportSettings.print).toMatchObject({ scale: 2, scaleAutoFit: false });
  });

  it("performs print auto-fit once without enabling a persistent mode", () => {
    setBaseState({
      pngExportSettings: {
        ...DEFAULT_PNG_EXPORT_SETTINGS,
        outputMode: "print",
        print: { ...DEFAULT_PNG_EXPORT_SETTINGS.print, scale: 7, scaleAutoFit: false },
      },
    });
    render(<PrintExportSettingsPanel />);

    const button = getPrintScaleAction();
    expect(button).toHaveStyle("aspect-ratio: 1 / 1");
    fireEvent.click(button);
    const fittedScale = useMazeStore.getState().pngExportSettings.print.scale;
    expect(fittedScale).not.toBe(7);
    expect(useMazeStore.getState().pngExportSettings.print.scaleAutoFit).toBe(false);

    useMazeStore.getState().setPrintPaperSize("a3");
    expect(useMazeStore.getState().pngExportSettings.print.scale).toBe(fittedScale);
  });

  it("width/height mm inputs are disabled unless paper size is custom", () => {
    setBaseState({ pngExportSettings: { ...DEFAULT_PNG_EXPORT_SETTINGS, outputMode: "print" } });
    render(<PrintExportSettingsPanel />);
    const widthInput = screen.getByDisplayValue("210") as HTMLInputElement;
    expect(widthInput).toBeDisabled();
  });

  it("width/height mm inputs are editable when paper size is custom", () => {
    setBaseState({
      pngExportSettings: {
        ...DEFAULT_PNG_EXPORT_SETTINGS,
        outputMode: "print",
        print: { ...DEFAULT_PNG_EXPORT_SETTINGS.print, paperSize: "custom" },
      },
    });
    render(<PrintExportSettingsPanel />);
    const widthInput = screen.getByDisplayValue("210") as HTMLInputElement;
    expect(widthInput).not.toBeDisabled();
  });

  it("paper size select displays 'Custom' label, not a separator, once 'custom' is actually selected", () => {
    setBaseState({
      pngExportSettings: {
        ...DEFAULT_PNG_EXPORT_SETTINGS,
        outputMode: "print",
        print: { ...DEFAULT_PNG_EXPORT_SETTINGS.print, paperSize: "custom" },
      },
    });
    render(<PrintExportSettingsPanel />);
    const select = screen.getByDisplayValue(m["image_export.format.png.print.paper_custom"]()) as HTMLSelectElement;
    expect(select.value).toBe("custom");
  });

  it("keeps the current Custom print anchor readable while preventing it as a new choice", () => {
    setBaseState({
      pngExportSettings: {
        ...DEFAULT_PNG_EXPORT_SETTINGS,
        outputMode: "print",
        print: { ...DEFAULT_PNG_EXPORT_SETTINGS.print, anchor: "custom" },
      },
    });
    render(<PrintExportSettingsPanel />);

    const select = screen.getByText(m["image_export.format.png.print.anchor"]()).parentElement!.querySelector("select") as HTMLSelectElement;
    const custom = Array.from(select.options).find((option) => option.value === "custom");
    expect(custom).toBeDefined();
    expect(custom).not.toBeDisabled();
  });

  it("lists the cell sizes of the tessellation as a per-type table in print mode, rescaled with the print scale (GitHub issue #1006)", () => {
    const withScale = (scale: number) => ({
      pngExportSettings: { ...DEFAULT_PNG_EXPORT_SETTINGS, outputMode: "print" as const, print: { ...DEFAULT_PNG_EXPORT_SETTINGS.print, scale } },
    });
    setBaseState(withScale(1));
    render(<PrintExportSettingsPanel />);
    expect(screen.getByText(m["field.print_sizing.cell_sizes_title"]())).toBeInTheDocument();
    const diameterOf = () => Number(/(\d+(?:\.\d+)?) /.exec(screen.getByTitle(/^(Diameter|Диаметр) /).getAttribute("title")!.replace(/^\S+ /, ""))![1]);
    expect(screen.getByTitle(/^(Side|Сторона) /)).toBeInTheDocument();
    const before = diameterOf();
    expect(before).toBeGreaterThan(0);
    act(() => useMazeStore.setState(withScale(2)));
    expect(diameterOf()).toBeCloseTo(before * 2, 0);
  });

  it("reports the ring thickness instead of the cell size and minimum side for a radial field (GitHub issue #1002)", () => {
    setBaseState({
      pngExportSettings: { ...DEFAULT_PNG_EXPORT_SETTINGS, outputMode: "print", print: { ...DEFAULT_PNG_EXPORT_SETTINGS.print, scale: 0.1 } },
      activeFieldConfig: fieldOf("radial", { shape: "circle", radius: 4 }),
    });
    render(<PrintExportSettingsPanel />);
    expect(screen.getByText(/Ring thickness: /)).toBeInTheDocument();
    expect(screen.getByText(/thickness of a ring|толщина кольца/)).toBeInTheDocument();
  });

  it("reports the average cell size instead of the cell size and minimum side for a Voronoi field (GitHub issue #1002)", () => {
    setBaseState({
      pngExportSettings: { ...DEFAULT_PNG_EXPORT_SETTINGS, outputMode: "print", print: { ...DEFAULT_PNG_EXPORT_SETTINGS.print, scale: 0.1 } },
      activeFieldConfig: fieldOf("voronoi", { shape: "circle", radius: 4 }),
    });
    render(<PrintExportSettingsPanel />);
    expect(screen.getByText(/Average cell size: /)).toBeInTheDocument();
    expect(screen.getByText(/differ in size and shape/)).toBeInTheDocument();
  });
});
