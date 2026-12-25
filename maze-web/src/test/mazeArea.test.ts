import { beforeEach, describe, expect, it, vi } from "vitest";
import { useMazeStore } from "../store/mazeStore";
import { defaultCompositionState, compositionTransientUi } from "../store/slices/compositionSlice";
import type { FloorTopologyInfo } from "../store/topologyInfo";
import { defaultAreaOffset, listFloorAreas, mazeAreaProblem, resolveMazeArea } from "../composition/mazeArea";
import { elementProblem } from "../composition/elementProblems";
import { elementSummary } from "../composition/elementSummary";
import { cellBounds } from "../domain/tessellationGeometry";
import type { FieldConfig } from "../fieldConfig";
import { compositionBounds } from "../pixi/imageExport/compositionBounds";
import { MAZE_AREA_TYPE_ID, validateMazeAreaData } from "../composition/mazeAreaData";
import { floorView } from "../pixi/floorView";
import * as m from "~/paraglide/messages";

let info: FloorTopologyInfo = { ok: true, info: { areas: [] } as never };
vi.mock("../store/topologyInfo", async (importActual) => ({
  ...(await importActual<typeof import("../store/topologyInfo")>()),
  floorTopologyInfo: () => info,
}));

const state = () => useMazeStore.getState();
const floorId = () => state().activeFloorId;
const withAreas = (areas: { index: number; cells: [number, number][] }[]): FloorTopologyInfo => ({ ok: true, info: { areas } as never });

describe("maze areas of a floor (GitHub issue #1100)", () => {
  beforeEach(() => {
    useMazeStore.setState({ ...defaultCompositionState(), ...compositionTransientUi });
    info = withAreas([{ index: 1, cells: [[0, 0], [1, 0]] }, { index: 4, cells: [[3, 3]] }]);
  });

  it("resolves a whole floor and a part by the core's index, and says why a part cannot be resolved", () => {
    const whole = resolveMazeArea(state(), { floorId: floorId(), area: null });
    expect(whole).toMatchObject({ ok: true, whole: true });
    expect(resolveMazeArea(state(), { floorId: floorId(), area: 4 })).toMatchObject({ ok: true, whole: false, cells: [[3, 3]] });
    expect(resolveMazeArea(state(), { floorId: floorId(), area: 2 })).toEqual({ ok: false, problem: "part_missing" });
    expect(resolveMazeArea(state(), { floorId: "gone", area: null })).toEqual({ ok: false, problem: "floor_missing" });
    info = { ok: false, error: "x" };
    expect(resolveMazeArea(state(), { floorId: floorId(), area: 1 })).toEqual({ ok: false, problem: "unavailable" });
  });

  it("reports the same problems without building the cells", () => {
    expect(mazeAreaProblem(state(), { floorId: floorId(), area: null })).toBeNull();
    expect(mazeAreaProblem(state(), { floorId: floorId(), area: 1 })).toBeNull();
    expect(mazeAreaProblem(state(), { floorId: floorId(), area: 2 })).toBe("part_missing");
    expect(mazeAreaProblem(state(), { floorId: "gone", area: null })).toBe("floor_missing");
    info = { ok: false, error: "x" };
    expect(mazeAreaProblem(state(), { floorId: floorId(), area: 1 })).toBe("unavailable");
    // A whole floor does not depend on the topology.
    expect(mazeAreaProblem(state(), { floorId: floorId(), area: null })).toBeNull();
  });

  it("lists the parts of every floor numbered from 1, in the core's order", () => {
    expect(listFloorAreas(state())).toEqual([
      { floorId: floorId(), title: state().floors[0].title, parts: [{ index: 1, part: 1, cells: 2 }, { index: 4, part: 2, cells: 1 }] },
    ]);
  });

  it("marks an element whose part is gone with a message, and leaves other elements unmarked", () => {
    const element = (area: number | null) => ({ id: "e", type: MAZE_AREA_TYPE_ID, name: "E", visible: true, locked: false, rotation: 0, data: { floorId: floorId(), area, offset: { x: 0, y: 0 } } });
    expect(elementProblem(element(1), state())).toBeNull();
    expect(elementProblem(element(2), state())).toBe(m["composition.area.problem.part_missing"]());
    expect(elementProblem({ ...element(2), type: "text" }, state())).toBeNull();
  });

  it("puts the first area where it lies and each next one to the right of the others, tops aligned", () => {
    const data = { floorId: floorId(), area: null };
    expect(defaultAreaOffset(state(), [], data)).toEqual({ x: 0, y: 0 });
    const first = { id: "e1", type: MAZE_AREA_TYPE_ID, name: "A", visible: true, locked: false, rotation: 0, data: { ...data, offset: { x: 0, y: 0 } } };
    const second = defaultAreaOffset(state(), [first], data);
    expect(second.x).toBeGreaterThan(0);
    const placed = { ...first, id: "e2", data: { ...data, offset: second } };
    expect(defaultAreaOffset(state(), [first, placed], data).x).toBeGreaterThan(second.x);
    expect(second.y).toBeCloseTo(0);
  });

  it("validates the saved data", () => {
    const good = { floorId: "f", area: null, offset: { x: 1, y: -2 } };
    expect(validateMazeAreaData(good, "d")).toEqual(good);
    expect(validateMazeAreaData({ ...good, area: 3 }, "d").area).toBe(3);
    expect(() => validateMazeAreaData({ ...good, area: -1 }, "d")).toThrow(/area/);
    expect(() => validateMazeAreaData({ ...good, area: 1.5 }, "d")).toThrow(/area/);
    expect(() => validateMazeAreaData({ ...good, area: undefined }, "d")).toThrow(/area/);
    expect(() => validateMazeAreaData({ ...good, offset: { x: 1 } }, "d")).toThrow(/offset\.y/);
    expect(() => validateMazeAreaData({ ...good, floorId: 1 }, "d")).toThrow(/floorId/);
  });
});

