import { describe, expect, it } from "vitest";

const { useMazeStore } = await import("../store/mazeStore");
const { isTeleportConnectorEditActive, isFloorLabelDragActive } = await import("../pixi/sceneTypes");

// Connector editing and floor-label drag are owned by the export feature (GitHub issue #947).

const edit = { renderMode: "vector_by_walls" as const, selected: null, hoveredKey: null };

describe("installExportEditStateSync", () => {
  it("drops the edit state when another card opens, so returning to export starts with editing off", () => {
    useMazeStore.setState({ openCard: "rendering", activeRenderMode: "vector_by_walls", teleportConnectorEdit: edit });
    useMazeStore.getState().setOpenCard("post_edit");
    expect(useMazeStore.getState().teleportConnectorEdit).toBeNull();
    useMazeStore.getState().setOpenCard("rendering");
    expect(useMazeStore.getState().teleportConnectorEdit).toBeNull();
  });

  it("keeps the edit state while the Rendering card stays open", () => {
    useMazeStore.setState({ openCard: "rendering", activeRenderMode: "vector_by_walls", teleportConnectorEdit: edit });
    useMazeStore.getState().setOpenCard("rendering");
    expect(useMazeStore.getState().teleportConnectorEdit).toEqual(edit);
  });
});

describe("connector editing belongs to the Rendering card (GitHub issue #1121)", () => {
  it("claims input on the Rendering card only", () => {
    const state = { teleportConnectorEdit: edit, openCard: "rendering" as const, activeRenderMode: "vector_by_walls" as const };
    expect(isTeleportConnectorEditActive(state)).toBe(true);
    expect(isTeleportConnectorEditActive({ ...state, openCard: "image_export" })).toBe(false);
    expect(isTeleportConnectorEditActive({ ...state, openCard: "compositions" })).toBe(false);
  });

  it("is dropped when the Rendering card closes, even for the export card", () => {
    useMazeStore.setState({ openCard: "rendering", activeRenderMode: "vector_by_walls", teleportConnectorEdit: edit });
    useMazeStore.getState().setOpenCard("image_export");
    expect(useMazeStore.getState().teleportConnectorEdit).toBeNull();
  });
});

describe("floor-label drag ownership", () => {
  const drag = { renderMode: "vector_by_walls" as const, floorId: "f1", initialPosition: { mode: "free" as const, x: 0, y: 0 } };

  it("is dropped when another card opens", () => {
    useMazeStore.setState({ openCard: "image_export", floorLabelDrag: drag });
    useMazeStore.getState().setOpenCard("post_edit");
    expect(useMazeStore.getState().floorLabelDrag).toBeNull();
  });

  it("claims input only on the export card, in its render mode and floor", () => {
    const base = { floorLabelDrag: drag, openCard: "image_export" as const, activeRenderMode: "vector_by_walls" as const, activeFloorId: "f1" };
    expect(isFloorLabelDragActive(base)).toBe(true);
    expect(isFloorLabelDragActive({ ...base, openCard: "post_edit" })).toBe(false);
    expect(isFloorLabelDragActive({ ...base, activeRenderMode: "vector_by_corridors" })).toBe(false);
    expect(isFloorLabelDragActive({ ...base, activeFloorId: "f2" })).toBe(false);
    expect(isFloorLabelDragActive({ ...base, floorLabelDrag: null })).toBe(false);
  });
});

describe("installExportEditStateSync — unrelated changes", () => {
  it("keeps the edit state on store changes that do not switch the card", () => {
    useMazeStore.setState({ openCard: "rendering", activeRenderMode: "vector_by_walls", teleportConnectorEdit: edit });
    useMazeStore.getState().setTeleportConnectorEditSelection({ key: "1:2", index: 0 });
    expect(useMazeStore.getState().teleportConnectorEdit?.selected).toEqual({ key: "1:2", index: 0 });
  });

  it("tracks the manually authored connector under the canvas pointer", async () => {
    const { Container } = await import("pixi.js");
    const { TeleportConnectorEditController } = await import("../pixi/imageExport/TeleportConnectorEditController");
    const drawn = [{ edge: { from: [0, 0], to: [100, 0], fromNode: 1, toNode: 2 } as never, points: [0, 0, 100, 0] }];
    const pan = { start() {}, move() {}, end() {} };
    useMazeStore.setState({ openCard: "rendering", activeRenderMode: "vector_by_walls", teleportConnectorEdit: edit });
    useMazeStore.getState().setManualTeleportConnectorPaths({ "1:2": { mode: "polyline", nodes: [[0, 0], [100, 0]] } });
    const controller = new TeleportConnectorEditController(() => new Container(), () => drawn, pan, new Container());

    controller.onPointerMove(50, 0);
    expect(useMazeStore.getState().teleportConnectorEdit?.hoveredKey).toBe("1:2");
    controller.onPointerMove(50, 50);
    expect(useMazeStore.getState().teleportConnectorEdit?.hoveredKey).toBeNull();

    const settings = useMazeStore.getState().vectorByWallsSettings;
    useMazeStore.setState({ vectorByWallsSettings: { ...settings, teleportMarker: { ...settings.teleportMarker, size: 40 } } });
    // Outside the editable-point tolerance, but inside the visual teleport endpoint.
    controller.onPointerMove(0, 15);
    expect(useMazeStore.getState().teleportConnectorEdit?.hoveredKey).toBe("1:2");
    controller.clearHover();
    expect(useMazeStore.getState().teleportConnectorEdit?.hoveredKey).toBeNull();
    controller.destroy();

    const badgeDrawn = [{ edge: { from: [0, 0], to: [100, 0], fromNode: 1, toNode: 2, toFloor: 1 } as never, points: [0, 0, 100, 0] }];
    const badgeSettings = useMazeStore.getState().vectorByWallsSettings;
    useMazeStore.setState({
      vectorByWallsSettings: {
        ...badgeSettings,
        teleportFloorBadge: { ...badgeSettings.teleportFloorBadge, size: 40 },
      },
    });
    useMazeStore.getState().setManualTeleportConnectorPaths({ "1:2@1": { mode: "polyline", nodes: [[0, 0], [100, 0]] } });
    const badgeController = new TeleportConnectorEditController(() => new Container(), () => badgeDrawn, pan, new Container());
    // A cross-floor badge uses its own marker size for the endpoint hover zone.
    badgeController.onPointerMove(100, 15);
    expect(useMazeStore.getState().teleportConnectorEdit?.hoveredKey).toBe("1:2@1");
    badgeController.destroy();

    useMazeStore.getState().setManualTeleportConnectorPaths({});
    const automaticController = new TeleportConnectorEditController(() => new Container(), () => drawn, pan, new Container());
    automaticController.onPointerMove(50, 0);
    expect(useMazeStore.getState().teleportConnectorEdit?.hoveredKey).toBeNull();
    automaticController.destroy();
  });

  it("is a no-op when another card opens while no edit is active", () => {
    useMazeStore.setState({ openCard: "rendering", teleportConnectorEdit: null });
    useMazeStore.getState().setOpenCard("post_edit");
    expect(useMazeStore.getState().teleportConnectorEdit).toBeNull();
  });
});

