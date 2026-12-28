import type { Container } from "pixi.js";
import { useMazeStore } from "../store/mazeStore";
import { isKindActive, topEntryOfKind } from "../store/sidePanelSelectors";
import { activeFloorLevel } from "../store/storeHelpers";
import { pickElevatorEndpointAt, pickVerticalPassageEndpointAt, type FieldEdge } from "../domain/fieldEditUtils";
import { pickEdgeAtPosition } from "../domain/edgeHitTesting";
import { pointerCellAtConfig } from "../domain/pointerInteraction";
import { encodePoint } from "../domain/tessellationProjection";
import { notifyAmbiguousTeleportPick } from "../notifications/scenarioNotifications";
import {
  connectorsWithin, elevatorPosition, pickSubjectOf, resolveTeleportPick, teleportPosition, teleportsAtCell, verticalPassagePosition,
  type PickedScenarioPosition,
} from "../scenario/scenarioPositionPick";
import type { PresetConnectionsRenderer } from "./PresetConnectionsRenderer";
import { BaseController } from "./BaseController";

/** How far from a teleport connector a click still names it, in screen pixels. */
const CONNECTOR_TOLERANCE_PX = 6;

type State = ReturnType<typeof useMazeStore.getState>;

/** What the pointer is over while a position is being picked: the position a click would commit, and what to light for it. */
interface Resolution {
  position: PickedScenarioPosition | null;
  /** A teleport entrance with several teleports: a click warns instead of picking. */
  ambiguous: boolean;
  edge: FieldEdge | null;
  cells: [number, number][];
}

const NOTHING: Resolution = { position: null, ambiguous: false, edge: null, cells: [] };

/** The pointer handler of the scenario map while it shows the maze (GitHub issue #1166). It reuses the preset view's renderer and does one
 *  thing: while a `scenario-position-pick` panel is on top, hovering lights what a click would pick and a left click commits it. Otherwise
 *  (the zone picker) it only pans. */
export class ScenarioPositionController extends BaseController {
  constructor(
    getViewport: () => Container,
    private readonly renderer: PresetConnectionsRenderer,
    onViewportPan: (dx: number, dy: number) => void,
  ) {
    super(getViewport, onViewportPan);
  }

  onPointerMove(canvasX: number, canvasY: number): void {
    if (this.handlePanMove(canvasX, canvasY)) return;
    const state = useMazeStore.getState();
    const resolution = this.resolve(state, canvasX, canvasY, false);
    this.renderer.updateHover(resolution.edge);
    this.renderer.updateCellsHover(resolution.cells);
  }

  onPointerDown(canvasX: number, canvasY: number, button: number): void {
    if (this.tryStartPan(canvasX, canvasY, button) || button !== 0) return;
    const state = useMazeStore.getState();
    const resolution = this.resolve(state, canvasX, canvasY, true);
    if (resolution.ambiguous) notifyAmbiguousTeleportPick();
    if (!resolution.position) return;
    this.clearHover();
    state.completeScenarioPositionPick(resolution.position);
  }

  private resolve(state: State, canvasX: number, canvasY: number, click: boolean): Resolution {
    if (!isKindActive(state, "scenario-position-pick")) return NOTHING;
    const entry = topEntryOfKind(state, "scenario-position-pick");
    const component = entry && state.scenarioComponents.find((c) => c.id === entry.params.componentId);
    if (!entry || !component) return NOTHING;
    const { x: vpX, y: vpY } = this.toViewport(canvasX, canvasY);
    const cfg = state.floorFields[state.activeFloorId].fieldConfig;
    const level = activeFloorLevel(state) ?? 0;
    const cellSet = this.renderer.getCachedCellSet();
    const [cx, cy] = pointerCellAtConfig(cfg, vpX, vpY);
    const inField = cellSet.has(encodePoint(cx, cy));
    const onLevel = (position: PickedScenarioPosition | null): [number, number][] => {
      if (position?.target !== "passage") return [];
      return [position.from, position.to].filter((c) => c.level === level).map((c): [number, number] => [c.x, c.y]);
    };

    switch (pickSubjectOf(entry.params.target, component.passageKind)) {
      case "cell":
        return inField ? { ...NOTHING, position: { target: "cell", cell: { x: cx, y: cy, level } }, cells: [[cx, cy]] } : NOTHING;
      case "basic": {
        // The dead zone near a vertex keeps the highlight off, but a click there still picks the nearest edge (as the preset tools do).
        const edge = pickEdgeAtPosition(vpX, vpY, cfg, this.renderer.getCachedCells(), cellSet, !click);
        if (!edge) return NOTHING;
        return { ...NOTHING, edge, position: { target: "passage", from: { x: edge.from[0], y: edge.from[1], level }, to: { x: edge.to[0], y: edge.to[1], level } } };
      }
      case "teleport": {
        const scale = this.getViewport().scale.x || 1;
        const near = connectorsWithin(this.renderer.getTeleportConnectorHits(), vpX, vpY, CONNECTOR_TOLERANCE_PX / scale).map((c) => c.teleport);
        const atEntrance = inField ? teleportsAtCell(state.presetTeleports, [cx, cy], level) : [];
        const pick = resolveTeleportPick(atEntrance, near);
        if (pick.kind === "ambiguous") return { ...NOTHING, ambiguous: true, cells: [[cx, cy]] };
        if (pick.kind === "none") return NOTHING;
        const position = teleportPosition(pick.teleport);
        return { ...NOTHING, position, cells: onLevel(position) };
      }
      case "vertical_passage": {
        const hit = pickVerticalPassageEndpointAt(vpX, vpY, cfg, state.presetVerticalPassages, activeFloorLevel(state));
        const passage = hit && state.presetVerticalPassages.find((p) => p.id === hit.id);
        if (!passage) return NOTHING;
        const position = verticalPassagePosition(passage);
        return { ...NOTHING, position, cells: onLevel(position) };
      }
      case "elevator": {
        const hit = pickElevatorEndpointAt(vpX, vpY, cfg, state.presetElevators, activeFloorLevel(state));
        const elevator = hit && state.presetElevators.find((e) => e.id === hit.id);
        const position = elevator ? elevatorPosition(elevator, hit.level) : null;
        return position ? { ...NOTHING, position, cells: onLevel(position) } : NOTHING;
      }
    }
  }

  clearHover(): void {
    this.renderer.updateHover(null);
    this.renderer.updateCellsHover([]);
  }
}
