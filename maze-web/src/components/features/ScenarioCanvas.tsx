import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useMazeStore } from "../../store/mazeStore";
import { DeleteIconButton } from "../DeleteIconButton";
import { DEFAULT_MAZE_RENDER_STYLE } from "../../domain/defaultMazeRenderStyle";
import { cardEdgePoint, fitScenarioView, routeConstraintSegment, snapCard, zoomScenarioViewAt, type ScenarioView, type SnapGuide } from "../../scenario/scenarioGeometry";
import { SCENARIO_KIND_UI } from "../../scenario/scenarioKindUi";
import { ScenarioPictogramIcon } from "./ScenarioPictogramIcon";
import { canRemoveComponent, componentPictogram, isDefaultWaypointLayout, isWaypointKind, type ScenarioCell, type ScenarioComponent } from "../../scenario/scenarioModel";
import { Bubble, BubbleArrow } from "../Bubble";
import { WarningIcon } from "../WarningIcon";
import { ScenarioZoneBubble } from "./ScenarioZoneRows";
import { openScenarioComponentId, scenarioMapOf } from "../../store/slices/scenarioSlice";
import { scenarioWarningDetailKey } from "../../store/scenarioGenerationInput";
import { componentWarningText, warningCodesById } from "./scenarioWarningTexts";
import { kindLabelOf, scenarioCardSizeOf, zoneLabelResolver } from "./scenarioCardSize";
import { radius, spacing, typography, muted, ui } from "../../styles/theme";
import * as m from "~/paraglide/messages";

/** A pointer that moves farther than this many px drags the card instead of clicking it. */
const DRAG_THRESHOLD_PX = 3;

/** Height of a text line of the card (`typography.body`), px: the first line and its delete button slot share it. */
const LINE_HEIGHT = 17;
/** The start / finish dot is as tall as the letters: the font size of the card text. */
const MARKER_DIAMETER = typography.body.fontSize;

/** Distance from the route constraint midpoint to the center of its delete button, px; the button sits beside the line, not on it. */
const ROUTE_CONSTRAINT_BUTTON_OFFSET = 20;

/** Pan of the empty map in progress; a click that does not move acts as a click on the map. */
interface PanState {
  startClientX: number;
  startClientY: number;
  startPanX: number;
  startPanY: number;
  button: number;
  moved: boolean;
}

/** Wheel zoom: one notch of a mouse wheel (deltaY 100) scales by about 1.16. */
const WHEEL_ZOOM_RATE = 0.0015;

interface DragState {
  id: string;
  startClientX: number;
  startClientY: number;
  startX: number;
  startY: number;
  moved: boolean;
}

/** The scenario map (GitHub issue #1158): replaces the maze on the main canvas while the Scenario map card is open. Cards are
 *  dragged by their body, renamed with their pencil button, and joined by arrows with the route constraint tool of the card. */
