import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useMazeStore } from "../store/mazeStore";
import { watchSeamArrows } from "../pixi/seamArrowSync";
import { baseStoreState, TEST_FLOOR_ID } from "./storeTestHelpers";

vi.mock("../pixi/selectors/seamHop", () => ({ selectActiveSeamArrows: () => [] }));
vi.mock("../pixi/renderers/SeamArrowRenderer", () => ({ SeamArrowRenderer: class {} }));

const SETTLE_MS = 150;

/** A new cell set on the active floor: the `fieldPoints` reference changes, nothing else does. */
function editCells(): void {
  const state = useMazeStore.getState();
  const field = state.floorFields[TEST_FLOOR_ID];
  useMazeStore.setState({ floorFields: { ...state.floorFields, [TEST_FLOOR_ID]: { ...field, fieldPoints: new Set(field.fieldPoints) } } });
}

beforeEach(() => {
  vi.useFakeTimers();
  useMazeStore.setState(baseStoreState());
});

afterEach(() => {
  vi.useRealTimers();
});

describe("watchSeamArrows", () => {
  it("draws once at the start", async () => {
    const render = vi.fn();
    const unwatch = watchSeamArrows(render);
    await Promise.resolve();
    expect(render).toHaveBeenCalledTimes(1);
    unwatch();
  });

  it("draws a stroke of cell edits once, after the edits stop", async () => {
    const render = vi.fn();
    const unwatch = watchSeamArrows(render);
    await Promise.resolve();
    render.mockClear();

    for (let i = 0; i < 5; i++) {
      editCells();
      await vi.advanceTimersByTimeAsync(SETTLE_MS - 10);
    }
    expect(render).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(SETTLE_MS);
    expect(render).toHaveBeenCalledTimes(1);
    unwatch();
  });

  it("draws at once when the tessellation changes, not after the delay", async () => {
    const render = vi.fn();
    const unwatch = watchSeamArrows(render);
    await Promise.resolve();
    render.mockClear();

    editCells();
    useMazeStore.setState({ tessellationParams: { ...useMazeStore.getState().tessellationParams } });
    await Promise.resolve();
    expect(render).toHaveBeenCalledTimes(1);
    // The edit's own delayed draw is dropped with the immediate one.
    await vi.advanceTimersByTimeAsync(SETTLE_MS * 2);
    expect(render).toHaveBeenCalledTimes(1);
    unwatch();
  });

  it("draws nothing after it is unwatched in the middle of a stroke", async () => {
    const render = vi.fn();
    const unwatch = watchSeamArrows(render);
    await Promise.resolve();
    render.mockClear();

    editCells();
    unwatch();
    await vi.advanceTimersByTimeAsync(SETTLE_MS * 2);
    expect(render).not.toHaveBeenCalled();
  });
});
