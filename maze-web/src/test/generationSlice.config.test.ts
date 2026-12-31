import { describe, it, expect, vi, beforeEach } from "vitest";
import { useMazeStore } from "../store/mazeStore";
import { presetEndpoint } from "../domain/presetEndpoint";
import { nodeEndpoint } from "../domain/postEditEndpoint";
import { encodePoint } from "../domain/tessellationProjection";
import { buildExactGenerateCallPayload, generateWithSeedAsync } from "../store/slices/generationSlice";
import { serializeProject } from "../store/projectExport";
import { TRANSIENT_UI_STATE } from "../store/transientUiState";
import { DEFAULT_VECTOR_BY_CORRIDORS_SETTINGS } from "../store/slices/imageExportSlice";
import { baseStoreState, mockSnapshot, mockGenerateMazeResult, resetGenerationMocks, encodeEdgeAddedTape, TEST_FLOOR_ID, baseFloorFieldConfig } from "./storeTestHelpers";
import { parseTape } from "../debug/eventTape";
import type { DebugArenaHandle } from "../store/storeTypes";

function emptyDebugArena(): DebugArenaHandle {
  return {
    tape: parseTape(new Uint8Array(0), new Uint8Array(0)), algorithmKind: "recursive_backtracker",
    sources: [{ scopeName: "generation", kind: "recursive_backtracker", nodeIndex: 0, startStep: 0, endStep: 0, checkpointFroms: [] }],
    nodes: [], allNodes: [], totalSteps: 0, debugValueNames: [],
  };
}

vi.mock("../wasm/mazeService", async (importActual) => ({
  getTessellationCellTypes: (await importActual<typeof import("../wasm/mazeService")>()).getTessellationCellTypes,
  getFieldPreset: (await importActual<typeof import("../wasm/mazeService")>()).getFieldPreset,
  getFieldCapabilities: (await importActual<typeof import("../wasm/mazeService")>()).getFieldCapabilities,
  translateFieldCells: (await importActual<typeof import("../wasm/mazeService")>()).translateFieldCells,
  reflectFieldCells: (await importActual<typeof import("../wasm/mazeService")>()).reflectFieldCells,
  generateMaze: vi.fn(),
  startGenerateMaze: vi.fn(),
  computeAnalytics: vi.fn(),
  computeAnalyticsAsync: vi.fn(),
  getAvailableChecks: vi.fn(() => []),
  getAvailableStrategies: vi.fn(() => []),
  getGeometrySnapshot: (await importActual<typeof import("../wasm/mazeService")>()).getGeometrySnapshot,
  getCellAt: (await importActual<typeof import("../wasm/mazeService")>()).getCellAt,
  getCellsInRegion: (await importActual<typeof import("../wasm/mazeService")>()).getCellsInRegion,
}));
vi.mock("../wasm/wasmLoader", async (importActual) => ({
  ...(await importActual<typeof import("../wasm/wasmLoader")>()),
  initWasm: vi.fn(() => Promise.resolve()),
}));

import { generateMaze, startGenerateMaze, computeAnalytics, computeAnalyticsAsync } from "../wasm/mazeService";
import { initWasm } from "../wasm/wasmLoader";
import { fieldOf } from "./fieldConfigFixtures";
import { configAllCells } from "../domain/tessellationCells";
import { markersPatch } from "./presetMarkerHelpers";

beforeEach(() => {
  // `loadProject` waits for the registry unless it is already loaded (GitHub issue #967).
  useMazeStore.setState({ ...baseStoreState(), registryLoaded: true });
  resetGenerationMocks(vi.mocked(generateMaze), vi.mocked(computeAnalytics), vi.mocked(initWasm));
  vi.mocked(startGenerateMaze).mockReset();
  vi.mocked(startGenerateMaze).mockImplementation((_, __, onProgress) => {
    onProgress(100);
    return { promise: Promise.resolve(generateMaze(_, __)), cancel: vi.fn() } as never;
  });
  vi.mocked(computeAnalyticsAsync).mockReset();
  vi.mocked(computeAnalyticsAsync).mockResolvedValue(mockSnapshot);
});

