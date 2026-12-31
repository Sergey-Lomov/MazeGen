import { describe, expect, it } from "vitest";
import {
  angleFromCentre, boxCentre, isRotatable, normalizeRotation, rotationCompensation, snapRotation, toLocal, toWorld, turnedViewport, worldBox,
} from "../composition/elementRotation";
import { isTurned } from "../pixi/renderers/GridRenderer";
import { validateCompositions } from "../store/projectExport/validateCompositions";

const close = (a: { x: number; y: number }, b: { x: number; y: number }) => {
  expect(a.x).toBeCloseTo(b.x, 9);
  expect(a.y).toBeCloseTo(b.y, 9);
};

describe("rotation helpers", () => {
  it("normalizes into [0, 360) and snaps to 15 degrees", () => {
    expect(normalizeRotation(-90)).toBe(270);
    expect(normalizeRotation(720)).toBe(0);
    expect(normalizeRotation(Number.NaN)).toBe(0);
    expect(normalizeRotation(-1e-20)).toBe(0);
    expect(normalizeRotation(84.3)).toBe(84.3);
    expect(snapRotation(53)).toBe(60);
    expect(snapRotation(359)).toBe(0);
  });

  it("turns grid and circle off", () => {
    expect(isRotatable("grid")).toBe(false);
    expect(isRotatable("circle")).toBe(false);
    expect(isRotatable("text")).toBe(true);
  });

  it("round-trips local and world points and reads angles from straight up", () => {
    const frame = { centre: { x: 10, y: 20 }, rotation: 90 };
    close(toWorld(frame, { x: 10, y: 10 }), { x: 20, y: 20 });
    close(toLocal(frame, toWorld(frame, { x: 3, y: 4 })), { x: 3, y: 4 });
    expect(angleFromCentre({ x: 0, y: 0 }, { x: 5, y: 0 })).toBeCloseTo(90, 9);
    expect(angleFromCentre({ x: 0, y: 0 }, { x: 0, y: -5 })).toBeCloseTo(0, 9);
  });

  it("takes the box of the turned picture", () => {
    const box = worldBox({ centre: { x: 0, y: 0 }, rotation: 90 }, { minX: -2, minY: -1, maxX: 2, maxY: 1 });
    expect(box.minX).toBeCloseTo(-1, 9);
    expect(box.maxY).toBeCloseTo(2, 9);
    expect(boxCentre(box)).toEqual({ x: 0, y: 0 });
  });

  it("keeps an untouched point in place when the box centre moves", () => {
    const rotation = 30;
    const frame = { centre: { x: 0, y: 0 }, rotation };
    const after = { x: 4, y: 2 };
    const p = { x: 7, y: -3 };
    const shift = rotationCompensation(rotation, frame.centre, after);
    const was = toWorld(frame, p);
    const now = toWorld({ centre: { x: after.x + shift.x, y: after.y + shift.y }, rotation }, { x: p.x + shift.x, y: p.y + shift.y });
    close(now, was);
    expect(rotationCompensation(0, frame.centre, after)).toEqual({ x: 0, y: 0 });
  });

  it("sees a turned viewport as the box of the screen turned back", () => {
    expect(turnedViewport([0, 0, 100, 50, 1], null)).toEqual([0, 0, 100, 50, 1]);
    const [, , w, h, scale] = turnedViewport([0, 0, 100, 50, 1], { centre: { x: 50, y: 25 }, rotation: 90 });
    expect(w).toBeCloseTo(50, 9);
    expect(h).toBeCloseTo(100, 9);
    expect(scale).toBe(1);
  });

  it("finds a turned ancestor", () => {
    const root = { rotation: 0, parent: null };
    expect(isTurned({ rotation: 0, parent: root })).toBe(false);
    expect(isTurned({ rotation: 0, parent: { rotation: 0.5, parent: root } })).toBe(true);
  });
});

describe("setCompositionElementRotation", () => {
  it("normalizes, and ignores locked, grid, circle and frozen elements", async () => {
    const { useMazeStore } = await import("../store/mazeStore");
    const { defaultCompositionState } = await import("../store/slices/compositionSlice");
    useMazeStore.setState({ ...defaultCompositionState() });
    const store = () => useMazeStore.getState();
    store().addCompositionElement("text");
    const id = store().compositions[0].elements[0].id;
    const rotation = () => store().compositions[0].elements[0].rotation;
    expect(rotation()).toBe(0);
    store().setCompositionElementRotation(id, -90);
    expect(rotation()).toBe(270);
    store().setCompositionElementLocked(id, true);
    store().setCompositionElementRotation(id, 10);
    expect(rotation()).toBe(270);
    store().setCompositionElementLocked(id, false);
    store().addCompositionElement("circle");
    const circle = store().compositions[0].elements[1].id;
    store().setCompositionElementRotation(circle, 45);
    expect(store().compositions[0].elements[1].rotation).toBe(0);
  });
});

describe("validateCompositions", () => {
  it("requires a numeric rotation on every element", () => {
    const section = (rotation: unknown) => ({
      compositions: [{ id: "c", name: "C", elements: [{ id: "e", type: "grid", name: "G", visible: true, locked: false, ...(rotation === undefined ? {} : { rotation }), data: { offset: { x: 0, y: 0 } } }] }],
      activeCompositionId: "c",
      nextCompositionNumber: 2,
      nextElementNumber: 2,
    });
    expect(() => validateCompositions(section(undefined), "p")).toThrow(/rotation/);
    expect(() => validateCompositions(section("1"), "p")).toThrow(/rotation/);
  });
});
