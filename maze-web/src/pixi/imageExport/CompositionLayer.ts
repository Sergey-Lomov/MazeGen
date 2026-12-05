import { Container, Graphics } from "pixi.js";
import { useMazeStore } from "../../store/mazeStore";
import type { Composition, CompositionElement } from "../../composition/compositionModel";
import { CANVAS_EDITED_TYPE_IDS, type CanvasEditedData } from "../../composition/shapeData";
import { shapeGuide, shapeHandleGuides, shapeHandles } from "../../composition/shapeEdit";
import { compositionActive } from "../../composition/elementTypes";
import { activeSelectedElementId } from "../../composition/compositionSelection";
import { IMAGE_TYPE_ID } from "../../composition/imageData";
import { WALKTHROUGH_TYPE_ID } from "../../composition/walkthroughData";
import { IMAGE_LOADED_EVENT } from "../../composition/imageSource";
import { LABEL_FONT_LOADED_EVENT } from "../../domain/renderers/fontChoice";
import type { ExportMargin } from "../../domain/imageExport/exportMargins";
import { elementFrame } from "./compositionBounds";
import { COMPOSITION_ELEMENT_DISPLAYS, type CompositionDisplay } from "./compositionElementDisplays";
import { traceDashedPath } from "./dashedPath";

/** The Pixi object built for one element, kept while its `type` and `data` stay the same. */
interface BuiltDisplay {
  type: string;
  data: unknown;
  display: CompositionDisplay;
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

/** Draws the active composition's visible elements on the main canvas, bottom of the z-order first (GitHub issue #1099).
 *  Owned by `ImageExportRenderer`. It knows only the common element shell: each element's Pixi object comes from
 *  its type's display factory. An element of a type without a factory is skipped. A display is reused across
 *  rebuilds while its element's `type` and `data` are unchanged (data is replaced, never mutated), so a rename,
 *  a lock or a reorder does not recreate it. */
export class CompositionLayer {
  private readonly root: Container;
  /** The frame of the element selected in the list, above every display (a sibling of `root` in the parent). */
  private readonly selection = new Graphics();
  private unsubscribe: (() => void) | null = null;
  private shown: Composition | undefined;
  private readonly built = new Map<string, BuiltDisplay>();
  private viewport: [number, number, number, number, number] | null = null;
  private route: unknown[] = [];

  private selectedId: string | null = null;
  /** The preview key is held: no outline or handles, so the shape shows as it will look. */
  private previewing = false;

  /** `margin` is the active render mode's export margin, which a maze area's frame includes. */
  constructor(parent: Container, private readonly margin: () => ExportMargin, selectionParent: Container = parent) {
    this.root = new Container();
    parent.addChild(this.root);
    // Beside the displays, not among them: the selection frame is drawn over all of them and is not an element.
    selectionParent.addChild(this.selection);
    this.selectedId = activeSelectedElementId(useMazeStore.getState());
    this.previewing = useMazeStore.getState().compositionEditPreview;
    this.route = walkthroughSource(useMazeStore.getState());
    this.rebuild(activeComposition(useMazeStore.getState()));
    window.addEventListener(LABEL_FONT_LOADED_EVENT, this.onFontLoaded);
    window.addEventListener(IMAGE_LOADED_EVENT, this.onImageLoaded);
    this.unsubscribe = useMazeStore.subscribe(this.sync);
  }

  /** Brings the drawn composition and its selection outline up to date with the store and the panel on top. */
  private readonly sync = (state: ReturnType<typeof useMazeStore.getState>): void => {
    const active = activeComposition(state);
    const selected = activeSelectedElementId(state);
    const preview = state.compositionEditPreview;
    // A walkthrough is the project's solution: it is drawn again when the route, the maze, a floor's field or the render settings change.
    const route = walkthroughSource(state);
    if (route.some((value, i) => value !== this.route[i])) {
      this.route = route;
      this.selectedId = selected;
      this.previewing = preview;
      this.dropDisplaysOf(WALKTHROUGH_TYPE_ID);
      this.rebuild(active);
    } else if (active !== this.shown) {
      this.selectedId = selected;
      this.previewing = preview;
      this.rebuild(active);
    } else if (selected !== this.selectedId || preview !== this.previewing) {
      this.selectedId = selected;
      this.previewing = preview;
      this.drawSelection();
    }
  };

  /** A font finished loading: the labels already drawn used the fallback font, so every display is built again. */
  private readonly onFontLoaded = () => {
    for (const entry of this.built.values()) entry.display.destroy({ children: true });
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
      entry.display.destroy({ children: true });
      this.built.delete(id);
    }
  }