describe("buildGenerateConfig: start and finish as scenario components (GitHub issue #1172)", () => {
  const generateWith = (cols: number, rows: number, patch: ReturnType<typeof markersPatch>) => {
    vi.mocked(generateMaze).mockReturnValue(mockGenerateMazeResult);
    useMazeStore.setState({
      floorFields: { [TEST_FLOOR_ID]: baseFloorFieldConfig({ fieldConfig: fieldOf("square", { shape: "rect", cols, rows }) }) },
      ...patch,
    });
    useMazeStore.getState().generate();
    return vi.mocked(generateMaze).mock.calls[0][1];
  };

  it("sends the fixed start and finish as waypoint requests, not as preset markers", () => {
    const config = generateWith(3, 3, markersPatch({ start: presetEndpoint([0, 0]), finish: presetEndpoint([1, 1]) }));
    expect(config.scenario_components?.start).toEqual({ node: { point: [0, 0] } });
    expect(config.scenario_components?.finish).toEqual({ node: { point: [1, 1] } });
    expect(config.preset_start).toBeUndefined();
    expect(config.preset_finish).toBeUndefined();
  });

  it("sends no request for an unplaced start and finish", () => {
    const config = generateWith(3, 3, markersPatch({ start: null, finish: null }));
    expect(config.scenario_components?.start).toBeUndefined();
    expect(config.scenario_components?.finish).toBeUndefined();
  });

  it("leaves a start outside the field out of the request", () => {
    const config = generateWith(1, 1, markersPatch({ start: presetEndpoint([5, 5]), finish: presetEndpoint([9, 9]) }));
    expect(config.scenario_components?.start?.node).toBeUndefined();
    expect(config.scenario_components?.finish?.node).toBeUndefined();
  });
});

describe("buildGenerateConfig — preset_gen_source", () => {
  it("omits preset_gen_source when it falls outside the field", () => {
    vi.mocked(generateMaze).mockReturnValue(mockGenerateMazeResult);
    useMazeStore.setState({
      floorFields: { [TEST_FLOOR_ID]: baseFloorFieldConfig({ fieldConfig: fieldOf("square", { shape: "rect", cols: 1, rows: 1 }) }) },
      presetGenSource: presetEndpoint([5, 5]),
    });
    useMazeStore.getState().generate();
    expect(vi.mocked(generateMaze).mock.calls[0][1].preset_gen_source).toBeUndefined();
  });
});

