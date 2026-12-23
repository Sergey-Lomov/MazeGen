import { Graphics, Rectangle, type Container } from "pixi.js";
import { useMazeStore } from "../../store/mazeStore";
import { isTeleportConnectorEditActive, type PointerHandler, type ViewportListener } from "../sceneTypes";
import { toViewportCoordinates } from "../../domain/pointerInteraction";
import { getCellCenter, getCellVertices } from "../../domain/tessellationGeometry";
import { selectFloorScopedMaze } from "../../domain/selectors/mazeSelectors";
import { distanceToSegment } from "./cutLines";
import { CUBIC_SAMPLE_STEPS, editableCurvePoints, manualPathMode, straightCubicControls, teleportConnectorKey } from "../../domain/renderers/teleportConnectorManual";
import { dragCurvePoint, isCurvePairAligned, pathFromPoints, splitCurveSegment } from "../../domain/renderers/connectorPathEdit";
import type { ConnectorEditPath, UnfoldedPath } from "../renderers/teleportConnectorRouting";
import { isFarPoint, placedPoints, segmentPieces, toEditFrame } from "./connectorSeamFrame";
import { notifyTeleportConnectorEndpointCannotBeRemoved } from "../../notifications/teleportConnectorEditNotifications";

type Drawn = ConnectorEditPath;
const HIT_PX = 10;

/** Owns interaction and its disposable canvas-only affordances.  This Graphics is attached beside
 * export overlays, never to a mode renderer, so PNG exporters cannot include it. */
export class TeleportConnectorEditController implements PointerHandler, ViewportListener {
  private readonly view = new Graphics();
  /** `through`: the seam a dragged point is drawn beyond, so the pointer maps back through it. */
  private dragging: { key: string; index: number; through: UnfoldedPath | null; original: [number, number]; originalPath: number[]; alignmentLocked: boolean } | null = null;
  private pendingPan: { x: number; y: number } | null = null;
  private pendingDragMove: { canvasX: number; canvasY: number; shiftKey?: boolean; ctrlKey?: boolean; metaKey?: boolean; altKey?: boolean } | null = null;
  private dragMoveFrame: number | null = null;
  private overlayFrame: number | null = null;
  private renderedState: ReturnType<typeof useMazeStore.getState> | null = null;
  private panning = false;
  private previewing = false;

  constructor(
    private readonly getViewport: () => Container,
    private readonly paths: () => readonly Drawn[],
    private readonly pan: { start(x: number, y: number): void; move(x: number, y: number): void; end(): void },
    container: Container,
  ) {
    // Pixi only dispatches stage events through an interactive hit target.  The regular export
    // picture is deliberately non-interactive, so give the modal editor its own full-canvas hit
    // plane and stop propagation to avoid the shared pan handler processing the same gesture.
    this.view.hitArea = new Rectangle(-1_000_000, -1_000_000, 2_000_000, 2_000_000);
    this.view.on("pointerdown", (e) => { e.stopPropagation(); this.onPointerDown(e.globalX, e.globalY, e.button); });
    this.view.on("pointermove", (e) => { e.stopPropagation(); this.onPointerMove(e.globalX, e.globalY, e.buttons, e.shiftKey, e.ctrlKey, e.metaKey, e.altKey); });
    this.view.on("pointerup", (e) => { e.stopPropagation(); this.onPointerUp(); });
    container.addChild(this.view);
  }

  /** Redraws the overlay for a store change: at once normally, at most once per frame while a control point is dragged (GitHub issue #1149),
   *  because the drag step has drawn it for its own write already and a selection change would draw it again. */
  requestRender(): void {
    if (!useMazeStore.getState().teleportConnectorDragging) { this.render(); return; }
    if (this.overlayFrame !== null) return;
    this.overlayFrame = requestAnimationFrame(() => {
      this.overlayFrame = null;
      if (this.renderedState !== useMazeStore.getState()) this.render();
    });
  }

