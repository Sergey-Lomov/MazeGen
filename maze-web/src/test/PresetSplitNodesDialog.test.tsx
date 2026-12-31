import { describe, expect, it, vi, beforeEach } from "vitest";


import { render, screen, fireEvent } from "@testing-library/react";
import { PresetSplitNodesDialog } from "../components/features/PresetSplitNodesDialog";
import { useMazeStore } from "../store/mazeStore";
import { presetEndpoint } from "../domain/presetEndpoint";
import { baseStoreState } from "./storeTestHelpers";
import { setCellFocusApplier } from "../pixi/viewportScaleBridge";
import { markersPatch } from "./presetMarkerHelpers";

vi.mock("../components/features/ToolGlyph", () => ({
  ToolGlyph: ({ tool }: { tool: string }) => tool,
}));

beforeEach(() => {
  setCellFocusApplier(null);
  useMazeStore.setState({
    ...baseStoreState(),
    presetSplitPoints: { "2,2": [0] },
    presetConnections: new Map(),
    presetTeleports: [],
    presetVerticalPassages: [],
    presetElevators: [],
    ...markersPatch({ start: null, finish: null }),
    presetGenSource: presetEndpoint([2, 2], 0),
    lockedNodes: new Map(),
    autoLockedNodes: new Set(),
    presetActiveSplitNode: {},
  });
});

describe("PresetSplitNodesDialog", () => {
  it("focuses the edited cell through the shared canvas command", () => {
    const focus = vi.fn();
    setCellFocusApplier(focus);
    render(<PresetSplitNodesDialog point={[2, 2]} />);

    fireEvent.click(screen.getByRole("button", { name: "Focus cell" }));

    expect(focus).toHaveBeenCalledWith([2, 2]);
  });

  it("shows a preset generation source in the node's elements", () => {
    render(<PresetSplitNodesDialog point={[2, 2]} />);

    expect(screen.getByText("Gen source")).toBeInTheDocument();
  });

  it.each(["wall", "undefined"] as const)("shows a %s edge as a two-way link whichever way the entry is stored", (state) => {
    const ends = [
      { from: presetEndpoint([2, 2], 0), to: presetEndpoint([3, 2]) },
      { from: presetEndpoint([3, 2]), to: presetEndpoint([2, 2], 0) },
    ];
    for (const entry of ends) {
      useMazeStore.setState({ presetConnections: new Map([["k", { ...entry, state, source: "user" }]]) });
      const { unmount } = render(<PresetSplitNodesDialog point={[2, 2]} />);

      const links = screen.getAllByText(/^<-> \d:\d$/);
      for (const link of links) expect(link.textContent).toContain("<->");
      unmount();
    }
  });
});
