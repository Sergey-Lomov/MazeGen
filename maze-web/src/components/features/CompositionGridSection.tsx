import type { CSSProperties, ReactNode } from "react";
import { Eye, EyeOff, File as SheetIcon, Link, Map as MapIcon } from "lucide-react";
import { useMazeStore } from "../../store/mazeStore";
import { Stack } from "../Layout";
import { ToolIconButton } from "../ToolIconButton";
import { ListCellAction } from "../ListCell";
import { getSheetBox } from "../../pixi/viewportScaleBridge";
import { FRAME_ANCHORS, gridOriginOf, SNAP_KINDS, type FrameAnchor, type SnapKind } from "../../composition/compositionGrid";
import { MAZE_AREA_TYPE_ID } from "../../composition/mazeAreaData";
import { bottomGridElement } from "../../composition/gridData";
import { gridOriginByArea, gridOriginBySheet } from "../../composition/gridOffsets";
import { sharedStyles } from "../../styles/shared";
import { indent, spacing } from "../../styles/theme";
import { TILE_SIZE } from "../../domain/constants";
import * as m from "~/paraglide/messages";

const ICON_SIZE = 20;
const FLAT_ICON_SIZE = 16;

/** The card's own icons: lucide's 24 grid and 2 wide round stroke, with a filled dot marking the point the icon is about. */
function Glyph({ children, size = ICON_SIZE }: { children: ReactNode; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {children}
    </svg>
  );
}

const Dot = ({ x, y }: { x: number; y: number }) => <circle cx={x} cy={y} r="2.5" fill="currentColor" />;

const SNAP_ICON_SIZE = 24;

const dot = (x: number, y: number) => <circle cx={x} cy={y} r="2" fill="currentColor" stroke="none" />;

/** The pictogram of each snap target on its toggle button, with a dot at the point it snaps to: the centre of a cell (a big cell
 *  whose sides run a little past its corners), the crossing of two sides (a node), the middle of a side. */
const SNAP_ICONS: Record<SnapKind, ReactNode> = {
  cell_center: <Glyph size={SNAP_ICON_SIZE}><path d="M6 2V22M18 2V22M2 6H22M2 18H22" />{dot(12, 12)}</Glyph>,
  node: <Glyph size={SNAP_ICON_SIZE}><path d="M12 2V22M2 12H22" />{dot(12, 12)}</Glyph>,
  side_center: <Glyph size={SNAP_ICON_SIZE}><path d="M12 2V22" />{dot(12, 12)}</Glyph>,
};

/** A square with a dot at the anchor's point of the frame. */
function AnchorGlyph({ anchor }: { anchor: FrameAnchor }) {
  const x = anchor.endsWith("left") ? 4 : anchor.endsWith("right") ? 20 : 12;
  const y = anchor.startsWith("top") ? 4 : anchor.startsWith("bottom") ? 20 : 12;
  return (
    <Glyph>
      <rect x="4" y="4" width="16" height="16" rx="2" />
      <Dot x={x} y={y} />
    </Glyph>
  );
}

/** The snapping and anchor sections of the Compositions card (GitHub issues #1104, #1120). Snapping has in its header, whether the control grid is shown, whether it
 *  follows the grid element, and the two buttons that align the grid's origin to the sheet or to the selected maze area (the only
 *  ways to set it), and below it which targets dragging snaps to. The anchor section, a section of its own, picks the point of an
 *  element's frame that snaps. */
