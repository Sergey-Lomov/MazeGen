import { beforeEach, describe, expect, it } from "vitest";
import { render, screen, within, fireEvent, act } from "@testing-library/react";
import { useMazeStore } from "../store/mazeStore";
import { defaultCompositionState, compositionTransientUi } from "../store/slices/compositionSlice";
import { CompositionPanel } from "../components/features/CompositionPanel";
import { CompositionEditHost } from "../components/features/CompositionElementEditPanel";
import * as m from "~/paraglide/messages";

describe("CompositionPanel (GitHub issue #1099)", () => {
  beforeEach(() => {
    useMazeStore.setState({ ...defaultCompositionState(), ...compositionTransientUi });
  });

  it("lists elements top-most first as list cells and marks only the selected one as current", () => {
    for (let i = 0; i < 2; i++) useMazeStore.getState().addCompositionElement("text");
    render(<><CompositionPanel /><CompositionEditHost /></>);
    const rows = screen.getAllByTestId("composition-row");
    expect(rows.map((r) => r.getAttribute("data-element-id"))).toEqual(["element_2", "element_1"]);
    expect(within(rows[0]).queryByTestId("list-cell-current")).not.toBeNull();
    expect(within(rows[1]).queryByTestId("list-cell-current")).toBeNull();
    fireEvent.click(rows[1]);
    expect(within(screen.getAllByTestId("composition-row")[1]).queryByTestId("list-cell-current")).not.toBeNull();
  });

  it("marks an area whose floor is gone with a warning", () => {
    useMazeStore.getState().addCompositionElement("maze_area", { data: { floorId: "gone", area: null, offset: { x: 0, y: 0 } } });
    useMazeStore.getState().addCompositionElement("text");
    render(<><CompositionPanel /><CompositionEditHost /></>);
    const [textRow, areaRow] = screen.getAllByTestId("composition-row");
    expect(within(areaRow).queryByText(m["composition.area.problem.floor_missing"]())).not.toBeNull();
    expect(within(textRow).queryByText(m["composition.area.problem.floor_missing"]())).toBeNull();
  });

  it("opens the edit panel from the edit action: renames and edits the text, color and font of a text", () => {
    useMazeStore.getState().addCompositionElement("text");
    render(<><CompositionPanel /><CompositionEditHost /></>);
    fireEvent.click(screen.getByRole("button", { name: m["composition.edit"]() }));
    expect(screen.getByText(m["composition.edit_title"]())).not.toBeNull();
    fireEvent.change(document.querySelector(`input[name="${m["composition.edit.name"]()}"]`)!, { target: { value: "Caption" } });
    const element = () => useMazeStore.getState().compositions[0].elements[0];
    expect(element().name).toBe("Caption");
    fireEvent.change(document.querySelector("textarea[name=composition-element-text]")!, { target: { value: "Line 1\nLine 2" } });
    expect((element().data as { text: string }).text).toBe("Line 1\nLine 2");
    // The default font is bundled Roboto, which offers two weights.
    fireEvent.change(screen.getByTestId("composition-text-align"), { target: { value: "bottom_center" } });
    expect((element().data as { align: string }).align).toBe("bottom_center");
    // The frame is not sized here, and the style rows live in the collapsible "Font" section.
    expect(document.querySelector(`input[name="${m["image_export.floors.width"]()}"]`)).toBeNull();
    const [fontHeader] = screen.getAllByText(m["composition.edit.font_section"]());
    fireEvent.click(fontHeader);
    expect(screen.queryByTestId("composition-text-weight")).toBeNull();
    fireEvent.click(fontHeader);
    expect(screen.queryByTestId("composition-text-weight")).not.toBeNull();
    const row = (label: string) => document.querySelector(`input[name="${label}"]`);
    const rounding = () => row(m["image_export.floors.corner_radius"]());
    const skew = () => row(m["image_export.floors.skew"]());
    fireEvent.change(screen.getByTestId("composition-plate-shape"), { target: { value: "parallelogram" } });
    expect((element().data as { backgroundShape: string }).backgroundShape).toBe("parallelogram");
    // Rounding and slant apply to a parallelogram; a capsule is rounded by half its height, so it has neither row.
    expect(rounding()).not.toBeNull();
    expect(skew()).not.toBeNull();
    fireEvent.change(screen.getByTestId("composition-plate-shape"), { target: { value: "capsule" } });
    expect(rounding()).toBeNull();
    expect(skew()).toBeNull();
    fireEvent.change(screen.getByTestId("composition-plate-shape"), { target: { value: "rectangle" } });
    expect(rounding()).not.toBeNull();
    expect(skew()).toBeNull();
    fireEvent.change(screen.getByTestId("composition-plate-shape"), { target: { value: "parallelogram" } });
    fireEvent.change(screen.getByTestId("composition-text-weight"), { target: { value: "400" } });
    expect((element().data as { font: { weight: number } }).font.weight).toBe(400);
  });

  it("applies every edit at once and keeps it however the panel is closed", () => {
    useMazeStore.getState().addCompositionElement("text");
    const element = () => useMazeStore.getState().compositions[0].elements[0];
    render(<><CompositionPanel /><CompositionEditHost /></>);
    fireEvent.click(screen.getByRole("button", { name: m["composition.edit"]() }));
    fireEvent.change(document.querySelector(`input[name="${m["composition.edit.name"]()}"]`)!, { target: { value: "Caption" } });
    fireEvent.change(document.querySelector("textarea[name=composition-element-text]")!, { target: { value: "Changed" } });
    expect(element().name).toBe("Caption");
    const editPanel = document.querySelector(`[data-side-panel-title="${m["composition.edit_title"]()}"]`)!;
    fireEvent.click(within(editPanel as HTMLElement).getByRole("button", { name: "Close" }));
    expect(screen.queryByText(m["composition.edit_title"]())).toBeNull();
    expect(element().name).toBe("Caption");
    expect((element().data as { text: string }).text).toBe("Changed");
  });

  it("deletes from the edit panel through the button and the Delete hotkey, after a confirmation", () => {
    useMazeStore.getState().addCompositionElement("text");
    useMazeStore.getState().addCompositionElement("text");
    const count = () => useMazeStore.getState().compositions[0].elements.length;
    render(<><CompositionPanel /><CompositionEditHost /></>);
    const open = () => fireEvent.click(within(screen.getAllByTestId("composition-row")[0]).getByRole("button", { name: m["composition.edit"]() }));

    open();
    fireEvent.click(screen.getByRole("button", { name: m["composition.remove"]() }));
    expect(count()).toBe(2);
    fireEvent.click(screen.getByRole("button", { name: m["common.cancel"]() }));
    expect(count()).toBe(2);
    expect(screen.queryByText(m["composition.edit_title"]())).not.toBeNull();

    fireEvent.keyDown(window, { code: "Delete" });
    expect(count()).toBe(2);
    fireEvent.click(screen.getByRole("button", { name: m["common.ok"]() }));
    expect(count()).toBe(1);
    expect(screen.queryByText(m["composition.edit_title"]())).toBeNull();
  });

  it("ignores the Delete hotkey while another panel is on top of the edit panel or a button has focus", () => {
    useMazeStore.getState().addCompositionElement("text");
    render(<><CompositionPanel /><CompositionEditHost /></>);
    fireEvent.click(screen.getByRole("button", { name: m["composition.edit"]() }));
    const removeAsked = () => screen.queryByText(m["composition.confirm_remove"]({ name: useMazeStore.getState().compositions[0].elements[0].name })) !== null;

    useMazeStore.setState({ compositionEditOnTop: false });
    fireEvent.keyDown(window, { code: "Delete" });
    expect(removeAsked()).toBe(false);

    useMazeStore.setState({ compositionEditOnTop: true });
    fireEvent.keyDown(screen.getByRole("button", { name: m["composition.remove"]() }), { code: "Delete" });
    expect(removeAsked()).toBe(false);
  });

  it("closes the edit panel on Escape without dropping the selection", () => {
    useMazeStore.getState().addCompositionElement("text");
    render(<><CompositionPanel /><CompositionEditHost /></>);
    fireEvent.click(screen.getByRole("button", { name: m["composition.edit"]() }));
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByText(m["composition.edit_title"]())).toBeNull();
    expect(useMazeStore.getState().selectedCompositionElementId).toBe("element_1");
  });

  it("offers only the name for a maze area", () => {
    useMazeStore.getState().addCompositionElement("maze_area", { data: { floorId: useMazeStore.getState().floors[0].id, area: null, offset: { x: 0, y: 0 } } });
    render(<><CompositionPanel /><CompositionEditHost /></>);
    fireEvent.click(screen.getByRole("button", { name: m["composition.edit"]() }));
    expect(document.querySelector("textarea")).toBeNull();
    expect(screen.queryByTestId("composition-text-weight")).toBeNull();
  });

  it("moves, hides and locks through the row actions, and a locked row cannot be edited, moved or deleted", () => {
    for (let i = 0; i < 2; i++) useMazeStore.getState().addCompositionElement("text");
    render(<><CompositionPanel /><CompositionEditHost /></>);
    const elements = () => useMazeStore.getState().compositions[0].elements;
    const topRow = () => screen.getAllByTestId("composition-row")[0];
    const action = (name: string) => within(topRow()).getByRole("button", { name }) as HTMLButtonElement;

    fireEvent.click(action(m["composition.move_down"]()));
    expect(elements().map((e) => e.id)).toEqual(["element_2", "element_1"]);

    fireEvent.click(action(m["composition.hide"]()));
    expect(elements().find((e) => e.id === "element_1")!.visible).toBe(false);

    fireEvent.click(action(m["composition.lock"]()));
    expect(elements().find((e) => e.id === "element_1")!.locked).toBe(true);
    for (const name of [m["composition.move_up"](), m["composition.move_down"](), m["composition.edit"](), m["composition.remove"]()]) {
      expect(action(name).disabled).toBe(true);
    }
    fireEvent.click(action(m["composition.unlock"]()));
    expect(action(m["composition.remove"]()).disabled).toBe(false);
  });

  it("deletes only after the confirmation", () => {
    useMazeStore.getState().addCompositionElement("text");
    render(<><CompositionPanel /><CompositionEditHost /></>);
    const elements = () => useMazeStore.getState().compositions[0].elements;
    fireEvent.click(screen.getByRole("button", { name: m["composition.remove"]() }));
    expect(elements()).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: m["common.cancel"]() }));
    expect(elements()).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: m["composition.remove"]() }));
    fireEvent.click(screen.getByRole("button", { name: m["common.ok"]() }));
    expect(elements()).toHaveLength(0);
  });
});

