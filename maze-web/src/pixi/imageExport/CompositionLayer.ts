import { Container, Graphics } from "pixi.js";
import { useMazeStore } from "../../store/mazeStore";
import type { Composition, CompositionElement } from "../../composition/compositionModel";
import { CANVAS_EDITED_TYPE_IDS, type CanvasEditedData } from "../../composition/shapeData";
import { shapeFrameBox, shapeGuide, shapeHandleGuides, shapeHandles } from "../../composition/shapeEdit";
import { compositionActive, compositionEditing } from "../../composition/elementTypes";
import { activeSelectedElementId } from "../../composition/compositionSelection";
import { MAZE_AREA_TYPE_ID } from "../../composition/mazeAreaData";
import { IMAGE_TYPE_ID } from "../../composition/imageData";
import { WALKTHROUGH_TYPE_ID } from "../../composition/walkthroughData";
import { IMAGE_LOADED_EVENT } from "../../composition/imageSource";
import { LABEL_FONT_LOADED_EVENT } from "../../domain/renderers/fontChoice";
import type { ExportMargin } from "../../domain/imageExport/exportMargins";
import { areaFrameCorners } from "../../composition/mazeAreaFrame";
import { elementBox, elementFrame, rotationFrame, rotationHandle, withBoxCache } from "./compositionBounds";
import { boxCorners, toWorld, turnedViewport, type RotationFrame } from "../../composition/elementRotation";
import { COMPOSITION_ELEMENT_DISPLAYS, type CompositionDisplay } from "./compositionElementDisplays";
import { turnHolderBy } from "./compositionExportScene";
import { CompositionGridLayer } from "./CompositionGridLayer";
import { traceDashedPath } from "./dashedPath";
import { anchorPoint, controlGridOrigin, SnapTargetCache, type FrameAnchor } from "../../composition/compositionGrid";
import { GRID_TYPE_ID } from "../../composition/gridData";
import type { PathCommand } from "../../wasm/mazeService";
import { gridEdgesNearDisplayRect } from "../../domain/tessellationGeometry";
import { makeProjection } from "../../domain/tessellationProjection";
import { shouldRenderViewportGrid, viewportGridMaxChordAngle } from "../renderers/GridRenderer";

/** The Pixi object built for one element, kept while its `type` and `data` stay the same. */
interface BuiltDisplay {
  type: string;
  data: unknown;
  display: CompositionDisplay;
  /** Carries the display and turns it by the element's rotation about the centre of its box (GitHub issue #1127). */
  holder: Container;
  /** How the holder is turned now, as a key; `null` before the display has seen a viewport. */
  turn: string | null;
  frame: RotationFrame | null;
}

/** The focus blue of the UI (`:focus-visible` rings), and the width of the selection frame in screen pixels. The line is drawn
 *  outside the frame (pixi `alignment: 0` is outward), so it never covers the edge of a text plate, whose border ends at the frame. */
const SELECTION_COLOR = 0x4a9eff;
const SELECTION_WIDTH_PX = 2;
const SELECTION_DASH_PX = 8;
const SELECTION_GAP_PX = 5;
const SHAPE_GUIDE_WIDTH_PX = 1.5;
const SHAPE_HANDLE_PX = 9;
const CONTROL_COLOR = 0x8a8a8a;
const CONTROL_RADIUS_PX = 4;
const CONTROL_DOT_PX = 2;
const SNAP_DOT_PX = 2.5;
const ANCHOR_RADIUS_PX = 4;
const ROTATION_HANDLE_RADIUS_PX = 5;

/** Draws the active composition's visible elements on the main canvas, bottom of the z-order first (GitHub issue #1099).
 *  Owned by `ImageExportRenderer`. It knows only the common element shell: each element's Pixi object comes from
 *  its type's display factory. An element of a type without a factory is skipped. A display is reused across
 *  rebuilds while its element's `type` and `data` are unchanged (data is replaced, never mutated), so a rename,
 *  a lock or a reorder does not recreate it. */
