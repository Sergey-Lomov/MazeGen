import { setCompositionPlacementMargin } from "../pixi/imageExport/compositionPlacement";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { defaultTextData, TEXT_TYPE_ID } from "../composition/textData";
import { CIRCLE_TYPE_ID, LINE_TYPE_ID, RECTANGLE_TYPE_ID, validateCircleData, validateLineData, validateRectangleData } from "../composition/shapeData";
import { useMazeStore } from "../store/mazeStore";
import { editingCompositionElementId } from "./panelKit";

const { prepareCompositionClick, selectCompositionElementAt } = await import("../pixi/imageExport/compositionClick");
const { CompositionShapeController } = await import("../pixi/imageExport/CompositionShapeController");

const viewport = { x: 0, y: 0, scale: { x: 1, y: 1 } } as never;
const margin = () => ({ top: 0, right: 0, bottom: 0, left: 0 });

function load(visibleBottom = true): void {
  const rect = { ...validateRectangleData({}, "d"), x: 0, y: 0, width: 100, height: 100 };
  const circle = { ...validateCircleData({}, "d"), cx: 50, cy: 50, radius: 20 };
  const line = { ...validateLineData({}, "d"), nodes: [[200, 0], [300, 0]] };
  useMazeStore.setState({
    openCard: "compositions",
    compositions: [{
      id: "c",
      name: "C",
      elements: [
        { id: "rect", type: RECTANGLE_TYPE_ID, name: "R", visible: visibleBottom, locked: false, rotation: 0, data: rect },
        { id: "circle", type: CIRCLE_TYPE_ID, name: "O", visible: true, locked: true, rotation: 0, data: circle },
        { id: "line", type: LINE_TYPE_ID, name: "L", visible: true, locked: false, rotation: 0, data: line },
      ],
    }],
    activeCompositionId: "c",
    selectedCompositionElementId: null,
  } as never);
}

const selected = () => useMazeStore.getState().selectedCompositionElementId;

beforeEach(() => useMazeStore.setState({ autoCompositions: false, openCard: "compositions", panelStacks: {} } as never));
afterEach(() => useMazeStore.setState({ compositionTool: null, compositionPlacement: null } as never));

describe("canvas click selection (GitHub issue #1102)", () => {
  beforeEach(() => load());

  it("selects the element under the pointer", () => {
    selectCompositionElementAt(viewport, margin, 5, 5);
    expect(selected()).toBe("rect");
  });

  it("skips a locked element, so the one under it is picked", () => {
    selectCompositionElementAt(viewport, margin, 50, 50);
    expect(selected()).toBe("rect");
  });

  it("selects nothing while auto compositions are on", () => {
    useMazeStore.setState({ autoCompositions: true } as never);
    selectCompositionElementAt(viewport, margin, 50, 50);
    expect(selected()).toBeNull();
    useMazeStore.setState({ autoCompositions: false } as never);
  });

  it("skips hidden elements", () => {
    load(false);
    selectCompositionElementAt(viewport, margin, 5, 5);
    expect(selected()).toBeNull();
  });

  it("picks a line only near its stroke", () => {
    selectCompositionElementAt(viewport, margin, 250, 3);
    expect(selected()).toBe("line");
    selectCompositionElementAt(viewport, margin, 250, 40);
    expect(selected()).toBeNull();
  });

  it("clears the selection on a click that misses every element", () => {
    selectCompositionElementAt(viewport, margin, 5, 5);
    selectCompositionElementAt(viewport, margin, 500, 500);
    expect(selected()).toBeNull();
  });

  it("keeps the selected shape when a key point of it is clicked", () => {
    useMazeStore.setState({ selectedCompositionElementId: "line" } as never);
    selectCompositionElementAt(viewport, margin, 300, 4);
    expect(selected()).toBe("line");
  });
});

describe("what a canvas click can hit", () => {
  const elements = (...list: unknown[]) => useMazeStore.setState({ compositions: [{ id: "c", name: "C", elements: list }] } as never);
  const text = { id: "text", type: TEXT_TYPE_ID, name: "T", visible: true, locked: false, rotation: 0, data: { ...defaultTextData(1, "t"), x: 0, y: 0, width: 100, height: 40 } };
  const area = { id: "area", type: "maze_area", name: "A", visible: true, locked: false, rotation: 0, data: { floorId: "gone", area: null, offset: { x: 0, y: 0 } } };

  beforeEach(() => load());

  it("hits a text anywhere inside its frame and nowhere outside it", () => {
    elements(text);
    selectCompositionElementAt(viewport, margin, 50, 20);
    expect(selected()).toBe("text");
    selectCompositionElementAt(viewport, margin, 150, 20);
    expect(selected()).toBeNull();
  });

  it("still picks a shape when a maze area is among the visible elements", () => {
    const rect = useMazeStore.getState().compositions[0].elements[0];
    elements(area, rect);
    selectCompositionElementAt(viewport, margin, 5, 5);
    expect(selected()).toBe("rect");
  });

  it("decides at the press: the shape moving away before the release does not turn the click into a deselect", () => {
    const apply = prepareCompositionClick(viewport, margin, 5, 5);
    useMazeStore.getState().updateCompositionElementData("rect", { ...validateRectangleData({}, "d"), x: 900, y: 900, width: 10, height: 10 });
    apply();
    expect(selected()).toBe("rect");
  });
});