  render(): void {
    this.view.clear();
    const st = useMazeStore.getState();
    this.renderedState = st;
    const edit = st.teleportConnectorEdit;
    const active = isTeleportConnectorEditActive(st);
    this.view.eventMode = active ? "static" : "none";
    // The release of the preview key is routed to the active controller only, so it can be missed
    // when editing ends mid-hold; do not carry the preview into the next session.
    if (!active) this.previewing = false;
    if (!active || !edit || this.previewing) return;
    const paths = this.paths();
    const selected = edit.selected;
    const r = 5 / Math.max(this.getViewport().scale.x, 1e-9);
    const manualPaths = st.vectorByWallsSettings.manualTeleportConnectorPaths ?? {};
    for (const drawn of paths) {
      const { edge, points } = drawn;
      const key = teleportConnectorKey(edge);
      if (!key || points.length < 4) continue;
      const authored = manualPaths[key];
      const editable = authored ? manualPathMode(authored) === "curve" ? editableCurvePoints(authored) : authored.nodes.flat() : points;
      const placed = placedPoints(drawn.seam, editable, !!authored && manualPathMode(authored) === "curve");
      // Guides are behind every point marker, especially the selected anchor.
      if (authored && manualPathMode(authored) === "curve" && selected?.key === key && selected.index % 3 === 0) {
        for (let i = 0; i < editable.length; i += 2) {
          const index = i / 2;
          if (index % 3 === 0) continue;
          const anchor = index % 3 === 1 ? index - 1 : index + 1;
          if (anchor === selected.index) this.drawDottedGuide(placed[index][0], placed[index][1], placed[anchor][0], placed[anchor][1], r);
        }
      }
      for (let i = 0; i < editable.length; i += 2) {
        const index = i / 2;
        const control = authored && manualPathMode(authored) === "curve" && index % 3 !== 0;
        const anchor = index % 3 === 1 ? index - 1 : index % 3 === 2 ? index + 1 : index;
        const shownControl = !!control && selected?.key === key && selected.index === anchor;
        if (control && !shownControl) continue;
        const chosen = selected?.key === key && selected.index === index;
        this.view.circle(placed[index][0], placed[index][1], chosen ? r * 1.45 : control ? r * .8 : r).fill(chosen ? 0xffc107 : control ? 0x95a5a6 : 0x2d9cdb).stroke({ width: r * .35, color: 0xffffff });
      }
    }
  }

  /** While previewing, the control points are hidden and so are not editable. */
  setPreview(on: boolean): void {
    if (this.previewing === on) return;
    this.previewing = on;
    this.render();
  }

  onPointerDown(canvasX: number, canvasY: number, button: number): void {
    const st = useMazeStore.getState();
    if (!isTeleportConnectorEditActive(st) || this.previewing) return;
    const p = toViewportCoordinates(canvasX, canvasY, this.getViewport());
    const hit = this.pointHit(p.x, p.y);
    if (button === 2) {
      const authored = hit && st.vectorByWallsSettings.manualTeleportConnectorPaths?.[hit.key];
      if (authored && manualPathMode(authored) === "curve" && hit!.index % 3 !== 0) return;
      if (hit && hit.index > 0 && hit.index < hit.points.length / 2 - 1) this.remove(hit.key, hit.index);
      else if (hit) notifyTeleportConnectorEndpointCannotBeRemoved();
      return;
    }
    if (button === 1) { this.panning = true; this.pan.start(canvasX, canvasY); return; }
    if (button !== 0) return;
    if (hit) {
      const authored = st.vectorByWallsSettings.manualTeleportConnectorPaths?.[hit.key];
      const anchor = authored && manualPathMode(authored) === "curve" && hit.index % 3 !== 0 ? hit.index % 3 === 1 ? hit.index - 1 : hit.index + 1 : hit.index;
      st.setTeleportConnectorEditSelection({ key: hit.key, index: anchor });
      st.setTeleportConnectorEditDragging(true);
      this.dragging = { key: hit.key, index: hit.index, through: hit.through, original: [hit.points[hit.index * 2], hit.points[hit.index * 2 + 1]], originalPath: [...hit.points], alignmentLocked: this.isCurvePairAligned(hit.key, hit.index, hit.points) };
      return;
    }
    const segment = this.segmentHit(p.x, p.y);
    if (!segment) { st.setTeleportConnectorEditSelection(null); this.pendingPan = { x: canvasX, y: canvasY }; return; }
    const existing = st.vectorByWallsSettings.manualTeleportConnectorPaths?.[segment.key];
    if (existing && manualPathMode(existing) === "curve") {
      const nodeIndex = Math.min(existing.nodes.length - 2, Math.floor(segment.index / CUBIC_SAMPLE_STEPS));
      const originalPath = this.path(segment.key) ?? [];
      st.setTeleportConnectorEditDragging(true);
      const { nodes, controls } = splitCurveSegment(existing, nodeIndex, (segment.index % CUBIC_SAMPLE_STEPS + .5) / CUBIC_SAMPLE_STEPS);
      this.write(segment.key, editableCurvePoints({ mode: "curve", nodes, controls }));
      const index = (nodeIndex + 1) * 3;
      st.setTeleportConnectorEditSelection({ key: segment.key, index });
      this.dragging = { key: segment.key, index, through: segment.through, original: nodes[nodeIndex + 1], originalPath, alignmentLocked: false };
      return;
    }
    const points = this.materialize(segment);
    const insertionIndex = segment.index;
    const inserted = toEditFrame(segment.through, [p.x, p.y]);
    st.setTeleportConnectorEditDragging(true);
    points.splice((insertionIndex + 1) * 2, 0, inserted[0], inserted[1]);
    this.write(segment.key, points);
    st.setTeleportConnectorEditSelection({ key: segment.key, index: insertionIndex + 1 });
    this.dragging = { key: segment.key, index: insertionIndex + 1, through: segment.through, original: inserted, originalPath: [...points], alignmentLocked: false };
  }

