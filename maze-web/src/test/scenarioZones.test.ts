import { describe, expect, it } from "vitest";
import { buildScenarioGenerationInput } from "../scenario/scenarioPresets";
import { defaultComponentSettings, defaultScenarioMap, withComponentAdded, withComponentPatched, type ScenarioComponent } from "../scenario/scenarioModel";
import { scenarioProjectState } from "../store/slices/scenarioSlice";
import { WHOLE_MAZE_ZONE_ID, WHOLE_MAZE_TARGET, resolveScenarioZone } from "../domain/scenarioZones";
import { autoZoneIdOf } from "../domain/autoZones";
import { UNPLACE_PATCH, withComponentsUnplacedWhere } from "../scenario/scenarioPlacement";
import { withWaypointMarker } from "../scenario/scenarioWaypoints";
import { parseAndValidate } from "../store/projectExport";
import { makeState, toJson } from "./projectExportKit";
import type { Zone } from "../wasm/mazeService";
import type { ZoneGroup } from "../store/zonesTypes";
import { scenarioCardSizeOf, zoneLabelResolver } from "../components/features/scenarioCardSize";
import { zoneDisplayName } from "../domain/selectors/zoneSelectors";

const zone = (id: number, cells: [number, number, number][]): Zone => ({ id, name: `z${id}`, kind: "manual", cells });
const zones: Zone[] = [zone(1, [[0, 0, 0], [0, 1, 0]]), zone(2, [[0, 1, 0], [0, 2, 0]]), zone(3, [])];
const groups: ZoneGroup[] = [{ id: 7, name: "g", zoneIds: [1, 2] }];

function free(kind: ScenarioComponent["kind"], over: Partial<ScenarioComponent> = {}): ScenarioComponent {
  const settings = defaultComponentSettings(kind);
  const event = settings.event ? { event: { ...settings.event, variable: 0 } } : {};
  const condition = settings.condition ? { condition: { type: "compare" as const, variable: 0, op: "ge" as const, value: 1 } } : {};
  return { id: "c", kind, name: "c", x: 0, y: 0, ...settings, ...event, ...condition, unplaced: true, zone: WHOLE_MAZE_TARGET, ...over };
}

const vars = [{ id: 0, name: "v", initial: 0, icon: "none" as const }];

