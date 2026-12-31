import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, fireEvent, within, act } from "@testing-library/react";
import { CompositionsFeature } from "../components/features/CompositionsFeature";
import { useMazeStore } from "../store/mazeStore";
import { defaultCompositionState, compositionTransientUi } from "../store/slices/compositionSlice";
import { baseStoreState } from "./storeTestHelpers";
import { computeCompositionsCard } from "../components/FeaturesPanel";
import * as m from "~/paraglide/messages";

vi.mock("../wasm/wasmLoader", async (importActual) => ({
  ...(await importActual<typeof import("../wasm/wasmLoader")>()),
  initWasm: vi.fn(() => Promise.resolve()),
}));

beforeEach(() => {
  useMazeStore.setState({ ...baseStoreState(), ...defaultCompositionState(), ...compositionTransientUi, autoCompositions: false, openCard: "compositions" });
});

describe("CompositionsFeature (GitHub issue #1120)", () => {
  const toggle = () => screen.getByRole("checkbox", { name: m["composition.auto_label"]() });
  const elements = () => useMazeStore.getState().compositions[0].elements;

  const tool = () => useMazeStore.getState().compositionTool;
  const addButton = (type: string) => screen.getByRole("button", { name: type === "maze_area" ? m["composition.add_area"]() : m[`composition.type.${type}` as "composition.type.text"]() });

  it("picks an element tool by its icon button without adding anything, and drops it on a second press", () => {
    render(<CompositionsFeature />);
    fireEvent.click(addButton("circle"));
    expect(tool()).toBe("circle");
    expect(elements()).toHaveLength(0);
    fireEvent.click(addButton("text"));
    expect(tool()).toBe("text");
    fireEvent.click(addButton("text"));
    expect(tool()).toBeNull();
  });

  it("makes the tool sticky by a double click on its button", () => {
    render(<CompositionsFeature />);
    fireEvent.doubleClick(addButton("circle"));
    expect(tool()).toBe("circle");
    expect(useMazeStore.getState().compositionToolSticky).toBe(true);
    fireEvent.click(addButton("circle"));
    expect(tool()).toBeNull();
    expect(useMazeStore.getState().compositionToolSticky).toBe(false);
  });

  it("picks an element tool by its hotkey and drops it on a second press, but not while typing or editing", () => {
    render(<CompositionsFeature />);
    fireEvent.keyDown(window, { code: "Digit4" });
    expect(tool()).toBe("circle");
    fireEvent.keyUp(window, { code: "Digit4" });
    fireEvent.keyDown(window, { code: "Digit4" });
    expect(tool()).toBeNull();
    fireEvent.keyUp(window, { code: "Digit4" });
    fireEvent.keyDown(window, { code: "KeyA" });
    expect(tool()).toBe("maze_area");
    fireEvent.keyDown(window, { code: "Digit1", ctrlKey: true });
    expect(tool()).toBe("maze_area");
    const input = document.createElement("input");
    document.body.appendChild(input);
    fireEvent.keyDown(input, { code: "Digit2" });
    expect(tool()).toBe("maze_area");
    input.remove();
  });

  it("drops the picked tool on Escape before the selection, and leaves the card without a tool", () => {
    useMazeStore.getState().addCompositionElement("text");
    const { unmount } = render(<CompositionsFeature />);
    fireEvent.click(addButton("circle"));
    fireEvent.keyDown(window, { key: "Escape" });
    expect(tool()).toBeNull();
    expect(useMazeStore.getState().selectedCompositionElementId).toBe("element_1");
    fireEvent.keyDown(window, { key: "Escape" });
    expect(useMazeStore.getState().selectedCompositionElementId).toBeNull();
    fireEvent.click(addButton("circle"));
    unmount();
    expect(tool()).toBeNull();
  });

  it("removes the selected element on Delete after a confirmation, even with the element list closed", () => {
    useMazeStore.getState().addCompositionElement("text");
    render(<CompositionsFeature />);
    act(() => useMazeStore.getState().closePanelsOfKind("composition"));
    fireEvent.keyDown(window, { code: "Delete" });
    fireEvent.click(screen.getByRole("button", { name: m["common.ok"]() }));
    expect(elements()).toHaveLength(0);
  });

  it("asks for the image's source when the image tool placed a point, then adds it there", () => {
    render(<CompositionsFeature />);
    act(() => useMazeStore.getState().setCompositionPlacement({ tool: "image", x: 10, y: 20 }));
    expect(screen.getByText(m["composition.image.dialog_title"]())).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: m["common.cancel"]() }));
    expect(useMazeStore.getState().compositionPlacement).toBeNull();
    expect(elements()).toHaveLength(0);
  });

  it("adds a maze area from the dialog the area tool opened, naming it by its floor", () => {
    render(<CompositionsFeature />);
    act(() => useMazeStore.getState().setCompositionPlacement({ tool: "maze_area", x: 0, y: 0 }));
    fireEvent.click(screen.getByRole("button", { name: m["composition.area_dialog.add"]() }));
    const [element] = elements();
    expect(element.type).toBe("maze_area");
    expect(element.data).toMatchObject({ floorId: useMazeStore.getState().floors[0].id, area: null });
    expect(element.name).toBe(useMazeStore.getState().floors[0].title);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("opens the element list by its button, which is open by default", () => {
    render(<CompositionsFeature />);
    const listOpen = () => (useMazeStore.getState().panelStacks.compositions ?? []).some((e) => e.kind === "composition");
    expect(listOpen()).toBe(true);
    act(() => useMazeStore.getState().closePanelsOfKind("composition"));
    expect(listOpen()).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: m["composition.title"]() }));
    expect(listOpen()).toBe(true);
  });

  it("puts the warnings first, then the auto compositions switch, the tools and the buttons", () => {
    render(<CompositionsFeature />);
    const order = (el: Element) => Array.from(document.body.querySelectorAll("*")).indexOf(el);
    const positions = [screen.getByTestId("composition-warnings"), toggle(), screen.getByTestId("composition-add-row"), screen.getByTestId("composition-grid-toggles"), screen.getByRole("button", { name: m["composition.title"]() })].map(order);
    expect([...positions].sort((x, y) => x - y)).toEqual(positions);
  });

  it("disables the buttons and the add icons while auto compositions are on, and enables them when off", () => {
    useMazeStore.setState({ ...defaultCompositionState(useMazeStore.getState().floors) });
    render(<CompositionsFeature />);
    const disabled = (name: string) => (screen.getByRole("button", { name }) as HTMLButtonElement).disabled;
    expect(disabled(m["composition.compositions_title"]())).toBe(true);
    expect(disabled(m["composition.title"]())).toBe(true);
    expect(disabled(m["composition.type.text"]())).toBe(true);
    fireEvent.click(toggle());
    expect(useMazeStore.getState().autoCompositions).toBe(false);
    expect(disabled(m["composition.title"]())).toBe(false);
    expect(disabled(m["composition.type.text"]())).toBe(false);
  });

  it("asks before replacing user compositions, and keeps them when cancelled", () => {
    useMazeStore.setState({ ...defaultCompositionState(), autoCompositions: false });
    useMazeStore.getState().addComposition();
    render(<CompositionsFeature />);
    fireEvent.click(toggle());
    expect(useMazeStore.getState().autoCompositions).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: m["common.cancel"]() }));
    expect(useMazeStore.getState().compositions).toHaveLength(2);
    fireEvent.click(toggle());
    fireEvent.click(screen.getByRole("button", { name: m["common.ok"]() }));
    expect(useMazeStore.getState().autoCompositions).toBe(true);
    expect(useMazeStore.getState().compositions).toHaveLength(useMazeStore.getState().floors.length);
  });

  it("explains auto compositions in a dialog opened by the info button", () => {
    render(<CompositionsFeature />);
    expect(screen.queryByText(m["composition.auto_info_p1"]())).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Info" }));
    expect(screen.getByText(m["composition.auto_info_p1"]())).toBeTruthy();
  });

  it("lists the elements that are not fully drawn in the warnings section", () => {
    useMazeStore.getState().addCompositionElement("maze_area", { data: { floorId: "gone", area: null, offset: { x: 0, y: 0 } } });
    render(<CompositionsFeature />);
    const section = screen.getByTestId("composition-warnings");
    expect(within(section).queryByText(new RegExp(m["composition.area.problem.floor_missing"]()))).toBeNull();
    fireEvent.click(within(section).getByText(m["image_export.vector_by_walls.section_warnings"]({ count: "1" })));
    expect(within(section).getByText(new RegExp(m["composition.area.problem.floor_missing"]()))).toBeTruthy();
  });
});

describe("computeCompositionsCard", () => {
  it("is unavailable without a maze, warns with the count of warnings, and is set otherwise", () => {
    expect(computeCompositionsCard(false).status).toBe("unavailable");
    expect(computeCompositionsCard(true, 2)).toEqual({ status: "warning", comment: m["status.warnings_count"]({ count: 2 }) });
    expect(computeCompositionsCard(true, 0, true)).toEqual({ status: "set", comment: m["status.compositions_auto"]() });
    expect(computeCompositionsCard(true, 0, false, 3)).toEqual({ status: "set", comment: m["status.compositions_count"]({ count: 3 }) });
  });
});
