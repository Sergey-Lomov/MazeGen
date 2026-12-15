import { compositionPaperLayoutOn } from "./paperLayoutGeometry";
import type { Application } from "pixi.js";
import type { Container } from "pixi.js";
import { useMazeStore } from "../store/mazeStore";
import { editFieldOf, fieldToolsActive, zoneEditActive } from "../store/fieldEditTarget";
import type { FieldEditController } from "./FieldEditController";
import type { FieldEditorOverlay } from "./FieldEditorOverlay";
import { backgroundImageEditMode, isCompositionPickActive, isFloorLabelDragActive, isTeleportConnectorEditActive, PanState } from "./sceneTypes";
import type { PointerHandler } from "./sceneTypes";
import type { HoverInfo, HoverProvider } from "./hoverTypes";
import { canvas } from "../domain/colorTokens";
import { activeSelectedElementId } from "../composition/compositionSelection";
import { compositionEditing } from "../composition/elementTypes";
import { claimEscape, escapePriority } from "../keyboard/escapeResponder";
import { claimHotkeys } from "../keyboard/hotkeyClaims";

interface SceneInteractionDeps {
  app: Application;
  viewport: Container;
  getFieldEditController: () => FieldEditController;
  fieldEditorOverlay: FieldEditorOverlay;
  getBackgroundImageCursor?: (canvasX: number, canvasY: number) => string;
  getController: (st: ReturnType<typeof useMazeStore.getState>) => PointerHandler | null;
  getHoverProvider: (st: ReturnType<typeof useMazeStore.getState>) => HoverProvider;
  onHoverChanged: (info: HoverInfo | null) => void;
  onViewportChanged: (canvasOnly: boolean) => void;
  onResetZoom: () => void;
  /** A primary-button press on the canvas while the export composition is edited: decides what a click here would select, and
   *  returns that selection, applied when the press is released without a drag. Called before any controller sees the press. */
  prepareCompositionClick?: (canvasX: number, canvasY: number) => () => void;
  /** Maps a `clientX` onto the unmirrored scene while the canvas is shown mirrored (GitHub issue #1112). */
  mirrorClientX?: (clientX: number) => number;
}

/** A press released within this many screen pixels of where it began is a click, not a drag. */
const CLICK_SLOP_PX = 4;

/** Hold-to-preview key of the teleport connector editor and of the composition shape edit. */
const CONNECTOR_PREVIEW_CODE = "KeyP";

function setCanvasCursor(canvas: HTMLCanvasElement, cursor: string): void {
  if (canvas.style) canvas.style.cursor = cursor;
}

/** Wires pointer/wheel DOM events to the active feature controller, or to default viewport pan when none is active. */
export class SceneInteraction {
  private deps: SceneInteractionDeps;
  defaultPan: PanState;
  private onWheel: (e: WheelEvent) => void = () => {};
  private canvasOnlyNavigation = false;
  private pendingClick: { x: number; y: number; apply: () => void } | null = null;
  private releaseEscape: () => void = () => {};
  private releaseHotkeys: () => void = () => {};
  /** Every hotkey of the scene is claimed in the capture phase (see `claimHotkeys`), so a focused slider, switch or button never
   *  sees it: it neither reacts nor shows a focus ring (the hold-to-preview key hides the controls, so no ring may appear). */
  private onKeyDown = (e: KeyboardEvent): boolean => {
    const state = useMazeStore.getState();
    if (this.onPreviewKeyDown(e, state)) return true;
    if (isTeleportConnectorEditActive(state) && e.code === "Delete") {
      const controller = this.deps.getController(state) as { escape?: () => void; deleteSelected?: () => void } | null;
      controller?.deleteSelected?.();
      return true;
    }
    if (isFloorLabelDragActive(state)
      && (e.code === "Enter" || e.code === "Space")) {
      state.finishFloorLabelDrag();
      this.deps.getController(state)?.cancelPointerGesture();
      return true;
    }
    if (backgroundImageEditMode(state) !== null
      && (e.code === "Enter" || e.code === "Space")) {
      exitBackgroundImageMode(state);
      this.deps.getController(state)?.cancelPointerGesture();
      return true;
    }
    if (e.shiftKey && e.code === "Digit1" && !e.ctrlKey && !e.metaKey && !e.altKey) {
      this.deps.onResetZoom();
      return true;
    }
    return false;
  };

