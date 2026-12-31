import type { useMazeStore } from "../store/mazeStore";
import { activeFloorLevel } from "../store/storeHelpers";
import { pickElevatorEndpointAt, pickVerticalPassageEndpointAt, type FieldEdge } from "../domain/fieldEditUtils";
import { pickEdgeAtPosition } from "../domain/edgeHitTesting";
import { pointerCellAtConfig } from "../domain/pointerInteraction";
import { encodePoint } from "../domain/tessellationProjection";
import type { ScenarioPassageKind } from "../scenario/scenarioModel";
import {
  connectorsWithin, elevatorPosition, pickSubjectOf, resolveTeleportPick, teleportPosition, teleportsAtCell, verticalPassagePosition,
  type PickedScenarioPosition,
} from "../scenario/scenarioPositionPick";
import type { PresetConnectionsRenderer } from "./PresetConnectionsRenderer";

/** How far from a teleport connector a click still names it, in screen pixels. */
const CONNECTOR_TOLERANCE_PX = 6;

type State = ReturnType<typeof useMazeStore.getState>;

/** What the pointer is over while a position is being picked: the position a click would commit, and what to light for it. */
export interface PositionResolution {
  position: PickedScenarioPosition | null;
  /** A teleport entrance with several teleports: a click warns instead of picking. */
  ambiguous: boolean;
  edge: FieldEdge | null;
  cells: [number, number][];
}

export const NO_POSITION: PositionResolution = { position: null, ambiguous: false, edge: null, cells: [] };

/** What a click at viewport point (`vpX`, `vpY`) of the preset view picks as the position of a scenario component (GitHub issues #1166, #1176): a cell for
 *  a node event, else the passage of `passageKind` under the pointer. Shared by the scenario map's pick and the presets' placing tool. */
export function resolveScenarioPosition(
  state: State,
  renderer: PresetConnectionsRenderer,
  vpX: number,
  vpY: number,
  viewportScale: number,
  click: boolean,
  target: "cell" | "passage",
  passageKind: ScenarioPassageKind | undefined,
): PositionResolution {
  const cfg = state.floorFields[state.activeFloorId].fieldConfig;
  const level = activeFloorLevel(state) ?? 0;
  const cellSet = renderer.getCachedCellSet();
  const [cx, cy] = pointerCellAtConfig(cfg, vpX, vpY);
  const inField = cellSet.has(encodePoint(cx, cy));
  const onLevel = (position: PickedScenarioPosition | null): [number, number][] => {
    if (position?.target !== "passage") return [];
    return [position.from, position.to].filter((c) => c.level === level).map((c): [number, number] => [c.x, c.y]);
  };

  switch (pickSubjectOf(target, passageKind)) {
    case "cell":
      return inField ? { ...NO_POSITION, position: { target: "cell", cell: { x: cx, y: cy, level } }, cells: [[cx, cy]] } : NO_POSITION;
    case "basic": {
      // The dead zone near a vertex keeps the highlight off, but a click there still picks the nearest edge (as the preset tools do).
      const edge = pickEdgeAtPosition(vpX, vpY, cfg, renderer.getCachedCells(), cellSet, !click);
      if (!edge) return NO_POSITION;
      return { ...NO_POSITION, edge, position: { target: "passage", from: { x: edge.from[0], y: edge.from[1], level }, to: { x: edge.to[0], y: edge.to[1], level } } };
    }
    case "teleport": {
      const near = connectorsWithin(renderer.getTeleportConnectorHits(), vpX, vpY, CONNECTOR_TOLERANCE_PX / (viewportScale || 1)).map((c) => c.teleport);
      const atEntrance = inField ? teleportsAtCell(state.presetTeleports, [cx, cy], level) : [];
      const pick = resolveTeleportPick(atEntrance, near);
      if (pick.kind === "ambiguous") return { ...NO_POSITION, ambiguous: true, cells: [[cx, cy]] };
      if (pick.kind === "none") return NO_POSITION;
      const position = teleportPosition(pick.teleport);
      return { ...NO_POSITION, position, cells: onLevel(position) };
    }
    case "vertical_passage": {
      const hit = pickVerticalPassageEndpointAt(vpX, vpY, cfg, state.presetVerticalPassages, activeFloorLevel(state));
      const passage = hit && state.presetVerticalPassages.find((p) => p.id === hit.id);
      if (!passage) return NO_POSITION;
      const position = verticalPassagePosition(passage);
      return { ...NO_POSITION, position, cells: onLevel(position) };
    }
    case "elevator": {
      const hit = pickElevatorEndpointAt(vpX, vpY, cfg, state.presetElevators, activeFloorLevel(state));
      const elevator = hit && state.presetElevators.find((e) => e.id === hit.id);
      const position = elevator ? elevatorPosition(elevator, hit.level) : null;
      return position ? { ...NO_POSITION, position, cells: onLevel(position) } : NO_POSITION;
    }
  }
}
