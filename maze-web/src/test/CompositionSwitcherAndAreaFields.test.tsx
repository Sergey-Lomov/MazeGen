import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { useMazeStore } from "../store/mazeStore";
import { defaultCompositionState, compositionTransientUi } from "../store/slices/compositionSlice";
import { CompositionSwitcher } from "../components/CompositionSwitcher";
import { MazeAreaFields } from "../components/features/MazeAreaFields";
import * as m from "~/paraglide/messages";

describe("CompositionSwitcher (GitHub issue #1105)", () => {
  beforeEach(() => {
    useMazeStore.setState({ ...defaultCompositionState(), ...compositionTransientUi });
    useMazeStore.getState().addComposition();
    useMazeStore.getState().setActiveComposition("composition_1");
  });

  it("shows the 1-based position and name, and steps through the list with the arrows", () => {
    render(<CompositionSwitcher />);
    expect(screen.getByText("1: Composition 1")).toBeTruthy();
    expect((screen.getByRole("button", { name: m["composition.switcher_prev"]() }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: m["composition.switcher_next"]() }));
    expect(useMazeStore.getState().activeCompositionId).toBe("composition_2");
    expect(screen.getByText("2: Composition 2")).toBeTruthy();
    expect((screen.getByRole("button", { name: m["composition.switcher_next"]() }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("keeps its width when the active name changes (sized to the longest name)", () => {
    useMazeStore.getState().renameComposition("composition_2", "A much longer composition name");
    render(<CompositionSwitcher />);
    const width = () => (screen.getByText(/^\d: /) as HTMLElement).style.width;
    const before = width();
    act(() => useMazeStore.getState().setActiveComposition("composition_2"));
    expect(width()).toBe(before);
  });
});

describe("MazeAreaFields (GitHub issue #1105)", () => {
  it("changing the floor picks the whole of the new floor and keeps the offset", () => {
    useMazeStore.getState().addFloor();
    const [first, second] = useMazeStore.getState().floors;
    const onChange = vi.fn();
    render(<MazeAreaFields data={{ floorId: first.id, area: 3, offset: { x: 5, y: 6 } }} onChange={onChange} />);
    fireEvent.change(screen.getByTestId("composition-area-floor"), { target: { value: second.id } });
    expect(onChange).toHaveBeenCalledWith({ floorId: second.id, area: null, offset: { x: 5, y: 6 } });
  });

  it("offers the whole floor, and an area that no longer exists stays selectable", () => {
    const [first] = useMazeStore.getState().floors;
    const onChange = vi.fn();
    render(<MazeAreaFields data={{ floorId: first.id, area: 7, offset: { x: 0, y: 0 } }} onChange={onChange} />);
    const select = screen.getByTestId("composition-area-part") as HTMLSelectElement;
    expect(select.value).toBe("7");
    fireEvent.change(select, { target: { value: "whole" } });
    expect(onChange).toHaveBeenCalledWith({ floorId: first.id, area: null, offset: { x: 0, y: 0 } });
  });
});
