import { beforeEach, describe, expect, it } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import { useMazeStore } from "../store/mazeStore";
import { defaultCompositionState, compositionTransientUi } from "../store/slices/compositionSlice";
import { DEFAULT_SNAP_SETTINGS } from "../composition/compositionGrid";
import { CompositionGridSection } from "../components/features/CompositionGridSection";
import * as m from "~/paraglide/messages";

describe("CompositionGridSection (GitHub issue #1104)", () => {
  beforeEach(() => {
    useMazeStore.setState({ ...defaultCompositionState(), ...compositionTransientUi, autoCompositions: false, compositionSnap: DEFAULT_SNAP_SETTINGS, compositionControlGrid: false, compositionGridSync: true });
  });

  it("switches the control grid and its sync, toggles each snap target on its own, and sets the frame anchor", () => {
    render(<CompositionGridSection />);
    fireEvent.click(screen.getByRole("checkbox", { name: m["composition.grid.control"]() }));
    expect(useMazeStore.getState().compositionControlGrid).toBe(true);
    fireEvent.click(screen.getByRole("checkbox", { name: m["composition.grid.sync"]() }));
    expect(useMazeStore.getState().compositionGridSync).toBe(false);
    expect(useMazeStore.getState().compositionSnap.kinds).toEqual([]);
    fireEvent.click(screen.getByRole("checkbox", { name: m["composition.grid.snap_node"]() }));
    fireEvent.click(screen.getByRole("checkbox", { name: m["composition.grid.snap_side_center"]() }));
    expect(useMazeStore.getState().compositionSnap.kinds).toEqual(["node", "side_center"]);
    fireEvent.click(screen.getByRole("checkbox", { name: m["composition.grid.snap_node"]() }));
    expect(useMazeStore.getState().compositionSnap.kinds).toEqual(["side_center"]);
    fireEvent.change(screen.getByTestId("composition-grid-anchor"), { target: { value: "bottom_right" } });
    expect(useMazeStore.getState().compositionSnap.anchor).toBe("bottom_right");
  });

  it("binds the grid origin to a maze area and to a sheet corner", () => {
    useMazeStore.getState().addCompositionElement("maze_area", { data: { floorId: "f", area: null, offset: { x: 0, y: 0 } }, name: "Floor A" });
    render(<CompositionGridSection />);
    const select = screen.getByTestId("composition-grid-origin");
    fireEvent.change(select, { target: { value: "area:element_1" } });
    const grid = () => useMazeStore.getState().compositions[0].grid;
    expect(grid()!.binding).toEqual({ kind: "maze_area", elementId: "element_1" });
    fireEvent.change(select, { target: { value: "sheet:top_right" } });
    expect(grid()!.binding).toEqual({ kind: "sheet_corner", corner: "top_right" });
  });
});

describe("CompositionGridSection with a grid element (GitHub issue #1104)", () => {
  beforeEach(() => {
    useMazeStore.setState({ ...defaultCompositionState(), ...compositionTransientUi, autoCompositions: false, compositionSnap: DEFAULT_SNAP_SETTINGS, compositionGridSync: true });
  });

  it("leaves the origin to the grid element while the control grid follows it", () => {
    useMazeStore.getState().addCompositionElement("grid");
    render(<CompositionGridSection />);
    expect((screen.getByTestId("composition-grid-origin") as HTMLSelectElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("checkbox", { name: m["composition.grid.sync"]() }));
    expect((screen.getByTestId("composition-grid-origin") as HTMLSelectElement).disabled).toBe(false);
  });
});

describe("CompositionGridSection alignment buttons (GitHub issue #1104)", () => {
  beforeEach(() => {
    useMazeStore.setState({ ...defaultCompositionState(), ...compositionTransientUi, autoCompositions: false, compositionSnap: DEFAULT_SNAP_SETTINGS });
  });

  it("disables the area button until a maze area is selected, then sets the manual offset to the area's", () => {
    useMazeStore.getState().addCompositionElement("maze_area", { data: { floorId: "f", area: null, offset: { x: 7, y: 9 } }, name: "Floor A" });
    useMazeStore.setState({ selectedCompositionElementId: null });
    render(<CompositionGridSection />);
    const button = screen.getByTestId("composition-grid-align-area") as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    act(() => useMazeStore.setState({ selectedCompositionElementId: "element_1" }));
    const enabled = screen.getByTestId("composition-grid-align-area") as HTMLButtonElement;
    expect(enabled.disabled).toBe(false);
    fireEvent.click(enabled);
    expect(useMazeStore.getState().compositions[0].grid).toEqual({ offset: { x: 7, y: 9 }, binding: { kind: "manual" } });
  });
});
