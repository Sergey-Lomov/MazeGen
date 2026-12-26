import React, { useRef, useState } from "react";
import { useMazeStore } from "../../store/mazeStore";
import { DeleteIconButton } from "../DeleteIconButton";
import { EditIconButton } from "../EditIconButton";
import { ToolGlyph } from "./ToolGlyph";
import { InlineRenameInput, useInlineRename } from "../InlineRenameInput";
import { SCENARIO_CARD_HEIGHT, SCENARIO_CARD_WIDTH, linkSegment, snapCard, type SnapGuide } from "../../scenario/scenarioGeometry";
import { SCENARIO_KIND_UI } from "../../scenario/scenarioKindUi";
import { canRemoveComponent, isWaypointKind, type ScenarioComponent } from "../../scenario/scenarioModel";
import { scenarioMapOf } from "../../store/slices/scenarioSlice";
import { radius, spacing, inset, typography, muted, ui } from "../../styles/theme";
import * as m from "~/paraglide/messages";

/** A pointer that moves farther than this many px drags the card instead of clicking it. */
const DRAG_THRESHOLD_PX = 3;

/** Side of the marker drawn on a start or finish card, px. */
const MARKER_SIZE = 36;

interface DragState {
  id: string;
  startClientX: number;
  startClientY: number;
  startX: number;
  startY: number;
  moved: boolean;
}

/** The scenario map (GitHub issue #1158): replaces the maze on the main canvas while the Scenario map card is open. Cards are
 *  dragged by their body, renamed with their pencil button, and joined by arrows with the link tool of the card. */
