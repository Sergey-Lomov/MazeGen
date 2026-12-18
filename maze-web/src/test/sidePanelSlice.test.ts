import { describe, it, expect, beforeEach, vi } from "vitest";
import { useMazeStore } from "../store/mazeStore";
import { baseStoreState } from "./storeTestHelpers";
import { hasPanelOfKind, selectActivePanelUid, selectIsTopPanel, selectKeepsFlowWidth, topEntryOfKind } from "../store/sidePanelSelectors";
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

describe("side panel stacks (GitHub issue #1116)", () => {
  it("push opens a child of the top, replace closes the whole stack first", () => {
    get().pushPanel("zones", {});
    get().pushPanel("zone-groups", {});
    const [root, child] = get().panelStacks.zones!;
    expect(child.parentUid).toBe(root.uid);
    get().replacePanels("zone-groups", {});
    expect(kinds()).toEqual(["zone-groups"]);
    expect(get().panelStacks.zones![0].parentUid).toBeNull();
  });

  it("an identical re-open trims what is above the entry and never reorders", () => {
    get().pushPanel("zones", {});
    get().pushPanel("zone-groups", {});
    get().pushPanel("zones", {});
    expect(kinds()).toEqual(["zones"]);
  });

  it("a single kind opened with other params replaces its existing entry", () => {
    get().pushPanel("zones", {});
    get().pushPanel("zones", { other: 1 } as never);
    expect(kinds()).toEqual(["zones"]);
  });

  it("a multiple kind keeps one entry per params", () => {
    useMazeStore.setState({ openCard: "preset_connections", presetConnectionsTool: "manage_split_nodes" });
    get().pushPanel("preset-split-nodes", { point: [1, 1] });
    get().pushPanel("preset-split-nodes", { point: [2, 2] });
    expect((get().panelStacks.preset_connections ?? []).filter((e) => e.kind === "preset-split-nodes")).toHaveLength(2);
    expect(topEntryOfKind(get(), "preset-split-nodes")?.params).toEqual({ point: [2, 2] });
  });

  it("closing an entry closes its descendants with it", () => {
    get().pushPanel("zones", {});
    get().pushPanel("zone-groups", {});
    get().closePanel(get().panelStacks.zones![0].uid, "cancel");
    expect(kinds()).toEqual([]);
  });

  it("closing reports its reason to the kind's cleanup", () => {
    useMazeStore.setState({ zoneEditDraft: { id: 1, name: "", kind: "manual", cells: [] }, zoneEditIsNew: true });
    get().pushPanel("zone-edit", {});
    get().closePanel(get().panelStacks.zones![0].uid, "cancel");
    expect(get().zoneEditDraft).toBeNull();
  });

  it("a close asked by the user waits for the confirmation of an entry with unapplied changes", () => {
    useMazeStore.setState({ zoneEditDraft: { id: 1, name: "", kind: "manual", cells: [] }, zoneEditIsNew: true });
    get().pushPanel("zone-edit", {});
    const entry = get().panelStacks.zones![0];
    get().requestClosePanel(entry.uid);
    expect(get().panelCloseRequest).toEqual({ askerUid: entry.uid, targetUid: entry.uid });
    expect(kinds()).toEqual(["zone-edit"]);
    get().dismissPanelClose();
    expect(get().panelCloseRequest).toBeNull();
    expect(kinds()).toEqual(["zone-edit"]);
    get().requestClosePanel(entry.uid);
    get().confirmPanelClose();
    expect(kinds()).toEqual([]);
  });

  it("an entry that needs no confirmation closes at once", () => {
    get().pushPanel("zones", {});
    get().requestClosePanel(get().panelStacks.zones![0].uid);
    expect(get().panelCloseRequest).toBeNull();
    expect(kinds()).toEqual([]);
  });

  it("retarget changes the params of the entry in place", () => {
    useMazeStore.setState({ openCard: "preset_connections", presetConnectionsTool: "manage_split_nodes" });
    get().pushPanel("preset-split-nodes", { point: [1, 1] });
    const uid = topEntryOfKind(get(), "preset-split-nodes")!.uid;
    get().retargetPanel(uid, { point: [3, 3] });
    expect(get().panelStacks.preset_connections).toHaveLength(2);
    expect(topEntryOfKind(get(), "preset-split-nodes")).toMatchObject({ uid, params: { point: [3, 3] } });
  });

  it("per-panel UI state is kept per entry, ignored for a missing entry and dropped with the entry", () => {
    get().pushPanel("zones", {});
    const uid = get().panelStacks.zones![0].uid;
    get().setPanelUi(uid, "tab", 2);
    get().setPanelUi("missing", "tab", 1);
    expect(get().panelUi).toEqual({ [uid]: { tab: 2 } });
    get().closePanel(uid, "cancel");
    expect(get().panelUi).toEqual({});
  });
});

