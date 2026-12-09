import type { MazeState } from "../store/storeTypes";
import { compositionEditing } from "../composition/elementTypes";

export interface ViewportListener {
  onViewportChanged(x: number, y: number, w: number, h: number, scale: number, navigation?: "layout" | "canvas"): void;
}

/** Whether the active editor can route canvas interaction to the shared underlay controller. */
export function canManipulateBackgroundImage(state: MazeState): boolean {
  const field = state.floorFields[state.activeFloorId];
  return (state.openCard !== "field_setup" || field?.fieldEditMode === "custom")
    && (state.openCard === "field_setup"
    || state.openCard === "preset_connections"
    || state.openCard === "post_edit");
}

/** Active shared-underlay interaction mode, if the current editor can receive it. */
export function backgroundImageEditMode(state: MazeState): "transform" | "crop" | null {
  if (!canManipulateBackgroundImage(state) || !state.showBackgroundImage || state.backgroundImage === null) return null;
  return state.backgroundImageCropping ? "crop" : state.backgroundImageManualPositioning ? "transform" : null;
}

/** The connector editor owns canvas input only while its own feature (export, in the mode being
 * edited) is visible; the stored edit state alone never claims input (GitHub issue #947). */
export function isTeleportConnectorEditActive(state: Pick<MazeState, "teleportConnectorEdit" | "openCard" | "activeRenderMode">): boolean {
  const edit = state.teleportConnectorEdit;
  return !!edit && state.openCard === "rendering" && state.activeRenderMode === edit.renderMode;
}

/** The floor-label drag owns canvas input only on the export card, in the drag's render mode and floor. */
export function isFloorLabelDragActive(state: Pick<MazeState, "floorLabelDrag" | "openCard" | "activeRenderMode" | "activeFloorId">): boolean {
  const drag = state.floorLabelDrag;
  return !!drag && state.openCard === "image_export" && state.activeRenderMode === drag.renderMode && state.activeFloorId === drag.floorId;
}

/** Whether a click on the canvas selects a composition element: on the Compositions card, outside the editors that own the pointer
 *  (the teleport connector editor, the floor label drag, a background image edit). */
export function isCompositionPickActive(state: MazeState): boolean {
  return compositionEditing(state) && !isTeleportConnectorEditActive(state) && !isFloorLabelDragActive(state) && backgroundImageEditMode(state) === null;
}

export interface PointerHandler {
  onPointerDown(canvasX: number, canvasY: number, button: number, shiftKey?: boolean, clickCount?: number): void;
  onPointerMove(canvasX: number, canvasY: number, buttons?: number, shiftKey?: boolean, ctrlKey?: boolean, metaKey?: boolean, altKey?: boolean): void;
  onPointerUp(button?: number): void;
  cancelPointerGesture(): void;
  clearHover?(): void;
  /** True while this controller owns a viewport pan rather than an editing gesture. */
  readonly isViewportPanning?: boolean;
}

/** Shared drag-to-pan math, reused for the default viewport pan and as FieldEditController's pan callback target. */
export class PanState {
  private dragging = false;
  private start = { x: 0, y: 0 };
  private originStart = { x: 0, y: 0 };

  constructor(
    private getOrigin: () => { x: number; y: number },
    private setOrigin: (x: number, y: number) => void,
  ) {}

  get isDragging(): boolean {
    return this.dragging;
  }

  begin(x: number, y: number): void {
    this.dragging = true;
    this.start = { x, y };
    this.originStart = this.getOrigin();
  }

  move(x: number, y: number): void {
    if (!this.dragging) return;
    this.setOrigin(this.originStart.x + (x - this.start.x), this.originStart.y + (y - this.start.y));
  }

  end(): void {
    this.dragging = false;
  }
}