  onPointerMove(canvasX: number, canvasY: number, _buttons?: number, shiftKey?: boolean, ctrlKey?: boolean, metaKey?: boolean, altKey?: boolean): void {
    if (this.panning) { this.clearHover(); this.pan.move(canvasX, canvasY); return; }
    if (this.pendingPan) {
      this.clearHover();
      this.panning = true;
      this.pan.start(this.pendingPan.x, this.pendingPan.y);
      this.pendingPan = null;
      this.pan.move(canvasX, canvasY);
      return;
    }
    const p = toViewportCoordinates(canvasX, canvasY, this.getViewport());
    if (!this.dragging) {
      this.updateHoveredConnector(p.x, p.y);
      return;
    }
    this.clearHover();
    // Pointer moves can arrive faster than a drag step is applied (GitHub issue #1149): keep only the latest one per frame,
    // otherwise the queued handlers block the frame and the connector lags behind the pointer.
    this.pendingDragMove = { canvasX, canvasY, shiftKey, ctrlKey, metaKey, altKey };
    this.dragMoveFrame ??= requestAnimationFrame(() => { this.dragMoveFrame = null; this.flushDragMove(); });
  }

  private flushDragMove(): void {
    const move = this.pendingDragMove;
    this.pendingDragMove = null;
    if (!move || !this.dragging) return;
    const { canvasX, canvasY, shiftKey, ctrlKey, metaKey, altKey } = move;
    const p = toViewportCoordinates(canvasX, canvasY, this.getViewport());
    const shown = ctrlKey || metaKey ? this.snap(p.x, p.y) : [p.x, p.y] as [number, number];
    const point = toEditFrame(this.dragging.through, shown);
    const current = this.path(this.dragging.key);
    if (!current) return;
    const authored = useMazeStore.getState().vectorByWallsSettings.manualTeleportConnectorPaths?.[this.dragging.key];
    if (authored && manualPathMode(authored) === "curve") {
      this.dragging.alignmentLocked = dragCurvePoint(current, this.dragging.index, point, { symmetric: !!shiftKey, breakAlignment: !!altKey }, this.dragging.alignmentLocked);
    } else { current[this.dragging.index * 2] = point[0]; current[this.dragging.index * 2 + 1] = point[1]; }
    this.write(this.dragging.key, current);
  }

  onPointerUp(): void {
    this.flushDragMove();
    this.endDrag();
    this.pendingPan = null;
    if (this.panning) { this.panning = false; this.pan.end(); }
  }
  cancelPointerGesture(): void {
    this.pendingDragMove = null;
    if (this.dragging) {
      this.write(this.dragging.key, this.dragging.originalPath);
    }
    this.endDrag();
    this.pendingPan = null;
    if (this.panning) { this.panning = false; this.pan.end(); }
  }
  /** Clears the drag and lets the warning lists catch up with the finished path. */
  private endDrag(): void {
    if (this.dragMoveFrame !== null) { cancelAnimationFrame(this.dragMoveFrame); this.dragMoveFrame = null; }
    this.pendingDragMove = null;
    if (!this.dragging) return;
    this.dragging = null;
    useMazeStore.getState().setTeleportConnectorEditDragging(false);
  }
  escape(): void {
    if (this.dragging) { this.cancelPointerGesture(); return; }
    const st = useMazeStore.getState();
    if (st.teleportConnectorEdit?.selected) st.setTeleportConnectorEditSelection(null); else st.finishTeleportConnectorEdit();
  }
  deleteSelected(): void {
    const st = useMazeStore.getState(), selected = st.teleportConnectorEdit?.selected;
    if (!selected) return;
    const points = this.path(selected.key); if (!points) return;
    if (selected.index === 0 || selected.index === points.length / 2 - 1) {
      notifyTeleportConnectorEndpointCannotBeRemoved();
      return;
    }
    const authored = useMazeStore.getState().vectorByWallsSettings.manualTeleportConnectorPaths?.[selected.key];
    if (authored && manualPathMode(authored) === "curve") { this.remove(selected.key, selected.index); return; }
    points.splice(selected.index * 2, 2); this.write(selected.key, points); st.setTeleportConnectorEditSelection(null);
  }
  clearHover(): void { useMazeStore.getState().setTeleportConnectorEditHoveredKey(null); }
  destroy(): void {
    if (this.overlayFrame !== null) { cancelAnimationFrame(this.overlayFrame); this.overlayFrame = null; }
    this.endDrag();
    this.view.destroy();
  }
  get isViewportPanning(): boolean { return this.panning; }
  onViewportChanged(): void { this.render(); }

