import { useState, useSyncExternalStore, type CSSProperties } from "react";
import { Eye, EyeOff, Lock, LockOpen } from "lucide-react";
import { useMazeStore } from "../../store/mazeStore";
import { SidePanel } from "../SidePanel";
import { ConfirmModal } from "../ConfirmModal";
import { ListCell, ListCellAction } from "../ListCell";
import { EditIconButton } from "../EditIconButton";
import { CompositionHints } from "./CompositionHints";
import { ui, typography, spacing } from "../../styles/theme";
import { resolveElementType } from "../../composition/elementTypes";
import { elementProblem } from "../../composition/elementProblems";
import { elementSummary } from "../../composition/elementSummary";
import { WarningIcon } from "../WarningIcon";
import { imageStatusVersion, subscribeImageStatus } from "../../composition/imageSource";
import { useShallow } from "zustand/react/shallow";
import * as m from "~/paraglide/messages";

/** Side panel of the composition (GitHub issue #1099): the element list. The add buttons are on the Compositions card (issue #1120); the edit panel is opened by the card's `CompositionEditHost`. The elements
 *  themselves are drawn on the main canvas by `CompositionLayer`. The list shows the top-most element first. */
export function CompositionPanel() {
  const composition = useMazeStore((s) => s.compositions.find((c) => c.id === s.activeCompositionId));
  const selectedId = useMazeStore((s) => s.selectedCompositionElementId);
  const setOpen = useMazeStore((s) => s.setCompositionPanelOpen);
  const removeElement = useMazeStore((s) => s.removeCompositionElement);
  const moveElement = useMazeStore((s) => s.moveCompositionElement);
  const setVisible = useMazeStore((s) => s.setCompositionElementVisible);
  const setLocked = useMazeStore((s) => s.setCompositionElementLocked);
  const select = useMazeStore((s) => s.selectCompositionElement);
  const startEdit = useMazeStore((s) => s.startCompositionElementEdit);
  const [pendingRemoveId, setPendingRemoveId] = useState<string | null>(null);
  // An image's problem appears or goes when its load finishes.
  const imageVersion = useSyncExternalStore(subscribeImageStatus, imageStatusVersion);
  // One message per element, `null` while it is fine; an element that cannot be drawn is marked in the list.
  const problems = useMazeStore(useShallow((s) => (s.compositions.find((c) => c.id === s.activeCompositionId)?.elements ?? []).map((e) => elementProblem(e, s))));
  void imageVersion;

  const summaries = useMazeStore(useShallow((s) => (s.compositions.find((c) => c.id === s.activeCompositionId)?.elements ?? []).map((e) => elementSummary(e, s))));

  if (!composition) return null;
  const pendingRemove = composition.elements.find((e) => e.id === pendingRemoveId);
  const rows = composition.elements.map((element, index) => ({ element, index })).reverse();

  return (
    <>
    <SidePanel title={m["composition.title"]()} stackKey="composition" onClose={() => setOpen(false)}>
      <div role="list" aria-label={m["composition.list_label"]()} style={styles.list}>
        {rows.map(({ element, index }) => (
          <ListCell
            key={element.id}
            role="listitem"
            className="hoverable"
            data-testid="composition-row"
            data-element-id={element.id}
            onClick={() => select(element.id)}
            current={element.id === selectedId}
            actionsPlacement="title"
            truncateTitle
            title={(
              <>
                <span title={resolveElementType(element.type)?.label()}>{element.name}</span>
              </>
            )}
            titleAddon={problems[index] ? <WarningIcon messages={[problems[index]!]} /> : undefined}
            details={(
              <>
                <span style={styles.summary} title={summaries[index]}>{summaries[index]}</span>
                <div style={styles.secondRowActions}>
                  <ListCellAction action="move-up" title={m["composition.move_up"]()} disabled={element.locked || index === composition.elements.length - 1} onAction={() => moveElement(element.id, index + 1)} />
                  <ListCellAction action="move-down" title={m["composition.move_down"]()} disabled={element.locked || index === 0} onAction={() => moveElement(element.id, index - 1)} />
                  <ListCellAction title={element.locked ? m["composition.unlock"]() : m["composition.lock"]()} selected={element.locked} onAction={() => setLocked(element.id, !element.locked)}>
                    {element.locked ? <Lock size={16} /> : <LockOpen size={16} />}
                  </ListCellAction>
                </div>
              </>
            )}
            actions={(
              <>
                <ListCellAction title={element.visible ? m["composition.hide"]() : m["composition.show"]()} onAction={() => setVisible(element.id, !element.visible)}>
                  {element.visible ? <Eye size={16} /> : <EyeOff size={16} />}
                </ListCellAction>
                <EditIconButton
                  title={m["composition.edit"]()}
                  fontSize={15}
                  disabled={element.locked}
                  onClick={(e) => {
                    e.stopPropagation();
                    startEdit(element.id);
                  }}
                />
                <ListCellAction action="delete" title={m["composition.remove"]()} danger disabled={element.locked} onAction={() => setPendingRemoveId(element.id)} />
              </>
            )}
          />
        ))}
      </div>
      {rows.length === 0 && <div style={styles.panelBody}><span style={styles.empty}>{m["composition.empty"]()}</span></div>}
      <div style={styles.hints}><CompositionHints /></div>
    </SidePanel>
    {pendingRemove && (
      <ConfirmModal
        message={m["composition.confirm_remove"]({ name: pendingRemove.name })}
        onConfirm={() => {
          removeElement(pendingRemove.id);
          setPendingRemoveId(null);
        }}
        onCancel={() => setPendingRemoveId(null)}
      />
    )}
    </>
  );
}

const styles: Record<string, CSSProperties> = {
  list: { display: "flex", flexDirection: "column", borderTop: `1px solid ${ui.border.default}` },
  hints: { padding: `0 ${spacing.groupGap}px ${spacing.groupGap}px` },
  panelBody: { padding: spacing.groupGap },
  empty: { ...typography.body, color: ui.text.secondary },
  summary: { ...typography.body, color: ui.text.disabled, flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
  secondRowActions: { display: "flex", alignItems: "center", gap: spacing.itemGap, flexShrink: 0 },
};
