import { useState, useSyncExternalStore, type CSSProperties } from "react";
import { useShallow } from "zustand/react/shallow";
import { Copy } from "lucide-react";
import { useMazeStore } from "../../store/mazeStore";
import { WarningIcon } from "../WarningIcon";
import { elementProblem } from "../../composition/elementProblems";
import { imageStatusVersion, subscribeImageStatus } from "../../composition/imageSource";
import { ConfirmModal } from "../ConfirmModal";
import { SidePanel } from "../SidePanel";
import { Button } from "../Button";
import { Stack } from "../Layout";
import { ListCell, ListCellAction } from "../ListCell";
import { EditIconButton } from "../EditIconButton";
import { ui, radius, typography, spacing } from "../../styles/theme";
import { sharedStyles } from "../../styles/shared";
import * as m from "~/paraglide/messages";

/** Side panel of the project's compositions (GitHub issue #1105): the list with add, rename, reorder, duplicate and remove. The active composition is the marked row; a click on a row activates it. */
export function CompositionsPanel({ onClose }: { onClose: () => void }) {
  const compositions = useMazeStore((s) => s.compositions);
  const activeId = useMazeStore((s) => s.activeCompositionId);
  const setActive = useMazeStore((s) => s.setActiveComposition);
  const add = useMazeStore((s) => s.addComposition);
  const remove = useMazeStore((s) => s.removeComposition);
  const rename = useMazeStore((s) => s.renameComposition);
  const move = useMazeStore((s) => s.moveComposition);
  const duplicate = useMazeStore((s) => s.duplicateComposition);
  const resetCompositions = useMazeStore((s) => s.resetCompositions);
  // Per composition: how many elements have a problem. An image's problem appears or goes when its load finishes.
  const imageVersion = useSyncExternalStore(subscribeImageStatus, imageStatusVersion);
  const warningCounts = useMazeStore(useShallow((s) => s.compositions.map((c) => c.elements.filter((e) => elementProblem(e, s) !== null).length)));
  void imageVersion;
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [pendingRemoveId, setPendingRemoveId] = useState<string | null>(null);
  const [pendingReset, setPendingReset] = useState(false);

  const pendingRemove = compositions.find((c) => c.id === pendingRemoveId);
  const commitRename = () => {
    if (renamingId) rename(renamingId, draft);
    setRenamingId(null);
  };

  return (
    <>
    <SidePanel title={m["composition.compositions_title"]()} stackKey="compositions" onClose={onClose}>
      <div role="list" aria-label={m["composition.compositions_label"]()} style={styles.list}>
        {compositions.map((composition, index) => (
          <ListCell
            key={composition.id}
            role="listitem"
            className="hoverable"
            data-testid="composition-item"
            data-composition-id={composition.id}
            onClick={() => setActive(composition.id)}
            current={composition.id === activeId}
            actionsPlacement="title"
            truncateTitle
            title={renamingId === composition.id ? (
              <input
                style={styles.titleInput}
                name="composition-name"
                value={draft}
                autoFocus
                onClick={(e) => e.stopPropagation()}
                onChange={(e) => setDraft(e.target.value)}
                onBlur={commitRename}
                onKeyDown={(e) => {
                  if (e.key === "Enter") commitRename();
                  if (e.key === "Escape") {
                    // The panel must stay open: Escape only cancels the rename.
                    e.preventDefault();
                    e.stopPropagation();
                    setRenamingId(null);
                  }
                }}
              />
            ) : (
              <span>{composition.name}</span>
            )}
            titleAddon={warningCounts[index] > 0 ? <WarningIcon title={m["composition.list_warnings_count"]({ count: warningCounts[index] })} /> : undefined}
            details={<span style={styles.summary}>{m["composition.list_elements_count"]({ count: composition.elements.length })}</span>}
            actions={(
              <>
                <ListCellAction action="move-up" title={m["composition.move_composition_up"]()} disabled={index === 0} onAction={() => move(composition.id, index - 1)} />
                <ListCellAction action="move-down" title={m["composition.move_composition_down"]()} disabled={index === compositions.length - 1} onAction={() => move(composition.id, index + 1)} />
                <ListCellAction title={m["composition.duplicate_composition"]()} onAction={() => duplicate(composition.id)}>
                  <Copy size={16} />
                </ListCellAction>
                <EditIconButton
                  title={m["composition.rename_composition"]()}
                  fontSize={15}
                 
                  onClick={(e) => {
                    e.stopPropagation();
                    setDraft(composition.name);
                    setRenamingId(composition.id);
                  }}
                />
                <ListCellAction
                  action="delete"
                  title={m["composition.remove_composition"]()}
                  description={compositions.length === 1 ? m["composition.remove_last_hint"]() : undefined}
                  danger
                  disabled={compositions.length === 1}
                  onAction={() => setPendingRemoveId(composition.id)}
                />
              </>
            )}
          />
        ))}
      </div>
      <Stack gap="itemGap" style={styles.body}>
        <Button variant="primary" layoutStyle={styles.fullWidth} onClick={add}>{m["composition.add_composition"]()}</Button>
        <Button variant="secondary" layoutStyle={styles.fullWidth} onClick={() => setPendingReset(true)}>{m["composition.reset_compositions"]()}</Button>
      </Stack>
    </SidePanel>
      {pendingReset && (
        <ConfirmModal
          message={m["composition.confirm_reset"]()}
          onConfirm={() => {
            setPendingReset(false);
            resetCompositions();
          }}
          onCancel={() => setPendingReset(false)}
        />
      )}
      {pendingRemove && (
        <ConfirmModal
          message={m["composition.confirm_remove_composition"]({ name: pendingRemove.name })}
          onConfirm={() => {
            remove(pendingRemove.id);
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
  body: { padding: spacing.groupGap },
  titleInput: {
    ...typography.body,
    background: ui.bg.input,
    border: `1px solid ${ui.border.strong}`,
    borderRadius: radius.sm,
    padding: sharedStyles.inputSm.padding,
    width: 160,
    minWidth: 0,
  },
  summary: { ...typography.body, color: ui.text.disabled },
  fullWidth: { width: "100%" },
};
