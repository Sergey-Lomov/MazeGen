import type { Container } from "pixi.js";
import { useMazeStore } from "../../store/mazeStore";
import type { PointerHandler } from "../sceneTypes";
import { toViewportCoordinates } from "../../domain/pointerInteraction";
import { activeSelectedElementId } from "../../composition/compositionSelection";
import { CANVAS_EDITED_TYPE_IDS, type CanvasEditedData, type Point } from "../../composition/shapeData";
import {
  draggedHandleId,
  handleAligned,
  insertShapePoint,
  moveShapeHandle,
  removeShapePoint,
  shapeHandles,
  shapeHit,
  translateShape,
} from "../../composition/shapeEdit";

type MazeState = ReturnType<typeof useMazeStore.getState>;

/** Screen-pixel distance within which a pointer grabs a key point or an edge of the selected shape. */
export const SHAPE_GRAB_PX = 8;

/** Two presses within this many ms and screen pixels of each other are a double click. The pointer-down event's own click count is
 *  not reliable (a pointer event reports none), so the controller counts them itself. */
const DOUBLE_CLICK_MS = 400;
const DOUBLE_CLICK_PX = 6;

/** The shape the canvas edits: the element selected in the list, when it is a visible, unlocked shape of the open export
 *  composition and a composition panel is the one shown. Every other element, or none, leaves the canvas to its default pan. */
export function selectedEditableShape(st: MazeState): { id: string; type: string; data: CanvasEditedData } | null {
  const selectedId = activeSelectedElementId(st);
  if (selectedId === null) return null;
  const element = st.compositions.find((c) => c.id === st.activeCompositionId)?.elements.find((e) => e.id === selectedId);
  if (!element || !element.visible || element.locked || !CANVAS_EDITED_TYPE_IDS.includes(element.type)) return null;
  return { id: element.id, type: element.type, data: element.data as CanvasEditedData };
}

type Drag = { kind: "handle"; id: string; aligned: boolean } | { kind: "body"; last: Point };

/** Edits the selected shape on the main canvas by dragging (GitHub issue #1102): its key points move, a press on the line or
 *  inside a closed shape moves it whole. On a polygon and a line a double click on an edge adds a point (which then follows the
 *  pointer) and a double click on a point removes it. A curve's controls move like the teleport connector editor's: shift
 *  mirrors the opposite control, alt breaks a smooth join. A press that misses everything pans the canvas, so the controller can
 *  stay installed while a shape is selected. */
export class CompositionShapeController implements PointerHandler {
  private drag: (Drag & { elementId: string }) | null = null;
  private panning = false;
  private lastPress: { x: number; y: number; time: number } | null = null;

  constructor(
    private readonly getViewport: () => Container,
    private readonly pan: { start(x: number, y: number): void; move(x: number, y: number): void; end(): void },
  ) {}

  /** 2 for a press that follows the previous one closely, else 1; a pointer event's own count wins when it reports one. */
  private countPress(canvasX: number, canvasY: number, reported: number): number {
    const now = Date.now();
    const last = this.lastPress;
    const double = reported >= 2 || (last !== null && now - last.time <= DOUBLE_CLICK_MS && Math.hypot(canvasX - last.x, canvasY - last.y) <= DOUBLE_CLICK_PX);
    this.lastPress = double ? null : { x: canvasX, y: canvasY, time: now };
    return double ? 2 : 1;
  }

  onPointerDown(canvasX: number, canvasY: number, button: number, _shiftKey?: boolean, clickCount = 1): void {
    if (button === 0 && this.grab(canvasX, canvasY, this.countPress(canvasX, canvasY, clickCount))) return;
    this.panning = true;
    this.pan.start(canvasX, canvasY);
  }

  /** Starts an edit under the pointer; false when the press hit nothing of the selected shape. */
  private grab(canvasX: number, canvasY: number, clickCount: number): boolean {
    const st = useMazeStore.getState();
    const shape = selectedEditableShape(st);
    if (!shape) return false;
    const viewport = this.getViewport();
    const p = toViewportCoordinates(canvasX, canvasY, viewport);
    const tolerance = SHAPE_GRAB_PX / Math.max(viewport.scale.x, 1e-9);
    let handle: { id: string; distance: number } | null = null;
    for (const h of shapeHandles(shape.type, shape.data)) {
      const distance = Math.hypot(h.x - p.x, h.y - p.y);
      if (distance <= tolerance && (!handle || distance < handle.distance)) handle = { id: h.id, distance };
    }
    if (handle) {
      if (clickCount >= 2) {
        const removed = removeShapePoint(shape.type, shape.data, handle.id);
        if (removed) {
          st.updateCompositionElementData(shape.id, removed);
          return true;
        }
      }
      this.drag = { kind: "handle", id: handle.id, aligned: handleAligned(shape.type, shape.data, handle.id), elementId: shape.id };
      return true;
    }
    if (clickCount >= 2) {
      const inserted = insertShapePoint(shape.type, shape.data, p, tolerance);
      if (inserted) {
        st.updateCompositionElementData(shape.id, inserted.data);
        this.drag = { kind: "handle", id: inserted.handleId, aligned: handleAligned(shape.type, inserted.data, inserted.handleId), elementId: shape.id };
        return true;
      }
    }
    if (shapeHit(shape.type, shape.data, p, tolerance)) {
      this.drag = { kind: "body", last: p, elementId: shape.id };
      return true;
    }
    return false;
  }

  onPointerMove(canvasX: number, canvasY: number, _buttons?: number, shiftKey?: boolean, _ctrlKey?: boolean, _metaKey?: boolean, altKey?: boolean): void {
    if (this.panning) {
      this.pan.move(canvasX, canvasY);
      return;
    }
    if (!this.drag) return;
    const st = useMazeStore.getState();
    const shape = selectedEditableShape(st);
    if (!shape || shape.id !== this.drag.elementId) {
      this.drag = null;
      return;
    }
    const p = toViewportCoordinates(canvasX, canvasY, this.getViewport());
    if (this.drag.kind === "handle") {
      const modifiers = { symmetric: !!shiftKey, breakAlignment: !!altKey, alignmentLocked: this.drag.aligned };
      st.updateCompositionElementData(shape.id, moveShapeHandle(shape.type, shape.data, this.drag.id, p, modifiers));
      this.drag = { ...this.drag, id: draggedHandleId(shape.type, shape.data, this.drag.id, p) };
    } else {
      const { last } = this.drag;
      this.drag = { ...this.drag, last: p };
      st.updateCompositionElementData(shape.id, translateShape(shape.type, shape.data, p.x - last.x, p.y - last.y));
    }
  }

  onPointerUp(): void {
    this.cancelPointerGesture();
  }

  cancelPointerGesture(): void {
    this.drag = null;
    if (this.panning) {
      this.panning = false;
      this.pan.end();
    }
  }
}