export class CompositionLayer {
  private readonly root: Container;
  /** The frame of the element selected in the list, above every display (a sibling of `root` in the parent). */
  private readonly selection = new Graphics();
  /** The composition grid, under the selection: shown while it is switched on, the preview key is not held and a composition panel is on top (GitHub issue #1104). */
  private readonly gridLines = new CompositionGridLayer(SELECTION_COLOR);
  private gridSource: unknown[] = [];
  private readonly snapTargets = new SnapTargetCache();
  /** What the grid elements are drawn from (the render mode's grid color, the tessellation); they are drawn again when it changes. */
  private gridElementSource: unknown[] = [];
  private unsubscribe: (() => void) | null = null;
  private shown: Composition | undefined;
  /** Whether the composition is on screen: the Compositions or Image Export card is open. While it is not, the displays are kept (hidden, not updated) so opening the card again does not build them anew (GitHub issue #1130). */
  private live = false;
  private readonly built = new Map<string, BuiltDisplay>();
  private viewport: [number, number, number, number, number] | null = null;
  private route: unknown[] = [];

  private selectedId: string | null = null;
  /** The preview key is held: no outline or handles, so the shape shows as it will look. */
  private previewing = false;
  /** The snapping anchor the selection's dot was drawn for. */
  private anchor: FrameAnchor | null = null;

  /** `margin` is the active render mode's export margin, which a maze area's frame includes. */
  constructor(parent: Container, private readonly margin: () => ExportMargin, selectionParent: Container = parent) {
    this.root = new Container();
    parent.addChild(this.root);
    // Beside the displays, not among them: the selection frame is drawn over all of them and is not an element.
    this.gridLines.addTo(selectionParent);
    selectionParent.addChild(this.selection);
    this.selectedId = activeSelectedElementId(useMazeStore.getState());
    this.previewing = useMazeStore.getState().compositionEditPreview;
    this.route = walkthroughSource(useMazeStore.getState());
    this.gridElementSource = gridElementSource(useMazeStore.getState());
    this.rebuild(activeCompositionOf(useMazeStore.getState()));
    this.syncGrid(useMazeStore.getState());
    window.addEventListener(LABEL_FONT_LOADED_EVENT, this.onFontLoaded);
    window.addEventListener(IMAGE_LOADED_EVENT, this.onImageLoaded);
    this.unsubscribe = useMazeStore.subscribe(this.sync);
  }

  /** Brings the drawn composition and its selection outline up to date with the store and the panel on top. */
  private readonly sync = (state: ReturnType<typeof useMazeStore.getState>): void => {
    const active = activeCompositionOf(state);
    const live = compositionActive(state);
    const selected = activeSelectedElementId(state);
    const preview = state.compositionEditPreview;
    this.syncGrid(state);
    // A grid element takes its color and lattice from the render mode and the tessellation, which its data does not hold.
    const gridElements = gridElementSource(state);
    const gridChanged = gridElements.some((value, i) => value !== this.gridElementSource[i]);
    if (gridChanged) {
      this.gridElementSource = gridElements;
      this.dropDisplaysOf(GRID_TYPE_ID);
    }
    // A walkthrough is the project's solution: it is drawn again when the route, the maze, a floor's field or the render settings change.
    const route = walkthroughSource(state);
    if (route.some((value, i) => value !== this.route[i])) {
      this.route = route;
      this.selectedId = selected;
      this.previewing = preview;
      this.dropDisplaysOf(WALKTHROUGH_TYPE_ID);
      this.rebuild(active);
    } else if (active !== this.shown || gridChanged || live !== this.live) {
      this.selectedId = selected;
      this.previewing = preview;
      this.rebuild(active);
    } else if (selected !== this.selectedId || preview !== this.previewing || state.compositionSnap.anchor !== this.anchor) {
      this.selectedId = selected;
      this.previewing = preview;
      this.drawSelection();
    }
  };

  /** Draws the grid again when what it depends on changed: whether it is shown and the preview key is held, the selected tessellation, the composition's grid
   *  and maze areas, and whether a composition panel is on top. */
  private syncGrid(state: ReturnType<typeof useMazeStore.getState>): void {
    const active = activeComposition(state);
    const source = [state.compositionControlGrid, state.compositionGridSync, state.compositionSnap, state.compositionEditPreview, state.activeFieldConfig, active?.grid, active?.elements, compositionEditing(state)];
    if (source.every((value, i) => value === this.gridSource[i])) return;
    this.gridSource = source;
    this.drawGrid();
  }

