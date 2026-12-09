import type { Container } from "pixi.js";
import { useMazeStore } from "../../store/mazeStore";
import type { PointerHandler } from "../sceneTypes";
import { toViewportCoordinates } from "../../domain/pointerInteraction";
import { activeSelectedElementId } from "../../composition/compositionSelection";
import { CANVAS_EDITED_TYPE_IDS, type CanvasEditedData, type Point } from "../../composition/shapeData";
import { MAZE_AREA_TYPE_ID, type MazeAreaData } from "../../composition/mazeAreaData";
import { resolveElementType } from "../../composition/elementTypes";
import { placeCompositionElement } from "./compositionPlacement";
import type { ExportMargin } from "../../domain/imageExport/exportMargins";
import { elementBox, type WorldBox } from "./compositionBounds";
import type { FieldConfig } from "../../fieldConfig";
import { areaFrameCorners, oppositeAreaCorner, resizedAreaFrame } from "../../composition/mazeAreaFrame";
import { controlGridOrigin, snapFrameShift, snapPoint, type FrameAnchor, type SnapKind } from "../../composition/compositionGrid";
import {
  dragShapeHandle,
  handleAligned,
  insertShapePoint,
  removeShapePoint,
  shapeFrameBox,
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
export function selectedEditableShape(st: MazeState): { id: string; type: string; data: CanvasEditedData | MazeAreaData } | null {
  const selectedId = activeSelectedElementId(st);
  if (selectedId === null) return null;
  const element = st.compositions.find((c) => c.id === st.activeCompositionId)?.elements.find((e) => e.id === selectedId);
  if (!element || !element.visible || element.locked) return null;
  // A maze area is moved by a press inside its box and resized by the corners of its frame.
  if (!CANVAS_EDITED_TYPE_IDS.includes(element.type) && element.type !== MAZE_AREA_TYPE_ID) return null;
  return { id: element.id, type: element.type, data: element.data as CanvasEditedData | MazeAreaData };
}

const NO_MARGIN = (): ExportMargin => ({ left: 0, top: 0, right: 0, bottom: 0 });

function insideBox(box: WorldBox | null, p: Point): boolean {
  return !!box && p.x >= box.minX && p.x <= box.maxX && p.y >= box.minY && p.y <= box.maxY;
}

/** Screen-pixel distance within which a dragged point or frame anchor snaps to the composition grid. */
export const SNAP_GRAB_PX = 10;

/** The grid a drag snaps to: the selected tessellation's lattice at the composition's origin, and the snap settings. `null` while
 *  no target kind is on. */
function snapContext(st: MazeState): { cfg: FieldConfig; origin: Point; kinds: SnapKind[]; anchor: FrameAnchor } | null {
  const { kinds, anchor } = st.compositionSnap;
  if (kinds.length === 0) return null;
  const composition = st.compositions.find((c) => c.id === st.activeCompositionId);
  // The sheet's box is not exposed to the canvas yet: a sheet-corner binding rests on the grid's own offset.
  const origin = controlGridOrigin(composition, st.compositionGridSync);
  return { cfg: st.activeFieldConfig, origin, kinds, anchor };
}

type Drag = { kind: "handle"; id: string; aligned: boolean } | { kind: "area_corner"; fixed: Point; frame: WorldBox; base: MazeAreaData } | { kind: "body"; start: Point; base: CanvasEditedData | MazeAreaData };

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
    /** The active render mode's export margin, part of a maze area's box. */
    private readonly margin: () => ExportMargin = NO_MARGIN,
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
    if (button === 0 && this.beginCreate(canvasX, canvasY)) return;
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
    // A maze area's frame is resized by its corners: the opposite one stays, the area stays in the middle.
    if (shape.type === MAZE_AREA_TYPE_ID) {
      const frame = elementBox(shape.type, shape.data, st, this.margin);
      const corner = frame && areaFrameCorners(frame).find((c) => Math.hypot(c.x - p.x, c.y - p.y) <= tolerance);
      const fixed = frame && corner ? oppositeAreaCorner(frame, corner.id) : null;
      if (frame && fixed) {
        this.drag = { kind: "area_corner", fixed, frame, base: shape.data as MazeAreaData, elementId: shape.id };
        return true;
      }
    }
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
    const hit = shape.type === MAZE_AREA_TYPE_ID
      ? insideBox(elementBox(shape.type, shape.data, st, this.margin), p)
      : shapeHit(shape.type, shape.data, p, tolerance);
    if (hit) {
      this.drag = { kind: "body", start: p, base: shape.data, elementId: shape.id };
      return true;
    }
    return false;
  }

  onPointerMove(canvasX: number, canvasY: number, _buttons?: number, shiftKey?: boolean, ctrlKey?: boolean, metaKey?: boolean, altKey?: boolean): void {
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
    const viewport = this.getViewport();
    const raw = toViewportCoordinates(canvasX, canvasY, viewport);
    const snap = snapContext(st);
    const radius = SNAP_GRAB_PX / Math.max(viewport.scale.x, 1e-9);
    if (this.drag.kind === "area_corner") {
      const p = (snap && snapPoint(raw, snap.cfg, snap.origin, snap.kinds, radius)) || raw;
      const { fixed, frame, base } = this.drag;
      st.updateCompositionElementData(shape.id, resizedAreaFrame(base, frame, fixed, p, { symmetric: !!shiftKey, proportional: !!(ctrlKey || metaKey) }));
    } else if (this.drag.kind === "handle") {
      const p = (snap && snapPoint(raw, snap.cfg, snap.origin, snap.kinds, radius)) || raw;
      const modifiers = { symmetric: !!shiftKey, breakAlignment: !!altKey, proportional: !!(ctrlKey || metaKey) };
      const step = dragShapeHandle(shape.type, shape.data, this.drag.id, p, modifiers, this.drag.aligned);
      st.updateCompositionElementData(shape.id, step.data);
      // A pair that snapped back onto one line (a control brought near its pair's line) stays on it for the rest of the drag.
      this.drag = { ...this.drag, id: step.id, aligned: step.aligned };
    } else {
      // The move is measured from the press, so the frame's anchor can snap and then leave the grid again.
      const { start, base } = this.drag;
      let dx = raw.x - start.x;
      let dy = raw.y - start.y;
      if (snap) {
        const moved = translateShape(shape.type, base, dx, dy);
        const box = shape.type === MAZE_AREA_TYPE_ID ? elementBox(shape.type, moved, st, this.margin) : shapeFrameBox(shape.type, moved);
        const shift = box && snapFrameShift(box, snap.anchor, snap.cfg, snap.origin, snap.kinds, radius);
        if (shift) {
          dx += shift.x;
          dy += shift.y;
        }
      }
      st.updateCompositionElementData(shape.id, translateShape(shape.type, base, dx, dy));
    }
  }

  onPointerUp(): void {
    this.cancelPointerGesture();
  }

  /** A press that misses the selected element while an element tool is picked adds the next element there (GitHub issue #1120): one
   *  centred on the press, its properties opened (the ones open before are closed). A type that needs its
   *  dialog first leaves the press point for it. False when no tool is picked. */
  private beginCreate(canvasX: number, canvasY: number): boolean {
    const st = useMazeStore.getState();
    const tool = st.compositionTool;
    if (tool === null) return false;
    const viewport = this.getViewport();
    const raw = toViewportCoordinates(canvasX, canvasY, viewport);
    const snap = snapContext(st);
    const at = (snap && snapPoint(raw, snap.cfg, snap.origin, snap.kinds, SNAP_GRAB_PX / Math.max(viewport.scale.x, 1e-9))) || raw;
    st.endCompositionElementEdit();
    if (resolveElementType(tool)?.needsInit) st.setCompositionPlacement({ tool, x: at.x, y: at.y });
    else placeCompositionElement(tool, at);
    return true;
  }

  cancelPointerGesture(): void {
    this.drag = null;
    if (this.panning) {
      this.panning = false;
      this.pan.end();
    }
  }
}
