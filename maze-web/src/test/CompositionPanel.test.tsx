import { beforeEach, describe, expect, it } from "vitest";
import { render, screen, within, fireEvent } from "@testing-library/react";
import { useMazeStore } from "../store/mazeStore";
import { defaultCompositionState, compositionTransientUi } from "../store/slices/compositionSlice";
import { CompositionPanel } from "../components/features/CompositionPanel";
import * as m from "~/paraglide/messages";

describe("CompositionPanel (GitHub issue #1099)", () => {
  beforeEach(() => {
    useMazeStore.setState({ ...defaultCompositionState(), ...compositionTransientUi });
  });

  it("reports being the topmost panel while mounted, and not after unmounting", () => {
    const { unmount } = render(<CompositionPanel />);
    expect(useMazeStore.getState().compositionListOnTop).toBe(true);
    unmount();
    expect(useMazeStore.getState().compositionListOnTop).toBe(false);
  });

  it("lists elements top-most first as list cells and marks only the selected one as current", () => {
    for (let i = 0; i < 2; i++) useMazeStore.getState().addCompositionElement("text");
    render(<CompositionPanel />);
    const rows = screen.getAllByTestId("composition-row");
    expect(rows.map((r) => r.getAttribute("data-element-id"))).toEqual(["element_2", "element_1"]);
    expect(within(rows[0]).queryByTestId("list-cell-current")).not.toBeNull();
    expect(within(rows[1]).queryByTestId("list-cell-current")).toBeNull();
    fireEvent.click(rows[1]);
    expect(within(screen.getAllByTestId("composition-row")[1]).queryByTestId("list-cell-current")).not.toBeNull();
  });

  it("adds a maze area from the dialog, naming it by its floor, and has no plain add button for it", () => {
    render(<CompositionPanel />);
    expect(screen.queryByRole("button", { name: m["composition.add_element"]({ type: m["composition.type.maze_area"]() }) })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: m["composition.add_area"]() }));
    fireEvent.click(screen.getByRole("button", { name: m["composition.area_dialog.add"]() }));
    const [element] = useMazeStore.getState().compositions[0].elements;
    expect(element.type).toBe("maze_area");
    expect(element.data).toMatchObject({ floorId: useMazeStore.getState().floors[0].id, area: null, offset: { x: 0, y: 0 } });
    expect(element.name).toBe(useMazeStore.getState().floors[0].title);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("marks an area whose floor is gone with a warning", () => {
    useMazeStore.getState().addCompositionElement("maze_area", { data: { floorId: "gone", area: null, offset: { x: 0, y: 0 } } });
    useMazeStore.getState().addCompositionElement("text");
    render(<CompositionPanel />);
    const [textRow, areaRow] = screen.getAllByTestId("composition-row");
    expect(within(areaRow).queryByText(m["composition.area.problem.floor_missing"]())).not.toBeNull();
    expect(within(textRow).queryByText(m["composition.area.problem.floor_missing"]())).toBeNull();
  });

  it("opens the edit panel from the edit action: renames and edits the text, color and font of a text", () => {
    useMazeStore.getState().addCompositionElement("text");
    render(<CompositionPanel />);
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

  it("keeps the edits on Confirm and restores the element when the panel is closed another way", () => {
    useMazeStore.getState().addCompositionElement("text");
    const element = () => useMazeStore.getState().compositions[0].elements[0];
    const before = { name: element().name, data: element().data };
    const edit = () => {
      fireEvent.click(screen.getByRole("button", { name: m["composition.edit"]() }));
      fireEvent.change(document.querySelector(`input[name="${m["composition.edit.name"]()}"]`)!, { target: { value: "Caption" } });
      fireEvent.change(document.querySelector("textarea[name=composition-element-text]")!, { target: { value: "Changed" } });
    };
    render(<CompositionPanel />);

    edit();
    expect(element().name).toBe("Caption");
    const editPanel = document.querySelector(`[data-side-panel-title="${m["composition.edit_title"]()}"]`)!;
    fireEvent.click(within(editPanel as HTMLElement).getByRole("button", { name: "Close" }));
    // With edits made, closing asks first; cancelling keeps the panel and the edits.
    expect(screen.getByText(m["composition.edit.discard_confirm"]())).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: m["common.cancel"]() }));
    expect(screen.queryByText(m["composition.edit.discard_confirm"]())).toBeNull();
    expect(screen.queryByText(m["composition.edit_title"]())).not.toBeNull();
    expect(element().name).toBe("Caption");
    fireEvent.click(within(editPanel as HTMLElement).getByRole("button", { name: "Close" }));
    fireEvent.click(screen.getByRole("button", { name: m["common.ok"]() }));
    expect(screen.queryByText(m["composition.edit_title"]())).toBeNull();
    expect(element().name).toBe(before.name);
    expect(element().data).toEqual(before.data);

    edit();
    fireEvent.click(screen.getByRole("button", { name: m["composition.edit.confirm"]() }));
    expect(screen.queryByText(m["composition.edit_title"]())).toBeNull();
    expect(element().name).toBe("Caption");
    expect((element().data as { text: string }).text).toBe("Changed");
  });

  it("deletes from the edit panel through the button and the Delete hotkey, after a confirmation", () => {
    useMazeStore.getState().addCompositionElement("text");
    useMazeStore.getState().addCompositionElement("text");
    const count = () => useMazeStore.getState().compositions[0].elements.length;
    render(<CompositionPanel />);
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

  it("confirms the edits on Enter, but not while a field has focus", () => {
    useMazeStore.getState().addCompositionElement("text");
    render(<CompositionPanel />);
    fireEvent.click(screen.getByRole("button", { name: m["composition.edit"]() }));
    fireEvent.keyDown(document.querySelector("textarea[name=composition-element-text]")!, { code: "Enter" });
    expect(screen.queryByText(m["composition.edit_title"]())).not.toBeNull();
    fireEvent.keyDown(window, { code: "Enter" });
    expect(screen.queryByText(m["composition.edit_title"]())).toBeNull();
  });

  it("ignores the edit hotkeys while another panel is on top of the edit panel or a button has focus", () => {
    useMazeStore.getState().addCompositionElement("text");
    render(<CompositionPanel />);
    fireEvent.click(screen.getByRole("button", { name: m["composition.edit"]() }));
    const open = () => screen.queryByText(m["composition.edit_title"]()) !== null;

    useMazeStore.setState({ compositionEditOnTop: false });
    fireEvent.keyDown(window, { code: "Enter" });
    fireEvent.keyDown(window, { code: "Delete" });
    expect(screen.queryByText(m["composition.confirm_remove"]({ name: useMazeStore.getState().compositions[0].elements[0].name }))).toBeNull();
    expect(open()).toBe(true);

    useMazeStore.setState({ compositionEditOnTop: true });
    fireEvent.keyDown(screen.getByRole("button", { name: m["composition.edit.confirm"]() }), { code: "Enter" });
    expect(open()).toBe(true);
  });

  it("closes the edit panel on Escape without dropping the selection", () => {
    useMazeStore.getState().addCompositionElement("text");
    render(<CompositionPanel />);
    fireEvent.click(screen.getByRole("button", { name: m["composition.edit"]() }));
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByText(m["composition.edit_title"]())).toBeNull();
    expect(useMazeStore.getState().selectedCompositionElementId).toBe("element_1");
  });

  it("drops the selection on the first Escape and closes the panel only on the next one", () => {
    useMazeStore.getState().addCompositionElement("text");
    useMazeStore.setState({ compositionPanelOpen: true });
    render(<CompositionPanel />);
    expect(useMazeStore.getState().selectedCompositionElementId).toBe("element_1");
    fireEvent.keyDown(window, { key: "Escape" });
    expect(useMazeStore.getState().selectedCompositionElementId).toBeNull();
    expect(useMazeStore.getState().compositionPanelOpen).toBe(true);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(useMazeStore.getState().compositionPanelOpen).toBe(false);
  });

  it("offers only the name for a maze area", () => {
    render(<CompositionPanel />);
    fireEvent.click(screen.getByRole("button", { name: m["composition.add_area"]() }));
    fireEvent.click(screen.getByRole("button", { name: m["composition.area_dialog.add"]() }));
    fireEvent.click(screen.getByRole("button", { name: m["composition.edit"]() }));
    expect(document.querySelector("textarea")).toBeNull();
    expect(screen.queryByTestId("composition-text-weight")).toBeNull();
  });

  it("moves, hides and locks through the row actions, and a locked row cannot be edited, moved or deleted", () => {
    for (let i = 0; i < 2; i++) useMazeStore.getState().addCompositionElement("text");
    render(<CompositionPanel />);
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
    render(<CompositionPanel />);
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
  it("drops the selection", () => {
    useMazeStore.setState({ ...defaultCompositionState(), ...compositionTransientUi });
    useMazeStore.getState().addCompositionElement("text");
    useMazeStore.setState({ compositionPanelOpen: true });
    expect(useMazeStore.getState().selectedCompositionElementId).not.toBeNull();
    useMazeStore.getState().setCompositionPanelOpen(false);
    expect(useMazeStore.getState().selectedCompositionElementId).toBeNull();
    expect(useMazeStore.getState().compositionPanelOpen).toBe(false);
  });
});
