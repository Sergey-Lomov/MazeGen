import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { defaultTextData, TEXT_TYPE_ID } from "../composition/textData";
import { CIRCLE_TYPE_ID, LINE_TYPE_ID, RECTANGLE_TYPE_ID, validateCircleData, validateLineData, validateRectangleData } from "../composition/shapeData";
import { useMazeStore } from "../store/mazeStore";

const { prepareCompositionClick, selectCompositionElementAt } = await import("../pixi/imageExport/compositionClick");

const viewport = { x: 0, y: 0, scale: { x: 1, y: 1 } } as never;
const margin = () => ({ top: 0, right: 0, bottom: 0, left: 0 });

function load(visibleBottom = true): void {
  const rect = { ...validateRectangleData({}, "d"), x: 0, y: 0, width: 100, height: 100 };
  const circle = { ...validateCircleData({}, "d"), cx: 50, cy: 50, radius: 20 };
  const line = { ...validateLineData({}, "d"), nodes: [[200, 0], [300, 0]] };
  useMazeStore.setState({
    openCard: "image_export",
    compositions: [{
      id: "c",
      name: "C",
      elements: [
        { id: "rect", type: RECTANGLE_TYPE_ID, name: "R", visible: visibleBottom, locked: false, data: rect },
        { id: "circle", type: CIRCLE_TYPE_ID, name: "O", visible: true, locked: true, data: circle },
        { id: "line", type: LINE_TYPE_ID, name: "L", visible: true, locked: false, data: line },
      ],
    }],
    activeCompositionId: "c",
    selectedCompositionElementId: null,
  } as never);
}

const selected = () => useMazeStore.getState().selectedCompositionElementId;

beforeEach(() => useMazeStore.setState({ autoCompositions: false, compositionListOnTop: true } as never));
afterEach(() => useMazeStore.setState({ compositionListOnTop: false } as never));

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
  const text = { id: "text", type: TEXT_TYPE_ID, name: "T", visible: true, locked: false, data: { ...defaultTextData(1, "t"), x: 0, y: 0, width: 100, height: 40, rotation: 0 } };
  const area = { id: "area", type: "maze_area", name: "A", visible: true, locked: false, data: { floorId: "gone", area: null, offset: { x: 0, y: 0 } } };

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

describe("canvas selection with another panel on top", () => {
  beforeEach(() => {
    load();
    useMazeStore.setState({ compositionListOnTop: false, compositionEditOnTop: false } as never);
  });

  it("ignores clicks and leaves the selection alone", () => {
    useMazeStore.setState({ selectedCompositionElementId: "rect" } as never);
    selectCompositionElementAt(viewport, margin, 500, 500);
    expect(selected()).toBe("rect");
    selectCompositionElementAt(viewport, margin, 250, 3);
    expect(selected()).toBe("rect");
  });

  it("does not edit the selected shape, until a composition panel is on top again", async () => {
    const { selectedEditableShape } = await import("../pixi/imageExport/CompositionShapeController");
    useMazeStore.setState({ selectedCompositionElementId: "rect" } as never);
    expect(selectedEditableShape(useMazeStore.getState())).toBeNull();
    useMazeStore.getState().setCompositionPanelOnTop("edit", true);
    expect(selectedEditableShape(useMazeStore.getState())).not.toBeNull();
  });
});

describe("element editing in the store", () => {
  it("keeps the edited element selected until its editing ends", () => {
    load();
    const st = () => useMazeStore.getState();
    st().startCompositionElementEdit("line");
    expect(selected()).toBe("line");
    st().selectCompositionElement("rect");
    selectCompositionElementAt(viewport, margin, 500, 500);
    expect(selected()).toBe("line");
    st().endCompositionElementEdit();
    st().selectCompositionElement(null);
    expect(selected()).toBeNull();
  });
});
