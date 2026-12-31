import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Container } from "pixi.js";
import { useMazeStore } from "../store/mazeStore";
import { compositionTransientUi, defaultCompositionState } from "../store/slices/compositionSlice";
import { RECTANGLE_TYPE_ID, CIRCLE_TYPE_ID, validateRectangleData, type RectangleData } from "../composition/shapeData";
import { toWorld } from "../composition/elementRotation";
import { compositionBounds, elementBox, elementFrame, pickCompositionElement, rotationFrame, rotationHandle, withBoxCache } from "../pixi/imageExport/compositionBounds";
import { CompositionLayer } from "../pixi/imageExport/CompositionLayer";

const { CompositionShapeController } = await import("../pixi/imageExport/CompositionShapeController");

const margin = () => ({ left: 0, right: 0, top: 0, bottom: 0 });
const viewport = { x: 0, y: 0, scale: { x: 1, y: 1 } } as never;
const hooks = { start: () => {}, move: () => {}, end: () => {} };
const rect = (width: number, height: number): RectangleData => ({ ...validateRectangleData({}, "d"), x: 0, y: 0, width, height });
const element = (rotation: number, data: RectangleData, locked = false, type = RECTANGLE_TYPE_ID) => ({ id: "e", type, name: "R", visible: true, locked, rotation, data });
const load = (el: ReturnType<typeof element>) => useMazeStore.setState({
  ...defaultCompositionState(),
  ...compositionTransientUi,
  openCard: "compositions",
  compositions: [{ id: "c", name: "C", elements: [el] }],
  activeCompositionId: "c",
  selectedCompositionElementId: "e",
} as never);
const current = () => useMazeStore.getState().compositions[0].elements[0];

beforeEach(() => useMazeStore.setState({ ...defaultCompositionState(), ...compositionTransientUi, autoCompositions: false } as never));
afterEach(() => useMazeStore.setState({ openCard: "generation" } as never));

describe("rotating by the canvas handle", () => {
  it("turns about the frame's centre, in tenths of a degree, and Shift snaps to 15", () => {
    load(element(0, rect(100, 100)));
    const controller = new CompositionShapeController(() => viewport, hooks);
    // The handle is 26 screen pixels above the middle of the top edge.
    controller.onPointerDown(50, -26, 0);
    controller.onPointerMove(150, 50);
    expect(current().rotation).toBe(90);
    controller.onPointerMove(150, 40);
    expect(current().rotation).toBe(84.3);
    controller.onPointerMove(150, 40, 1, true);
    expect(current().rotation).toBe(90);
    controller.onPointerUp();
    expect(current().data).toEqual(rect(100, 100));
  });

  it("does not grab a locked element's handle", () => {
    load(element(0, rect(100, 100), true));
    expect(rotationHandle(current() as never, useMazeStore.getState(), margin, 1)).toBeNull();
  });
});

describe("editing a turned element", () => {
  it("keeps the corner opposite the dragged one where it is on the canvas", () => {
    load(element(90, rect(100, 100)));
    const before = toWorld(rotationFrame(current() as never, useMazeStore.getState(), margin), { x: 0, y: 0 });
    const controller = new CompositionShapeController(() => viewport, hooks);
    // Turned 90 degrees about (50, 50), the bottom right corner lies at (0, 100).
    controller.onPointerDown(0, 100, 0);
    controller.onPointerMove(0, 130);
    const data = current().data as RectangleData;
    expect([data.width, data.height]).toEqual([130, 100]);
    const after = toWorld(rotationFrame(current() as never, useMazeStore.getState(), margin), { x: data.x, y: data.y });
    expect(after.x).toBeCloseTo(before.x, 6);
    expect(after.y).toBeCloseTo(before.y, 6);
  });

  it("moves by the pointer's shift on the canvas", () => {
    load(element(90, rect(100, 20)));
    const controller = new CompositionShapeController(() => viewport, hooks);
    // Turned about (50, 10), the frame covers x 40..60 and y -40..60.
    controller.onPointerDown(50, -30, 0);
    controller.onPointerMove(80, -20);
    const data = current().data as RectangleData;
    expect([data.x, data.y]).toEqual([30, 10]);
  });
});

describe("picking and bounds of a turned element", () => {
  const state = () => useMazeStore.getState();

  it("hits the turned picture, not the upright one", () => {
    load(element(90, rect(100, 20)));
    expect(pickCompositionElement(state(), margin, { x: 50, y: -30 }, 1)).toBe("e");
    expect(pickCompositionElement(state(), margin, { x: 90, y: 10 }, 1)).toBeNull();
  });

  it("takes the box of the turned frame and puts the handle above its turned top edge", () => {
    load(element(90, rect(100, 20)));
    const box = compositionBounds(state(), margin)!;
    // The default border widens the picture a little.
    expect(box.minX).toBeCloseTo(40, -1);
    expect(box.maxX).toBeCloseTo(60, -1);
    expect(box.minY).toBeCloseTo(-40, -1);
    expect(box.maxY).toBeCloseTo(60, -1);
    const handle = rotationHandle(current() as never, state(), margin, 1)!;
    expect(handle.handle.x).toBeCloseTo(86, 6);
    expect(handle.handle.y).toBeCloseTo(10, 6);
  });

  it("turns the outline of a frame type, and gives a circle no handle", () => {
    load(element(90, rect(100, 20), false, "image"));
    expect(elementFrame(current() as never, state(), margin)).toBeNull();
    load(element(0, rect(100, 100), false, CIRCLE_TYPE_ID));
    expect(rotationHandle(current() as never, state(), margin, 1)).toBeNull();
    expect(rotationFrame(current() as never, state(), margin)).toBeNull();
  });
});

describe("rotation on the canvas layer and in the store", () => {
  it("turns the element's holder about the centre of its box", () => {
    useMazeStore.setState({ ...defaultCompositionState(), ...compositionTransientUi, openCard: "image_export" });
    const parent = new Container();
    const layer = new CompositionLayer(parent, margin);
    useMazeStore.getState().addCompositionElement("rectangle");
    const holder = () => parent.children[0].children[0] as Container;
    expect(holder().rotation).toBe(0);
    useMazeStore.getState().setCompositionElementRotation("element_1", 90);
    expect(holder().rotation).toBeCloseTo(Math.PI / 2, 9);
    expect(holder().pivot.x).toBe(holder().position.x);
    layer.destroy();
  });

  it("is ignored while auto compositions are on", () => {
    useMazeStore.setState({ ...defaultCompositionState(), ...compositionTransientUi });
    useMazeStore.getState().addCompositionElement("text");
    useMazeStore.setState({ autoCompositions: true } as never);
    useMazeStore.getState().setCompositionElementRotation("element_1", 45);
    expect(current().rotation).toBe(0);
  });
});

describe("box cache scope", () => {
  it("computes an element's box once inside the scope and afresh outside it", () => {
    load(element(0, rect(100, 100)));
    const ask = () => elementBox(RECTANGLE_TYPE_ID, current().data, useMazeStore.getState(), margin);
    expect(ask()).not.toBe(ask());
    withBoxCache(() => {
      const first = ask();
      expect(ask()).toBe(first);
      // A nested scope starts its own cache.
      withBoxCache(() => expect(ask()).not.toBe(first));
    });
  });
});