describe("mazeStore generation misc actions", () => {

  it("setRandomSeed toggles flag", () => {
    useMazeStore.getState().setRandomSeed(true);
    expect(useMazeStore.getState().randomSeed).toBe(true);
  });

  it("setOpenCard switches card and clears the coordinate warning hover when leaving preset_connections", () => {
    useMazeStore.setState({ openCard: "preset_connections", hoveredCoordinateWarning: { severity: "warning", targets: [presetEndpoint([1, 2])] } });
    useMazeStore.getState().setOpenCard("generation");
    const s = useMazeStore.getState();
    expect(s.openCard).toBe("generation");
    expect(s.hoveredCoordinateWarning).toBeNull();
  });

  it("setOpenCard keeps the coordinate warning hover when not leaving preset_connections", () => {
    const warning = { severity: "warning" as const, targets: [presetEndpoint([1, 2])] };
    useMazeStore.setState({ openCard: "generation", hoveredCoordinateWarning: warning });
    useMazeStore.getState().setOpenCard("quality");
    expect(useMazeStore.getState().hoveredCoordinateWarning).toBe(warning);
  });

  it("setDebugMode(false) clears debugStale", () => {
    useMazeStore.setState({ debugMode: true, debugStale: true });
    useMazeStore.getState().setDebugMode(false);
    const s = useMazeStore.getState();
    expect(s.debugMode).toBe(false);
    expect(s.debugStale).toBe(false);
  });

  it("setDebugMode(true) does not touch debugStale", () => {
    useMazeStore.setState({ debugMode: false, debugStale: true });
    useMazeStore.getState().setDebugMode(true);
    expect(useMazeStore.getState().debugStale).toBe(true);
  });

  it("setDebugMode(false) clears the debug search query and pending focus target (GitHub issue #482)", () => {
    useMazeStore.setState({ debugMode: true, debugSearchQuery: "passage", debugFocusNodeIndex: 7 });
    useMazeStore.getState().setDebugMode(false);
    const s = useMazeStore.getState();
    expect(s.debugSearchQuery).toBe("");
    expect(s.debugFocusNodeIndex).toBeNull();
  });

  it("setDebugSearchQuery stores the raw query verbatim (GitHub issue #482)", () => {
    useMazeStore.getState().setDebugSearchQuery("  Edge Added  ");
    expect(useMazeStore.getState().debugSearchQuery).toBe("  Edge Added  ");
  });

  it("focusDebugStep bumps the focus token and clears the node target (GitHub issue #482)", () => {
    useMazeStore.setState({ debugFocusToken: 4, debugFocusNodeIndex: 7 });
    useMazeStore.getState().focusDebugStep();
    const s = useMazeStore.getState();
    expect(s.debugFocusToken).toBe(5);
    expect(s.debugFocusNodeIndex).toBeNull();
  });

  it("focusDebugNode bumps the focus token and sets the node target (GitHub issue #482)", () => {
    useMazeStore.setState({ debugFocusToken: 4, debugFocusNodeIndex: null });
    useMazeStore.getState().focusDebugNode(11);
    const s = useMazeStore.getState();
    expect(s.debugFocusToken).toBe(5);
    expect(s.debugFocusNodeIndex).toBe(11);
  });

  it("setDebugStep / setDebugAutoPlayDelay update their fields", () => {
    useMazeStore.getState().setDebugStep(3);
    useMazeStore.getState().setDebugAutoPlayDelay(500);
    const s = useMazeStore.getState();
    expect(s.debugStep).toBe(3);
    expect(s.debugAutoPlayDelay).toBe(500);
  });

  it("setDebugStep(step, false) skips the floor auto-switch, but a later plain setDebugStep(step) applies it (GitHub issue #350 flicker fix)", () => {
    const debugTape = encodeEdgeAddedTape([[0n, 1n]]); // matches mockSnapshot.nodes' ids (0, 1)
    vi.mocked(generateMaze).mockReturnValue({ snapshot: mockSnapshot, debugTape });
    useMazeStore.setState({
      seed: 7, randomSeed: false, rules: [], debugMode: true,
      floors: [{ id: "floor_0", title: "Floor 1" }, { id: "floor_1", title: "Floor 2" }],
      floorFields: { floor_0: baseFloorFieldConfig(), floor_1: baseFloorFieldConfig() },
      activeFloorId: "floor_0",
    });
    useMazeStore.getState().generate();
    // Both edge endpoints on floor 1 (index 1) — nodes come from `mockSnapshot`, which carries no
    // `level`, so patched in directly (mirrors `debugSelectors.test.ts`'s own fixture pattern).
    useMazeStore.setState((s) => ({
      debugArena: s.debugArena && {
        ...s.debugArena,
        nodes: s.debugArena.nodes.map((n) => ({ ...n, level: 1 })),
      },
    }));

    useMazeStore.getState().setDebugStep(0, false);
    expect(useMazeStore.getState().activeFloorId).toBe("floor_0");

    useMazeStore.getState().setDebugStep(0);
    expect(useMazeStore.getState().activeFloorId).toBe("floor_1");
  });

  it("setDebugStep respects debugAutoSwitchFloor — off disables every trigger, not just the scrubber drag", () => {
    const debugTape = encodeEdgeAddedTape([[0n, 1n]]);
    vi.mocked(generateMaze).mockReturnValue({ snapshot: mockSnapshot, debugTape });
    useMazeStore.setState({
      seed: 7, randomSeed: false, rules: [], debugMode: true,
      floors: [{ id: "floor_0", title: "Floor 1" }, { id: "floor_1", title: "Floor 2" }],
      floorFields: { floor_0: baseFloorFieldConfig(), floor_1: baseFloorFieldConfig() },
      activeFloorId: "floor_0",
      debugAutoSwitchFloor: false,
    });
    useMazeStore.getState().generate();
    useMazeStore.setState((s) => ({
      debugArena: s.debugArena && {
        ...s.debugArena,
        nodes: s.debugArena.nodes.map((n) => ({ ...n, level: 1 })),
      },
    }));

    // A plain (non-scrubber) setDebugStep call, `switchFloor` left at its default `true` — still
    // no switch, since the user-facing toggle overrides it.
    useMazeStore.getState().setDebugStep(0);
    expect(useMazeStore.getState().activeFloorId).toBe("floor_0");

    useMazeStore.getState().toggleDebugAutoSwitchFloor();
    useMazeStore.getState().setDebugStep(0);
    expect(useMazeStore.getState().activeFloorId).toBe("floor_1");
  });

  it("generate() with debugMode on and a debug tape builds a debugArena and sets debugStep to the last step", () => {
    const debugTape = encodeEdgeAddedTape([[1n, 2n], [2n, 3n], [3n, 4n]]);
    vi.mocked(generateMaze).mockReturnValue({ snapshot: mockSnapshot, debugTape });
    useMazeStore.setState({ seed: 7, randomSeed: false, rules: [], debugMode: true });
    useMazeStore.getState().generate();
    expect(generateMaze).toHaveBeenCalledWith(7, expect.objectContaining({ debug_events: true }));
    const s = useMazeStore.getState();
    expect(s.debugArena).not.toBeNull();
    expect(s.debugArena?.totalSteps).toBe(3);
    expect(s.debugStep).toBe(2);
  });

  it("generate() clears a stale debug search query and pending focus target (GitHub issue #482)", () => {
    const debugTape = encodeEdgeAddedTape([[1n, 2n], [2n, 3n]]);
    vi.mocked(generateMaze).mockReturnValue({ snapshot: mockSnapshot, debugTape });
    useMazeStore.setState({ seed: 7, randomSeed: false, rules: [], debugMode: true, debugSearchQuery: "passage", debugFocusNodeIndex: 5 });
    useMazeStore.getState().generate();
    const s = useMazeStore.getState();
    expect(s.debugSearchQuery).toBe("");
    expect(s.debugFocusNodeIndex).toBeNull();
  });

  it("generate() with debugMode on and a long-enough tape resolves a web-computed snapshot into debugArena.checkpointFroms (GitHub issue #128)", () => {
    // Snapshots are now computed entirely on the web side (`resolveDebugArenaMetadata`) every
    // CHECKPOINT_INTERVAL (500) mutating events — a 1000-edge chain crosses that threshold once.
    const edges: [bigint, bigint][] = Array.from({ length: 1000 }, (_, i) => [BigInt(i + 1), BigInt(i + 2)]);
    const debugTape = encodeEdgeAddedTape(edges);
    vi.mocked(generateMaze).mockReturnValue({ snapshot: mockSnapshot, debugTape });
    useMazeStore.setState({ seed: 7, randomSeed: false, rules: [], debugMode: true });
    useMazeStore.getState().generate();
    const s = useMazeStore.getState();
    expect(s.debugArena?.sources[0].checkpointFroms.map((f) => f.step)).toEqual([499, 999]);
  });

  it("generate() with debugMode on but a tape with zero mutating events still builds a (zero-step) debugArena (GitHub issue #173)", () => {
    // A source scope always exists even with zero mutating events (the tape's own root scope
    // node) — the debug panel should render a single static frame rather than not appear at all.
    const debugTape = encodeEdgeAddedTape([]);
    vi.mocked(generateMaze).mockReturnValue({ snapshot: mockSnapshot, debugTape });
    useMazeStore.setState({ seed: 7, randomSeed: false, rules: [], debugMode: true });
    useMazeStore.getState().generate();
    const s = useMazeStore.getState();
    expect(s.debugArena).not.toBeNull();
    expect(s.debugArena?.totalSteps).toBe(0);
    expect(s.debugStep).toBe(0);
  });

  it("generate() with debugMode on but no debug tape (algorithm not instrumented) leaves debugArena null", () => {
    vi.mocked(generateMaze).mockReturnValue(mockGenerateMazeResult);
    useMazeStore.setState({ seed: 7, randomSeed: false, rules: [], debugMode: true });
    useMazeStore.getState().generate();
    const s = useMazeStore.getState();
    expect(s.debugArena).toBeNull();
    expect(s.debugStep).toBe(0);
  });

  it("generate() with debugMode off does not set debug_events on the config, even with a tape available", () => {
    vi.mocked(generateMaze).mockReturnValue(mockGenerateMazeResult);
    useMazeStore.setState({ seed: 7, randomSeed: false, rules: [], debugMode: false });
    useMazeStore.getState().generate();
    expect(generateMaze).toHaveBeenCalledWith(7, expect.not.objectContaining({ debug_events: true }));
    expect(useMazeStore.getState().debugArena).toBeNull();
  });

  it("loadProject clamps the restored debugStep to the freshly regenerated arena's last step", async () => {
    const debugTape = encodeEdgeAddedTape([[1n, 2n], [2n, 3n]]); // totalSteps = 2, lastStep = 1
    vi.mocked(generateMaze).mockReturnValue({ snapshot: mockSnapshot, debugTape });
    useMazeStore.setState({ seed: 7, randomSeed: false, rules: [], debugMode: true });
    const file = serializeProject(useMazeStore.getState());
    file.debug = { ...file.debug, debugMode: true, debugStep: 99 }; // saved step beyond this run's range
    await useMazeStore.getState().loadProject(file);
    expect(useMazeStore.getState().debugStep).toBe(1);
  });

  it("loadProject restores the saved debugStep as-is when it's within the regenerated arena's range", async () => {
    const debugTape = encodeEdgeAddedTape([[1n, 2n], [2n, 3n], [3n, 4n]]); // totalSteps = 3, lastStep = 2
    vi.mocked(generateMaze).mockReturnValue({ snapshot: mockSnapshot, debugTape });
    useMazeStore.setState({ seed: 7, randomSeed: false, rules: [], debugMode: true });
    const file = serializeProject(useMazeStore.getState());
    file.debug = { ...file.debug, debugMode: true, debugStep: 1 };
    await useMazeStore.getState().loadProject(file);
    expect(useMazeStore.getState().debugStep).toBe(1);
  });

  it("retires a running generation when switching tessellations", async () => {
    const cancel = vi.fn();
    vi.mocked(startGenerateMaze).mockReturnValueOnce({ promise: Promise.resolve(mockGenerateMazeResult), cancel } as never);
    const run = generateWithSeedAsync(42, useMazeStore.getState, useMazeStore.setState);
    useMazeStore.getState().setTessellationKind("hex");
    await run;
    expect(cancel).toHaveBeenCalledOnce();
    expect(useMazeStore.getState().generationStatus).toBe("idle");
    expect(useMazeStore.getState().activeFieldConfig.tessellation.kind).toBe("hex");
  });

  it("removes stale placement keys before regenerating a saved project (#1189)", async () => {
    vi.mocked(generateMaze).mockReturnValue(mockGenerateMazeResult);
    useMazeStore.setState({ mazeDirty: true, rules: [] });
    const file = serializeProject(useMazeStore.getState());
    file.generation.elements = { teleport_chance: 0.2, cell_type_restrictions: { start: { triangle: false } } };
    await useMazeStore.getState().loadProject(file);
    expect(vi.mocked(generateMaze).mock.calls[0][1].elements).toEqual({ teleport_chance: 0.2 });
  });

  it("loadProject skips generation when the project was saved without a generated maze (GitHub issue #932)", async () => {
    vi.mocked(generateMaze).mockReturnValue(mockGenerateMazeResult);
    useMazeStore.setState({ seed: 7, randomSeed: false, rules: [], mazeDirty: false, postEditDirty: false });
    const idleFile = serializeProject(useMazeStore.getState());
    vi.mocked(generateMaze).mockClear();
    await useMazeStore.getState().loadProject(idleFile);
    expect(generateMaze).not.toHaveBeenCalled();
    expect(useMazeStore.getState().generationStatus).toBe("idle");
    expect(useMazeStore.getState().openCard).toBe(idleFile.ui.openCard);

    // Saved flags are restored on the skip path too, and a post-edit-only project still generates.
    const presetsOnly = { ...idleFile, dirtyFlags: { ...idleFile.dirtyFlags, presets: true } };
    await useMazeStore.getState().loadProject(presetsOnly);
    expect(generateMaze).not.toHaveBeenCalled();
    expect(useMazeStore.getState().presetsDirty).toBe(true);
    const postEditOnly = { ...idleFile, dirtyFlags: { ...idleFile.dirtyFlags, postEdit: true } };
    await useMazeStore.getState().loadProject(postEditOnly);
    expect(startGenerateMaze).toHaveBeenCalledTimes(1);
    vi.mocked(startGenerateMaze).mockClear();

    useMazeStore.getState().generate();
    const doneFile = serializeProject(useMazeStore.getState());
    expect(doneFile.dirtyFlags.maze).toBe(true);
    vi.mocked(generateMaze).mockClear();
    await useMazeStore.getState().loadProject(doneFile);
    expect(startGenerateMaze).toHaveBeenCalledTimes(1);
    expect(useMazeStore.getState().generationStatus).toBe("done");
  });

  it("loadProject returns every registered transient key to its resting value (GitHub issue #946)", () => {
    vi.mocked(generateMaze).mockReturnValue(mockGenerateMazeResult);
    useMazeStore.setState({ seed: 7, randomSeed: false, rules: [] });
    const file = serializeProject(useMazeStore.getState());
    const dirty = Object.fromEntries(Object.keys(TRANSIENT_UI_STATE).map((key) => [key, "__dirty__"]));
    useMazeStore.setState(dirty as never);
    useMazeStore.getState().loadProject(file);
    const state = useMazeStore.getState() as unknown as Record<string, unknown>;
    for (const [key, resting] of Object.entries(TRANSIENT_UI_STATE)) {
      expect({ key, value: state[key] }).toEqual({ key, value: resting });
    }
  });

  it("loadProject restores vectorByCorridorsSettings/vectorByCorridorsSectionsExpanded from the saved file", () => {
    vi.mocked(generateMaze).mockReturnValue(mockGenerateMazeResult);
    useMazeStore.setState({ seed: 7, randomSeed: false, rules: [] });
    const file = serializeProject(useMazeStore.getState());
    file.imageExport = {
      ...file.imageExport,
      vectorByCorridorsSettings: { ...DEFAULT_VECTOR_BY_CORRIDORS_SETTINGS, color: 0x123456, thickness: 12, join: "miter" },
      vectorByCorridorsSectionsExpanded: { cells: true },
    };
    useMazeStore.getState().loadProject(file);
    expect(useMazeStore.getState().vectorByCorridorsSettings).toEqual({
      ...DEFAULT_VECTOR_BY_CORRIDORS_SETTINGS,
      color: 0x123456,
      thickness: 12,
      join: "miter",
    });
    expect(useMazeStore.getState().vectorByCorridorsSectionsExpanded).toEqual({ cells: true });
  });

  it("loadProject preserves manual paths for generated teleports", async () => {
    const teleportSnapshot = {
      ...mockSnapshot,
      edges: [{ from: 0, to: 1, kind: "teleport" as const }],
    };
    vi.mocked(generateMaze).mockReturnValue({ snapshot: teleportSnapshot, debugTape: undefined });
    vi.mocked(computeAnalyticsAsync).mockResolvedValue(teleportSnapshot);
    useMazeStore.setState({ seed: 7, randomSeed: false, rules: [] });
    useMazeStore.getState().generate();
    useMazeStore.getState().setManualTeleportConnectorPaths({
      "0:1": { mode: "polyline", nodes: [[0, 0], [25, -10], [50, 0]] },
    });
    const file = serializeProject(useMazeStore.getState());

    await useMazeStore.getState().loadProject(file);

    expect(useMazeStore.getState().vectorByWallsSettings.manualTeleportConnectorPaths).toEqual({
      "0:1": { mode: "polyline", nodes: [[0, 0], [25, -10], [50, 0]] },
    });
    expect(useMazeStore.getState().vectorByCorridorsSettings.manualTeleportConnectorPaths).toEqual({
      "0:1": { mode: "polyline", nodes: [[0, 0], [25, -10], [50, 0]] },
    });
  });

  it("loadProject preserves a manual path for a restored post-edit teleport", async () => {
    vi.mocked(generateMaze).mockReturnValue(mockGenerateMazeResult);
    vi.mocked(computeAnalyticsAsync).mockResolvedValue({
      ...mockSnapshot,
      edges: [{ from: 0, to: 1, kind: "teleport" as const }],
    });
    useMazeStore.setState({ seed: 7, randomSeed: false, rules: [], postEditAutoConfirm: false });
    useMazeStore.getState().generate();
    useMazeStore.getState().addPostEditTeleport(nodeEndpoint(0), nodeEndpoint(1), "two_way");
    useMazeStore.getState().setManualTeleportConnectorPaths({
      "0:1": { mode: "curve", nodes: [[0, 0], [50, 0]], controls: [[10, -20], [40, -20]] },
    });
    const file = serializeProject(useMazeStore.getState());

    await useMazeStore.getState().loadProject(file);

    expect(useMazeStore.getState().vectorByWallsSettings.manualTeleportConnectorPaths).toEqual({
      "0:1": { mode: "curve", nodes: [[0, 0], [50, 0]], controls: [[10, -20], [40, -20]] },
    });
    expect(useMazeStore.getState().vectorByCorridorsSettings.manualTeleportConnectorPaths).toEqual({
      "0:1": { mode: "curve", nodes: [[0, 0], [50, 0]], controls: [[10, -20], [40, -20]] },
    });
  });

  it("loadProject restores the saved activeFloorId (GitHub issue #354)", () => {
    vi.mocked(generateMaze).mockReturnValue(mockGenerateMazeResult);
    useMazeStore.setState({ seed: 7, randomSeed: false, rules: [] });
    useMazeStore.getState().addFloor();
    const secondFloorId = useMazeStore.getState().floors[1].id;
    useMazeStore.getState().setActiveFloorId(secondFloorId);
    const file = serializeProject(useMazeStore.getState());
    expect(file.floors.activeFloorId).toBe(secondFloorId);

    useMazeStore.getState().loadProject(file);
    expect(useMazeStore.getState().activeFloorId).toBe(secondFloorId);
  });

  it("loadProject landing on Image Export picks the floor-label mode only if not chosen yet (GitHub issue #747)", () => {
    vi.mocked(generateMaze).mockReturnValue(mockGenerateMazeResult);
    useMazeStore.setState({ seed: 7, randomSeed: false, rules: [], openCard: "image_export", floorLabelModeChosen: false });
    useMazeStore.getState().renameFloor(useMazeStore.getState().floors[0].id, "Ground");
    const file = serializeProject(useMazeStore.getState());

    useMazeStore.getState().loadProject(file);
    expect(useMazeStore.getState().floorLabelModeChosen).toBe(true);
    expect(useMazeStore.getState().vectorByWallsSettings.floorLabel.labelMode).toBe("title");

    useMazeStore.getState().loadProject({
      ...file,
      imageExport: {
        ...file.imageExport,
        floorLabelModeChosen: true,
        vectorByWallsSettings: { ...file.imageExport.vectorByWallsSettings, floorLabel: { ...file.imageExport.vectorByWallsSettings.floorLabel, labelMode: "index" } },
      },
    });
    expect(useMazeStore.getState().vectorByWallsSettings.floorLabel.labelMode).toBe("index");
  });

  it("loadProject restores Cairo custom field points on the floor state", () => {
    vi.mocked(generateMaze).mockReturnValue(mockGenerateMazeResult);
    // Valid Cairo cells only: core rejects any other coordinate.
    const [first, second] = configAllCells(fieldOf("cairo", { shape: "rect", cols: 1, rows: 1 }));
    const points = new Set([encodePoint(...first), encodePoint(...second)]);
    useMazeStore.setState({
      tessellationKind: "cairo",
      floorFields: {
        [TEST_FLOOR_ID]: baseFloorFieldConfig({
          fieldConfig: fieldOf("cairo", { shape: "custom", points: [first, second] }),
          freeFieldPoints: { ...baseStoreState().floorFields[TEST_FLOOR_ID].freeFieldPoints, cairo: points },
          isEditingField: true,
          fieldPoints: points,
          fieldEditMode: "custom",
        }),
      },
    });
    const file = serializeProject(useMazeStore.getState());

    useMazeStore.getState().loadProject(file);

    const field = useMazeStore.getState().floorFields[TEST_FLOOR_ID];
    expect(field.fieldConfig).toEqual(fieldOf("cairo", { shape: "custom", points: [first, second] }));
    expect(field.fieldPoints).toEqual(points);
    expect(field.freeFieldPoints.cairo).toEqual(points);
  });

  it("loadProject normalizes a stale/too-low saved id counter up to the replayed log's own high-water mark (GitHub issue #564 second follow-up)", async () => {
    vi.mocked(generateMaze).mockReturnValue(mockGenerateMazeResult);
    useMazeStore.setState({ seed: 7, randomSeed: false, rules: [] });
    useMazeStore.getState().generate();
    useMazeStore.getState().addPostEditTeleport(
      { kind: "node", id: 0 }, { kind: "node", id: 1 }, "forward",
    );
    const mintedId = useMazeStore.getState().postEditDraftTeleports[0].id;
    expect(mintedId).toBe("t1");

    const file = serializeProject(useMazeStore.getState());
    expect(file.postEdit).not.toBeNull();
    // Corrupt the saved counter to a value lower than what the command log actually already used —
    // simulates a hand-edited or stale file (the file's own counter is not the log's source of
    // truth, the log's own minted ids are).
    file.postEdit = { ...file.postEdit!, nextTeleportId: 1 };

    vi.mocked(generateMaze).mockReturnValue(mockGenerateMazeResult);
    await useMazeStore.getState().loadProject(file);
    expect(useMazeStore.getState().postEditDraftTeleports.map((t) => t.id)).toEqual(["t1"]);
    // Normalized past the log's own high-water mark (id 1 already minted), not left at the file's
    // stale value of 1 — the next teleport must not collide with the one the log already created.
    expect(useMazeStore.getState()._nextPostEditTeleportId).toBe(2);
  });

  it("loadProject floors a stale/missing saved `nextSplitSlotId` entry up to the GENERATION-BAKED split point's own slot count (GitHub issue #569)", () => {
    // The generation snapshot itself carries a split point (node `i: 1` at the same coordinates as
    // node 0) — no `addSplitNode` command in the log, mirroring a real generator-produced split
    // tile. Before this fix, `mazeStore.ts` restored `file.postEdit.nextSplitSlotId` verbatim, so a
    // file saved before the point was ever opened in the dialog (an empty map) would leave the
    // in-memory counter unable to see the baseline's own slot 0 — the next `addSplitNode` would mint
    // slot 0 again and collide.
    const snapshotWithSplit = { ...mockSnapshot, nodes: [...mockSnapshot.nodes, { id: 2, x: 0, y: 0, i: 1 }] };
    vi.mocked(generateMaze).mockReturnValue({ ...mockGenerateMazeResult, snapshot: snapshotWithSplit });
    useMazeStore.setState({ seed: 7, randomSeed: false, rules: [] });
    useMazeStore.getState().generate();
    // Dirty the post-edit section (any change) so `serializeProject` actually emits a `postEdit`
    // section — an unedited generation result serializes `postEdit: null`.
    useMazeStore.getState().setPostEditEndpoint("start", { kind: "node", id: 1 });

    const file = serializeProject(useMazeStore.getState());
    expect(file.postEdit).not.toBeNull();
    // Simulate a file saved before this fix: no entry at all for the split point's own key.
    file.postEdit = { ...file.postEdit!, nextSplitSlotId: {} };

    vi.mocked(generateMaze).mockReturnValue({ ...mockGenerateMazeResult, snapshot: snapshotWithSplit });
    useMazeStore.getState().loadProject(file);
    expect(useMazeStore.getState()._nextSplitSlotId["0,0"]).toBe(1);
    useMazeStore.getState().addSplitNode([0, 0]);
    expect(useMazeStore.getState().postEditDraftSplitPoints["0,0"]).toEqual([0, 1]);
  });
});