export function ScenarioCanvas() {
  const components = useMazeStore((s) => s.scenarioComponents);
  const links = useMazeStore((s) => s.scenarioLinks);
  const selection = useMazeStore((s) => s.scenarioSelection);
  const tool = useMazeStore((s) => s.scenarioTool);
  const linkTool = tool === "link";
  const addComponent = useMazeStore((s) => s.addScenarioComponent);
  const linkSource = useMazeStore((s) => s.scenarioLinkSource);
  const selectScenario = useMazeStore((s) => s.selectScenario);
  const moveComponent = useMazeStore((s) => s.moveScenarioComponent);
  const renameComponent = useMazeStore((s) => s.renameScenarioComponent);
  const pickLinkComponent = useMazeStore((s) => s.pickScenarioLinkComponent);
  const removeSelection = useMazeStore((s) => s.removeScenarioSelection);
  const removeComponent = useMazeStore((s) => s.removeScenarioComponent);
  const selectedVariable = useMazeStore((s) => s.scenarioSelectedVariable);
  const removableIds = useMazeStore((s) => s.scenarioComponents.filter((c) => canRemoveComponent(scenarioMapOf(s), c.id)).map((c) => c.id).join(","));
  const rename = useInlineRename({ onCommit: renameComponent, emptyMessage: () => m["scenario_map.empty_name_hint"]() });
  const dragRef = useRef<DragState | null>(null);
  const surfaceRef = useRef<HTMLDivElement>(null);
  const [guides, setGuides] = useState<SnapGuide[]>([]);

  const byId = new Map(components.map((c) => [c.id, c]));

  function onCardPointerDown(e: React.PointerEvent, c: ScenarioComponent) {
    if (e.button !== 0 || rename.isRenaming(c.id)) return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = { id: c.id, startClientX: e.clientX, startClientY: e.clientY, startX: c.x, startY: c.y, moved: false };
  }

  function onCardPointerMove(e: React.PointerEvent) {
    const drag = dragRef.current;
    if (!drag) return;
    const dx = e.clientX - drag.startClientX;
    const dy = e.clientY - drag.startClientY;
    if (!drag.moved && Math.hypot(dx, dy) < DRAG_THRESHOLD_PX) return;
    drag.moved = true;
    if (linkTool) return;
    const state = useMazeStore.getState();
    let pos = { x: Math.max(SCENARIO_CARD_WIDTH / 2, drag.startX + dx), y: Math.max(SCENARIO_CARD_HEIGHT / 2, drag.startY + dy) };
    if (state.scenarioSnap) {
      const snapped = snapCard(pos, state.scenarioComponents.filter((o) => o.id !== drag.id));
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
    if (!drag || (drag.moved && !linkTool)) return;
    if (linkTool) pickLinkComponent(c.id);
    else selectScenario({ kind: "component", id: c.id });
  }

  function onCardPointerCancel(e: React.PointerEvent) {
    dragRef.current = null;
    setGuides([]);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
  }

  /** A click on the empty map places the picked component type at the pointer, or else clears the selection. */
  function onMapPointerDown(e: React.PointerEvent) {
    const surface = surfaceRef.current;
    if (e.button === 0 && surface && tool !== null && tool !== "link") {
      const rect = surface.getBoundingClientRect();
      addComponent(tool, Math.max(SCENARIO_CARD_WIDTH / 2, e.clientX - rect.left), Math.max(SCENARIO_CARD_HEIGHT / 2, e.clientY - rect.top));
      return;
    }
    selectScenario(null);
  }

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.target instanceof HTMLInputElement) return;
    if (e.key === "Delete" || e.key === "Backspace") removeSelection();
  }

  const width = Math.max(...components.map((c) => c.x + SCENARIO_CARD_WIDTH), 0);
  const height = Math.max(...components.map((c) => c.y + SCENARIO_CARD_HEIGHT), 0);

  return (
    <div style={styles.root} tabIndex={0} onKeyDown={onKeyDown} onPointerDown={onMapPointerDown}>
      <div ref={surfaceRef} style={{ ...styles.surface, width, height }}>
        <svg width={width} height={height} style={styles.svg}>
          <defs>
            <marker id="scenario-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse">
              <path d="M0,0 L10,5 L0,10 z" fill="context-stroke" />
            </marker>
          </defs>
          {links.map((link) => {
            const from = byId.get(link.from);
            const to = byId.get(link.to);
            if (!from || !to) return null;
            const { start, end } = linkSegment(from, to);
            const selected = selection?.kind === "link" && selection.id === link.id;
            return (
              <g key={link.id}>
                <line
                  x1={start.x} y1={start.y} x2={end.x} y2={end.y}
                  stroke={selected ? ui.accent.base : ui.text.tertiary} strokeWidth={selected ? 2.5 : 1.5}
                  markerEnd="url(#scenario-arrow)"
                />
                {/* Wide transparent stroke: a link is easy to hit. */}
                <line
                  x1={start.x} y1={start.y} x2={end.x} y2={end.y}
                  stroke="transparent" strokeWidth={12} style={{ pointerEvents: "stroke" }}
                  onPointerDown={(e) => { e.stopPropagation(); selectScenario({ kind: "link", id: link.id }); }}
                />
              </g>
            );
          })}
          {guides.map((g, i) => <GuideShape key={i} guide={g} />)}
        </svg>
        {selection?.kind === "link" && (() => {
          const link = links.find((l) => l.id === selection.id);
          const from = link && byId.get(link.from);
          const to = link && byId.get(link.to);
          if (!link || !from || !to) return null;
          const { start, end } = linkSegment(from, to);
          return (
            <div style={{ position: "absolute", left: (start.x + end.x) / 2 - 12, top: (start.y + end.y) / 2 - 12 }} onPointerDown={(e) => e.stopPropagation()}>
              <DeleteIconButton title={m["scenario_map.remove_link"]()} onClick={() => removeSelection()} />
            </div>
          );
        })()}
        {components.map((c) => {
          const kindUi = SCENARIO_KIND_UI[c.kind];
          const selected = selection?.kind === "component" && selection.id === c.id;
          const isSource = linkSource === c.id;
          const usesSelectedVariable = selectedVariable !== null && (c.variableIds?.includes(selectedVariable) ?? false);
          return (
            <div
              key={c.id}
              data-testid="scenario-card"
              data-variable-highlight={usesSelectedVariable || undefined}
              style={{
                ...styles.card,
                left: c.x - SCENARIO_CARD_WIDTH / 2,
                top: c.y - SCENARIO_CARD_HEIGHT / 2,
                // A component of the variable picked in the variables list (GitHub issue #1162) gets a yellow border.
                borderColor: usesSelectedVariable ? ui.text.warning : selected || isSource ? ui.accent.base : kindUi.accent,
                boxShadow: usesSelectedVariable ? `0 0 0 1px ${ui.text.warning}` : selected || isSource ? `0 0 0 1px ${ui.accent.base}` : undefined,
                cursor: linkTool ? "crosshair" : "grab",
              }}
              onPointerDown={(e) => onCardPointerDown(e, c)}
              onPointerMove={onCardPointerMove}
              onPointerUp={(e) => onCardPointerUp(e, c)}
              onPointerCancel={onCardPointerCancel}
            >
              {/* The waypoints are drawn with the maze markers of the editor, the other kinds have no marker yet. */}
              {isWaypointKind(c.kind) && <ToolGlyph tool={c.kind === "start" ? "scenario_start" : "scenario_finish"} size={MARKER_SIZE} />}
              <div style={styles.text}>
                {rename.isRenaming(c.id)
                  ? <InlineRenameInput rename={rename} id={c.id} name="scenario-component-name" style={styles.nameInput} />
                  : <span ref={rename.anchorFor(c.id)} style={styles.name}>{c.name}</span>}
                <span style={styles.kindLabel}>{kindUi.label()}</span>
              </div>
              {/* Buttons must not start a card drag. */}
              <div style={styles.actions} onPointerDown={(e) => e.stopPropagation()}>
                <EditIconButton title={m["scenario_map.rename"]()} onClick={() => rename.start(c.id, c.name)} />
                <DeleteIconButton
                  title={removableIds.split(",").includes(c.id) ? m["scenario_map.remove_component"]() : m["scenario_map.last_waypoint_hint"]()}
                  disabled={!removableIds.split(",").includes(c.id)}
                  onClick={() => removeComponent(c.id)}
                />
              </div>
            </div>
          );
        })}
      </div>
      {rename.hint}
    </div>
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
      <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={stroke} strokeWidth={1} markerStart="url(#scenario-arrow)" markerEnd="url(#scenario-arrow)" />
    </g>
  );
}