export function CompositionGridSection() {
  const snap = useMazeStore((s) => s.compositionSnap);
  const controlGrid = useMazeStore((s) => s.compositionControlGrid);
  const setControlGrid = useMazeStore((s) => s.setCompositionControlGrid);
  const gridSync = useMazeStore((s) => s.compositionGridSync);
  const setGridSync = useMazeStore((s) => s.setCompositionGridSync);
  const setSnap = useMazeStore((s) => s.setCompositionSnap);
  const setGrid = useMazeStore((s) => s.setCompositionGrid);
  const elements = useMazeStore((s) => s.compositions.find((c) => c.id === s.activeCompositionId)?.elements);
  // The grid belongs to the composition, which auto compositions own.
  const autoLocked = useMazeStore((s) => s.autoCompositions);
  // While the control grid follows a grid element its own origin is not used: it is set on the element.
  const followsGridElement = gridSync && !!bottomGridElement(elements ?? []);
  const gridLocked = autoLocked || followsGridElement;
  // Why the align buttons cannot be used, said in their tooltips.
  const lockReason = autoLocked ? m["composition.auto_locked_tip"]() : followsGridElement ? m["composition.grid.align_synced_hint"]() : undefined;
  const fieldConfig = useMazeStore((s) => s.activeFieldConfig);
  const selectedId = useMazeStore((s) => s.selectedCompositionElementId);
  const selectedArea = (elements ?? []).find((e) => e.type === MAZE_AREA_TYPE_ID && e.id === selectedId);

  // One shot: the grid moves the least that makes its cells line up with the sheet.
  const alignToSheet = () => {
    const sheet = getSheetBox();
    const state = useMazeStore.getState();
    const offset = gridOriginBySheet(sheet, fieldConfig, gridOriginOf(state.compositions.find((c) => c.id === state.activeCompositionId)));
    if (offset) setGrid({ offset });
  };
  // The grid's cell (0, 0) lands on the area's cell (0, 0): the area draws its floor's cells moved by its offset.
  const alignToArea = () => {
    if (selectedArea) setGrid({ offset: gridOriginByArea(selectedArea) });
  };

  const toggleKind = (kind: SnapKind, on: boolean) => {
    setSnap({ kinds: on ? SNAP_KINDS.filter((k) => k === kind || snap.kinds.includes(k)) : snap.kinds.filter((k) => k !== kind) });
  };

  return (
    <>
    <Stack gap="itemGap">
      <div style={styles.header}>
        <div style={sharedStyles.sectionHeader}>{m["composition.grid.title"]()}</div>
        <div style={styles.actions} data-testid="composition-grid-actions">
          <ListCellAction title={m["composition.grid.control"]()} onAction={() => setControlGrid(!controlGrid)}>
            {controlGrid ? <Eye size={FLAT_ICON_SIZE} /> : <EyeOff size={FLAT_ICON_SIZE} />}
          </ListCellAction>
          <ListCellAction title={m["composition.grid.sync"]()} selected={gridSync} onAction={() => setGridSync(!gridSync)}>
            <Link size={FLAT_ICON_SIZE} />
          </ListCellAction>
          <ListCellAction title={m["composition.grid.align_sheet"]()} description={lockReason} disabled={gridLocked} onAction={alignToSheet}>
            <SheetIcon size={FLAT_ICON_SIZE} />
          </ListCellAction>
          <ListCellAction
            title={m["composition.grid.align_area"]()}
            description={lockReason ?? (selectedArea ? undefined : m["composition.grid.align_area_hint"]())}
            disabled={gridLocked || !selectedArea}
            onAction={alignToArea}
          >
            <MapIcon size={FLAT_ICON_SIZE} />
          </ListCellAction>
        </div>
      </div>
      <div style={styles.iconRow} data-testid="composition-grid-toggles">
        {SNAP_KINDS.map((kind) => (
          <ToolIconButton key={kind} selected={snap.kinds.includes(kind)} title={m[`composition.grid.snap_${kind}`]()} onClick={() => toggleKind(kind, !snap.kinds.includes(kind))}>
            {SNAP_ICONS[kind]}
          </ToolIconButton>
        ))}
      </div>
    </Stack>
    <Stack gap="itemGap">
      <div style={styles.header}>
        <div style={sharedStyles.sectionHeader}>{m["composition.grid.anchor"]()}</div>
      </div>
      <div style={styles.anchors} data-testid="composition-grid-anchors">
        {FRAME_ANCHORS.map((anchor) => (
          <ToolIconButton key={anchor} selected={snap.anchor === anchor} title={m[`composition.grid.anchor.${anchor}`]()} onClick={() => setSnap({ anchor })}>
            <AnchorGlyph anchor={anchor} />
          </ToolIconButton>
        ))}
      </div>
    </Stack>
    </>
  );
}

const styles: Record<string, CSSProperties> = {
  header: { display: "flex", alignItems: "center", gap: spacing.itemGap, marginTop: spacing.groupGap },
  actions: { display: "flex", alignItems: "center", gap: spacing.itemGap, marginLeft: "auto" },
  iconRow: { display: "flex", flexWrap: "wrap", gap: spacing.itemGap, paddingLeft: indent.tree },
  anchors: { display: "grid", gridTemplateColumns: `repeat(3, ${TILE_SIZE + 4}px)`, gap: spacing.itemGap, paddingLeft: indent.tree },
};