describe("mazeStore.qcExperiment toggle", () => {
  it("generate() calls generateMaze with qc_experiment true and locked_nodes cleared when qcExperiment is on", () => {
    vi.mocked(generateMaze).mockReturnValue(mockGenerateMazeResult);
    useMazeStore.setState({
      seed: 7,
      randomSeed: false,
      rules: [],
      qcExperiment: true,
      lockedNodes: new Map([["0,0", "both"]]),
    });
    useMazeStore.getState().generate();
    expect(generateMaze).toHaveBeenCalledWith(7, expect.objectContaining({
      qc_experiment: true,
      locked_nodes: [],
      split_points: [],
      split_generation: { pattern_mode: false, max_split_nodes: 2, patterns: [] },
    }));
  });

  it("setQcExperiment persists the toggle across generate() calls", () => {
    vi.mocked(generateMaze).mockReturnValue(mockGenerateMazeResult);
    useMazeStore.setState({ seed: 7, randomSeed: false, rules: [] });
    useMazeStore.getState().setQcExperiment(true);
    expect(useMazeStore.getState().qcExperiment).toBe(true);
    useMazeStore.getState().generate();
    expect(useMazeStore.getState().qcExperiment).toBe(true);
  });

  it("generate() records lastUsedQcExperiment from the toggle at call time", () => {
    vi.mocked(generateMaze).mockReturnValue(mockGenerateMazeResult);
    useMazeStore.setState({ seed: 7, randomSeed: false, rules: [], qcExperiment: true });
    useMazeStore.getState().generate();
    expect(useMazeStore.getState().lastUsedQcExperiment).toBe(true);

    useMazeStore.setState({ qcExperiment: false });
    useMazeStore.getState().generate();
    expect(useMazeStore.getState().lastUsedQcExperiment).toBe(false);
  });

  it("setQcExperiment marks debugStale when a debug arena exists", () => {
    useMazeStore.setState({ debugArena: emptyDebugArena() });
    useMazeStore.getState().setQcExperiment(true);
    expect(useMazeStore.getState().debugStale).toBe(true);
  });

  it("setQcExperiment does not mark debugStale when there is no debug arena", () => {
    useMazeStore.setState({ debugArena: null, debugStale: false });
    useMazeStore.getState().setQcExperiment(true);
    expect(useMazeStore.getState().debugStale).toBe(false);
  });
});