describe("composition list summary and bounds (GitHub issue #1100)", () => {
  const margin = () => ({ left: 0, right: 0, top: 0, bottom: 0 });
  const el = (id: string, type: string, data: unknown, visible = true) => ({ id, type, name: id, visible, locked: false, rotation: 0, data });
  const area = (areaIndex: number | null, offset = { x: 0, y: 0 }) => el("a", MAZE_AREA_TYPE_ID, { floorId: floorId(), area: areaIndex, offset });
  const text = (x: number, y: number, visible = true) => el("t", "text", { x, y, width: 50, height: 20, text: "Hi", font: { family: "", weight: 400 }, fontSize: 10, color: "#ffffff", align: "top_left", textMargin: 1, backgroundShape: "none", cornerRadius: 3, skew: 20, gap: 0, borderWidth: 0, fillColor: 0, borderColor: 0 }, visible);
  const withComposition = (...elements: ReturnType<typeof el>[]) => {
    const s = defaultCompositionState();
    useMazeStore.setState({ ...s, compositions: [{ ...s.compositions[0], elements }] });
    return state();
  };

  beforeEach(() => {
    useMazeStore.setState({ ...defaultCompositionState(), ...compositionTransientUi });
    info = withAreas([{ index: 1, cells: [[0, 0], [1, 0]] }]);
  });

  it("names the kind first: the cells of an area, the quoted text of a text, only the kind for an area that is gone", () => {
    expect(elementSummary(area(1), state())).toBe(m["composition.summary.maze_area"]({ cells: 2 }));
    expect(elementSummary(area(null), state())).toBe(m["composition.summary.maze_area"]({ cells: (resolveMazeArea(state(), { floorId: floorId(), area: null }) as { cells: unknown[] }).cells.length }));
    expect(elementSummary(area(7), state())).toBe(m["composition.type.maze_area"]());
    expect(elementSummary(text(0, 0), state())).toBe(m["composition.summary.text"]({ text: "Hi" }));
  });

  it("is the union of the visible elements, with an area's cells moved by its offset", () => {
    const own = cellBounds([[0, 0], [1, 0]], (resolveMazeArea(state(), { floorId: floorId(), area: 1 }) as { cfg: FieldConfig }).cfg);
    const moved = withComposition(area(1, { x: 500, y: -40 }));
    expect(compositionBounds(moved, margin)).toEqual({ minX: own.minX + 500, minY: own.minY - 40, maxX: own.maxX + 500, maxY: own.maxY - 40 });
    const both = compositionBounds(withComposition(area(1, { x: 500, y: -40 }), text(-30, 900)), margin)!;
    expect(both.minX).toBe(-30);
    expect(both.maxX).toBeCloseTo(own.maxX + 500);
    expect(both.minY).toBeCloseTo(own.minY - 40);
    expect(both.maxY).toBeGreaterThan(900);
  });

  it("grows an area by the mode's margin, skips hidden and unresolved elements, and is null for nothing to draw", () => {
    const plain = compositionBounds(withComposition(area(1)), margin)!;
    // The area box is cached by the identity of its data (the margin is part of the environment, not the key): fresh data per margin.
    const grown = compositionBounds(withComposition(area(1)), () => ({ left: 3, right: 4, top: 5, bottom: 6 }))!;
    expect(grown).toEqual({ minX: plain.minX - 3, minY: plain.minY - 5, maxX: plain.maxX + 4, maxY: plain.maxY + 6 });
    expect(compositionBounds(withComposition(area(1), text(5000, 5000, false)), margin)).toEqual(plain);
    expect(compositionBounds(withComposition(area(9)), margin)).toBeNull();
    expect(compositionBounds(withComposition(), margin)).toBeNull();
  });
});

describe("floor view", () => {
  it("is the state itself for the active floor, null for a missing floor, and stable for the same state and floor", () => {
    const s = state();
    expect(floorView(s, s.activeFloorId)).toBe(s);
    expect(floorView(s, "gone")).toBeNull();
    s.addFloor();
    const next = state();
    const other = next.floors.find((f) => f.id !== next.activeFloorId)!.id;
    const view = floorView(next, other)!;
    expect(view.activeFloorId).toBe(other);
    expect(view.nodes).toBe(next.nodes);
    expect(floorView(next, other)).toBe(view);
    expect(floorView(next, other)!.activeFieldConfig).toBe(view.activeFieldConfig);
  });
});