describe("TeleportConnectorEditController input guard", () => {
  const drawn = [{ edge: { fromNode: 1, toNode: 2 } as never, points: [0, 0, 100, 0] }];
  const pan = { start() {}, move() {}, end() {} };

  async function press(openCard: "rendering" | "post_edit") {
    const { Container } = await import("pixi.js");
    const { TeleportConnectorEditController } = await import("../pixi/imageExport/TeleportConnectorEditController");
    // Switch the card first so the edit-state sync cannot clear the edit this test sets afterwards.
    useMazeStore.setState({ openCard, teleportConnectorEdit: null });
    useMazeStore.setState({ activeRenderMode: "vector_by_walls", teleportConnectorEdit: edit });
    const controller = new TeleportConnectorEditController(() => new Container(), () => drawn, pan, new Container());
    controller.onPointerDown(50, 0, 0);
    controller.onPointerUp();
    controller.destroy();
    return useMazeStore.getState().vectorByWallsSettings.manualTeleportConnectorPaths ?? {};
  }

  it("inserts a point while the export card owns input", async () => {
    expect(Object.keys(await press("rendering"))).toContain("1:2");
  });

  it("ignores a click when another card is open", async () => {
    useMazeStore.getState().setManualTeleportConnectorPaths({});
    expect(await press("post_edit")).toEqual({});
  });

  it("ignores a click while previewing and accepts it again after release (GitHub issue #998)", async () => {
    const { Container } = await import("pixi.js");
    const { TeleportConnectorEditController } = await import("../pixi/imageExport/TeleportConnectorEditController");
    useMazeStore.setState({ openCard: "rendering", teleportConnectorEdit: null });
    useMazeStore.setState({ activeRenderMode: "vector_by_walls", teleportConnectorEdit: edit });
    useMazeStore.getState().setManualTeleportConnectorPaths({});
    const controller = new TeleportConnectorEditController(() => new Container(), () => drawn, pan, new Container());
    controller.setPreview(true);
    controller.onPointerDown(50, 0, 0);
    controller.onPointerUp();
    expect(useMazeStore.getState().vectorByWallsSettings.manualTeleportConnectorPaths ?? {}).toEqual({});
    controller.setPreview(false);
    controller.onPointerDown(50, 0, 0);
    controller.onPointerUp();
    controller.destroy();
    expect(Object.keys(useMazeStore.getState().vectorByWallsSettings.manualTeleportConnectorPaths ?? {})).toContain("1:2");
  });

  it("drops a preview left held when editing ends, so the next session starts with points shown", async () => {
    const { Container } = await import("pixi.js");
    const { TeleportConnectorEditController } = await import("../pixi/imageExport/TeleportConnectorEditController");
    useMazeStore.setState({ openCard: "rendering", teleportConnectorEdit: null });
    useMazeStore.setState({ activeRenderMode: "vector_by_walls", teleportConnectorEdit: edit });
    useMazeStore.getState().setManualTeleportConnectorPaths({});
    const controller = new TeleportConnectorEditController(() => new Container(), () => drawn, pan, new Container());
    controller.setPreview(true);
    useMazeStore.setState({ openCard: "post_edit" });
    controller.render();
    useMazeStore.setState({ openCard: "rendering" });
    useMazeStore.setState({ teleportConnectorEdit: edit });
    controller.onPointerDown(50, 0, 0);
    controller.onPointerUp();
    controller.destroy();
    expect(Object.keys(useMazeStore.getState().vectorByWallsSettings.manualTeleportConnectorPaths ?? {})).toContain("1:2");
  });
});

describe("isTeleportConnectorEditActive", () => {
  it("is active only on the Rendering card in the edited render mode", () => {
    const base = { teleportConnectorEdit: edit, openCard: "rendering" as const, activeRenderMode: "vector_by_walls" as const };
    expect(isTeleportConnectorEditActive(base)).toBe(true);
    expect(isTeleportConnectorEditActive({ ...base, openCard: "post_edit" })).toBe(false);
    expect(isTeleportConnectorEditActive({ ...base, activeRenderMode: "vector_by_corridors" })).toBe(false);
    expect(isTeleportConnectorEditActive({ ...base, teleportConnectorEdit: null })).toBe(false);
  });
});
