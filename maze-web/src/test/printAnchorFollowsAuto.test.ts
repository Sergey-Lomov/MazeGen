import { beforeEach, describe, expect, it } from "vitest";
import { useMazeStore } from "../store/mazeStore";

const print = () => useMazeStore.getState().pngExportSettings.print;
const setPrint = (patch: Partial<ReturnType<typeof print>>) => useMazeStore.setState((s) => ({ pngExportSettings: { ...s.pngExportSettings, print: { ...s.pngExportSettings.print, ...patch } } }));

describe("print position and auto compositions", () => {
  beforeEach(() => {
    useMazeStore.setState({ autoCompositions: true });
    setPrint({ anchor: "center", anchorChosen: false });
  });

  it("turns Original when auto compositions go off and back to centre when they go on, until the user picks one", () => {
    useMazeStore.getState().setAutoCompositions(false);
    expect(print().anchor).toBe("origin");
    useMazeStore.getState().setAutoCompositions(true);
    expect(print().anchor).toBe("center");
  });

  it("leaves a position the user picked", () => {
    useMazeStore.getState().setPrintAnchor("top_left");
    expect(print().anchorChosen).toBe(true);
    useMazeStore.getState().setAutoCompositions(false);
    expect(print().anchor).toBe("top_left");
  });

  it("counts panning under the frame as a choice", () => {
    useMazeStore.getState().setPrintCustomPlacement(2, 5, 5);
    expect(print().anchorChosen).toBe(true);
    useMazeStore.getState().setAutoCompositions(false);
    expect(print().anchor).toBe("custom");
  });
});