describe("buildExactGenerateCallPayload", () => {
  it("includes qc_experiment/locked_nodes overrides when lastUsedQcExperiment is true", () => {
    useMazeStore.setState({
      seed: 7,
      lastUsedSeed: 7,
      lastUsedQcExperiment: true,
      rules: [],
      lockedNodes: new Map([["0,0", "both"]]),
    });
    const payload = buildExactGenerateCallPayload(useMazeStore.getState);
    expect(payload?.config.qc_experiment).toBe(true);
    expect(payload?.config.locked_nodes).toEqual([]);
  });

  it("sends a scenario stage as a rule-less stage flagged scenario, with a name of its own", () => {
    useMazeStore.setState({ seed: 7, lastUsedSeed: 7, lastUsedQcExperiment: false, rules: [] });
    useMazeStore.getState().addScenarioStage();
    useMazeStore.getState().addScenarioStage();
    const stages = buildExactGenerateCallPayload(useMazeStore.getState)?.config.stages ?? [];
    const scenario = stages.filter((stage) => stage.scenario);
    expect(scenario.length).toBeGreaterThanOrEqual(2);
    expect(scenario.every((stage) => stage.rules.length === 0)).toBe(true);
    expect(new Set(stages.map((stage) => stage.name)).size).toBe(stages.length);
    expect(stages.filter((stage) => !stage.scenario).every((stage) => stage.scenario === undefined)).toBe(true);
  });

  it("omits qc_experiment override when lastUsedQcExperiment is false", () => {
    useMazeStore.setState({
      seed: 7,
      lastUsedSeed: 7,
      lastUsedQcExperiment: false,
      rules: [],
    });
    const payload = buildExactGenerateCallPayload(useMazeStore.getState);
    expect(payload?.config.qc_experiment).toBeUndefined();
  });

  it("ignores a live qcExperiment toggle flipped after the last actual run", () => {
    useMazeStore.setState({
      seed: 7,
      lastUsedSeed: 7,
      lastUsedQcExperiment: false,
      qcExperiment: true,
      rules: [],
    });
    const payload = buildExactGenerateCallPayload(useMazeStore.getState);
    expect(payload?.config.qc_experiment).toBeUndefined();
  });
});
