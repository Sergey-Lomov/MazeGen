import type { Container } from "pixi.js";
import { useMazeStore } from "../store/mazeStore";
import { isKindActive, topEntryOfKind } from "../store/sidePanelSelectors";
import { notifyAmbiguousTeleportPick } from "../notifications/scenarioNotifications";
import type { PresetConnectionsRenderer } from "./PresetConnectionsRenderer";
import { BaseController } from "./BaseController";
import { NO_POSITION, resolveScenarioPosition, type PositionResolution } from "./scenarioPositionResolve";

type State = ReturnType<typeof useMazeStore.getState>;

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

  private resolve(state: State, canvasX: number, canvasY: number, click: boolean): PositionResolution {
    if (!isKindActive(state, "scenario-position-pick")) return NO_POSITION;
    const entry = topEntryOfKind(state, "scenario-position-pick");
    const component = entry && state.scenarioComponents.find((c) => c.id === entry.params.componentId);
    if (!entry || !component) return NO_POSITION;
    const { x: vpX, y: vpY } = this.toViewport(canvasX, canvasY);
    return resolveScenarioPosition(state, this.renderer, vpX, vpY, this.getViewport().scale.x, click, entry.params.target, component.passageKind);
  }

  clearHover(): void {
    this.renderer.updateHover(null);
    this.renderer.updateCellsHover([]);
  }
}
