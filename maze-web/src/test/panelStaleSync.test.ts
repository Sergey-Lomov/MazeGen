import { describe, it, expect, beforeEach, vi } from "vitest";
import { useMazeStore } from "../store/mazeStore";
import { baseStoreState } from "./storeTestHelpers";
import { panelEntry } from "./panelKit";

vi.mock("../wasm/mazeService", async (importActual) => ({
  ...(await importActual<typeof import("../wasm/mazeService")>()),
  generateMaze: vi.fn(),
  computeAnalytics: vi.fn(),
  getAvailableChecks: vi.fn(() => []),
  getAvailableStrategies: vi.fn(() => []),
}));

const get = () => useMazeStore.getState();
const kinds = (feature = get().openCard) => (get().panelStacks[feature] ?? []).map((e) => e.kind);

beforeEach(() => {
  useMazeStore.setState({ ...baseStoreState(), openCard: "zones", panelStacks: {}, panelUi: {}, overlays: [], panelCloseRequest: null });
});

describe("installPanelStaleSync (GitHub issue #1116)", () => {
  it("an editor whose draft ends closes with everything opened over it, and nothing else", () => {
    useMazeStore.setState({ zoneEditDraft: { id: 1, name: "", kind: "manual", cells: [] } as never });
    get().pushPanel("zones", {});
    get().pushPanel("zone-edit", { zoneId: 1 } as never);
    get().pushPanel("floors", {});
    expect(kinds()).toEqual(["zones", "zone-edit", "floors"]);

    useMazeStore.setState({ zoneEditDraft: null });
    expect(kinds()).toEqual(["zones"]);
  });

  it.each([{ tessellationKind: "hex" as const }, { tessellationParams: { first_ring_cells: 12 } }])(
    "closes split-node panels on every stack when changing %o", (change) => {
    useMazeStore.setState({ tessellationKind: "radial" });
    useMazeStore.setState({
      panelStacks: {
        preset_connections: [panelEntry("preset-list", {}), panelEntry("preset-split-nodes", { point: [1, 1] })],
        post_edit: [panelEntry("post-edit-changes", {}), panelEntry("post-edit-split-nodes", { point: [2, 2] })],
      },
    });
    expect(kinds("preset_connections")).toContain("preset-split-nodes");
    useMazeStore.setState(change);
    expect(kinds("preset_connections")).toEqual(["preset-list"]);
    expect(kinds("post_edit")).toEqual(["post-edit-changes"]);
  });

  it("the mirror panel is presented once while the mirror tool is wanted", () => {
    useMazeStore.setState({ openCard: "field_setup" });
    const floorId = get().activeFloorId;
    useMazeStore.setState({
      floorFields: { ...get().floorFields, [floorId]: { ...get().floorFields[floorId], fieldEditMode: "custom", fieldPrimitive: "mirror" } },
    });
    expect(kinds()).toContain("mirror");
    useMazeStore.setState({ seed: get().seed + 1 });
    expect(kinds().filter((k) => k === "mirror")).toHaveLength(1);
  });
});
