import { beforeEach, describe, expect, it } from "vitest";
import { render, screen, fireEvent, act, within } from "@testing-library/react";
import { useMazeStore } from "../store/mazeStore";
import { defaultCompositionState, compositionTransientUi } from "../store/slices/compositionSlice";
import { DEFAULT_SNAP_SETTINGS } from "../composition/compositionGrid";
import { CompositionGridSection } from "../components/features/CompositionGridSection";
import * as m from "~/paraglide/messages";

describe("CompositionGridSection (GitHub issue #1104)", () => {
  beforeEach(() => {
    useMazeStore.setState({ ...defaultCompositionState(), ...compositionTransientUi, autoCompositions: false, compositionSnap: DEFAULT_SNAP_SETTINGS, compositionControlGrid: false, compositionGridSync: true });
  });

  it("switches the control grid and its sync, toggles each snap target on its own, and ", () => {
    render(<CompositionGridSection />);
    fireEvent.click(screen.getByRole("button", { name: m["composition.grid.control"]() }));
    expect(useMazeStore.getState().compositionControlGrid).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: m["composition.grid.sync"]() }));
    expect(useMazeStore.getState().compositionGridSync).toBe(false);
    expect(useMazeStore.getState().compositionSnap.kinds).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: m["composition.grid.snap_node"]() }));
    fireEvent.click(screen.getByRole("button", { name: m["composition.grid.snap_side_center"]() }));
    expect(useMazeStore.getState().compositionSnap.kinds).toEqual(["node", "side_center"]);
    fireEvent.click(screen.getByRole("button", { name: m["composition.grid.snap_node"]() }));
    expect(useMazeStore.getState().compositionSnap.kinds).toEqual(["side_center"]);
  });

  it("picks the frame anchor from the nine anchor icons, marking the current one", () => {
    render(<CompositionGridSection />);
    const anchors = screen.getByTestId("composition-grid-anchors");
    expect(anchors.querySelectorAll("button")).toHaveLength(9);
    fireEvent.click(within(anchors).getByRole("button", { name: m["composition.grid.anchor.bottom_right"]() }));
    expect(useMazeStore.getState().compositionSnap.anchor).toBe("bottom_right");
    expect(anchors.querySelectorAll(".btn-tool-icon-selected")).toHaveLength(1);
  });

  it("has no manual origin controls", () => {
    render(<CompositionGridSection />);
    expect(screen.queryByTestId("composition-grid-origin")).toBeNull();
    expect(document.querySelector("input[type=range]")).toBeNull();
  });
});

describe("CompositionGridSection with a grid element (GitHub issue #1104)", () => {
  beforeEach(() => {
    useMazeStore.setState({ ...defaultCompositionState(), ...compositionTransientUi, autoCompositions: false, compositionSnap: DEFAULT_SNAP_SETTINGS, compositionGridSync: true });
  });

  it("leaves the origin to the grid element while the control grid follows it", () => {
    useMazeStore.getState().addCompositionElement("grid");
    render(<CompositionGridSection />);
    const align = () => screen.getByRole("button", { name: m["composition.grid.align_sheet"]() }) as HTMLButtonElement;
    expect(align().disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: m["composition.grid.sync"]() }));
    expect(align().disabled).toBe(false);
  });
});

describe("CompositionGridSection alignment buttons (GitHub issue #1104)", () => {
  beforeEach(() => {
    useMazeStore.setState({ ...defaultCompositionState(), ...compositionTransientUi, autoCompositions: false, compositionSnap: DEFAULT_SNAP_SETTINGS });
  });

  it("disables the area button until a maze area is selected, then sets the grid offset to the area's", () => {
    useMazeStore.getState().addCompositionElement("maze_area", { data: { floorId: "f", area: null, offset: { x: 7, y: 9 } }, name: "Floor A" });
    useMazeStore.setState({ selectedCompositionElementId: null });
    render(<CompositionGridSection />);
    const button = () => screen.getByRole("button", { name: m["composition.grid.align_area"]() }) as HTMLButtonElement;
    expect(button().disabled).toBe(true);
    act(() => useMazeStore.setState({ selectedCompositionElementId: "element_1" }));
    expect(button().disabled).toBe(false);
    fireEvent.click(button());
    expect(useMazeStore.getState().compositions[0].grid).toEqual({ offset: { x: 7, y: 9 } });
  });

  it("disables both align buttons while the control grid follows a grid element, and says why", () => {
    useMazeStore.getState().addCompositionElement("grid");
    useMazeStore.setState({ compositionGridSync: true });
    render(<CompositionGridSection />);
    for (const key of ["composition.grid.align_sheet", "composition.grid.align_area"] as const) {
      expect((screen.getByRole("button", { name: m[key]() }) as HTMLButtonElement).disabled).toBe(true);
    }
    act(() => useMazeStore.setState({ compositionGridSync: false }));
    expect((screen.getByRole("button", { name: m["composition.grid.align_sheet"]() }) as HTMLButtonElement).disabled).toBe(false);
  });
});