  /** The tessellation's lattice at the composition's origin, over the visible part of the canvas. */
  private drawGrid(): void {
    const grid = this.gridLines;
    grid.clear();
    const state = useMazeStore.getState();
    const active = activeComposition(state);
    if (!active || !this.viewport || !state.compositionControlGrid || state.compositionEditPreview || !compositionEditing(state)) return;
    const [x, y, w, h, scale] = this.viewport;
    const cfg = state.activeFieldConfig;
    if (!shouldRenderViewportGrid(makeProjection(cfg).gridBounds(x, y, w, h, scale))) return;
    const origin = grid.place(controlGridOrigin(active, state.compositionGridSync), { x, y, scale });
    const pad = 0.2;
    const rect = {
      minX: -x / scale - origin.x - pad * (w / scale), maxX: (-x + w) / scale - origin.x + pad * (w / scale),
      minY: -y / scale - origin.y - pad * (h / scale), maxY: (-y + h) / scale - origin.y + pad * (h / scale),
    };
    // An edge on a chunk border comes from both chunks; drawn twice it would be brighter than the rest of the translucent grid.
    grid.stroke(distinctEdges(gridEdgesNearDisplayRect(rect, cfg)), viewportGridMaxChordAngle(scale));
    // Only the targets snapping is set to use get a dot.
    grid.dots(this.snapTargets.get(rect, cfg, state.compositionSnap.kinds), SNAP_DOT_PX);
  }

  /** A font finished loading: the labels already drawn used the fallback font, so every display is built again. */
  private readonly onFontLoaded = () => {
    for (const entry of this.built.values()) entry.holder.destroy({ children: true });
    this.built.clear();
    this.rebuild(this.shown);
  };

  /** An image finished loading (or failed): only the image displays, which drew nothing before, are built again. */
  private readonly onImageLoaded = () => {
    this.dropDisplaysOf(IMAGE_TYPE_ID);
    this.rebuild(this.shown);
  };

  /** Destroys the displays of one element type, so the next rebuild draws them again. */
  private dropDisplaysOf(type: string): void {
    for (const [id, entry] of this.built) {
      if (entry.type !== type) continue;
      entry.holder.destroy({ children: true });
      this.built.delete(id);
    }
  }

  private rebuild(composition: Composition | undefined): void {
    withBoxCache(() => this.rebuildNow(composition));
  }

  private rebuildNow(composition: Composition | undefined): void {
    this.shown = composition;
    const wasLive = this.live;
    this.live = compositionActive(useMazeStore.getState());
    this.root.visible = this.live;
    if (!this.live) {
      this.selection.clear();
      return;
    }
    const kept = new Set<string>();
    const ordered: Container[] = [];
    const state = useMazeStore.getState();
    for (const element of composition?.elements ?? []) {
      if (!element.visible) continue;
      const factory = COMPOSITION_ELEMENT_DISPLAYS[element.type];
      if (!factory) continue;
      let entry = this.built.get(element.id);
      if (!entry || entry.type !== element.type || entry.data !== element.data) {
        entry?.holder.destroy({ children: true });
        const display = factory(element.data);
        const holder = new Container();
        holder.addChild(display);
        entry = { type: element.type, data: element.data, display, holder, turn: null, frame: null };
        this.built.set(element.id, entry);
      }
      this.turnHolder(entry, element, state);
      kept.add(element.id);
      ordered.push(entry.holder);
    }
    // Hidden or removed elements lose their display; it is rebuilt when they come back.
    for (const [id, entry] of this.built) {
      if (kept.has(id)) continue;
      entry.holder.destroy({ children: true });
      this.built.delete(id);
    }
    // `removeChildren` detaches without destroying, so the reused displays survive the reorder.
    this.root.removeChildren();
    for (const holder of ordered) this.root.addChild(holder);
    // The viewport moved while the displays were hidden and they were not told.
    if (!wasLive && this.viewport) for (const entry of this.built.values()) entry.display.onViewportChanged?.(...turnedViewport(this.viewport, entry.frame));
    this.drawSelection();
  }

