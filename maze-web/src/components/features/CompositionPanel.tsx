import { useCallback, useEffect, useState, useSyncExternalStore, type CSSProperties } from "react";
import { Eye, EyeOff, Lock, LockOpen } from "lucide-react";
import { useMazeStore } from "../../store/mazeStore";
import { SidePanel } from "../SidePanel";
import { ConfirmModal } from "../ConfirmModal";
import { hasOpenModal } from "../Modal";
import { isTypingTarget } from "../../pixi/domUtils";
import { Stack } from "../Layout";
import { Button } from "../Button";
import { ListCell, ListCellAction } from "../ListCell";
import { EditIconButton } from "../EditIconButton";
import { ui, typography, spacing } from "../../styles/theme";
import { ELEMENT_TYPES, resolveElementType } from "../../composition/elementTypes";
import { elementProblem } from "../../composition/elementProblems";
import { elementSummary } from "../../composition/elementSummary";
import { WarningIcon } from "../WarningIcon";
import { MazeAreaDialog } from "./MazeAreaDialog";
import { ImageSourceDialog } from "./ImageSourceDialog";
import { IMAGE_TYPE_ID, defaultImageData } from "../../composition/imageData";
import { imageStatusVersion, subscribeImageStatus } from "../../composition/imageSource";
import { CompositionGridSection } from "./CompositionGridSection";
import { CompositionElementEditPanel } from "./CompositionElementEditPanel";
import { useShallow } from "zustand/react/shallow";
import { claimEscape, escapePriority } from "../../keyboard/escapeResponder";
import * as m from "~/paraglide/messages";

/** Side panel of the export composition (GitHub issue #1099): the add buttons and the element list. The elements
 *  themselves are drawn on the main canvas by `CompositionLayer`. The list shows the top-most element first. */
export function CompositionPanel() {
  const composition = useMazeStore((s) => s.compositions.find((c) => c.id === s.activeCompositionId));
  const selectedId = useMazeStore((s) => s.selectedCompositionElementId);
  const setOpen = useMazeStore((s) => s.setCompositionPanelOpen);
  const setOnTop = useMazeStore((s) => s.setCompositionPanelOnTop);
  // An unmounted panel is not on top; `SidePanel.onTopChange` reports no such change itself.
  useEffect(() => () => setOnTop("list", false), [setOnTop]);
  const addElement = useMazeStore((s) => s.addCompositionElement);
  const removeElement = useMazeStore((s) => s.removeCompositionElement);
  const moveElement = useMazeStore((s) => s.moveCompositionElement);
  const setVisible = useMazeStore((s) => s.setCompositionElementVisible);
  const setLocked = useMazeStore((s) => s.setCompositionElementLocked);
  const select = useMazeStore((s) => s.selectCompositionElement);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [pendingRemoveId, setPendingRemoveId] = useState<string | null>(null);
  const [areaDialogOpen, setAreaDialogOpen] = useState(false);
  const [imageDialogOpen, setImageDialogOpen] = useState(false);
  // An image's problem appears or goes when its load finishes.
  const imageVersion = useSyncExternalStore(subscribeImageStatus, imageStatusVersion);
  // One message per element, `null` while it is fine; an element that cannot be drawn is marked in the list.
  const problems = useMazeStore(useShallow((s) => (s.compositions.find((c) => c.id === s.activeCompositionId)?.elements ?? []).map((e) => elementProblem(e, s))));
  void imageVersion;

  const summaries = useMazeStore(useShallow((s) => (s.compositions.find((c) => c.id === s.activeCompositionId)?.elements ?? []).map((e) => elementSummary(e, s))));

  // Escape first drops the selection (and with it the frame on the canvas); only the next one reaches the side panels and
  // closes them. The claim outranks the panels' own (`escapePriority.panel`) and exists only while something is selected.
  // While an element is being edited the selection is locked, so there is nothing to drop and Escape belongs to the edit panel.
  const isEditing = useMazeStore((s) => s.editingCompositionElementId !== null);
  const hasSelection = selectedId !== null && !isEditing;
  useEffect(() => {
    if (!hasSelection) return;
    return claimEscape(() => {
      select(null);
      return true;
    }, escapePriority.transient);
  }, [hasSelection, select]);

  // Delete asks to remove the selected element, only while the list is the panel on top (not while an edit panel or a text field has focus).
  const listOnTop = useMazeStore((s) => s.compositionListOnTop);
  useEffect(() => {
    if (!listOnTop || selectedId === null) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code !== "Delete" || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || isTypingTarget(e.target) || hasOpenModal()) return;
      const element = useMazeStore.getState().compositions.find((c) => c.id === useMazeStore.getState().activeCompositionId)?.elements.find((x) => x.id === selectedId);
      if (!element || element.locked) return;
      e.preventDefault();
      setPendingRemoveId(selectedId);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [listOnTop, selectedId]);

  const closeEdit = useCallback(() => setEditingId(null), []);

  if (!composition) return null;
  const pendingRemove = composition.elements.find((e) => e.id === pendingRemoveId);
  const rows = composition.elements.map((element, index) => ({ element, index })).reverse();

  return (
    <>
    <SidePanel title={m["composition.title"]()} stackKey="composition" onClose={() => setOpen(false)} onTopChange={(isTop) => setOnTop("list", isTop)}>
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
                    setEditingId(element.id);
                  }}
                />
                <ListCellAction action="delete" title={m["composition.remove"]()} danger disabled={element.locked} onAction={() => setPendingRemoveId(element.id)} />
              </>
            )}
          />
        ))}
      </div>
      <Stack gap="itemGap" style={styles.panelBody}>
        {rows.length === 0 && <span style={styles.empty}>{m["composition.empty"]()}</span>}
        {ELEMENT_TYPES.filter((type) => !type.needsInit).map((type) => (
          <Button key={type.id} variant="primary" layoutStyle={styles.fullWidth} onClick={() => addElement(type.id)}>
            {m["composition.add_element"]({ type: type.label() })}
          </Button>
        ))}
        <Button variant="primary" layoutStyle={styles.fullWidth} onClick={() => setImageDialogOpen(true)}>
          {m["composition.add_element"]({ type: m["composition.type.image"]() })}
        </Button>
        <Button variant="primary" layoutStyle={styles.fullWidth} onClick={() => setAreaDialogOpen(true)}>
          {m["composition.add_area"]()}
        </Button>
        <CompositionGridSection />
      </Stack>
    </SidePanel>
    {editingId !== null && <CompositionElementEditPanel key={editingId} elementId={editingId} onClose={closeEdit} />}
    {imageDialogOpen && (
      <ImageSourceDialog
        onClose={() => setImageDialogOpen(false)}
        onConfirm={(url, natural) => {
          setImageDialogOpen(false);
          const ordinal = composition.elements.filter((e) => e.type === IMAGE_TYPE_ID).length + 1;
          addElement(IMAGE_TYPE_ID, { data: defaultImageData(ordinal, url, natural ?? undefined) });
        }}
      />
    )}
    {areaDialogOpen && <MazeAreaDialog onClose={() => setAreaDialogOpen(false)} />}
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
  panelBody: { padding: spacing.groupGap },
  empty: { ...typography.body, color: ui.text.secondary },
  summary: { ...typography.body, color: ui.text.disabled, flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
  secondRowActions: { display: "flex", alignItems: "center", gap: spacing.itemGap, flexShrink: 0 },
  fullWidth: { width: "100%" },
};
