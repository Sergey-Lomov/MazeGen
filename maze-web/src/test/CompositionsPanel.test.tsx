import { beforeEach, describe, expect, it } from "vitest";
import { act, fireEvent, screen, within } from "@testing-library/react";
import { useMazeStore } from "../store/mazeStore";
import { defaultCompositionState, compositionTransientUi } from "../store/slices/compositionSlice";
import { CompositionsPanel } from "../components/features/CompositionsPanel";
import { MAZE_AREA_TYPE_ID } from "../composition/mazeAreaData";
import { TEXT_TYPE } from "../composition/elementTypes";
import * as m from "~/paraglide/messages";
import { renderPanelView } from "./panelRender";

describe("CompositionsPanel rows (GitHub issue #1105)", () => {
  beforeEach(() => {
    useMazeStore.setState({ ...defaultCompositionState(), ...compositionTransientUi });
  });

  it("shows the element count in the second line", () => {
    useMazeStore.getState().addCompositionElement(TEXT_TYPE.id);
    useMazeStore.getState().addCompositionElement(TEXT_TYPE.id);
    renderPanelView(CompositionsPanel, "compositions", "compositions", {});
    const row = screen.getByTestId("composition-item");
    expect(within(row).getByText(m["composition.list_elements_count"]({ count: 2 }))).toBeTruthy();
  });

  it("marks a composition whose elements have warnings, with no icon otherwise", () => {
    renderPanelView(CompositionsPanel, "compositions", "compositions", {});
    expect(document.querySelector("svg.lucide-triangle-alert, svg.lucide-alert-triangle")).toBeNull();
    act(() => useMazeStore.getState().addCompositionElement(MAZE_AREA_TYPE_ID, { data: { floorId: "missing", area: null, offset: { x: 0, y: 0 } } }));
    expect(document.querySelector("svg.lucide-triangle-alert, svg.lucide-alert-triangle")).not.toBeNull();
  });

  it("activates a row on click, renames inline (Enter commits, Escape cancels) and duplicates", () => {
    useMazeStore.getState().addComposition();
    renderPanelView(CompositionsPanel, "compositions", "compositions", {});
    const rows = () => screen.getAllByTestId("composition-item");
    fireEvent.click(rows()[0]);
    expect(useMazeStore.getState().activeCompositionId).toBe("composition_1");

    fireEvent.click(within(rows()[0]).getByRole("button", { name: m["composition.rename_composition"]() }));
    const input = screen.getByRole("textbox") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "Cover" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(useMazeStore.getState().compositions[0].name).toBe("Cover");

    fireEvent.click(within(rows()[0]).getByRole("button", { name: m["composition.rename_composition"]() }));
    const second = screen.getByRole("textbox") as HTMLInputElement;
    fireEvent.change(second, { target: { value: "Dropped" } });
    fireEvent.keyDown(second, { key: "Escape" });
    expect(useMazeStore.getState().compositions[0].name).toBe("Cover");

    fireEvent.click(within(rows()[0]).getByRole("button", { name: m["composition.duplicate_composition"]() }));
    expect(useMazeStore.getState().compositions).toHaveLength(3);
  });

  it("keeps the name and shows a hint when a rename is left empty", () => {
    renderPanelView(CompositionsPanel, "compositions", "compositions", {});
    const name = useMazeStore.getState().compositions[0].name;
    fireEvent.click(within(screen.getAllByTestId("composition-item")[0]).getByRole("button", { name: m["composition.rename_composition"]() }));
    const input = screen.getByRole("textbox") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "   " } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(useMazeStore.getState().compositions[0].name).toBe(name);
    expect(screen.getByText(m["composition.empty_name_hint"]())).toBeInTheDocument();
  });

  it("asks before removing, and cannot remove the last composition", () => {
    useMazeStore.getState().addComposition();
    renderPanelView(CompositionsPanel, "compositions", "compositions", {});
    const remove = () => within(screen.getAllByTestId("composition-item")[1]).getByRole("button", { name: m["composition.remove_composition"]() });
    fireEvent.click(remove());
    expect(useMazeStore.getState().compositions).toHaveLength(2);
    fireEvent.click(screen.getByRole("button", { name: m["common.ok"]() }));
    expect(useMazeStore.getState().compositions).toHaveLength(1);
    const last = within(screen.getByTestId("composition-item")).getByRole("button", { name: m["composition.remove_composition"]() }) as HTMLButtonElement;
    expect(last.disabled).toBe(true);
  });

  it("resets to one composition per floor after confirmation, keeping auto compositions off", () => {
    useMazeStore.getState().addFloor();
    useMazeStore.getState().addComposition();
    useMazeStore.getState().addCompositionElement(TEXT_TYPE.id);
    renderPanelView(CompositionsPanel, "compositions", "compositions", {});
    fireEvent.click(screen.getByRole("button", { name: m["composition.reset_compositions"]() }));
    expect(useMazeStore.getState().compositions.some((c) => c.elements.some((e) => e.type === TEXT_TYPE.id))).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: m["common.ok"]() }));
    const { compositions, floors, autoCompositions } = useMazeStore.getState();
    expect(compositions.map((c) => c.elements.map((e) => e.type))).toEqual(floors.map(() => ["grid", "maze_area"]));
    expect(autoCompositions).toBe(false);
  });
});