describe("side panel stacks across features", () => {
  it("the first visit applies the initial stack once; an emptied stack stays empty", () => {
    useMazeStore.setState({ openCard: "post_edit" });
    get().ensureInitialStack("post_edit");
    expect(kinds("post_edit")).toEqual(["post-edit-changes"]);
    get().closePanel(get().panelStacks.post_edit![0].uid, "cancel");
    get().ensureInitialStack("post_edit");
    expect(get().panelStacks.post_edit).toEqual([]);
  });

  it("a stack comes back as it was after a round trip, including editors and tools backed by the store", () => {
    useMazeStore.setState({ openCard: "preset_connections" });
    get().ensureInitialStack("preset_connections");
    useMazeStore.setState({ presetConnectionsTool: "manage_split_nodes" });
    get().pushPanel("preset-split-nodes", { point: [1, 1] });
    expect(kinds()).toEqual(["preset-list", "preset-split-nodes"]);

    get().setOpenCard("generation");
    expect(kinds("preset_connections")).toEqual(["preset-list", "preset-split-nodes"]);
    get().setOpenCard("preset_connections");
    expect(kinds("preset_connections")).toEqual(["preset-list", "preset-split-nodes"]);
  });

  it("an entry whose state lives in its opener's component is dropped on leave", () => {
    useMazeStore.setState({ openCard: "generation" });
    get().pushPanel("zone-override-target", { params: [], overrideId: null } as never);
    get().setOpenCard("zones");
    get().setOpenCard("generation");
    expect(kinds("generation")).not.toContain("zone-override-target");
  });

  it("the debug panel survives a round trip while debug mode is on", () => {
    useMazeStore.setState({ openCard: "generation", debugMode: true });
    get().replacePanels("debug", {});
    get().setOpenCard("zones");
    get().setOpenCard("generation");
    expect(kinds("generation")).toEqual(["debug"]);
  });

  it("an entry that went stale while its feature was closed is removed before the feature is shown", () => {
    useMazeStore.setState({ openCard: "compositions" });
    get().ensureInitialStack("compositions");
    get().setOpenCard("generation");
    useMazeStore.setState({ panelStacks: { ...get().panelStacks, compositions: [...get().panelStacks.compositions!, panelEntry("debug", {})] }, debugMode: false });
    get().setOpenCard("compositions");
    expect(kinds("compositions")).not.toContain("debug");
  });

  it("a stack that was never visited has no key", () => {
    expect(get().panelStacks.analytics).toBeUndefined();
  });
});

describe("side panel selectors", () => {
  it("the top entry is the active panel and a lower one is covered", () => {
    get().pushPanel("zones", {});
    get().pushPanel("zone-groups", {});
    const [root, top] = get().panelStacks.zones!;
    expect(selectActivePanelUid(get())).toBe(top.uid);
    expect(selectIsTopPanel(top.uid)(get())).toBe(true);
    expect(selectIsTopPanel(root.uid)(get())).toBe(false);
    expect(hasPanelOfKind(get(), "zones")).toBe(true);
  });

  it("an overlay above the top entry takes the active place and lets the panel under it keep its width", () => {
    get().pushPanel("zones", {});
    const root = get().panelStacks.zones![0];
    get().registerOverlay("picker");
    expect(selectActivePanelUid(get())).toBe("picker");
    expect(selectIsTopPanel(root.uid)(get())).toBe(false);
    expect(selectKeepsFlowWidth(root.uid)(get())).toBe(true);
    get().unregisterOverlay("picker");
    expect(selectActivePanelUid(get())).toBe(root.uid);
  });

  it("leaving a feature drops its overlays", () => {
    get().registerOverlay("picker");
    get().setOpenCard("generation");
    expect(get().overlays).toEqual([]);
  });
});