  /** Turns the element's holder by its rotation about the centre of its box. A display that follows the viewport is given the box of the
   *  screen turned back into its own frame, whenever the turn changes (and when it is new). */
  private turnHolder(entry: BuiltDisplay, element: CompositionElement, state: ReturnType<typeof useMazeStore.getState>): void {
    const frame = rotationFrame(element, state, this.margin);
    const { holder } = entry;
    turnHolderBy(holder, frame);
    entry.frame = frame;
    const key = frame ? `${frame.rotation}|${frame.centre.x}|${frame.centre.y}` : "";
    if (key === entry.turn) return;
    entry.turn = key;
    if (this.viewport) entry.display.onViewportChanged?.(...turnedViewport(this.viewport, frame));
  }

  /** Outlines the selected element's frame, in screen pixels of constant width whatever the zoom. Nothing is drawn for no
   *  selection, a hidden element or one that draws nothing. */
  private drawSelection(): void {
    withBoxCache(() => this.drawSelectionNow());
  }

  private drawSelectionNow(): void {
    this.selection.clear();
    this.anchor = useMazeStore.getState().compositionSnap.anchor;
    if (this.previewing) return;
    const element = this.selectedId === null ? undefined : this.shown?.elements.find((e) => e.id === this.selectedId);
    if (!element?.visible) return;
    const scale = this.viewport?.[4] || 1;
    const frame = rotationFrame(element, useMazeStore.getState(), this.margin);
    this.drawFrame(element, scale, frame);
    this.drawAnchor(element, scale, frame);
    this.drawRotationHandle(element, scale);
  }

  /** The rotation handle (GitHub issue #1127): a small circle above the middle of the frame's top edge, joined to it by a thin line. It
   *  turns with the element and stays a fixed distance away on screen. */
  private drawRotationHandle(element: CompositionElement, scale: number): void {
    const handle = rotationHandle(element, useMazeStore.getState(), this.margin, scale);
    if (!handle) return;
    const g = this.selection;
    g.moveTo(handle.edge.x, handle.edge.y);
    g.lineTo(handle.handle.x, handle.handle.y);
    g.stroke({ width: SHAPE_GUIDE_WIDTH_PX / scale, color: SELECTION_COLOR });
    g.circle(handle.handle.x, handle.handle.y, ROTATION_HANDLE_RADIUS_PX / scale);
    g.fill({ color: 0xffffff });
    g.stroke({ width: SELECTION_WIDTH_PX / 2 / scale, color: SELECTION_COLOR });
  }

  /** The point of the element's frame that snapping moves onto the grid (the anchor picked on the card), as a dot in the selection
   *  blue. It hides with the rest of the controls while the preview key is held. A locked element is not dragged, so has none. */
  private drawAnchor(element: CompositionElement, scale: number, frame: RotationFrame | null): void {
    if (element.locked) return;
    const state = useMazeStore.getState();
    const box = CANVAS_EDITED_TYPE_IDS.includes(element.type)
      ? shapeFrameBox(element.type, element.data as CanvasEditedData)
      : elementBox(element.type, element.data, state, this.margin);
    if (!box) return;
    const point = toWorld(frame, anchorPoint(box, state.compositionSnap.anchor));
    const g = this.selection;
    g.circle(point.x, point.y, ANCHOR_RADIUS_PX / scale);
    g.fill({ color: SELECTION_COLOR });
    g.stroke({ width: SELECTION_WIDTH_PX / 2 / scale, color: 0xffffff });
  }

