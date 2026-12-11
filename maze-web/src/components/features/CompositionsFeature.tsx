import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Circle, Grid3x3, Image as ImageIcon, Map as MapIcon, MousePointer2, Route, Slash, Spline, Square, Type } from "lucide-react";
import { useMazeStore } from "../../store/mazeStore";
import { Button } from "../Button";
import { ToggleRow } from "../ToggleRow";
import { ConfirmModal } from "../ConfirmModal";
import { Stack } from "../Layout";
import { ToolIconButton } from "../ToolIconButton";
import { hasOpenModal } from "../Modal";
import { isTypingTarget } from "../../pixi/domUtils";
import { claimEscape, escapePriority } from "../../keyboard/escapeResponder";
import { placeCompositionElement } from "../../pixi/imageExport/compositionPlacement";
import { AutoCompositionsInfoModal } from "./CompositionModals";
import { CompositionPanel } from "./CompositionPanel";
import { CompositionEditHost } from "./CompositionElementEditPanel";
import { CompositionsPanel } from "./CompositionsPanel";
import { CompositionGridSection } from "./CompositionGridSection";
import { PaperLayoutToggle } from "./PaperLayoutToggle";
import { CompositionWarningsCardSection } from "./CompositionWarningsCardSection";
import { MazeAreaDialog } from "./MazeAreaDialog";
import { ImageSourceDialog } from "./ImageSourceDialog";
import { ELEMENT_TYPES } from "../../composition/elementTypes";
import { SELECT_SHORTCUT, elementForShortcut, elementShortcut } from "../../composition/elementShortcuts";
import { autoFloorRefs } from "../../composition/mazeArea";
import { matchesAutoCompositions } from "../../composition/floorCompositions";
import { MAZE_AREA_TYPE_ID } from "../../composition/mazeAreaData";
import { compactProblem } from "../../composition/compactComposition";
import { compositionElementBox } from "../../pixi/imageExport/compositionPlacement";
import { compositionPaperLayoutOn, paperLayoutWorldGeometry } from "../../pixi/paperLayoutGeometry";
import { getSheetBox } from "../../pixi/viewportScaleBridge";
import { IMAGE_TYPE_ID, defaultImageData } from "../../composition/imageData";
import { indent, spacing, typography, ui } from "../../styles/theme";
import * as m from "~/paraglide/messages";

const ICON_SIZE = 20;

/** Props of the card's own svg icons: lucide's 24 grid and 2 wide round stroke, so they sit with the lucide ones. */
const SVG_ICON_PROPS = {
  width: ICON_SIZE,
  height: ICON_SIZE,
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 2,
  strokeLinecap: "round",
  strokeLinejoin: "round",
  "aria-hidden": true,
} as const;

/** A hexagon inside a dashed circle: the regular polygon is the one that fits a circle. */
function RegularPolygonIcon() {
  return (
    <svg {...SVG_ICON_PROPS}>
      <circle cx="12" cy="12" r="11" strokeDasharray="2.2 2.7" />
      <path d="M12 4.6L18.4 15.7H5.6Z" />
    </svg>
  );
}

/** The field editor's free polygon (`primitiveIcon("polygon")`) in lucide's stroke. */
function PolygonIcon() {
  return (
    <svg {...SVG_ICON_PROPS}>
      <path d="M4.3 17.3L7.2 4.8L18.7 3.4L20.6 16.3L12.5 20.6Z" />
    </svg>
  );
}

/** The pictogram of each element type on its add button. */
const ELEMENT_ICONS: Record<string, ReactNode> = {
  text: <Type size={ICON_SIZE} />,
  line: <Slash size={ICON_SIZE} />,
  curve: <Spline size={ICON_SIZE} />,
  circle: <Circle size={ICON_SIZE} />,
  rectangle: <Square size={ICON_SIZE} />,
  regular_polygon: <RegularPolygonIcon />,
  polygon: <PolygonIcon />,
  image: <ImageIcon size={ICON_SIZE} />,
  walkthrough: <Route size={ICON_SIZE} />,
  grid: <Grid3x3 size={ICON_SIZE} />,
  maze_area: <MapIcon size={ICON_SIZE} />,
};

/** The Compositions card (GitHub issue #1120): the composition panels, the automatic compositions, the add buttons of the elements,
 *  the grid and snapping settings and the warnings of the active composition. The composition is drawn on the canvas here and on the
 *  Image Export card, and edited only here. */
