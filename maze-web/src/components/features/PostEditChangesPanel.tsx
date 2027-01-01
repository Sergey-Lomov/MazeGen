import { useMemo, useState } from "react";
import { WarningIcon } from "../WarningIcon";
import { ChevronDown, ChevronRight, RotateCcw } from "lucide-react";
import { useMazeStore } from "../../store/mazeStore";
import { SidePanel } from "../SidePanel";
import { ConfirmModal } from "../ConfirmModal";
import { Button } from "../Button";
import { EntityBubbleRow } from "./EntityBubbleRow";
import { Bubble, IdBubble } from "../Bubble";
import { ListCell, ListCellAction } from "../ListCell";
import { usePostEditSplitLabelContext } from "./usePostEditSplitLabelContext";
import { entityIdOf, postEditCommandLabel, type PostEditEntityBubble } from "../../domain/postEditCommandLabels";
import type { PostEditCommand } from "../../store/postEditCommandTypes";
import { isCreateCommand, affectedIndicesForReset, affectedIndicesForDelete, groupKeyOf, isGroupHead } from "../../domain/postEditLifelines";
import { scenarioNamesOf } from "../../domain/postEditScenarioNames";
import { navigateToFloor } from "../../pixi/renderers/floorNavigation";
import { typography, muted, spacing, ui } from "../../styles/theme";
import * as m from "~/paraglide/messages";
import type React from "react";
import { ToolTooltip } from "../ToolIconButton";
import { Tooltip } from "../Tooltip";
import { SearchInput } from "../SearchInput";

/** Which row-level confirm dialog is pending (GitHub issue #547) — `commandIndex` is the log's own
 *  oldest-to-newest index (not the panel's reversed display order); `cascade` (only meaningful for
 *  `"delete"`) picks the stronger confirm wording for a create command's own lifeline cascade.
 *  `"compact"` (GitHub issue #548) has no `commandIndex` — it acts on the whole log at once. */
type PendingRowAction =
  | { kind: "reset"; commandIndex: number }
  | { kind: "delete"; commandIndex: number; cascade: boolean }
  | { kind: "compact" };

/** Which row's Reset/Delete button is currently hovered (GitHub issue #547 second follow-up) —
 *  drives the red preview highlight over every OTHER row `affectedIndicesFor{Reset,Delete}` says
 *  that action would also touch, so the user sees the blast radius before clicking. `cascade` isn't
 *  needed here (unlike `PendingRowAction`) — the preview set itself already tells the whole story. */
type HoveredRowPreview = { kind: "reset" | "delete"; commandIndex: number };

/** Size of each row's own Reset/Delete icon buttons (GitHub issue #547), inline with that row's own
 *  bubbles. */
const ROW_ACTION_ICON_SIZE = 16;

/** "Changes" panel (GitHub issue #545) — lists every entry of the post-edit command log
 *  (`Specs/post-edit.md`'s "Command Log" section), one row per `PostEditCommand`, as an action plus
 *  the entity/entities it applies to, rendered as hoverable, clickable bubbles (GitHub issue #546) —
 *  same monospace-chip style `DebugRefBubble`/`SplitNodesDialogView`'s link bubbles use — same
 *  `Lf x:y`/`x:y` coordinate text the debug event tree's own bubbles use, not a wordy entity
 *  description. Each bubble names exactly one point, highlights only that point on hover (GitHub
 *  issue #546 second follow-up — an elevator's/vertical passage's several floors are separate
 *  bubbles, joined by a plain text arrow glyph when `showArrow`, never one combined bubble), and
 *  jumps straight to that point's own floor on click (`navigateToFloor`) — no separate `FloorBadgeRow`
 *  needed, unlike the warnings' own per-row floor badges, since every bubble here already IS a
 *  specific floor's own point. Hovering the row's own action text highlights `row.rowHighlight` — the
 *  connecting line for a same-floor edge/teleport, or every point the entity actually has drawn on
 *  some floor for a vertical passage/elevator/cross-floor teleport (collapses to the active floor's
 *  own point via `buildHoveredEntityHighlight`'s `activeLevel` gate) — through `PostEditRenderer`'s
 *  `postEditHoveredEntity`. A row that names a stable entity (`row.entityId`, GitHub issue #574's
 *  `entityIdOf`) also gets its own id bubble pinned to the row's top-right corner (GitHub issue
 *  #573) - hovering it highlights every OTHER row sharing that id within this list
 *  (`hoveredEntityId`, local state, unrelated to the canvas highlight above); clicking it narrows
 *  the log to that entity via the same entity-id filter GitHub issue #574 already introduced
 *  (`setPostEditChangesEntityFilter`). Read-only listing otherwise: reverting/selecting individual
 *  entries is out of scope for this ticket. Docks via the shared `SidePanel`, same as "Manage split
 *  nodes" — the two never show at once (`setPostEditChangesOpen`/`setPostEditFocusedPoint` close each
 *  other). */