describe("canvas placement with an element tool picked (GitHub issue #1120)", () => {
  const pan = { start: () => {}, move: () => {}, end: () => {} };
  const controller = () => new CompositionShapeController(() => viewport, pan, margin);
  const last = () => useMazeStore.getState().compositions[0].elements.at(-1)!;

  beforeEach(() => {
    load();
    setCompositionPlacementMargin(margin);
    useMazeStore.setState({ autoCompositions: false } as never);
  });

  it("places the element centred at the press, selects it, opens its properties and returns to selection", () => {
    useMazeStore.getState().setCompositionTool("circle");
    const c = controller();
    c.onPointerDown(500, 400, 0);
    c.onPointerUp();
    const state = useMazeStore.getState();
    const added = last();
    expect(added.type).toBe("circle");
    expect(state.selectedCompositionElementId).toBe(added.id);
    expect(editingCompositionElementId()).toBe(added.id);
    expect(state.compositionTool).toBeNull();
    const data = added.data as { cx: number; cy: number };
    expect(data.cx).toBeCloseTo(500);
    expect(data.cy).toBeCloseTo(400);
  });

  it("starts the next element with a press that misses the current one, keeping the edits made to the current one", () => {
    useMazeStore.getState().setCompositionTool("rectangle", true);
    const c = controller();
    c.onPointerDown(500, 400, 0);
    c.onPointerUp();
    const first = last();
    useMazeStore.getState().updateCompositionElementData(first.id, { ...(first.data as object), fillColor: 0x123456 });
    c.onPointerDown(900, 900, 0);
    c.onPointerUp();
    const state = useMazeStore.getState();
    expect(state.compositions[0].elements.filter((e) => e.type === "rectangle")).toHaveLength(3);
    expect(state.selectedCompositionElementId).toBe(last().id);
    expect(state.compositions[0].elements.find((e) => e.id === first.id)!.data).toMatchObject({ fillColor: 0x123456 });
  });

  it("edits the selected element when the press lands on it, instead of starting another", () => {
    useMazeStore.getState().setCompositionTool("rectangle");
    const c = controller();
    c.onPointerDown(500, 400, 0);
    c.onPointerUp();
    const count = useMazeStore.getState().compositions[0].elements.length;
    const before = last().data as { x: number; y: number };
    c.onPointerDown(before.x + 10, before.y + 10, 0);
    c.onPointerMove(before.x + 30, before.y + 10, 1);
    c.onPointerUp();
    expect(useMazeStore.getState().compositions[0].elements).toHaveLength(count);
    expect((last().data as { x: number }).x).toBeCloseTo(before.x + 20);
  });

  it("keeps a sticky tool picked for more placements", () => {
    useMazeStore.getState().setCompositionTool("circle", true);
    const c = controller();
    c.onPointerDown(500, 400, 0);
    c.onPointerUp();
    c.onPointerDown(600, 400, 0);
    c.onPointerUp();
    expect(useMazeStore.getState().compositionTool).toBe("circle");
    expect(useMazeStore.getState().compositions[0].elements.filter((e) => e.type === "circle")).toHaveLength(3);
  });

  it("leaves the point to the dialog of a type that needs its source", () => {
    useMazeStore.getState().setCompositionTool("image");
    const c = controller();
    c.onPointerDown(30, 40, 0);
    c.onPointerUp();
    const state = useMazeStore.getState();
    expect(state.compositions[0].elements).toHaveLength(3);
    expect(state.compositionPlacement).toEqual({ tool: "image", x: 30, y: 40 });
    expect(state.compositionTool).toBeNull();
  });

  it("selects nothing by a click while a tool is picked", () => {
    useMazeStore.getState().setCompositionTool("circle");
    selectCompositionElementAt(viewport, margin, 5, 5);
    expect(selected()).not.toBe("rect");
  });
});

describe("element editing in the store", () => {
  it("moves the selection, and the open editing with it, when another element is selected or the canvas is clicked empty", () => {
    load();
    const st = () => useMazeStore.getState();
    st().startCompositionElementEdit("line");
    expect(selected()).toBe("line");
    st().selectCompositionElement("rect");
    expect(selected()).toBe("rect");
    expect(editingCompositionElementId()).toBe("rect");
    selectCompositionElementAt(viewport, margin, 5000, 5000);
    expect(selected()).toBeNull();
    expect(editingCompositionElementId()).toBeNull();
  });
});