  private tolerance(): number { return HIT_PX / Math.max(this.getViewport().scale.x, 1e-9); }
  /** Mirrors a manually authored canvas connector into its list row without materialising a path
   * just because the pointer passed over an automatic connector. */
  private updateHoveredConnector(x: number, y: number): void {
    const st = useMazeStore.getState();
    if (!isTeleportConnectorEditActive(st) || this.previewing) return;
    const key = this.pointHit(x, y)?.key ?? this.segmentHit(x, y)?.key ?? this.endpointHit(x, y);
    const paths = st.vectorByWallsSettings.manualTeleportConnectorPaths ?? {};
    st.setTeleportConnectorEditHoveredKey(key !== null && paths[key] !== undefined ? key : null);
  }
  /** The path itself ends at a marker centre, but its visible endpoint is the full marker. Keep
   * this wider hit zone hover-only: dragging still requires an actual editable point. */
  private endpointHit(x: number, y: number): string | null {
    const st = useMazeStore.getState();
    const settings = st.activeRenderMode === "vector_by_corridors" ? st.vectorByCorridorsSettings : st.vectorByWallsSettings;
    const radius = (floorBadge: boolean, scale: number) => {
      const marker = floorBadge ? settings.teleportFloorBadge : settings.teleportMarker;
      return marker.size / 2 * scale + marker.borderWidth + marker.gapWidth + this.tolerance();
    };
    for (const drawn of this.paths()) {
      const key = teleportConnectorKey(drawn.edge);
      if (!key) continue;
      const { from, to } = drawn.edge;
      if (!from || !to) continue;
      if (Math.hypot(x - from[0], y - from[1]) <= radius(drawn.edge.fromFloor !== undefined, drawn.edge.fromScale ?? 1)) return key;
      if (Math.hypot(x - to[0], y - to[1]) <= radius(drawn.edge.toFloor !== undefined, drawn.edge.toScale ?? 1)) return key;
    }
    return null;
  }
  private pointHit(x: number, y: number): { key: string; index: number; through: UnfoldedPath | null; points: number[] } | null {
    const t = this.tolerance();
    for (const d of this.paths()) { const key = teleportConnectorKey(d.edge); if (!key) continue; const points = this.path(key) ?? this.materialize(d);
      const authored = useMazeStore.getState().vectorByWallsSettings.manualTeleportConnectorPaths?.[key], selected = useMazeStore.getState().teleportConnectorEdit?.selected;
      const curve = !!authored && manualPathMode(authored) === "curve";
      const placed = placedPoints(d.seam, points, curve);
      for (let index = 0; index < placed.length; index++) {
        const control = curve && index % 3 !== 0;
        const anchor = index % 3 === 1 ? index - 1 : index % 3 === 2 ? index + 1 : index;
        if (control && (selected?.key !== key || selected.index !== anchor)) continue;
        if (Math.hypot(x - placed[index][0], y - placed[index][1]) <= t) return { key, index, through: isFarPoint(d.seam, index, placed.length, curve) ? d.seam! : null, points };
      }
    } return null;
  }
  private segmentHit(x: number, y: number): { key: string; index: number; through: UnfoldedPath | null; drawn: Drawn } | null {
    let best: { key: string; index: number; through: UnfoldedPath | null; drawn: Drawn } | null = null, distance = this.tolerance();
    for (const drawn of this.paths()) { const key = teleportConnectorKey(drawn.edge); if (!key) continue;
      for (let i = 0; i + 3 < drawn.points.length; i += 2) {
        for (const piece of segmentPieces(drawn.seam, i / 2, [drawn.points[i], drawn.points[i + 1]], [drawn.points[i + 2], drawn.points[i + 3]])) {
          const d = distanceToSegment([x, y], piece.from, piece.to);
          if (d <= distance) { best = { key, index: i / 2, through: piece.far ? drawn.seam! : null, drawn }; distance = d; }
        }
      }
    } return best;
  }
  private drawDottedGuide(x1: number, y1: number, x2: number, y2: number, r: number): void {
    const dx = x2 - x1, dy = y2 - y1, length = Math.hypot(dx, dy), dash = r * 1.1, gap = r * .7;
    if (length === 0) return;
    for (let offset = 0; offset < length; offset += dash + gap) {
      const end = Math.min(offset + dash, length);
      this.view.moveTo(x1 + dx * offset / length, y1 + dy * offset / length).lineTo(x1 + dx * end / length, y1 + dy * end / length).stroke({ width: r * .28, color: 0x95a5a6, alpha: .8, cap: "butt" });
    }
  }
  private isCurvePairAligned(key: string, index: number, points: readonly number[]): boolean {
    const authored = useMazeStore.getState().vectorByWallsSettings.manualTeleportConnectorPaths?.[key];
    return !!authored && manualPathMode(authored) === "curve" && isCurvePairAligned(points, index);
  }
  private path(key: string): number[] | null {
    const authored = useMazeStore.getState().vectorByWallsSettings.manualTeleportConnectorPaths?.[key];
    if (authored) return manualPathMode(authored) === "curve" ? editableCurvePoints(authored) : authored.nodes.flat();
    const drawn = this.paths().find((candidate) => teleportConnectorKey(candidate.edge) === key);
    return drawn ? [...drawn.points] : null;
  }
  private materialize(drawn: Drawn | { key: string; drawn: Drawn }): number[] {
    if ("key" in drawn) return this.path(drawn.key) ?? [...drawn.drawn.points];
    const key = teleportConnectorKey(drawn.edge);
    return key ? this.path(key) ?? [...drawn.points] : [...drawn.points];
  }
  private write(key: string, points: number[]): void {
    const st = useMazeStore.getState(), paths = { ...(st.vectorByWallsSettings.manualTeleportConnectorPaths ?? {}) };
    paths[key] = pathFromPoints(paths[key]?.mode ?? "polyline", points);
    st.setManualTeleportConnectorPaths(paths);
    // The scene redraws this overlay on every store change, so the write has usually been drawn already (GitHub issue #1149).
    if (this.renderedState !== useMazeStore.getState()) this.render();
  }
  private remove(key: string, index: number): void {
    const st = useMazeStore.getState(), authored = st.vectorByWallsSettings.manualTeleportConnectorPaths?.[key];
    if (authored && manualPathMode(authored) === "curve") {
      // Only anchors can be selected for deletion; handles are exposed only while their anchor is selected.
      const nodeIndex = Math.floor(index / 3);
      if (nodeIndex <= 0 || nodeIndex >= authored.nodes.length - 1) { notifyTeleportConnectorEndpointCannotBeRemoved(); return; }
      const nodes = [...authored.nodes];
      nodes.splice(nodeIndex, 1);
      this.write(key, editableCurvePoints({ mode: "curve", nodes, controls: straightCubicControls(nodes) }));
      st.setTeleportConnectorEditSelection(null);
      return;
    }
    const points = this.path(key); if (!points) return;
    points.splice(index * 2, 2); this.write(key, points); st.setTeleportConnectorEditSelection(null);
  }
  private snap(x: number, y: number): [number, number] {
    const st = useMazeStore.getState(), cfg = st.activeFieldConfig, t = this.tolerance(); let best: [number, number] = [x, y], d = t;
    const { nodes } = selectFloorScopedMaze(st.nodes, st.edges, st.floors, st.activeFloorId);
    for (const { x: cx, y: cy } of nodes) { const vs = getCellVertices(cx, cy, cfg); const candidates = [getCellCenter(cx, cy, cfg), ...vs, ...vs.map((v, i) => ({ x: (v.x + vs[(i + 1) % vs.length].x) / 2, y: (v.y + vs[(i + 1) % vs.length].y) / 2 }))]; for (const p of candidates) { const q = Math.hypot(x - p.x, y - p.y); if (q <= d) { best = [p.x, p.y]; d = q; } } }
    return best;
  }
}
