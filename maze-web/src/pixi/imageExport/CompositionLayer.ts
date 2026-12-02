import { Container, Graphics } from "pixi.js";
import { useMazeStore } from "../../store/mazeStore";
import type { Composition } from "../../composition/compositionModel";
import { compositionActive } from "../../composition/elementTypes";
import { LABEL_FONT_LOADED_EVENT } from "../../domain/renderers/fontChoice";
import type { ExportMargin } from "../../domain/imageExport/exportMargins";
import { elementFrame } from "./compositionBounds";
import { COMPOSITION_ELEMENT_DISPLAYS, type CompositionDisplay } from "./compositionElementDisplays";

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

  private selectedId: string | null = null;

  /** `margin` is the active render mode's export margin, which a maze area's frame includes. */
  constructor(parent: Container, private readonly margin: () => ExportMargin) {
    this.root = new Container();
    parent.addChild(this.root);
    // Beside the displays, not among them: the selection frame is drawn over all of them and is not an element.
    parent.addChild(this.selection);
    this.selectedId = useMazeStore.getState().selectedCompositionElementId;
    this.rebuild(activeComposition(useMazeStore.getState()));
    window.addEventListener(LABEL_FONT_LOADED_EVENT, this.onFontLoaded);
    this.unsubscribe = useMazeStore.subscribe((state) => {
      const active = activeComposition(state);
      const selected = state.selectedCompositionElementId;
      if (active !== this.shown) {
        this.selectedId = selected;
        this.rebuild(active);
      } else if (selected !== this.selectedId) {
        this.selectedId = selected;
        this.drawSelection();
      }
    });
  }

  /** A font finished loading: the labels already drawn used the fallback font, so every display is built again. */
  private readonly onFontLoaded = () => {
    for (const entry of this.built.values()) entry.display.destroy({ children: true });
    this.built.clear();
    this.rebuild(this.shown);
  };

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
    const element = this.selectedId === null ? undefined : this.shown?.elements.find((e) => e.id === this.selectedId);
    if (!element?.visible) return;
    const frame = elementFrame(element, useMazeStore.getState(), this.margin);
    if (!frame || frame.length < 2) return;
    const scale = this.viewport?.[4] || 1;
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
    // One continuous contour: the dash pattern runs on around the corners without restarting, so a dash may bend at a corner.
    let drawing = true;
    let left = dash;
    this.selection.moveTo(path[0].x, path[0].y);
    path.forEach((p, i) => {
      const q = path[(i + 1) % n];
      const length = Math.hypot(q.x - p.x, q.y - p.y);
      for (let at = 0; at < length;) {
        const step = Math.min(left, length - at);
        at += step;
        left -= step;
        const x = p.x + ((q.x - p.x) * at) / length;
        const y = p.y + ((q.y - p.y) * at) / length;
        if (drawing) this.selection.lineTo(x, y);
        else this.selection.moveTo(x, y);
        if (left <= 1e-9) {
          drawing = !drawing;
          left = drawing ? dash : gap;
        }
      }
    });
    this.selection.stroke({ width, color: SELECTION_COLOR, join: "miter" });
  }

  /** The canvas viewport (the same call the maze renderers get), passed on to the displays that draw the maze. */
  onViewportChanged(x: number, y: number, w: number, h: number, scale: number): void {
    this.viewport = [x, y, w, h, scale];
    for (const entry of this.built.values()) entry.display.onViewportChanged?.(x, y, w, h, scale);
    this.drawSelection();
  }

  destroy(): void {
    window.removeEventListener(LABEL_FONT_LOADED_EVENT, this.onFontLoaded);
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
