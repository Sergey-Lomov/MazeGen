import { beforeEach, describe, expect, it } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import { useMazeStore } from "../store/mazeStore";
import { defaultCompositionState, compositionTransientUi } from "../store/slices/compositionSlice";
import { GridFields } from "../components/features/GridFields";
import * as m from "~/paraglide/messages";

const area = (x: number, y: number, name: string) => ({ data: { floorId: "f", area: null, offset: { x, y } }, name });
const grid = () => useMazeStore.getState().compositions[0].elements.find((e) => e.type === "grid")!;

function Host() {
  const element = useMazeStore((s) => s.compositions[0].elements.find((e) => e.type === "grid"));
  return <GridFields data={element!.data as never} onChange={(data) => useMazeStore.getState().updateCompositionElementData(element!.id, data)} />;
}

describe("GridFields (GitHub issue #1104)", () => {
  beforeEach(() => {
    useMazeStore.setState({ ...defaultCompositionState(), ...compositionTransientUi, autoCompositions: false, compositionGridSync: true });
    useMazeStore.getState().addCompositionElement("grid");
  });

  it("types the offset in two fields", () => {
    render(<Host />);
    const x = document.querySelector('input[name="composition-grid-offset-x"]')!;
    const y = document.querySelector('input[name="composition-grid-offset-y"]')!;
    fireEvent.change(x, { target: { value: "12" } });
    fireEvent.blur(x);
    fireEvent.change(y, { target: { value: "-3" } });
    fireEvent.blur(y);
    expect(grid().data).toEqual({ offset: { x: 12, y: -3 } });
  });

  it("offsets by the only area at once, and asks which one when there are several", () => {
    useMazeStore.getState().addCompositionElement("maze_area", area(7, 9, "Floor A"));
    render(<Host />);
    fireEvent.click(screen.getByTestId("composition-grid-offset-area"));
    expect(grid().data).toEqual({ offset: { x: 7, y: 9 } });
    act(() => { useMazeStore.getState().addCompositionElement("maze_area", area(20, 30, "Floor B")); });
    fireEvent.click(screen.getByTestId("composition-grid-offset-area"));
    fireEvent.click(screen.getByText("Floor B"));
    fireEvent.click(screen.getByText(m["composition.grid_element.area_dialog_apply"]()));
    expect(grid().data).toEqual({ offset: { x: 20, y: 30 } });
  });

  it("disables the area button without a maze area", () => {
    render(<Host />);
    expect((screen.getByTestId("composition-grid-offset-area") as HTMLButtonElement).disabled).toBe(true);
  });

  it("takes the control grid's origin", () => {
    useMazeStore.setState({ compositionGridSync: false });
    useMazeStore.getState().setCompositionGrid({ offset: { x: 5, y: 6 } });
    render(<Host />);
    fireEvent.click(screen.getByTestId("composition-grid-offset-control"));
    expect(grid().data).toEqual({ offset: { x: 5, y: 6 } });
  });
});