  private onEscape = () => {
    const state = useMazeStore.getState();
    if (isTeleportConnectorEditActive(state)) {
      (this.deps.getController(state) as { escape?: () => void } | null)?.escape?.();
      return true;
    }
    if (isFloorLabelDragActive(state)) {
      state.cancelFloorLabelDrag();
      this.deps.getController(state)?.cancelPointerGesture();
      return true;
    }
    if (backgroundImageEditMode(state) !== null) {
      exitBackgroundImageMode(state);
      this.deps.getController(state)?.cancelPointerGesture();
      return true;
    }
    return false;
  };

  private onPreviewKeyDown(e: KeyboardEvent, state: ReturnType<typeof useMazeStore.getState>): boolean {
    if (e.code !== CONNECTOR_PREVIEW_CODE || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return false;
    if (isTeleportConnectorEditActive(state)) {
      this.setConnectorPreview(true);
      return true;
    }
    if (activeSelectedElementId(state) !== null || (state.compositionControlGrid && compositionEditing(state)) || compositionPaperLayoutOn(state)) {
      state.setCompositionEditPreview(true);
      return true;
    }
    return false;
  }

  private onKeyUp = (code: string) => {
    if (code !== CONNECTOR_PREVIEW_CODE) return;
    this.setConnectorPreview(false);
    useMazeStore.getState().setCompositionEditPreview(false);
  };

  private setConnectorPreview(on: boolean): void {
    const state = useMazeStore.getState();
    const controller = this.deps.getController(state) as { setPreview?: (on: boolean) => void } | null;
    controller?.setPreview?.(on);
  }

  private onBlur = () => {
    this.setConnectorPreview(false);
    useMazeStore.getState().setCompositionEditPreview(false);
    const st = useMazeStore.getState();
    const controller = this.deps.getController(st);
    this.defaultPan.end();
    controller?.cancelPointerGesture();
    controller?.clearHover?.();
    setCanvasCursor(this.deps.app.canvas, "");
    this.deps.onHoverChanged(null);
  };

  /** DOM pointerleave is the reliable boundary when moving directly from canvas to a side panel. */
  private onPointerLeave = () => {
    const st = useMazeStore.getState();
    this.deps.getController(st)?.clearHover?.();
    this.deps.onHoverChanged(null);
    setCanvasCursor(this.deps.app.canvas, "");
    if (st.openCard === "field_setup" || zoneEditActive(st)) {
      this.deps.fieldEditorOverlay.updateHover(null, st.floorFields[st.activeFloorId].fieldConfig);
    }
  };

  private onWindowPointerDown = (e: PointerEvent) => {
    const state = useMazeStore.getState();
    if (state.floorLabelDrag !== null && !this.isInsideCanvas(e.target)) {
      const target = e.target as Element | null;
      if (!target?.closest?.("[data-floor-label-drag-control]")) {
        const controller = this.deps.getController(state);
        state.finishFloorLabelDrag();
        controller?.cancelPointerGesture();
        setCanvasCursor(this.deps.app.canvas, "");
      }
      return;
    }
    if (backgroundImageEditMode(state) === null || this.isInsideCanvas(e.target)) return;
    // Mode buttons live in the side panel, outside the canvas. Let their click handlers
    // toggle the current mode; otherwise this capture listener would disable the mode on
    // pointerdown and the button's onClick would immediately enable it again.
    const target = e.target as Element | null;
    if (target?.closest?.("[data-background-image-mode-control]")) return;
    const controller = this.deps.getController(state);
    exitBackgroundImageMode(state);
    controller?.cancelPointerGesture();
    setCanvasCursor(this.deps.app.canvas, "");
  };

  constructor(deps: SceneInteractionDeps) {
    this.deps = deps;
    const { viewport, onViewportChanged } = deps;
    this.defaultPan = new PanState(
      () => ({ x: viewport.x, y: viewport.y }),
      (x, y) => {
        viewport.x = x;
        viewport.y = y;
        onViewportChanged(this.canvasOnlyNavigation);
      },
    );
    this.setup();
  }

  private setup(): void {
    const { app, viewport, getFieldEditController, fieldEditorOverlay, getController, getHoverProvider, onHoverChanged, onViewportChanged } = this.deps;
    const stage = app.stage;
    stage.interactive = true;
    stage.hitArea = app.screen;

    stage.on("pointerdown", (e) => {
      this.canvasOnlyNavigation = e.ctrlKey || e.metaKey;
      const st = useMazeStore.getState();
      const controller = getController(st);
      const backgroundEditActive = backgroundImageEditMode(st) !== null;
      const prepare = this.deps.prepareCompositionClick;
      this.pendingClick = e.button === 0 && prepare && isCompositionPickActive(st) ? { x: e.globalX, y: e.globalY, apply: prepare(e.globalX, e.globalY) } : null;
      if (backgroundEditActive && e.button === 1) {
        this.defaultPan.begin(e.globalX, e.globalY);
        return;
      }
      if (controller) {
        controller.onPointerDown(e.globalX, e.globalY, e.button, e.shiftKey, e.detail);
        if (fieldToolsActive(st)) {
          fieldEditorOverlay.updateHover(null, st.floorFields[st.activeFloorId].fieldConfig);
        }
        return;
      }
      this.defaultPan.begin(e.globalX, e.globalY);
    });

    stage.on("pointermove", (e) => {
      this.canvasOnlyNavigation = e.ctrlKey || e.metaKey;
      const st = useMazeStore.getState();
      const controller = getController(st);
      // A pan changes the viewport continuously, so resolving a hover cell would synchronously
      // cross into core (`geometry_cell_at`) for every pointer event. The hover is meaningless
      // while the viewport moves and is recomputed on the first stationary pointer move.
      if (this.defaultPan.isDragging || controller?.isViewportPanning) onHoverChanged(null);
      else onHoverChanged(getHoverProvider(st).getHoverInfo(e.globalX, e.globalY));
      const backgroundEditActive = backgroundImageEditMode(st) !== null;
      if (backgroundEditActive && (e.buttons & 4) !== 0) {
        setCanvasCursor(app.canvas, "grabbing");
        this.defaultPan.move(e.globalX, e.globalY);
        return;
      }
      // Manual underlay positioning owns pointer movement even on the custom-field card, whose
      // normal pointer path otherwise takes precedence for cell editing.
      if (backgroundImageEditMode(st) !== null) {
        setCanvasCursor(app.canvas, this.deps.getBackgroundImageCursor?.(e.globalX, e.globalY) ?? "move");
        getController(st)?.onPointerMove(e.globalX, e.globalY, e.buttons, e.shiftKey);
        return;
      }
      setCanvasCursor(app.canvas, "");
      if (fieldToolsActive(st)) {
        const fieldEditController = getFieldEditController();
        fieldEditController.onPointerMove(e.globalX, e.globalY, e.buttons);
        const field = editFieldOf(st);
        if (st.creaseDraft !== null) {
          // Drawing a crease: the controller tracks its end; no cell hover.
          fieldEditorOverlay.updateHover(null, field.fieldConfig);
          return;
        }
        if (st.topologyPick !== null) {
          // Editing a glue run highlights boundary edges, not cells.
          fieldEditController.updateTopologyFaceHover(e.globalX, e.globalY);
          fieldEditorOverlay.updateHover(null, field.fieldConfig);
          return;
        }
        const hoverCell = (field.fieldPrimitive === "polygon"
          || field.fieldPrimitive === "mirror")
          ? null
          : field.fieldPrimitive === "magic_wand"
            ? fieldEditController.getMagicWandPreview(e.globalX, e.globalY)
            : fieldEditController.getHoverCell(e.globalX, e.globalY);
        const hoverColor = field.fieldOperation === "remove"
          ? canvas.fieldEditor.previewRemove
          : field.fieldOperation === "select" ? canvas.fieldEditor.previewSelect : canvas.fieldEditor.previewAdd;
        fieldEditorOverlay.updateHover(
          fieldEditController.isGestureActive() || fieldEditController.hasSelectionPreview?.() ? null : hoverCell,
          field.fieldConfig,
          hoverColor,
          field.fieldPrimitive === "magic_wand" ? 0.5 : undefined,
        );
        return;
      }
      if (controller) {
        controller.onPointerMove(e.globalX, e.globalY, e.buttons, e.shiftKey, e.ctrlKey, e.metaKey, e.altKey);
        return;
      }
      this.defaultPan.move(e.globalX, e.globalY);
    });

    stage.on("pointertap", (e) => {
      if (e.detail < 2) return;
      const st = useMazeStore.getState();
      const field = editFieldOf(st);
      if (!(fieldToolsActive(st)
        && (field.fieldPrimitive === "polygon"
          || (field.fieldPrimitive === "mirror" && st.mirrorAxisPoints.length === 2 && st.mirrorScope === "polygon")))) return;
      getFieldEditController().onDoubleClick(e.globalX, e.globalY, e.button);
    });

    stage.on("pointerup", (e) => {
      const st = useMazeStore.getState();
      const backgroundEditActive = backgroundImageEditMode(st) !== null;
      if (backgroundEditActive && e.button === 1) {
        this.defaultPan.end();
        return;
      }
      const controller = getController(st);
      const press = this.pendingClick;
      this.pendingClick = null;
      if (controller) controller.onPointerUp(e.button);
      else this.defaultPan.end();
      if (press && e.button === 0 && Math.hypot(e.globalX - press.x, e.globalY - press.y) <= CLICK_SLOP_PX) press.apply();
    });
    stage.on("pointerupoutside", (e?: { nativeEvent?: { target?: EventTarget | null } }) => {
      const st = useMazeStore.getState();
      // Copy / Paste read the selection on `click`, which follows this pointerup.
      const released = e?.nativeEvent?.target as Element | null | undefined;
      if (released?.closest?.("[data-preserves-field-selection]")) return;
      const controller = getController(st);
      const fieldEditController = getFieldEditController();
      if (fieldToolsActive(st)
        && fieldEditController.hasSelectionPreview()) {
        // Releasing the mouse outside the canvas is a confirmation boundary for a
        // persistent selection, not a cancellation of its pending move.
        fieldEditController.commitPendingSelectionMove();
      } else {
        controller?.cancelPointerGesture();
      }
      controller?.clearHover?.();
      onHoverChanged(null);
      setCanvasCursor(app.canvas, "");
      if (st.openCard === "field_setup" || zoneEditActive(st)) {
        fieldEditorOverlay.updateHover(null, st.floorFields[st.activeFloorId].fieldConfig);
      }
      this.defaultPan.end();
    });

    window.addEventListener("blur", this.onBlur);
    this.releaseEscape = claimEscape(this.onEscape, escapePriority.transient);
    this.releaseHotkeys = claimHotkeys({ onDown: this.onKeyDown, onUp: this.onKeyUp });
    window.addEventListener("pointerdown", this.onWindowPointerDown, true);
    app.canvas.addEventListener("pointerleave", this.onPointerLeave);

    this.onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.1 : 0.9;
      const rect = app.canvas.getBoundingClientRect();
      const mouseX = (this.deps.mirrorClientX?.(e.clientX) ?? e.clientX) - rect.left;
      const mouseY = e.clientY - rect.top;

      viewport.x = mouseX + (viewport.x - mouseX) * factor;
      viewport.y = mouseY + (viewport.y - mouseY) * factor;
      viewport.scale.x *= factor;
      viewport.scale.y *= factor;
      onViewportChanged(e.ctrlKey || e.metaKey);
    };
    app.canvas.addEventListener("wheel", this.onWheel, { passive: false });
  }

  destroy(): void {
    window.removeEventListener("blur", this.onBlur);
    this.releaseEscape();
    this.releaseHotkeys();
    window.removeEventListener("pointerdown", this.onWindowPointerDown, true);
    this.deps.app.canvas.removeEventListener("pointerleave", this.onPointerLeave);
    this.deps.app.canvas.removeEventListener("wheel", this.onWheel);
    setCanvasCursor(this.deps.app.canvas, "");
  }

  private isInsideCanvas(target: EventTarget | null): boolean {
    if (target === this.deps.app.canvas) return true;
    const contains = (this.deps.app.canvas as unknown as { contains?: (node: Node) => boolean }).contains;
    return typeof contains === "function" && target instanceof Node && contains.call(this.deps.app.canvas, target);
  }
}

function exitBackgroundImageMode(state: ReturnType<typeof useMazeStore.getState>): void {
  if (state.backgroundImageCropping) state.setBackgroundImageCropping(false);
  else state.setBackgroundImageManualPositioning(false);
}