  private rebuild(composition: Composition | undefined): void {
    this.shown = composition;
    const kept = new Set<string>();
    const ordered: CompositionDisplay[] = [];
    for (const element of composition?.elements ?? []) {
      if (!element.visible) continue;
      const factory = COMPOSITION_ELEMENT_DISPLAYS[element.type];
      if (!factory) continue;
      let entry = this.built.get(element.id);
      if (!entry || entry.type !== element.type || entry.data !== element.data) {
        entry?.display.destroy({ children: true });
        entry = { type: element.type, data: element.data, display: factory(element.data) };
        if (this.viewport) entry.display.onViewportChanged?.(...this.viewport);
        this.built.set(element.id, entry);
      }
      kept.add(element.id);
      ordered.push(entry.display);
    }
    // Hidden or removed elements lose their display; it is rebuilt when they come back.
    for (const [id, entry] of this.built) {
      if (kept.has(id)) continue;
      entry.display.destroy({ children: true });
      this.built.delete(id);
    }
    // `removeChildren` detaches without destroying, so the reused displays survive the reorder.
    this.root.removeChildren();
    for (const display of ordered) this.root.addChild(display);
    this.drawSelection();
  }

  /** Outlines the selected element's frame, in screen pixels of constant width whatever the zoom. Nothing is drawn for no
   *  selection, a hidden element or one that draws nothing. */
  private drawSelection(): void {
    this.selection.clear();
    if (this.previewing) return;
    const element = this.selectedId === null ? undefined : this.shown?.elements.find((e) => e.id === this.selectedId);
    if (!element?.visible) return;
    const scale = this.viewport?.[4] || 1;
    if (CANVAS_EDITED_TYPE_IDS.includes(element.type)) {
      this.drawShapeSelection(element, scale);
      return;
    }
    const frame = elementFrame(element, useMazeStore.getState(), this.margin);
    if (!frame || frame.length < 2) return;
    const width = SELECTION_WIDTH_PX / scale;
    const dash = SELECTION_DASH_PX / scale;
    const gap = SELECTION_GAP_PX / scale;
    let area = 0;
    frame.forEach((p, i) => { const q = frame[(i + 1) % frame.length]; area += p.x * q.y - q.x * p.y; });
    const side = area >= 0 ? 1 : -1;
    // The outline runs half the width outside the frame, so the stroke never covers the plate's border; its corners are mitred.
    const n = frame.length;
    const normal = (p: { x: number; y: number }, q: { x: number; y: number }) => {
      const length = Math.hypot(q.x - p.x, q.y - p.y) || 1;
      return { x: ((q.y - p.y) / length) * side, y: (-(q.x - p.x) / length) * side };
    };
    const path = frame.map((p, i) => {
      const n1 = normal(frame[(i + n - 1) % n], p);
      const n2 = normal(p, frame[(i + 1) % n]);
      const k = width / 2 / Math.max(1 + n1.x * n2.x + n1.y * n2.y, 0.2);
      return { x: p.x + (n1.x + n2.x) * k, y: p.y + (n1.y + n2.y) * k };
    });
    traceDashedPath(this.selection, path, true, dash, gap);
    this.selection.stroke({ width, color: SELECTION_COLOR, join: "miter" });
  }

  /** A selected shape has no frame: its own line is traced in the selection blue, thin, through the middle of its stroke, and
   *  its key points (the ones the canvas lets the user drag, `CompositionShapeController`) are marked with small squares. A locked
   *  shape shows the line only. */
  private drawShapeSelection(element: CompositionElement, scale: number): void {
    const guide = shapeGuide(element.type, element.data as CanvasEditedData);
    if (!guide || guide.path.length < 2) return;
    const g = this.selection;
    g.moveTo(guide.path[0].x, guide.path[0].y);
    for (let i = 1; i < guide.path.length; i++) g.lineTo(guide.path[i].x, guide.path[i].y);
    if (guide.closed) g.closePath();
    g.stroke({ width: SHAPE_GUIDE_WIDTH_PX / scale, color: SELECTION_COLOR, join: "miter" });
    if (element.locked) return;
    const data = element.data as CanvasEditedData;
    const handles = shapeHandles(element.type, data);
    // A curve's controls hang off their anchors on dotted guides, and are small grey circles.
    const guides = shapeHandleGuides(element.type, data);
    if (guides.length > 0) {
      for (const [a, b] of guides) traceDashedPath(g, [a, b], false, CONTROL_DOT_PX / scale, CONTROL_DOT_PX / scale);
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
    for (const entry of this.built.values()) entry.display.onViewportChanged?.(x, y, w, h, scale);
    this.drawSelection();
  }

  destroy(): void {
    window.removeEventListener(LABEL_FONT_LOADED_EVENT, this.onFontLoaded);
    window.removeEventListener(IMAGE_LOADED_EVENT, this.onImageLoaded);
    this.unsubscribe?.();
    this.built.clear();
    this.root.destroy({ children: true });
    this.selection.destroy();
  }
}

/** The composition belongs to the Image Export feature: with any other card open nothing of it is built or drawn. */
function activeComposition(state: ReturnType<typeof useMazeStore.getState>): Composition | undefined {
  if (!compositionActive(state)) return undefined;
  return state.compositions.find((c) => c.id === state.activeCompositionId);
}

/** What a walkthrough display is built from, compared by reference: the route, the maze it runs through and the active render
 *  mode's settings (its connection icons are drawn in that mode's marker style). */
function walkthroughSource(state: ReturnType<typeof useMazeStore.getState>): unknown[] {
  return [
    state.routeInfo, state.postEditAnalytics, state.nodes, state.edges, state.floors, state.floorFields,
    state.activeRenderMode, state.vectorByWallsSettings, state.vectorByCorridorsSettings,
  ];
}