const styles: Record<string, React.CSSProperties> = {
  root: { flex: 1, overflow: "auto", background: ui.bg.app, outline: "none", position: "relative" },
  surface: { position: "relative", minWidth: "100%", minHeight: "100%" },
  svg: { position: "absolute", left: 0, top: 0, overflow: "visible" },
  card: {
    position: "absolute",
    width: SCENARIO_CARD_WIDTH,
    height: SCENARIO_CARD_HEIGHT,
    boxSizing: "border-box",
    display: "flex",
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.rowGap,
    padding: `0 ${inset.panelInsetX}px`,
    background: ui.bg.panel,
    border: `1px solid ${ui.border.strong}`,
    borderRadius: radius.lg,
    userSelect: "none",
    touchAction: "none",
  },
  text: { display: "flex", flexDirection: "column", gap: spacing.elementsGap, flex: 1, minWidth: 0, paddingRight: 44 },
  actions: { position: "absolute", top: spacing.elementsGap, right: spacing.elementsGap, display: "flex", gap: spacing.elementsGap },
  kindLabel: { ...muted(typography.body), overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
  name: { ...typography.body, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
  nameInput: { ...typography.body, width: "100%", boxSizing: "border-box", background: ui.bg.input, border: `1px solid ${ui.border.strong}`, borderRadius: radius.sm, color: ui.text.primary },
};