describe("scenario zones (GitHub issue #1165)", () => {
  const resolve = (t: Parameters<typeof resolveScenarioZone>[0]) => resolveScenarioZone(t, zones, groups);
  const whole = { kind: "zone" as const, id: WHOLE_MAZE_ZONE_ID };

  it("places anywhere in the whole maze zone, even when the automatic zone is not listed", () => {
    expect(resolve(whole)).toBe("all");
    expect(resolveScenarioZone(whole, [zone(WHOLE_MAZE_ZONE_ID, [])], [])).toBe("all");
    expect(resolveScenarioZone(whole, [], [])).toBe("all");
  });

  it("takes the cells of a zone, or of the zones of a group without repeats", () => {
    expect(resolve({ kind: "zone", id: 1 })).toEqual([[0, 0, 0], [0, 1, 0]]);
    expect(resolve({ kind: "group", id: 7 })).toEqual([[0, 0, 0], [0, 1, 0], [0, 2, 0]]);
  });

  it("calls a zone or a group that no longer exists deleted", () => {
    expect(resolve({ kind: "zone", id: 99 })).toBe("deleted");
    expect(resolve({ kind: "group", id: 8 })).toBe("deleted");
  });

  it("keeps the whole maze zone id in step with the automatic zone", () => {
    expect(WHOLE_MAZE_ZONE_ID).toBe(autoZoneIdOf("maze"));
  });

  it("gives every unplaced component the whole maze zone by default", () => {
    const { map, id } = withComponentAdded(defaultScenarioMap(), "node_event", "Gold", 5, 5);
    expect(map.components.find((c) => c.id === id)?.zone).toEqual(WHOLE_MAZE_TARGET);
    expect(defaultScenarioMap().components.filter((c) => c.unplaced).every((c) => c.zone !== undefined)).toBe(true);
  });

  it("keeps the whole maze zone on every way a component loses its position", () => {
    const placed = { ...free("node_event", { unplaced: undefined, zone: undefined }), cell: { x: 1, y: 1, level: 0 } };
    expect({ ...placed, ...UNPLACE_PATCH }).toMatchObject({ unplaced: true, zone: WHOLE_MAZE_TARGET });
    expect(withComponentsUnplacedWhere([placed], () => true)[0]).toMatchObject({ unplaced: true, zone: WHOLE_MAZE_TARGET });
    const start = { ...placed, kind: "start" as const };
    expect(withWaypointMarker([start], "start", null)[0]).toMatchObject({ unplaced: true, zone: WHOLE_MAZE_TARGET });
  });

  it("reads an unplaced component of an older project file as the whole maze zone", () => {
    const { map, id } = withComponentAdded(defaultScenarioMap(), "node_event", "Gold", 5, 5);
    const state = scenarioProjectState({ ...map, components: map.components.map((c) => (c.id === id ? { ...c, zone: undefined } : c)) });
    const loaded = parseAndValidate(toJson(makeState({ ...state })));
    expect(loaded.scenarioMap?.components.find((c) => c.id === id)?.zone).toEqual(WHOLE_MAZE_TARGET);
  });

  it("sends the zone cells of an unplaced component and nothing for the whole maze", () => {
    const input = buildScenarioGenerationInput(
      [free("node_event", { id: "n", zone: { kind: "zone", id: 1 } }), free("passage_event", { id: "p", zone: { kind: "zone", id: 2 } }), free("passage_condition", { id: "r" })],
      () => true, vars, resolve,
    );
    expect(input.warnings).toEqual([]);
    expect(input.components?.node_events?.[0].zone_cells).toEqual([[0, 0, 0], [0, 1, 0]]);
    expect(input.components?.passage_events?.[0].zone_cells).toEqual([[0, 1, 0], [0, 2, 0]]);
    expect(input.components?.passage_conditions?.[0].zone_cells).toBeUndefined();
  });

  it("sends an empty zone as no cells, so the stage skips the component", () => {
    const input = buildScenarioGenerationInput([free("node_event", { zone: { kind: "zone", id: 3 } })], () => true, vars, resolve);
    expect(input.components?.node_events?.[0].zone_cells).toEqual([]);
  });

  it("keeps a component with a deleted zone out of generation and warns", () => {
    const input = buildScenarioGenerationInput([free("node_event", { zone: { kind: "zone", id: 99 } })], () => true, vars, resolve);
    expect(input.warnings).toEqual([{ componentId: "c", code: "zone_deleted" }]);
    expect(input.components).toBeUndefined();
  });

  it("ignores the zone of a component with exact coordinates", () => {
    const input = buildScenarioGenerationInput([free("node_event", { unplaced: undefined, zone: { kind: "zone", id: 99 } })], () => true, vars, resolve);
    expect(input.warnings).toEqual([]);
    expect(input.components?.node_events?.[0].node).toBeDefined();
  });

  it("round-trips the zone through the project file", () => {
    const { map, id } = withComponentAdded(defaultScenarioMap(), "node_event", "Gold", 5, 5);
    const patched = withComponentPatched(map, id, { zone: { kind: "group", id: 7 } });
    const loaded = parseAndValidate(toJson(makeState({ ...scenarioProjectState(patched) })));
    expect(loaded.scenarioMap?.components.find((c) => c.id === id)?.zone).toEqual({ kind: "group", id: 7 });
  });

  it("labels the zone bubble of an unplaced card only", () => {
    const labelOf = zoneLabelResolver(zones, groups, []);
    expect(labelOf(free("node_event", { zone: { kind: "zone", id: 1 } }))).toBe(zoneDisplayName(zones[0], []));
    expect(labelOf(free("node_event", { zone: { kind: "group", id: 7 } }))).toContain(groups[0].name);
    expect(labelOf(free("node_event", { zone: { kind: "zone", id: 99 } }))).toBeDefined();
    expect(labelOf(free("node_event", { unplaced: undefined }))).toBeUndefined();
  });

  it("widens the cards for a long zone name, within the bounds", () => {
    const comps = [free("node_event", { zone: { kind: "zone", id: 1 } })];
    const plain = scenarioCardSizeOf(comps, vars);
    const long = scenarioCardSizeOf(comps, vars, () => "x".repeat(40));
    const huge = scenarioCardSizeOf(comps, vars, () => "x".repeat(400));
    expect(long.width).toBeGreaterThan(plain.width);
    expect(huge.width).toBe(300);
    const noLabel = scenarioCardSizeOf([free("node_event", { name: "n".repeat(26) })], vars);
    expect(scenarioCardSizeOf([free("node_event", { id: "w", name: "n".repeat(26) })], vars, undefined, new Set(["w"])).width).toBeGreaterThan(noLabel.width);
  });
});