/** The members of the group `command` heads (none for any other command). */
function groupMembersOf(commands: readonly PostEditCommand[], command: PostEditCommand): PostEditCommand[] {
  if (!isGroupHead(command)) return [];
  const key = groupKeyOf(command);
  return commands.filter((c) => c !== command && groupKeyOf(c) === key);
}

export function PostEditChangesPanel() {
  // Which entity id bubble is currently hovered (GitHub issue #573) — highlights every OTHER row
  // referencing the same entity id, purely within this panel's own list (never the canvas — that's
  // `postEditHoveredEntity`'s job, still driven by the row/bubble hover handlers below). Local, not
  // store state: no other component needs to know, and it must never survive a re-render for a
  // different filter/log.
  const [hoveredEntityId, setHoveredEntityId] = useState<string | null>(null);
  const [pendingRowAction, setPendingRowAction] = useState<PendingRowAction | null>(null);
  const [hoveredPreview, setHoveredPreview] = useState<HoveredRowPreview | null>(null);
  const commands = useMazeStore((s) => s.postEditCommands);
  const resetPostEditCommand = useMazeStore((s) => s.resetPostEditCommand);
  const deletePostEditCommand = useMazeStore((s) => s.deletePostEditCommand);
  const compactPostEditLog = useMazeStore((s) => s.compactPostEditLog);
  const setPostEditHoveredEntity = useMazeStore((s) => s.setPostEditHoveredEntity);
  const entityFilter = useMazeStore((s) => s.postEditChangesEntityFilter);
  const setEntityFilter = useMazeStore((s) => s.setPostEditChangesEntityFilter);
  // One `SplitLabelContext` per render, shared by every row/bubble — resolves a split point's node
  // to its exact link-bubble label (semantic short name or `splitNodeLabelShort`), the same
  // resolution `ManageSplitNodesDialog`'s own link bubbles use (GitHub issue #546 eighth follow-up).
  const { nodeById, multiFloor, splitCtx } = usePostEditSplitLabelContext();
  // Newest first — the log itself is append-only oldest-to-newest, reversed only for display.
  // The entity-id filter (GitHub issue #574) matches a command's own associated id (`entityIdOf`)
  // exactly, never a text search over the row's rendered label — a command kind with no id of its
  // own (wall/basic `setEdge`/`setEdgePair`, `setMeta`, `rotateSplitPoint`) never matches and is
  // hidden whenever a filter is active.
  // The name each scenario component carried at each command (GitHub issue #1177): from the baseline, then the add and configure commands. A name
  // search matches the rows of every component that ever carried the name, as the id search matches the rows of its id.
  const baseline = useMazeStore((s) => s.postEditBaseline);
  const { nameAt, namesOf } = useMemo(() => scenarioNamesOf(commands, baseline?.derived.scenarioComponents ?? []), [baseline, commands]);
  const matchesFilter = (c: PostEditCommand): boolean => {
    if (entityFilter === null) return true;
    const id = entityIdOf(c);
    return id === entityFilter || (id !== undefined && namesOf.get(id)?.has(entityFilter) === true);
  };

  const rowOf = (c: PostEditCommand, commandIndex: number) => ({
    ...postEditCommandLabel(c, nodeById, multiFloor, splitCtx), commandIndex, cascade: isCreateCommand(c), name: nameAt.get(commandIndex),
  });
  const rows = useMemo(
    () => {
      const headKeys = new Set(commands.filter(isGroupHead).map(groupKeyOf));
      return commands
        .map((c, commandIndex) => ({ c, commandIndex }))
        // A group is one row, its head's; the members are listed inside it, folded (GitHub issue #1177). A member whose head is gone stays a row of its own.
        .filter(({ c }) => groupKeyOf(c) === undefined || isGroupHead(c) || !headKeys.has(groupKeyOf(c)))
        .filter(({ c }) => matchesFilter(c) || groupMembersOf(commands, c).some(matchesFilter))
        .map(({ c, commandIndex }) => rowOf(c, commandIndex))
        .reverse();
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [commands, nodeById, multiFloor, splitCtx, entityFilter, nameAt, namesOf],
  );
  const [expanded, setExpanded] = useState<ReadonlySet<number>>(new Set());
  const toggleExpanded = (index: number) => setExpanded((prev) => {
    const next = new Set(prev);
    if (!next.delete(index)) next.add(index);
    return next;
  });

  // Blast-radius preview (GitHub issue #547 second follow-up) — every command index the currently
  // hovered Reset/Delete button would also remove, computed through the exact same functions the
  // click itself uses (`affectedIndicesForReset`/`affectedIndicesForDelete`), so the preview can
  // never show a different set than what actually happens. `null` (not an empty set) when nothing's
  // hovered, so a hovered row with zero OTHER affected rows still renders (it stays red on its own
  // via `commandIndex === hoveredPreview.commandIndex`, handled separately below).
  const previewIndices = useMemo(() => {
    if (hoveredPreview === null) return null;
    const indices = hoveredPreview.kind === "reset"
      ? affectedIndicesForReset(commands, hoveredPreview.commandIndex)
      : affectedIndicesForDelete(commands, hoveredPreview.commandIndex);
    return indices ?? null;
  }, [commands, hoveredPreview]);

  const hoverBubble = (bubble: PostEditEntityBubble) => {
    if (bubble.highlight) setPostEditHoveredEntity(bubble.highlight);
  };
  const clearHover = () => setPostEditHoveredEntity(null);
  const clickBubble = (bubble: PostEditEntityBubble) => {
    if (bubble.highlight?.kind === "point") navigateToFloor(bubble.highlight.level ?? 0);
  };

  /** One row of the list. A nested row (a member of a group) is the full row too, with Reset and Delete off: it is managed through its head. */
  const renderRow = (row: ReturnType<typeof rowOf>, nested: boolean, last = false): React.ReactNode => {
    const isDeletePreviewed = previewIndices !== null
      && (row.commandIndex === hoveredPreview!.commandIndex || previewIndices.has(row.commandIndex));
    const rowStyle = isDeletePreviewed
      ? styles.rowDeletePreview
      : row.entityId !== undefined && row.entityId === hoveredEntityId
        ? styles.rowEntityHighlight
        : undefined;
    const command = commands[row.commandIndex];
    const members = nested ? [] : groupMembersOf(commands, command);
    const isOpen = expanded.has(row.commandIndex);
    const lockedTitle = m["post_edit.changes_nested_locked"]();
    return (
      <ListCell
        key={row.commandIndex}
        style={nested ? { ...rowStyle, ...styles.nestedCell, ...(last ? { borderBottom: "none" } : {}) } : rowStyle}
        onMouseEnter={row.rowHighlight ? () => setPostEditHoveredEntity(row.rowHighlight!) : undefined}
        onMouseLeave={clearHover}
        title={row.action}
        titleAddon={row.warning ? <WarningIcon title={row.warning} /> : undefined}
        badge={row.entityId !== undefined && (
          <ToolTooltip title={m["post_edit.changes_id_bubble_primary"]()}>
            <IdBubble
              id={row.entityId}
              interactive
              className="hoverable"
              onMouseEnter={() => setHoveredEntityId(row.entityId!)}
              onMouseLeave={() => setHoveredEntityId(null)}
              onClick={() => setEntityFilter(row.entityId!)}
            />
          </ToolTooltip>
        )}
        details={(
          <div style={styles.detailsFlow}>
            {row.name !== undefined && (
              <ToolTooltip title={m["post_edit.changes_name_bubble_primary"]()}>
                <Bubble variant="success" interactive className="hoverable" style={styles.nameBubble} onClick={() => setEntityFilter(row.name!)}>{row.name}</Bubble>
              </ToolTooltip>
            )}
            <EntityBubbleRow
              bubbles={row.bubbles}
              arrow={row.showArrow ? row.arrow : undefined}
              onBubbleEnter={hoverBubble}
              onBubbleLeave={() => (row.rowHighlight ? setPostEditHoveredEntity(row.rowHighlight) : clearHover())}
              onBubbleClick={clickBubble}
            />
          </div>
        )}
        actions={(
          <>
            <ListCellAction
              title={nested ? lockedTitle : m["post_edit.changes_reset_title"]()}
              disabled={nested}
              onAction={() => setPendingRowAction({ kind: "reset", commandIndex: row.commandIndex })}
              onMouseEnter={nested ? undefined : () => setHoveredPreview({ kind: "reset", commandIndex: row.commandIndex })}
              onMouseLeave={() => setHoveredPreview(null)}
            >
              <RotateCcw size={ROW_ACTION_ICON_SIZE} />
            </ListCellAction>
            <ListCellAction
              action="delete"
              title={nested ? lockedTitle : m["post_edit.changes_delete_title"]()}
              disabled={nested}
              danger
              onAction={() => setPendingRowAction({ kind: "delete", commandIndex: row.commandIndex, cascade: row.cascade })}
              onMouseEnter={nested ? undefined : () => setHoveredPreview({ kind: "delete", commandIndex: row.commandIndex })}
              onMouseLeave={() => setHoveredPreview(null)}
            />
          </>
        )}
      >
        {members.length > 0 && (
          <>
            <button type="button" className="hoverable" style={styles.nestedToggle} onClick={() => toggleExpanded(row.commandIndex)}>
              {isOpen ? <ChevronDown size={ROW_ACTION_ICON_SIZE} /> : <ChevronRight size={ROW_ACTION_ICON_SIZE} />}
              {m["post_edit.changes_related"]({ count: members.length })}
            </button>
            {isOpen && members.map((member, i) => renderRow(rowOf(member, commands.indexOf(member)), true, i === members.length - 1))}
          </>
        )}
      </ListCell>
    );
  };

  return (
    <SidePanel title={m["post_edit.changes_title"]()}>
      <div style={styles.filterRow}>
        <SearchInput
          name="post-edit-entity-filter"
          value={entityFilter ?? ""}
          onValueChange={(value) => setEntityFilter(value.trim() === "" ? null : value.trim())}
          placeholder={m["post_edit.changes_filter_placeholder"]()}
          layoutStyle={styles.filterBox}
        />
      </div>
      {entityFilter !== null && rows.length === 0 ? (
        <div style={styles.empty}>{m["post_edit.changes_filter_empty"]({ id: entityFilter })}</div>
      ) : commands.length === 0 ? (
        <div style={styles.empty}>{m["post_edit.changes_empty"]()}</div>
      ) : rows.length === 0 ? (
        <div style={styles.empty}>{m["post_edit.changes_filter_empty"]({ id: entityFilter ?? "" })}</div>
      ) : (
        <div style={styles.list}>
          {rows.map((row) => renderRow(row, false))}
        </div>
      )}
      {commands.length > 0 && (
        <div style={styles.footer}>
          <Tooltip block content={m["post_edit.changes_compact_title"]()}>
            <Button variant="secondary" layoutStyle={{ width: "100%" }} onClick={() => setPendingRowAction({ kind: "compact" })}>
              {m["post_edit.changes_compact_button"]()}
            </Button>
          </Tooltip>
        </div>
      )}
      {pendingRowAction && (
        <ConfirmModal
          message={pendingRowAction.kind === "reset"
            ? m["post_edit.confirm_changes_reset"]()
            : pendingRowAction.kind === "compact"
              ? m["post_edit.confirm_changes_compact"]()
              : pendingRowAction.cascade
                ? m["post_edit.confirm_changes_delete_cascade"]()
                : m["post_edit.confirm_changes_delete"]()}
          onConfirm={() => {
            if (pendingRowAction.kind === "reset") resetPostEditCommand(pendingRowAction.commandIndex);
            else if (pendingRowAction.kind === "delete") deletePostEditCommand(pendingRowAction.commandIndex);
            else compactPostEditLog();
            setPendingRowAction(null);
          }}
          onCancel={() => setPendingRowAction(null)}
        />
      )}
    </SidePanel>
  );
}

const styles: Record<string, React.CSSProperties> = {
  // The head cell already pads the right edge: a nested cell keeps the left inset only.
  nestedCell: { paddingRight: 0 },
  // Name and coordinates share lines: the coordinates (a link as a whole) drop below the name when they do not fit, a long name wraps itself.
  detailsFlow: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: spacing.itemGap / 2, minWidth: 0, flex: 1 },
  nameBubble: { whiteSpace: "normal", overflowWrap: "anywhere", maxWidth: "100%" },
  nestedToggle: { ...typography.body, display: "flex", alignItems: "center", gap: spacing.itemGap, background: "none", border: "none", padding: 0, cursor: "pointer", color: ui.text.secondary, alignSelf: "flex-start" },
  filterRow: {
    position: "sticky",
    top: 0,
    zIndex: 1,
    display: "flex",
    alignItems: "center",
    padding: `6px ${spacing.rowGap}px`,
    borderBottom: `1px solid ${ui.border.default}`,
    background: ui.bg.panel,
    flexShrink: 0,
  },
  filterBox: {
    flex: 1,
    minWidth: 0,
  },
  list: {
    display: "flex",
    flexDirection: "column",
  },
  // Manual "Compact log" action (GitHub issue #548) — pinned below the scrollable row list, sticky
  // to the panel's own bottom edge like `filterRow` is sticky to its top, so it stays reachable
  // regardless of how long the log is.
  footer: {
    position: "sticky",
    bottom: 0,
    padding: `${spacing.itemGap}px ${spacing.rowGap}px`,
    borderTop: `1px solid ${ui.border.default}`,
    background: ui.bg.panel,
    flexShrink: 0,
  },
  // GitHub issue #573: every OTHER row sharing the currently-hovered id bubble's entity id — same
  // generic hover background other panels use (`NestedStrategyPanel`/quality canvas), not a
  // dedicated hue, since this is "related row" not a semantic (error/warning/info) state.
  rowEntityHighlight: {
    background: ui.bg.hover,
  },
  // GitHub issue #547 second follow-up: every row a hovered Reset/Delete button would remove (the
  // hovered row itself included) — same semantic-error red pairing `ui.bg.error`/`ui.text.error`
  // other panels use for a destructive-outcome preview, distinct from both `rowEntityHighlight`'s
  // neutral tint and the point bubbles' own cyan.
  rowDeletePreview: {
    background: ui.bg.error,
  },
  empty: {
    ...muted(typography.body),
    padding: spacing.groupGap,
  },
};