  private drawFrame(element: CompositionElement, scale: number, frame: RotationFrame | null): void {
    if (CANVAS_EDITED_TYPE_IDS.includes(element.type)) {
      this.drawShapeSelection(element, scale, frame);
      return;
    }
    // A maze area's frame looks like the frame of an image or a text: a thin line with a square on each corner.
    if (element.type === MAZE_AREA_TYPE_ID) {
      const box = elementBox(element.type, element.data, useMazeStore.getState(), this.margin);
      if (box) {
        const corners = areaFrameCorners(box).map((c) => ({ ...c, ...toWorld(frame, c) }));
        this.drawGuideAndHandles({ path: corners, closed: true }, corners.map((c) => ({ ...c, control: false })), [], element.locked, scale);
      }
      return;
    }
    const outline = elementFrame(element, useMazeStore.getState(), this.margin);
    if (!outline || outline.length < 2) return;
    const width = SELECTION_WIDTH_PX / scale;
    const dash = SELECTION_DASH_PX / scale;
    const gap = SELECTION_GAP_PX / scale;
    let area = 0;
    outline.forEach((p, i) => { const q = outline[(i + 1) % outline.length]; area += p.x * q.y - q.x * p.y; });
    const side = area >= 0 ? 1 : -1;
    // The outline runs half the width outside the frame, so the stroke never covers the plate's border; its corners are mitred.
    const n = outline.length;
    const normal = (p: { x: number; y: number }, q: { x: number; y: number }) => {
      const length = Math.hypot(q.x - p.x, q.y - p.y) || 1;
      return { x: ((q.y - p.y) / length) * side, y: (-(q.x - p.x) / length) * side };
    };
    const path = outline.map((p, i) => {
      const n1 = normal(outline[(i + n - 1) % n], p);
      const n2 = normal(p, outline[(i + 1) % n]);
      const k = width / 2 / Math.max(1 + n1.x * n2.x + n1.y * n2.y, 0.2);
      return { x: p.x + (n1.x + n2.x) * k, y: p.y + (n1.y + n2.y) * k };
    });
    traceDashedPath(this.selection, path, true, dash, gap);
    this.selection.stroke({ width, color: SELECTION_COLOR, join: "miter" });
  }

  /** A selected shape has no frame: its own line is traced in the selection blue, thin, through the middle of its stroke, and
   *  its key points (the ones the canvas lets the user drag, `CompositionShapeController`) are marked with small squares. A locked
   *  shape shows the line only. */
  private drawShapeSelection(element: CompositionElement, scale: number, frame: RotationFrame | null): void {
    const data = element.data as CanvasEditedData;
    const guide = shapeGuide(element.type, data);
    if (!guide) return;
    // Everything is computed in the element's own frame and turned onto the canvas to be drawn.
    const turn = <T extends { x: number; y: number }>(p: T): T => ({ ...p, ...toWorld(frame, p) });
    this.drawFrameBox(guide, shapeFrameBox(element.type, data), scale, frame);
    this.drawGuideAndHandles(
      { path: guide.path.map(turn), closed: guide.closed },
      shapeHandles(element.type, data).map(turn),
      shapeHandleGuides(element.type, data).map(([a, b]): [{ x: number; y: number }, { x: number; y: number }] => [turn(a), turn(b)]),
      element.locked,
      scale,
    );
  }

  /** The element's frame (the box its anchor lies on, `shapeFrameBox`) as a dashed rectangle, for an element whose guide line does not
   *  repeat it: a line, a curve, a circle, a polygon, a turned rectangle or text. */
  private drawFrameBox(guide: { path: { x: number; y: number }[]; closed: boolean }, box: ReturnType<typeof shapeFrameBox>, scale: number, frame: RotationFrame | null): void {
    if (!box) return;
    const isBox = guide.closed && guide.path.length === 4 && guide.path.every((p) => (p.x === box.minX || p.x === box.maxX) && (p.y === box.minY || p.y === box.maxY));
    if (isBox) return;
    const corners = boxCorners(box).map((p) => toWorld(frame, p));
    traceDashedPath(this.selection, corners, true, SELECTION_DASH_PX / scale, SELECTION_GAP_PX / scale);
    this.selection.stroke({ width: SHAPE_GUIDE_WIDTH_PX / scale, color: SELECTION_COLOR, join: "miter" });
  }