describe("closing the composition panel", () => {
  it("keeps the selection, which belongs to the card, and ends the element editing", () => {
    useMazeStore.setState({ ...defaultCompositionState(), ...compositionTransientUi });
    useMazeStore.getState().addCompositionElement("text");
    useMazeStore.setState({ compositionPanelOpen: true });
    expect(useMazeStore.getState().selectedCompositionElementId).not.toBeNull();
    useMazeStore.getState().startCompositionElementEdit("element_1");
    useMazeStore.getState().setCompositionPanelOpen(false);
    expect(useMazeStore.getState().selectedCompositionElementId).toBe("element_1");
    expect(useMazeStore.getState().editingCompositionElementId).toBeNull();
    expect(useMazeStore.getState().compositionPanelOpen).toBe(false);
  });
});

describe("selecting while an element is being edited (GitHub issue #1120)", () => {
  beforeEach(() => {
    useMazeStore.setState({ ...defaultCompositionState(), ...compositionTransientUi });
    useMazeStore.getState().addCompositionElement("rectangle");
    useMazeStore.getState().addCompositionElement("rectangle");
  });

  it("moves the open edit panel to the newly selected element, and closes it when the selection is cleared", () => {
    const store = () => useMazeStore.getState();
    store().startCompositionElementEdit("element_1");
    store().selectCompositionElement("element_2");
    expect(store().selectedCompositionElementId).toBe("element_2");
    expect(store().editingCompositionElementId).toBe("element_2");
    store().selectCompositionElement(null);
    expect(store().selectedCompositionElementId).toBeNull();
    expect(store().editingCompositionElementId).toBeNull();
  });

  it("closes the panel for a locked element but still selects it, and does not open one when none was open", () => {
    const store = () => useMazeStore.getState();
    store().setCompositionElementLocked("element_2", true);
    store().startCompositionElementEdit("element_1");
    store().selectCompositionElement("element_2");
    expect(store().selectedCompositionElementId).toBe("element_2");
    expect(store().editingCompositionElementId).toBeNull();
    store().selectCompositionElement("element_1");
    expect(store().editingCompositionElementId).toBeNull();
  });

  it("keeps the edits made on the canvas when the panel moves to another element", () => {
    const store = () => useMazeStore.getState();
    const widthOf = (id: string) => (store().compositions[0].elements.find((e) => e.id === id)!.data as { width: number }).width;
    render(<CompositionEditHost />);
    act(() => store().startCompositionElementEdit("element_1"));
    act(() => store().updateCompositionElementData("element_1", { ...(store().compositions[0].elements[0].data as object), width: 333 }));
    act(() => store().selectCompositionElement("element_2"));
    expect(widthOf("element_1")).toBe(333);
  });
});
