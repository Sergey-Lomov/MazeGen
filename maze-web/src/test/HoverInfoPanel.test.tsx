import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import { HoverInfoPanel } from "../components/HoverInfoPanel";
import type { MazeScene } from "../pixi/MazeScene";
import { useMazeStore } from "../store/mazeStore";
import { exportModePanelStacks } from "./panelKit";

function scene(): MazeScene {
  return {
    setHoverListener: vi.fn(),
    setViewportScaleListener: vi.fn((listener: ((scale: number) => void) | null) => listener?.(1.5)),
    setFieldSizeListener: vi.fn(),
    resetZoomToOne: vi.fn(),
  } as unknown as MazeScene;
}

const initial = useMazeStore.getState();

afterEach(() => {
  cleanup();
  act(() => useMazeStore.setState({
    openCard: "basic_config",
    panelStacks: initial.panelStacks,
    overlays: initial.overlays,
    pngExportSettings: initial.pngExportSettings,
  }));
});

/** `panelOpen: false` leaves the mode panel out of the stack; `covered: true` puts an overlay panel over it. */
function setExport(outputMode: "print" | "digital", { panelOpen = true, covered = false }: { panelOpen?: boolean; covered?: boolean } = {}) {
  act(() => useMazeStore.setState({
    openCard: "image_export",
    panelStacks: exportModePanelStacks(panelOpen ? outputMode : null),
    overlays: covered ? [{ uid: "test-overlay", feature: "image_export" }] : [],
    pngExportSettings: { ...initial.pngExportSettings, outputMode },
  }));
}

describe("HoverInfoPanel", () => {
  it("hides the viewport zoom indicator while the print sheet is shown", () => {
    setExport("print");
    render(<HoverInfoPanel scene={scene()} />);
    expect(screen.queryByLabelText("Reset zoom to 100%")).toBeNull();
    expect(screen.queryByText("150%")).toBeNull();
  });

  it("shows the indicator in digital export mode", () => {
    setExport("digital");
    render(<HoverInfoPanel scene={scene()} />);
    expect(screen.getByLabelText("Reset zoom to 100%")).toHaveTextContent("150%");
  });

  it("shows the indicator in print mode when no settings panel is open", () => {
    setExport("print", { panelOpen: false });
    render(<HoverInfoPanel scene={scene()} />);
    expect(screen.getByLabelText("Reset zoom to 100%")).toHaveTextContent("150%");
  });

  it("shows the indicator in print mode when the settings panel is covered", () => {
    setExport("print", { covered: true });
    render(<HoverInfoPanel scene={scene()} />);
    expect(screen.getByLabelText("Reset zoom to 100%")).toHaveTextContent("150%");
  });

  it("shows the viewport zoom indicator outside image export mode", () => {
    act(() => useMazeStore.setState({ openCard: "generation" }));
    render(<HoverInfoPanel scene={scene()} />);
    expect(screen.getByLabelText("Reset zoom to 100%")).toHaveTextContent("150%");
  });
});