  /** The look every edited element shares: its guide line in the selection blue, thin, and its key points as small squares (a
   *  curve's controls as grey circles on dotted guides). A locked element shows the line only. */
  private drawGuideAndHandles(
    guide: { path: { x: number; y: number }[]; closed: boolean },
    handles: { x: number; y: number; control?: boolean }[],
    handleGuides: [{ x: number; y: number }, { x: number; y: number }][],
    locked: boolean,
    scale: number,
  ): void {
    if (guide.path.length < 2) return;
    const g = this.selection;
    g.moveTo(guide.path[0].x, guide.path[0].y);
    for (let i = 1; i < guide.path.length; i++) g.lineTo(guide.path[i].x, guide.path[i].y);
    if (guide.closed) g.closePath();
    g.stroke({ width: SHAPE_GUIDE_WIDTH_PX / scale, color: SELECTION_COLOR, join: "miter" });
    if (locked) return;
    // A curve's controls hang off their anchors on dotted guides, and are small grey circles.
    if (handleGuides.length > 0) {
      for (const [a, b] of handleGuides) traceDashedPath(g, [a, b], false, CONTROL_DOT_PX / scale, CONTROL_DOT_PX / scale);
      g.stroke({ width: 1 / scale, color: CONTROL_COLOR });
    }
    const controls = handles.filter((h) => h.control);
    if (controls.length > 0) {
      for (const h of controls) g.circle(h.x, h.y, CONTROL_RADIUS_PX / scale);
      g.fill({ color: CONTROL_COLOR });
    }
    const half = SHAPE_HANDLE_PX / 2 / scale;
    const points = handles.filter((h) => !h.control);
    if (points.length > 0) {
      for (const h of points) g.rect(h.x - half, h.y - half, half * 2, half * 2);
      g.fill({ color: 0xffffff });
      g.stroke({ width: SELECTION_WIDTH_PX / 2 / scale, color: SELECTION_COLOR });
    }
  }

  /** The canvas viewport (the same call the maze renderers get), passed on to the displays that draw the maze. */
  onViewportChanged(x: number, y: number, w: number, h: number, scale: number): void {
    this.viewport = [x, y, w, h, scale];
    this.drawGrid();
    if (!this.live) return;
    for (const entry of this.built.values()) entry.display.onViewportChanged?.(...turnedViewport(this.viewport, entry.frame));
    this.drawSelection();
  }

  destroy(): void {
    window.removeEventListener(LABEL_FONT_LOADED_EVENT, this.onFontLoaded);
    window.removeEventListener(IMAGE_LOADED_EVENT, this.onImageLoaded);
    this.unsubscribe?.();
    this.built.clear();
    this.root.destroy({ children: true });
    this.selection.destroy();
    this.gridLines.destroy();
  }
}

/** The edges of the chunks, each drawn edge once: an edge starts at a `move_to`, and two edges with the same end points (in either
 *  direction) are one. */
export function distinctEdges(chunks: readonly (readonly PathCommand[])[]): PathCommand[][] {
  const seen = new Set<string>();
  const edges: PathCommand[][] = [];
  const round = (n: number) => Math.round(n * 1000);
  for (const chunk of chunks) {
    let current: PathCommand[] | null = null;
    const flush = () => {
      if (!current) return;
      const points = current.map((c) => (c.op === "arc_to" ? `${round(c.center[0])},${round(c.center[1])},${round(c.radius)}` : `${round(c.to[0])},${round(c.to[1])}`));
      const key = [points.join(";"), [...points].reverse().join(";")].sort()[0];
      if (!seen.has(key)) {
        seen.add(key);
        edges.push(current);
      }
    };
    for (const command of chunk) {
      if (command.op === "move_to") {
        flush();
        current = [command];
      } else current?.push(command);
    }
    flush();
  }
  return edges;
}

/** The composition shown while its cards are open: with any other card open nothing of it is drawn, and its displays wait hidden. */
function activeCompositionOf(state: ReturnType<typeof useMazeStore.getState>): Composition | undefined {
  return state.compositions.find((c) => c.id === state.activeCompositionId);
}

/** The composition belongs to the Image Export feature: with any other card open nothing of it is built or drawn. */
function activeComposition(state: ReturnType<typeof useMazeStore.getState>): Composition | undefined {
  if (!compositionActive(state)) return undefined;
  return state.compositions.find((c) => c.id === state.activeCompositionId);
}

/** What a grid element display is drawn from, compared by reference. */
function gridElementSource(state: ReturnType<typeof useMazeStore.getState>): unknown[] {
  return [state.activeRenderMode, state.vectorByWallsSettings.gridColor, state.vectorByCorridorsSettings.gridColor, state.activeFieldConfig];
}

/** What a walkthrough display is built from, compared by reference: the route, the maze it runs through and the active render
 *  mode's settings (its connection icons are drawn in that mode's marker style). */
function walkthroughSource(state: ReturnType<typeof useMazeStore.getState>): unknown[] {
  return [
    state.routeInfo, state.postEditAnalytics, state.nodes, state.edges, state.floors, state.floorFields,
    state.activeRenderMode, state.vectorByWallsSettings, state.vectorByCorridorsSettings,
  ];
}
