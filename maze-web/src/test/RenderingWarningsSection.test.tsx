import { describe, it, expect, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { RenderingWarningsSection } from "../components/features/RenderingWarningsSection";
import { useMazeStore } from "../store/mazeStore";
import { DEFAULT_VECTOR_BY_WALLS_SETTINGS } from "../store/slices/imageExportSlice";
import { baseStoreState } from "./storeTestHelpers";
import * as m from "~/paraglide/messages";

beforeEach(() => {
  useMazeStore.setState({
    ...baseStoreState(),
    activeRenderMode: "vector_by_walls",
    vectorByWallsSettings: DEFAULT_VECTOR_BY_WALLS_SETTINGS,
    nodes: [{ id: 0, x: 0, y: 0, i: 0 }, { id: 1, x: 1, y: 0, i: 0 }],
    edges: [{ from: 0, to: 1, kind: "basic" as const }],
  });
});

/** The Rendering card's warnings section (GitHub issue #1121): the warnings of the active render mode's parameters. */
describe("RenderingWarningsSection", () => {
  it("is absent while no render mode is selected", () => {
    useMazeStore.setState({ activeRenderMode: null });
    render(<RenderingWarningsSection />);
    expect(screen.queryByTestId("rendering-warnings")).not.toBeInTheDocument();
  });

  it("toggles persisted color-warning visibility", () => {
    useMazeStore.setState({ showColorWarnings: true });
    render(<RenderingWarningsSection />);
    fireEvent.click(screen.getByText(m["image_export.vector_by_walls.section_warnings"]({ count: "0" })));

    const label = screen.getByText(m["image_export.warning.show_color_warnings"]());
    const checkbox = label.parentElement!.parentElement!.querySelector('input[type="checkbox"]') as HTMLInputElement;
    expect(checkbox.checked).toBe(true);
    fireEvent.click(checkbox);
    expect(useMazeStore.getState().showColorWarnings).toBe(false);
    expect(useMazeStore.getState().hoveredExportWarningKey).toBeNull();
  });

  // A one-way teleport with border width 0 -- its exit endpoint (node 1) draws with a
  // floor-colored fill (see `resolvePointFillState`), so it's invisible with no border.
  const teleportMaze = () =>
    useMazeStore.setState({
      nodes: [{ id: 0, x: 0, y: 0, i: 0 }, { id: 1, x: 3, y: 3, i: 0 }],
      edges: [{ from: 0, to: 1, kind: "teleport" as const }],
      vectorByWallsSettings: {
        ...DEFAULT_VECTOR_BY_WALLS_SETTINGS,
        startOpening: { mode: "none", pattern: "triangle", color: 0, geometry: { triangle: { size: 12 }, chevron: { size: 12, thickness: 4 }, arrow: { length: 12, headWidth: 3, thickness: 4 } }, gapWidth: 3, join: "round" }, finishOpening: { mode: "none", pattern: "triangle", color: 0, geometry: { triangle: { size: 12 }, chevron: { size: 12, thickness: 4 }, arrow: { length: 12, headWidth: 3, thickness: 4 } }, gapWidth: 3, join: "round" },
        teleportMarker: { ...DEFAULT_VECTOR_BY_WALLS_SETTINGS.teleportMarker, borderWidth: 0, fillColor: 0xffffff },
        teleportConnectorColor: 0xffffff,
      },
    });

  it("shows the section with a zero count when there are no warnings", () => {
    render(<RenderingWarningsSection />);
    expect(screen.getByText(m["image_export.vector_by_walls.section_warnings"]({ count: "0" }))).toBeInTheDocument();
  });

  it("shows the section header with a warning count, collapsed by default", () => {
    teleportMaze();
    render(<RenderingWarningsSection />);
    expect(screen.getByText(m["image_export.vector_by_walls.section_warnings"]({ count: "1" }))).toBeInTheDocument();
    expect(screen.queryByText(m["image_export.vector_by_walls.warning_teleport_marker_invisible"]())).not.toBeInTheDocument();
  });

  it("expands to show one bubble per warning", () => {
    teleportMaze();
    render(<RenderingWarningsSection />);
    fireEvent.click(screen.getByText(m["image_export.vector_by_walls.section_warnings"]({ count: "1" })));
    expect(screen.getByText(m["image_export.vector_by_walls.warning_teleport_marker_invisible"]())).toBeInTheDocument();
  });

  it("clicking a warning bubble opens a modal with its description", () => {
    teleportMaze();
    render(<RenderingWarningsSection />);
    fireEvent.click(screen.getByText(m["image_export.vector_by_walls.section_warnings"]({ count: "1" })));
    fireEvent.click(screen.getByText(m["image_export.vector_by_walls.warning_teleport_marker_invisible"]()));
    expect(screen.getByText(m["image_export.vector_by_walls.warning_teleport_marker_invisible_description"]())).toBeInTheDocument();
  });

  it("hovering a warning bubble sets the hovered export-warning key in the store", () => {
    teleportMaze();
    render(<RenderingWarningsSection />);
    fireEvent.click(screen.getByText(m["image_export.vector_by_walls.section_warnings"]({ count: "1" })));
    const bubble = screen.getByText(m["image_export.vector_by_walls.warning_teleport_marker_invisible"]()).closest("div")!;
    fireEvent.mouseEnter(bubble);
    expect(useMazeStore.getState().hoveredExportWarningKey).toBe("teleport_marker_invisible");
    fireEvent.mouseLeave(bubble);
    expect(useMazeStore.getState().hoveredExportWarningKey).toBeNull();
  });
});
