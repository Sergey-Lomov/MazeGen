import { afterEach, describe, expect, it, vi } from "vitest";
import { Container } from "pixi.js";
import { EditorMarkerScene } from "../pixi/EditorMarkerScene";
import { TeleportRenderer } from "../pixi/renderers/TeleportRenderer";
import { VerticalConnectionRenderer } from "../pixi/renderers/VerticalConnectionRenderer";
import { WaypointsRenderer } from "../pixi/renderers/WaypointsRenderer";
import type { MarkerData, VerticalConnectionMarker } from "../domain/renderers/types";
import type { FieldConfig } from "../fieldConfig";

const cfg = { kind: "square", cellSize: 40 } as unknown as FieldConfig;
const marker = (x: number, y: number) => ({ pos: [x, y], kind: "start", radius: 4 }) as unknown as MarkerData;
const vertical = (x: number, y: number) => ({ pos: [x, y], filled: true, fromNode: 1, targetFloorIndices: [] }) as unknown as VerticalConnectionMarker;

function scene() {
  return new EditorMarkerScene({ teleports: new Container(), verticals: new Container(), waypoints: new Container() });
}

const baseInput = {
  cfg,
  waypoints: [] as MarkerData[],
  teleportEdges: [],
  verticalMarkers: [] as VerticalConnectionMarker[],
  events: undefined,
  splitHostKeys: new Set<string>(),
  oneWayWallEdges: undefined,
  splitPassages: undefined,
  floorColor: 0,
  teleportNavigable: false,
  verticalInteractive: false,
};

describe("EditorMarkerScene (GitHub issue #1172)", () => {
  afterEach(() => vi.restoreAllMocks());

  it("hands the laid-out start, finish and vertical markers to both their renderers and to the teleport avoidance", () => {
    const teleportRender = vi.spyOn(TeleportRenderer.prototype, "render").mockImplementation(() => {});
    const verticalRender = vi.spyOn(VerticalConnectionRenderer.prototype, "render").mockImplementation(() => {});
    const waypointRender = vi.spyOn(WaypointsRenderer.prototype, "render").mockImplementation(() => {});

    const layout = scene().render({ ...baseInput, waypoints: [marker(10, 10)], verticalMarkers: [vertical(50, 50)] });

    expect(layout.markers).toHaveLength(1);
    expect(layout.verticalMarkers).toHaveLength(1);
    expect(waypointRender.mock.calls[0][0].markers).toBe(layout.markers);
    expect(verticalRender.mock.calls[0][0].markers).toBe(layout.verticalMarkers);
    const avoided = teleportRender.mock.calls[0][0].waypoints;
    expect(avoided).toContainEqual(layout.markers[0].pos);
    expect(avoided).toContainEqual(layout.verticalMarkers[0].pos);
  });

  it("clear empties every layer", () => {
    const teleportRender = vi.spyOn(TeleportRenderer.prototype, "render").mockImplementation(() => {});
    const verticalRender = vi.spyOn(VerticalConnectionRenderer.prototype, "render").mockImplementation(() => {});
    const waypointRender = vi.spyOn(WaypointsRenderer.prototype, "render").mockImplementation(() => {});

    scene().clear(cfg);

    expect(teleportRender.mock.calls[0][0].edges).toEqual([]);
    expect(verticalRender.mock.calls[0][0].markers).toEqual([]);
    expect(waypointRender.mock.calls[0][0].markers).toEqual([]);
  });
});