export function ScenarioCanvas() {
  const components = useMazeStore((s) => s.scenarioComponents);
  const routeConstraints = useMazeStore((s) => s.scenarioRouteConstraints);
  const selection = useMazeStore((s) => s.scenarioSelection);
  const tool = useMazeStore((s) => s.scenarioTool);
  const constraintTool = tool === "route_constraint";
  const addComponent = useMazeStore((s) => s.addScenarioComponent);
  const constraintSource = useMazeStore((s) => s.scenarioRouteConstraintSource);
  // Where the pointer is on the map while a route constraint is being drawn: the arrow of the new one follows it.
  const [constraintCursor, setConstraintCursor] = useState<{ x: number; y: number } | null>(null);
  // A finished or cancelled route constraint leaves no pointer position behind for the next one to flash at.
  useEffect(() => {
    if (constraintSource === null) setConstraintCursor(null);
  }, [constraintSource]);
  const selectScenario = useMazeStore((s) => s.selectScenario);
  const moveComponent = useMazeStore((s) => s.moveScenarioComponent);
  const openPanel = useMazeStore((s) => s.openScenarioComponentPanel);
  const skippedKey = useMazeStore((s) => scenarioWarningDetailKey(s));
  const warningCodes = warningCodesById(skippedKey);
  const pickConstraintComponent = useMazeStore((s) => s.pickScenarioRouteConstraintComponent);
  const requestRemoveConstraint = useMazeStore((s) => s.requestRemoveScenarioRouteConstraint);
  const requestRemove = useMazeStore((s) => s.requestRemoveScenarioComponent);
  const closePanels = useMazeStore((s) => s.closePanelsOfKind);
  const floorCount = useMazeStore((s) => s.floors.length);
  const presetStart = useMazeStore((s) => s.presetStart);
  const presetFinish = useMazeStore((s) => s.presetFinish);
  // The focus frame of a card is the settings panel of its component: framed while the panel is open, never otherwise.
  const focusedId = useMazeStore((s) => openScenarioComponentId(s));
  const selectedVariable = useMazeStore((s) => s.scenarioSelectedVariable);
  const removableIds = useMazeStore((s) => s.scenarioComponents.filter((c) => canRemoveComponent(scenarioMapOf(s), c.id)).map((c) => c.id).join(","));
  const dragRef = useRef<DragState | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const panRef = useRef<PanState | null>(null);
  const variables = useMazeStore((s) => s.scenarioVariables);
  const zones = useMazeStore((s) => s.zones);
  const zoneGroups = useMazeStore((s) => s.zoneGroups);
  const floors = useMazeStore((s) => s.floors);
  const card = scenarioCardSizeOf(components, variables, zoneLabelResolver(zones, zoneGroups, floors), new Set(warningCodes.keys()));
  const pictogramOf = (c: ScenarioComponent) => componentPictogram(c, variables);
  const view = useMazeStore((s) => s.scenarioView);
  const setView = useMazeStore((s) => s.setScenarioView);
  const resetTick = useMazeStore((s) => s.scenarioZoomResetTick);
  const lastResetTick = useRef(resetTick);
  const refitTick = useMazeStore((s) => s.scenarioRefitTick);
  const lastRefitTick = useRef(refitTick);

  // Fit to screen: all cards centered and zoomed out to fit, never above 100%.
  useEffect(() => {
    if (refitTick === lastRefitTick.current) return;
    lastRefitTick.current = refitTick;
    const root = rootRef.current;
    if (root) setView(fitScenarioView(useMazeStore.getState().scenarioComponents, root.clientWidth, root.clientHeight, cardSizeOfState(useMazeStore.getState())));
  }, [refitTick]);

  // The zoom readout of the status bar goes back to 100% around the center of the canvas.
  useEffect(() => {
    if (resetTick === lastResetTick.current) return;
    lastResetTick.current = resetTick;
    const root = rootRef.current;
    setView((v) => (root ? zoomScenarioViewAt(v, 1, root.clientWidth / 2, root.clientHeight / 2) : { ...v, zoom: 1 }));
  }, [resetTick, setView]);

  // The wheel zooms around the pointer; React's wheel handler is passive, so it cannot stop the page from scrolling.
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = root.getBoundingClientRect();
      setView((v) => zoomScenarioViewAt(v, v.zoom * Math.exp(-e.deltaY * WHEEL_ZOOM_RATE), e.clientX - rect.left, e.clientY - rect.top));
    };
    root.addEventListener("wheel", onWheel, { passive: false });
    return () => root.removeEventListener("wheel", onWheel);
  }, [setView]);

  // A new map shows its start and finish in the center of the canvas, not in the top left corner.
  useLayoutEffect(() => {
    const root = rootRef.current;
    const state = useMazeStore.getState();
    if (!root || root.clientWidth === 0 || !isDefaultWaypointLayout(scenarioMapOf(state))) return;
    const [start, finish] = state.scenarioComponents;
    const cx = root.clientWidth / 2;
    const cy = root.clientHeight / 2;
    const half = (finish.x - start.x) / 2;
    state.moveScenarioComponent(start.id, cx - half, cy);
    state.moveScenarioComponent(finish.id, cx + half, cy);
  }, []);
  const surfaceRef = useRef<HTMLDivElement>(null);
  const [guides, setGuides] = useState<SnapGuide[]>([]);

  const byId = new Map(components.map((c) => [c.id, c]));

  function onCardPointerDown(e: React.PointerEvent, c: ScenarioComponent) {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = { id: c.id, startClientX: e.clientX, startClientY: e.clientY, startX: c.x, startY: c.y, moved: false };
  }

  function onCardPointerMove(e: React.PointerEvent) {
    const drag = dragRef.current;
    if (!drag) return;
    const dx = (e.clientX - drag.startClientX) / view.zoom;
    const dy = (e.clientY - drag.startClientY) / view.zoom;
    if (!drag.moved && Math.hypot(dx, dy) * view.zoom < DRAG_THRESHOLD_PX) return;
    drag.moved = true;
    if (constraintTool) return;
    const state = useMazeStore.getState();
    const dragCard = cardSizeOfState(state);
    let pos = { x: Math.max(dragCard.width / 2, drag.startX + dx), y: Math.max(dragCard.height / 2, drag.startY + dy) };
    if (state.scenarioSnap) {
      const snapped = snapCard(pos, state.scenarioComponents.filter((o) => o.id !== drag.id), undefined, dragCard);
      pos = snapped.position;
      setGuides(snapped.guides);
    }
    moveComponent(drag.id, pos.x, pos.y);
  }

  function onCardPointerUp(e: React.PointerEvent, c: ScenarioComponent) {
    const drag = dragRef.current;
    dragRef.current = null;
    setGuides([]);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    if (!drag || (drag.moved && !constraintTool)) return;
    if (constraintTool) pickConstraintComponent(c.id);
    else openPanel(c.id);
  }

  function onCardPointerCancel(e: React.PointerEvent) {
    dragRef.current = null;
    setGuides([]);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
  }

  function onMapPointerDown(e: React.PointerEvent) {
    if (e.button !== 0 && e.button !== 1) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    panRef.current = { startClientX: e.clientX, startClientY: e.clientY, startPanX: view.panX, startPanY: view.panY, button: e.button, moved: false };
  }

  function onMapPointerMove(e: React.PointerEvent) {
    const surface = surfaceRef.current;
    if (constraintSource !== null && surface) {
      const rect = surface.getBoundingClientRect();
      setConstraintCursor({ x: (e.clientX - rect.left) / view.zoom, y: (e.clientY - rect.top) / view.zoom });
    }
    const pan = panRef.current;
    if (!pan) return;
    const dx = e.clientX - pan.startClientX;
    const dy = e.clientY - pan.startClientY;
    if (!pan.moved && Math.hypot(dx, dy) < DRAG_THRESHOLD_PX) return;
    pan.moved = true;
    setView((v) => ({ ...v, panX: pan.startPanX + dx, panY: pan.startPanY + dy }));
  }

  /** Dragging the empty map pans it. A click on it places the picked component type at the pointer, or else clears the selection. */
  function onMapPointerUp(e: React.PointerEvent) {
    const pan = panRef.current;
    panRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    if (!pan || pan.moved || pan.button !== 0) return;
    const surface = surfaceRef.current;
    if (surface && tool !== null && tool !== "route_constraint") {
      const rect = surface.getBoundingClientRect();
      addComponent(tool, Math.max(card.width / 2, (e.clientX - rect.left) / view.zoom), Math.max(card.height / 2, (e.clientY - rect.top) / view.zoom));
      return;
    }
    selectScenario(null);
    closePanels("scenario-component", "cancel");
  }

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.target instanceof HTMLInputElement) return;
    if (e.key === "Delete" || e.key === "Backspace") useMazeStore.getState().removeScenarioSelection();
  }

  const width = Math.max(...components.map((c) => c.x + card.width), 0);
  const height = Math.max(...components.map((c) => c.y + card.height), 0);

  return (
    <div ref={rootRef} style={styles.root} tabIndex={0} onKeyDown={onKeyDown} onPointerDown={onMapPointerDown} onPointerMove={onMapPointerMove} onPointerUp={onMapPointerUp} onPointerCancel={() => { panRef.current = null; }}>
      <div ref={surfaceRef} style={{ ...styles.surface, width, height, transform: surfaceTransform(view) }}>
        <svg width={width} height={height} style={styles.svg}>
          <defs>
            {/* A route constraint's head keeps its size when it is selected and drawn thicker, so it is in map units, not in stroke widths. */}
            <marker id="scenario-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="12" markerHeight="12" markerUnits="userSpaceOnUse" orient="auto-start-reverse">
              <path d="M0,0 L10,5 L0,10 z" fill="context-stroke" />
            </marker>
            <marker id="scenario-guide-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse">
              <path d="M0,0 L10,5 L0,10 z" fill="context-stroke" />
            </marker>
          </defs>
          {routeConstraints.map((constraint) => {
            const from = byId.get(constraint.from);
            const to = byId.get(constraint.to);
            if (!from || !to) return null;
            const { start, end } = routeConstraintSegment(from, to, card);
            const selected = selection?.kind === "route_constraint" && selection.id === constraint.id;
            return (
              <g key={constraint.id}>
                <line
                  x1={start.x} y1={start.y} x2={end.x} y2={end.y}
                  stroke={selected ? ui.accent.base : ui.text.tertiary} strokeWidth={selected ? 2.5 : 1.5}
                  markerEnd="url(#scenario-arrow)"
                />
                {/* Wide transparent stroke: a route constraint is easy to hit. */}
                <line
                  x1={start.x} y1={start.y} x2={end.x} y2={end.y}
                  stroke="transparent" strokeWidth={12} style={{ pointerEvents: "stroke" }}
                  onPointerDown={(e) => { e.stopPropagation(); selectScenario({ kind: "route_constraint", id: constraint.id }); }}
                />
              </g>
            );
          })}
          {(() => {
            const source = constraintSource !== null ? byId.get(constraintSource) : undefined;
            if (!source || !constraintCursor) return null;
            const start = cardEdgePoint(source, constraintCursor, card);
            return <line x1={start.x} y1={start.y} x2={constraintCursor.x} y2={constraintCursor.y} stroke={ui.accent.base} strokeWidth={1.5} markerEnd="url(#scenario-arrow)" pointerEvents="none" />;
          })()}
          {guides.map((g, i) => <GuideShape key={i} guide={g} />)}
        </svg>
        {selection?.kind === "route_constraint" && (() => {
          const constraint = routeConstraints.find((c) => c.id === selection.id);
          const from = constraint && byId.get(constraint.from);
          const to = constraint && byId.get(constraint.to);
          if (!constraint || !from || !to) return null;
          const { start, end } = routeConstraintSegment(from, to, card);
          // Perpendicular to the route constraint at its midpoint, on the upper side (the right one for a vertical one).
          const dx = end.x - start.x;
          const dy = end.y - start.y;
          const len = Math.hypot(dx, dy) || 1;
          const sign = dx > 0 || (dx === 0 && dy > 0) ? 1 : -1;
          const cx = (start.x + end.x) / 2 + sign * (dy / len) * ROUTE_CONSTRAINT_BUTTON_OFFSET;
          const cy = (start.y + end.y) / 2 - sign * (dx / len) * ROUTE_CONSTRAINT_BUTTON_OFFSET;
          return (
            <div style={{ position: "absolute", left: cx, top: cy, transform: "translate(-50%, -50%)" }} onPointerDown={(e) => e.stopPropagation()}>
              <DeleteIconButton tone="danger" title={m["scenario_map.remove_route_constraint"]()} onClick={() => requestRemoveConstraint(constraint.id)} />
            </div>
          );
        })()}
        {components.map((c) => {
          const kindUi = SCENARIO_KIND_UI[c.kind];
          const selected = focusedId === c.id;
          const usesSelectedVariable = selectedVariable !== null && (c.variableIds?.includes(selectedVariable) ?? false);
          const warningCode = warningCodes.get(c.id);
          const skipped = warningCode !== undefined;
          // A skipped component is framed orange; one of the variable picked in the variables list (GitHub issue #1162) violet, the color of the
          // targets marked in the other editors.
          const frameColor = selected ? ui.accent.base : skipped ? ui.text.warning : usesSelectedVariable ? ui.topology.runA.text : undefined;
          return (
            <div
              key={c.id}
              data-testid="scenario-card"
              data-variable-highlight={usesSelectedVariable || undefined}
              style={{
                ...styles.card,
                width: card.width,
                height: card.height,
                left: c.x - card.width / 2,
                top: c.y - card.height / 2,
                // The focus frame (blue) wins over the warning one (orange); a plain card is gray.
                borderColor: frameColor ?? (isWaypointKind(c.kind) ? kindUi.accent : ui.border.strong),
                boxShadow: frameColor ? `0 0 0 1px ${frameColor}` : undefined,
                cursor: constraintTool ? "crosshair" : "grab",
              }}
              onPointerDown={(e) => onCardPointerDown(e, c)}
              onPointerMove={onCardPointerMove}
              onPointerUp={(e) => onCardPointerUp(e, c)}
              onPointerCancel={onCardPointerCancel}
            >
              {/* The first line: the maze marker of a waypoint (the other kinds have none yet), the name, the delete button. */}
              <div style={styles.titleRow}>
                {isWaypointKind(c.kind) && <WaypointMarker color={c.kind === "start" ? DEFAULT_MAZE_RENDER_STYLE.startMarker.fillColor : DEFAULT_MAZE_RENDER_STYLE.finishMarker.fillColor} zoom={view.zoom} />}
                {pictogramOf(c) && <ScenarioPictogramIcon pictogram={pictogramOf(c)!} size={MARKER_DIAMETER} />}
                <span style={styles.name}>{c.name}</span>
                {warningCode && <WarningIcon messages={[componentWarningText(warningCode)]} />}
                {/* The button must not start a card drag. */}
                <div style={styles.deleteSlot} onPointerDown={(e) => e.stopPropagation()}>
                  <DeleteIconButton
                    tone="danger"
                    size="compact"
                    title={removableIds.split(",").includes(c.id) ? m["scenario_map.remove_component"]() : m["scenario_map.last_waypoint_hint"]()}
                    disabled={!removableIds.split(",").includes(c.id)}
                    onClick={() => requestRemove(c.id)}
                  />
                </div>
              </div>
              <span style={styles.kindLabel}>{kindLabelOf(c, variables)}</span>
              <PositionLine component={c} floorCount={floorCount} marker={c.kind === "start" ? presetStart : c.kind === "finish" ? presetFinish : undefined} />
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** Whole-pixel offsets, and no scale at 100%: a fractional offset or a scale of 1 on a composited layer blurs the text. */
function surfaceTransform(view: ScenarioView): string {
  const move = `translate3d(${Math.round(view.panX)}px, ${Math.round(view.panY)}px, 0)`;
  return view.zoom === 1 ? move : `${move} scale(${view.zoom})`;
}

/** The start / finish dot: a filled circle of the maze marker color drawn on its own square canvas at the device (and map zoom) resolution,
 *  so it is round, sharp at any zoom and centered in the row like any other element of it. */
function WaypointMarker({ color, zoom }: { color: string | number; zoom: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const cv = ref.current;
    const ctx = cv?.getContext("2d");
    if (!cv || !ctx) return;
    const px = Math.max(1, Math.round(MARKER_DIAMETER * (window.devicePixelRatio || 1) * zoom));
    cv.width = px;
    cv.height = px;
    ctx.clearRect(0, 0, px, px);
    ctx.fillStyle = typeof color === "number" ? `#${color.toString(16).padStart(6, "0")}` : color;
    ctx.beginPath();
    ctx.arc(px / 2, px / 2, px / 2, 0, Math.PI * 2);
    ctx.fill();
  }, [color, zoom]);
  return <canvas ref={ref} style={{ width: MARKER_DIAMETER, height: MARKER_DIAMETER, display: "block", flexShrink: 0 }} aria-hidden />;
}

function cardSizeOfState(state: ReturnType<typeof useMazeStore.getState>) {
  return scenarioCardSizeOf(state.scenarioComponents, state.scenarioVariables, zoneLabelResolver(state.zones, state.zoneGroups, state.floors), new Set(warningCodesById(scenarioWarningDetailKey(state)).keys()));
}

function cellText(cell: ScenarioCell, floorCount: number): string {
  return `${floorCount > 1 ? `L${cell.level + 1} ` : ""}${cell.x}:${cell.y}`;
}

/** The third line of a card: "Position: not set", or the bubble of the cell (two bubbles with an arrow for a passage). A start and a finish
 *  take their cell from the preset marker they share. */
function PositionLine({ component: c, floorCount, marker }: { component: ScenarioComponent; floorCount: number; marker: { point: [number, number]; level?: number } | null | undefined }) {
  const cells: ScenarioCell[] = marker !== undefined
    ? (marker ? [{ x: marker.point[0], y: marker.point[1], level: marker.level ?? 0 }] : [])
    : c.cell ? [c.cell] : c.from && c.to ? [c.from, c.to] : [];
  if (c.unplaced && marker === undefined) {
    return (
      <span style={styles.position}>
        <span style={muted(typography.body)}>{m["scenario_map.position"]()}:</span>
        <ScenarioZoneBubble component={c} />
      </span>
    );
  }
  return (
    <span style={styles.position}>
      <span style={muted(typography.body)}>{m["scenario_map.position"]()}:</span>
      {cells.length === 0
        ? <span style={muted(typography.body)}>{m["scenario_map.position_not_set"]()}</span>
        : cells.map((cell, i) => (
          <span key={i} style={styles.positionBubble}>
            {i > 0 && <BubbleArrow>{"->"}</BubbleArrow>}
            <Bubble>{cellText(cell, floorCount)}</Bubble>
          </span>
        ))}
    </span>
  );
}

/** Half length of the extension lines of a gap dimension, px. */
const GAP_TICK = 8;

/** A snap guide: a dashed line, or a dimension over a gap (two extension lines and a double-headed arrow between them). */
function GuideShape({ guide }: { guide: SnapGuide }) {
  const stroke = ui.accent.base;
  if (guide.kind === "line") return <line x1={guide.x1} y1={guide.y1} x2={guide.x2} y2={guide.y2} stroke={stroke} strokeWidth={1} strokeDasharray="4 4" />;
  const { axis, from, to, cross } = guide;
  const p = (main: number, off: number) => (axis === "x" ? { x: main, y: cross + off } : { x: cross + off, y: main });
  const a = p(from, 0);
  const b = p(to, 0);
  const tick = (main: number) => {
    const t1 = p(main, -GAP_TICK);
    const t2 = p(main, GAP_TICK);
    return <line x1={t1.x} y1={t1.y} x2={t2.x} y2={t2.y} stroke={stroke} strokeWidth={1} />;
  };
  return (
    <g>
      {tick(from)}
      {tick(to)}
      <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={stroke} strokeWidth={1} markerStart="url(#scenario-guide-arrow)" markerEnd="url(#scenario-guide-arrow)" />
    </g>
  );
}

const styles: Record<string, React.CSSProperties> = {
  root: { flex: 1, overflow: "hidden", touchAction: "none", background: ui.bg.app, outline: "none", position: "relative" },
  surface: { position: "absolute", left: 0, top: 0, transformOrigin: "0 0" },
  svg: { position: "absolute", left: 0, top: 0, overflow: "visible" },
  card: {
    position: "absolute",
    boxSizing: "border-box",
    display: "flex",
    flexDirection: "column",
    justifyContent: "center",
    gap: spacing.elementsGap,
    padding: `0 ${spacing.groupGap}px`,
    background: ui.bg.panel,
    border: `1px solid ${ui.border.strong}`,
    borderRadius: radius.lg,
    userSelect: "none",
    touchAction: "none",
  },
  /** Holds the button to the height of a text line, so the first line is as tall as the others. */
  deleteSlot: { height: LINE_HEIGHT, display: "flex", alignItems: "center", marginLeft: "auto" },
  titleRow: { height: LINE_HEIGHT, display: "flex", alignItems: "center", gap: spacing.itemGap, minWidth: 0 },
  position: { display: "flex", alignItems: "baseline", gap: spacing.itemGap, minWidth: 0, whiteSpace: "nowrap", overflow: "hidden" },
  positionBubble: { display: "inline-flex", alignItems: "baseline", gap: spacing.itemGap },
  kindLabel: { ...muted(typography.body), overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
  name: { ...typography.body, flex: "0 1 auto", minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
};