export function CompositionsFeature() {
  const compositionPanelOpen = useMazeStore((s) => s.compositionPanelOpen);
  const setCompositionPanelOpen = useMazeStore((s) => s.setCompositionPanelOpen);
  const [compositionsPanelOpen, setCompositionsPanelOpen] = useState(false);
  const autoCompositions = useMazeStore((s) => s.autoCompositions);
  const setAutoCompositions = useMazeStore((s) => s.setAutoCompositions);
  const tool = useMazeStore((s) => s.compositionTool);
  const setTool = useMazeStore((s) => s.setCompositionTool);
  const placement = useMazeStore((s) => s.compositionPlacement);
  const setPlacement = useMazeStore((s) => s.setCompositionPlacement);
  const hasSelection = useMazeStore((s) => s.selectedCompositionElementId !== null);
  const [pendingRemoveId, setPendingRemoveId] = useState<string | null>(null);
  const imageCount = useMazeStore((s) => s.compositions.find((c) => c.id === s.activeCompositionId)?.elements.filter((e) => e.type === IMAGE_TYPE_ID).length ?? 0);
  const [autoInfoOpen, setAutoInfoOpen] = useState(false);
  const [autoConfirmOpen, setAutoConfirmOpen] = useState(false);

  // Auto compositions cannot be edited: the picked tool is dropped and the composition list closes when it is turned on.
  useEffect(() => {
    if (!autoCompositions) return;
    setTool(null);
    setCompositionsPanelOpen(false);
  }, [autoCompositions, setTool]);

  // A tool picked or a placement awaiting its dialog does not outlive the card.
  useEffect(() => () => {
    setTool(null);
    setPlacement(null);
  }, [setTool, setPlacement]);

  // Escape first drops the picked tool, then the selection (and with it the frame on the canvas); only the next one reaches the
  // side panels. The claim outranks the panels' own (`escapePriority.panel`) and exists only while there is something to drop.
  const select = useMazeStore((s) => s.selectCompositionElement);
  const addRowRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (tool === null && !hasSelection) return;
    return claimEscape(() => {
      if (tool !== null) {
        setTool(null);
        // The tool's button keeps the focus ring after the key press: the key is not a click on it.
        if (addRowRef.current?.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
      } else select(null);
      return true;
    }, escapePriority.transient);
  }, [tool, hasSelection, select, setTool]);

  // The element tools have hotkeys (`elementShortcut`), as the field editor's tools do: the key picks the tool, or drops it when it is
  // already picked. Not while a text field or a dialog has focus, with a modifier held, or while a placement awaits its dialog.
  useEffect(() => {
    if (autoCompositions) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || e.repeat || isTypingTarget(e.target) || hasOpenModal()) return;
      const typeId = elementForShortcut(e.code);
      const state = useMazeStore.getState();
      if (typeId === undefined || state.compositionPlacement !== null) return;
      e.preventDefault();
      setTool(state.compositionTool === typeId ? null : typeId);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [autoCompositions, setTool]);

  // Delete asks to remove the selected element (not while a text field or a dialog has focus), whether or not the element list is open.
  const selectedId = useMazeStore((s) => s.selectedCompositionElementId);
  useEffect(() => {
    if (selectedId === null || tool !== null) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code !== "Delete" || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || isTypingTarget(e.target) || hasOpenModal()) return;
      const state = useMazeStore.getState();
      const element = state.compositions.find((c) => c.id === state.activeCompositionId)?.elements.find((x) => x.id === selectedId);
      if (!element || element.locked || state.editingCompositionElementId !== null) return;
      e.preventDefault();
      setPendingRemoveId(selectedId);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selectedId, tool]);

  // Turning auto compositions on replaces the compositions: the user is asked first unless they already are the floors' ones.
  function requestAutoCompositions(on: boolean) {
    const state = useMazeStore.getState();
    if (on && !matchesAutoCompositions(state, autoFloorRefs(state))) setAutoConfirmOpen(true);
    else setAutoCompositions(on);
  }

  const showPaperLayout = useMazeStore((s) => s.showCompositionPaperLayout);
  const setShowPaperLayout = useMazeStore((s) => s.setShowCompositionPaperLayout);
  const lockedTip = autoCompositions ? m["composition.auto_locked_tip"]() : undefined;

  // Compact composition (GitHub issue #1122): enabled while the active composition holds at least two maze areas to arrange.
  const compactProblemOf = useMazeStore((s) => compactProblem(s.compositions.find((c) => c.id === s.activeCompositionId)?.elements ?? []));
  const compactTip = autoCompositions ? m["composition.auto_locked_tip"]()
    : compactProblemOf === "no_faces" ? m["composition.compact_no_faces_tip"]()
    : m["composition.compact_tip"]();
  const compactFaces = () => {
    const state = useMazeStore.getState();
    // With the paper layout shown, the areas are fitted to its printable area (the sheet less the margins), centred on the sheet.
    const geometry = compositionPaperLayoutOn(state) ? paperLayoutWorldGeometry(state.activeFieldConfig, state.pngExportSettings.print) : null;
    const printableWidth = geometry ? geometry.sheetWidth - 2 * geometry.marginHorizontal : 0;
    const printableHeight = geometry ? geometry.sheetHeight - 2 * geometry.marginVertical : 0;
    if (geometry && printableWidth > 0 && printableHeight > 0) {
      state.compactCompositionFaces({ aspect: printableWidth / printableHeight, centre: { x: 0, y: 0 } }, compositionElementBox);
      return;
    }
    const sheet = getSheetBox();
    const height = sheet ? sheet.maxY - sheet.minY : 0;
    state.compactCompositionFaces({ aspect: sheet && height > 0 ? (sheet.maxX - sheet.minX) / height : 1 }, compositionElementBox);
  };

  const pendingRemove = useMazeStore((st) => st.compositions.find((c) => c.id === st.activeCompositionId)?.elements.find((e) => e.id === pendingRemoveId));
  const removeElement = useMazeStore((s) => s.removeCompositionElement);

  return (
    <Stack gap="itemGap">
      <CompositionWarningsCardSection />

      <ToggleRow
        label={m["composition.auto_label"]()}
        checked={autoCompositions}
        onChange={requestAutoCompositions}
        info={() => setAutoInfoOpen(true)}
      />

      <span style={styles.sectionLabel}>{m["compositions.add_section"]()}</span>
      <div ref={addRowRef} style={styles.iconRow} data-testid="composition-add-row">
        <ToolIconButton selected={tool === null} title={m["composition.tool_select"]()} shortcut={[SELECT_SHORTCUT]} description={lockedTip} disabled={autoCompositions} onClick={() => setTool(null)}>
          <MousePointer2 size={20} />
        </ToolIconButton>
        {ELEMENT_TYPES.map((type) => (
          <ToolIconButton
            key={type.id}
            selected={tool === type.id}
            title={type.id === MAZE_AREA_TYPE_ID ? m["composition.add_area"]() : type.label()}
            shortcut={elementShortcut(type.id)?.split("")}
            description={lockedTip}
            disabled={autoCompositions}
            onClick={() => setTool(tool === type.id ? null : type.id)}
            onDoubleClick={() => setTool(type.id, true)}
          >
            {ELEMENT_ICONS[type.id]}
          </ToolIconButton>
        ))}
      </div>

      <CompositionGridSection />

      <div style={styles.separator} />

      <Button
        variant="secondary"
        layoutStyle={{ width: "100%" }}
        disabled={autoCompositions}
        title={lockedTip}
        onClick={() => setCompositionPanelOpen(true)}
      >
        {m["composition.title"]()}
      </Button>
      <Button
        variant="secondary"
        layoutStyle={{ width: "100%" }}
        disabled={autoCompositions}
        title={lockedTip}
        onClick={() => setCompositionsPanelOpen(true)}
      >
        {m["composition.compositions_title"]()}
      </Button>

      <Button
        variant="secondary"
        layoutStyle={{ width: "100%" }}
        disabled={autoCompositions || compactProblemOf !== null}
        title={compactTip}
        onClick={compactFaces}
      >
        {m["composition.compact"]()}
      </Button>

      <PaperLayoutToggle
        currentConfig={() => useMazeStore.getState().activeFieldConfig}
        show={showPaperLayout}
        setShow={setShowPaperLayout}
        disabled={autoCompositions}
        disabledHint={lockedTip}
        layoutStyle={{ width: "100%" }}
      />

      {autoInfoOpen && <AutoCompositionsInfoModal onClose={() => setAutoInfoOpen(false)} />}
      {autoConfirmOpen && (
        <ConfirmModal
          message={m["composition.confirm_auto_on"]()}
          onConfirm={() => {
            setAutoConfirmOpen(false);
            setAutoCompositions(true);
          }}
          onCancel={() => setAutoConfirmOpen(false)}
        />
      )}
      {placement?.tool === IMAGE_TYPE_ID && (
        <ImageSourceDialog
          onClose={() => setPlacement(null)}
          onConfirm={(url, natural) => {
            setPlacement(null);
            placeCompositionElement(IMAGE_TYPE_ID, placement, { data: defaultImageData(imageCount + 1, url, natural ?? undefined) });
          }}
        />
      )}
      {placement?.tool === MAZE_AREA_TYPE_ID && <MazeAreaDialog at={placement} onClose={() => setPlacement(null)} />}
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

      {compositionPanelOpen && <CompositionPanel />}
      <CompositionEditHost />
      {compositionsPanelOpen && <CompositionsPanel onClose={() => setCompositionsPanelOpen(false)} />}
    </Stack>
  );
}

const styles: Record<string, CSSProperties> = {
  sectionLabel: { ...typography.body, marginTop: spacing.groupGap },
  separator: { borderTop: `1px solid ${ui.border.default}`, marginTop: spacing.itemGap, marginBottom: spacing.itemGap },
  iconRow: { display: "flex", flexWrap: "wrap", gap: spacing.itemGap, paddingLeft: indent.tree },
};
