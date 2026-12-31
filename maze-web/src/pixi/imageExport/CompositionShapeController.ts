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
import { elementBox, rotationBox, rotationFrame, rotationHandle, withBoxCache, type WorldBox } from "./compositionBounds";
import type { CompositionElement } from "../../composition/compositionModel";
import { angleFromCentre, boxCentre, rotationCompensation, snapRotation, toLocal, toWorld, type RotationFrame } from "../../composition/elementRotation";
import type { FieldConfig } from "../../fieldConfig";
import { areaFrameCorners, oppositeAreaCorner, resizedAreaFrame } from "../../composition/mazeAreaFrame";
import { anchorPoint, controlGridOrigin, snapFrameShift, snapPoint, type FrameAnchor, type SnapKind } from "../../composition/compositionGrid";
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
export function selectedEditableShape(st: MazeState): { id: string; type: string; data: CanvasEditedData | MazeAreaData; element: CompositionElement } | null {
  const selectedId = activeSelectedElementId(st);
  if (selectedId === null) return null;
  const element = st.compositions.find((c) => c.id === st.activeCompositionId)?.elements.find((e) => e.id === selectedId);
  if (!element || !element.visible || element.locked) return null;
  // A maze area is moved by a press inside its box and resized by the corners of its frame.
  if (!CANVAS_EDITED_TYPE_IDS.includes(element.type) && element.type !== MAZE_AREA_TYPE_ID) return null;
  return { id: element.id, type: element.type, data: element.data as CanvasEditedData | MazeAreaData, element };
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

/** `turn` is how the element was turned when its drag began: a drag that measures from its start (a maze area's corner) keeps that frame.
 *  A rotation drag turns about `centre`, which the turn itself never moves. */
type Drag =
  | { kind: "handle"; id: string; aligned: boolean }
  | { kind: "area_corner"; fixed: Point; frame: WorldBox; base: MazeAreaData; turn: RotationFrame | null }
  | { kind: "body"; start: Point; base: CanvasEditedData | MazeAreaData }
  | { kind: "rotate"; centre: Point };

/** Edits the selected shape on the main canvas by dragging (GitHub issue #1102): its key points move, a press on the line or
 *  inside a closed shape moves it whole. On a polygon and a line a double click on an edge adds a point (which then follows the
 *  pointer) and a double click on a point removes it. A curve's controls move like the teleport connector editor's: shift
 *  mirrors the opposite control, alt breaks a smooth join. A press that misses everything pans the canvas, so the controller can
 *  stay installed while a shape is selected. A turned element is edited in its own frame: the pointer is turned back about the centre of
 *  its box (GitHub issue #1127), and an edit that moves that centre is shifted so the points it did not touch stay put on the canvas
 *  (`rotationCompensation`). The handle above the frame turns the element, Shift snapping the angle. */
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
    if (button === 0 && withBoxCache(() => this.grab(canvasX, canvasY, this.countPress(canvasX, canvasY, clickCount)))) return;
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
    const world = toViewportCoordinates(canvasX, canvasY, viewport);
    const tolerance = SHAPE_GRAB_PX / Math.max(viewport.scale.x, 1e-9);
    const rotate = rotationHandle(shape.element, st, this.margin, viewport.scale.x);
    if (rotate && Math.hypot(rotate.handle.x - world.x, rotate.handle.y - world.y) <= tolerance) {
      this.drag = { kind: "rotate", centre: rotate.centre, elementId: shape.id };
      return true;
    }
    // Everything else is edited in the element's own frame, so the pointer is turned back into it.
    const turn = rotationFrame(shape.element, st, this.margin);
    const p = toLocal(turn, world);
    // A maze area's frame is resized by its corners: the opposite one stays, the area stays in the middle.
    if (shape.type === MAZE_AREA_TYPE_ID) {
      const frame = elementBox(shape.type, shape.data, st, this.margin);
      const corner = frame && areaFrameCorners(frame).find((c) => Math.hypot(c.x - p.x, c.y - p.y) <= tolerance);
      const fixed = frame && corner ? oppositeAreaCorner(frame, corner.id) : null;
      if (frame && fixed) {
        this.drag = { kind: "area_corner", fixed, frame, base: shape.data as MazeAreaData, turn, elementId: shape.id };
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
      this.drag = { kind: "body", start: world, base: shape.data, elementId: shape.id };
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
    if (this.drag.kind === "rotate") {
      const angle = angleFromCentre(this.drag.centre, raw);
      // Tenths of a degree, so the rotation field never shows a long fraction.
      st.setCompositionElementRotation(shape.id, shiftKey ? snapRotation(angle) : Math.round(angle * 10) / 10);
    } else if (this.drag.kind === "area_corner") {
      // The pointer is snapped on the canvas, then turned back; the corner opposite the dragged one stays where it was on the canvas.
      const snapped = (snap && snapPoint(raw, snap.cfg, snap.origin, snap.kinds, radius)) || raw;
      const { fixed, frame, base, turn } = this.drag;
      const resized = resizedAreaFrame(base, frame, fixed, toLocal(turn, snapped), { symmetric: !!shiftKey, proportional: !!(ctrlKey || metaKey) });
      st.updateCompositionElementData(shape.id, this.compensated(shape.element, resized, turn, st));
    } else if (this.drag.kind === "handle") {
      const snapped = (snap && snapPoint(raw, snap.cfg, snap.origin, snap.kinds, radius)) || raw;
      const turn = rotationFrame(shape.element, st, this.margin);
      const modifiers = { symmetric: !!shiftKey, breakAlignment: !!altKey, proportional: !!(ctrlKey || metaKey) };
      const step = dragShapeHandle(shape.type, shape.data, this.drag.id, toLocal(turn, snapped), modifiers, this.drag.aligned);
      st.updateCompositionElementData(shape.id, this.compensated(shape.element, step.data as CanvasEditedData | MazeAreaData, turn, st));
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
        // The anchor snaps where it lies on the canvas, turned like the element.
        const at = box && toWorld(rotationFrame({ ...shape.element, data: moved }, st, this.margin), anchorPoint(box, snap.anchor));
        const shift = at && snapFrameShift({ minX: at.x, minY: at.y, maxX: at.x, maxY: at.y }, "center", snap.cfg, snap.origin, snap.kinds, radius);
        if (shift) {
          dx += shift.x;
          dy += shift.y;
        }
      }
      st.updateCompositionElementData(shape.id, translateShape(shape.type, base, dx, dy));
    }
  }

  /** The data an edit made to a turned element, shifted so that what the edit left alone keeps its place on the canvas: the edit moved the
   *  centre of the box the element turns about, from the one `before` held. An upright element needs no shift. */
  private compensated<T extends CanvasEditedData | MazeAreaData>(element: CompositionElement, data: T, before: RotationFrame | null, st: MazeState): T {
    if (!before) return data;
    const box = rotationBox({ ...element, data }, st, this.margin);
    if (!box) return data;
    const shift = rotationCompensation(before.rotation, before.centre, boxCentre(box));
    return shift.x === 0 && shift.y === 0 ? data : (translateShape(element.type, data, shift.x, shift.y) as T);
  }

  onPointerUp(): void {
    this.cancelPointerGesture();
  }

  /** A press that misses the selected element while an element tool is picked adds an element there (GitHub issue #1120): one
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
    // A tool picked by a single click places one element; a double click on its button keeps it for more.
    if (!st.compositionToolSticky) useMazeStore.getState().setCompositionTool(null);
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
