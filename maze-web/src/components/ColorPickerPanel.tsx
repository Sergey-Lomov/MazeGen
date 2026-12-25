import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Pipette } from "lucide-react";
import { SidePanel } from "./SidePanel";
import { Button } from "./Button";
import { TextFieldRow } from "./TextFieldRow";
import { SectionHeader } from "./SectionHeader";
import { ColorEyedropperOverlay } from "./ColorEyedropperOverlay";
import { ui, radius, typography, spacing, font, indent } from "../styles/theme";
import { HEX_COLOR_RE, colorToHex, hexToColor } from "./colorFormat";
import { AlphaEditor } from "./AlphaEditor";
import { colorWithAlphaBackground, colorWithAlphaLabel } from "./alphaSwatch";
import { RgbModelEditor } from "./RgbModelEditor";
import { HslModelEditor } from "./HslModelEditor";
import { OklchModelEditor } from "./OklchModelEditor";
import { ToolsSection } from "./ToolsSection";
import { Tooltip } from "./Tooltip";
import { FlatIconButton } from "./FlatIconButton";
import { pushRecentColor, subscribe, getSnapshot, getServerSnapshot } from "./recentColorsStore";
import { useMazeStore } from "../store/mazeStore";
import { overrideActiveProfileColor, selectActiveProfileColors, type ColorField, type ProfileColorsState, type ProjectColorEntry } from "../pixi/selectors/projectColorsSelector";
import { computeActiveModeWarnings } from "../pixi/selectors/activeModeWarnings";
import { PickerWarningsSection } from "./PickerWarningsSection";
import type { MazeState } from "../store/storeTypes";
import { selectOpenRenderModeSettings } from "../store/sidePanelSelectors";
import * as m from "~/paraglide/messages";
import type React from "react";

/** Color models the picker can drive. `rgb` ships in #500, `hsl` in #501, `oklch` in #502; later
 *  sub-issues add more. */
type ColorModel = "rgb" | "hsl" | "oklch";

/** Key of the synthetic "Default" row — never matches a registry field. */
const DEFAULT_ROW_KEY = "default";

const MODELS: { key: ColorModel; label: () => string }[] = [
  { key: "rgb", label: () => m["color_picker.model.rgb"]() },
  { key: "hsl", label: () => m["color_picker.model.hsl"]() },
  { key: "oklch", label: () => m["color_picker.model.oklch"]() },
];

interface Props {
  /** Color the swatch currently holds, used to seed the working color on open. */
  color: number;
  /** Opacity of the color, 0 to 1. Present only for a color that has one (a composition element's): the picker then shows an
   *  opacity row, and `onApply` / `onPreview` carry the working opacity as their second argument. Absent, the picker has no
   *  opacity and passes `1`. */
  alpha?: number;
  /** Commit handler — called once with the working color (and opacity) when the user hits "Apply". */
  onApply: (color: number, alpha: number) => void;
  /** Dismiss handler — called on "Cancel", the header close button, or Escape. */
  onClose: () => void;
  /** Live-preview handler (GitHub issue #513). Called with the working color on every change while
   *  the picker is open, so the canvas can render the color in context as the user drags. On
   *  Cancel / header close / Escape it is called once more with the original `color` to restore the
   *  pre-open state; Apply leaves the last previewed color in place. Optional — a swatch whose
   *  `onChange` is cheap and side-effect-free can let `ColorSwatch` default it to `onChange`, but a
   *  call site whose `onChange` marks the maze dirty or pushes a history entry must pass a lighter
   *  handler here that only updates the render. A handler that is expensive per call should
   *  throttle itself. */
  onPreview?: (color: number, alpha: number) => void;
  /** Called once when the user cancels (Cancel button, header close, or Escape) — after the
   *  restoring `onPreview` call, before `onClose` (GitHub issue #666). Lets the call site undo any
   *  side effect that a mid-session preview/commit tick had beyond the color value itself — e.g.
   *  re-enabling a field's incoming link that a preview tick disabled as an override, since a
   *  cancelled edit shouldn't leave the link permanently overridden. Optional — only linked call
   *  sites need it. */
  onCancel?: () => void;
  /** "Priority" project colors (GitHub issue #503) pinned to the top of the "Project colors"
   *  section, in the given order — sibling colors that matter for the decision the picker was
   *  opened for. May be empty / omitted. */
  priorityColors?: ProjectColorEntry[];
  /** This field's factory default (GitHub issue #503). When set, the picker prepends it as the
   *  first row of the "Project colors" priority group under a generic "Default" label — always
   *  unique, so it is never de-duplicated against the profile rows below. */
  defaultColor?: number;
  /** The edited project-color field (GitHub issues #503, #717) — its name is the panel header, its
   *  `key` drops the field's own row from the "Project colors" list, picks the export warnings that
   *  concern it, and routes the live warning preview. Omit for a color that is not a registry field. */
  field?: ColorField;
  /** Header text for a color that has no registry `field`. */
  fallbackName?: string;
}

/** Shell of the custom color picker (GitHub issue #499, sub-issue of #498). Opens as a `SidePanel`
 *  overlay covering whatever panel is currently docked beside the canvas, seeded with the swatch's
 *  color. Holds a working color in local state: a large live preview plus an editable hex field.
 *  "Apply" commits via `onApply` and closes; "Cancel" closes without touching the swatch. Per-model
 *  editing controls (square, hue strip, channel sliders) come in later sub-issues.
 *
 *  Live canvas preview (GitHub issue #513): while open, every working-color change is pushed through
 *  `onPreview` so the canvas renders the color in context; Cancel / header close / Escape push the
 *  original color back before closing, Apply leaves the last preview in place. */
export function ColorPickerPanel({ color, alpha, onApply, onClose, onPreview, onCancel, priorityColors, defaultColor, field, fallbackName }: Props) {
  const hasAlpha = alpha !== undefined;
  const [working, setWorking] = useState(color);
  const [workingAlpha, setWorkingAlpha] = useState(alpha ?? 1);
  // The latest opacity for the handlers below, which run between renders (a slider tick, then a color tick in the same frame).
  const alphaRef = useRef(workingAlpha);
  alphaRef.current = workingAlpha;
  const originalAlpha = useRef(alpha ?? 1).current;
  const [model, setModel] = useState<ColorModel>("rgb");
  const [projectColorsExpanded, setProjectColorsExpanded] = useState(false);
  const [showAllProjectColors, setShowAllProjectColors] = useState(false);
  // Canvas eyedropper (GitHub issue #507) — sampling mode is purely local UI state; the actual
  // pixel read goes through `colorSampleBridge.ts` (the panel has no scene access of its own).
  const [sampling, setSampling] = useState(false);

  // Every color field of the export profile whose settings panel is open beside the canvas
  // (GitHub issue #503). Selected as its raw inputs and rebuilt via `useMemo` — `selectActiveProfileColors`
  // allocates a fresh array (and fresh entry objects) each call, so subscribing to it directly
  // would loop `useSyncExternalStore`.
  const openMode = useMazeStore(selectOpenRenderModeSettings);
  const wallsSettings = useMazeStore((s: MazeState) => s.vectorByWallsSettings);
  const corridorsSettings = useMazeStore((s: MazeState) => s.vectorByCorridorsSettings);
  const nodes = useMazeStore((s: MazeState) => s.nodes);
  const edges = useMazeStore((s: MazeState) => s.edges);
  const floors = useMazeStore((s: MazeState) => s.floors);
  const floorTopology = useMazeStore((s: MazeState) => s.floorTopology);
  const showColorWarnings = useMazeStore((s: MazeState) => s.showColorWarnings);
  const cfg = useMazeStore((s: MazeState) => s.activeFieldConfig);
  const start = useMazeStore((s: MazeState) => s.start);
  const finish = useMazeStore((s: MazeState) => s.finish);
  const progressConditions = useMazeStore((s: MazeState) => s.progressConditions);
  const splitPoints = useMazeStore((s: MazeState) => s.postEditDraftSplitPoints);
  const projectColorGroups = useMemo(() => {
    const all = selectActiveProfileColors({
      openRenderModeSettings: openMode,
      vectorByWallsSettings: wallsSettings,
      vectorByCorridorsSettings: corridorsSettings,
      nodes,
      edges,
      floors,
      floorTopology,
      progressConditions,
    } as ProfileColorsState);
    // Drop the edited field's own row.
    const isSelf = (key: string) => field !== undefined && key === field.key;
    // A priority color naming a field whose settings section is currently hidden (e.g. one-way
    // passage colors when the maze has no one-way passages) must not appear in the picker either
    // (GitHub issue #503 follow-up) — `all` is the active-field set, so drop any priority entry
    // whose field isn't in it.
    const activeKeys = new Set(all.map((e) => e.key));
    const priority = (priorityColors ?? []).filter((e) => !isSelf(e.key) && activeKeys.has(e.key));
    const withDefault = defaultColor !== undefined
      ? [{ key: DEFAULT_ROW_KEY, name: m["color_picker.project_colors_default"](), color: defaultColor }, ...priority]
      : priority;
    return buildProjectColorGroups(withDefault, all.filter((e) => !isSelf(e.key)));
  }, [openMode, wallsSettings, corridorsSettings, nodes, edges, floors, floorTopology, progressConditions, priorityColors, defaultColor, field]);

  const colorWarnings = useMemo(() => {
    if (!showColorWarnings || !field || !openMode) return [];
    const snapshot = { openRenderModeSettings: openMode, vectorByWallsSettings: wallsSettings, vectorByCorridorsSettings: corridorsSettings, nodes, edges, floors, floorTopology, progressConditions, activeFieldConfig: cfg, start, finish } as ProfileColorsState;
    const overridden = overrideActiveProfileColor(snapshot, field.key, working);
    if (!overridden || !cfg) return [];
    const warnings = computeActiveModeWarnings(openMode, overridden as MazeState["vectorByWallsSettings"], { nodes, edges, floors, floorTopology, cfg, start, finish, progress: { conditions: progressConditions, splitPoints } });
    // The preview ran with the working color, so any warning attached to this field is about it.
    return warnings.filter((warning) => warning.fields?.includes(field.key));
  }, [showColorWarnings, field, openMode, wallsSettings, corridorsSettings, nodes, edges, floors, floorTopology, progressConditions, splitPoints, cfg, start, finish, working]);

  /** The color in effect when the picker opened. Captured once — with live preview (#513) the
   *  `color` prop tracks each previewed change (the call site's `onChange` also writes the store),
   *  so it can't be used to restore on Cancel. */
  const originalColor = useRef(color).current;

  // "Recently used" colors (GitHub issue #506) — reactive so a color applied earlier in the same
  // session shows up immediately without reopening the picker.
  const recentColors = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

  // The live preview (#513) can fire once per pointer-move tick while a model slider / 2D area is
  // dragged — far more often than once a frame, and a call site's `onPreview` may re-render a full
  // preview canvas per call. Throttle to one `onPreview` call per animation frame, always with the
  // latest color; `flushPreview` delivers a pending frame synchronously so Cancel / Apply never
  // leave a stale color pending after the picker unmounts. Same pattern as `StepSlider`.
  const onPreviewRef = useRef(onPreview);
  onPreviewRef.current = onPreview;
  const pendingPreview = useRef<{ color: number; alpha: number } | null>(null);
  const previewScheduled = useRef(false);
  const previewRafId = useRef<number | null>(null);

  useEffect(() => () => {
    if (previewRafId.current !== null) cancelAnimationFrame(previewRafId.current);
  }, []);

  function flushPreview() {
    previewScheduled.current = false;
    if (previewRafId.current !== null) {
      cancelAnimationFrame(previewRafId.current);
      previewRafId.current = null;
    }
    if (pendingPreview.current !== null) {
      const { color: previewColor, alpha: previewAlpha } = pendingPreview.current;
      // A color with no opacity keeps the one-argument call its handlers were written for.
      if (hasAlpha) onPreviewRef.current?.(previewColor, previewAlpha);
      else (onPreviewRef.current as ((color: number) => void) | undefined)?.(previewColor);
      pendingPreview.current = null;
    }
  }

  /** Queue a live-canvas preview of the working color, coalesced to one call per animation frame. */
  function preview(next: number, nextAlpha = alphaRef.current) {
    if (!onPreviewRef.current) return;
    pendingPreview.current = { color: next, alpha: nextAlpha };
    if (previewScheduled.current) return;
    previewScheduled.current = true;
    previewRafId.current = requestAnimationFrame(flushPreview);
  }

  /** Close the picker, first restoring the canvas to the color that was in effect on open. Used by
   *  Cancel, the header close button, and Escape. Restores unconditionally (even with no pending
   *  frame) — an earlier previewed color may already be on the canvas. */
  function cancel() {
    if (onPreviewRef.current) {
      pendingPreview.current = { color: originalColor, alpha: originalAlpha };
      flushPreview();
    }
    onCancel?.();
    onClose();
  }

  /** Commit on Apply: deliver any still-queued preview frame synchronously (unmount would drop it),
   *  then hand the final color to the call site. No queued frame → nothing to flush. Records the
   *  committed color into the "Recently used" list (GitHub issue #506). */
  function apply() {
    flushPreview();
    pushRecentColor(working, hasAlpha ? workingAlpha : 1);
    if (hasAlpha) onApply(working, workingAlpha);
    else (onApply as (color: number) => void)(working);
  }

  /** The opacity row's edit: only the opacity changes, the color stays. */
  function setAlpha(next: number) {
    setWorkingAlpha(next);
    alphaRef.current = next;
    preview(pendingPreview.current?.color ?? working, next);
  }

  /** Update the working color from a model editor; the hex field re-syncs on its own since it's
   *  driven directly off `working` while unfocused. */
  function setWorkingColor(next: number) {
    setWorking(next);
    preview(next);
  }

  /** Click on a "Project colors" row (GitHub issue #503) — set the working color, same path as the
   *  hex field (updates working + live preview; does not commit — Apply still commits). */
  function pickProjectColor(next: number, nextAlpha?: number) {
    setWorking(next);
    // A color that carries its own opacity (a recent one, a tool's swatch) sets it too, in a picker that has an opacity row.
    if (hasAlpha && nextAlpha !== undefined) {
      setWorkingAlpha(nextAlpha);
      alphaRef.current = nextAlpha;
    }
    preview(next, hasAlpha && nextAlpha !== undefined ? nextAlpha : alphaRef.current);
  }

  /** A pixel picked via the canvas eyedropper (GitHub issue #507) — same path as a project-color
   *  row or Tools swatch: sets the working color, does not commit. */
  function pickSampledColor(next: number) {
    setSampling(false);
    setWorking(next);
    preview(next);
  }

  function handleHexChange(next: string) {
    const packed = hexToColor(next);
    setWorking(packed);
    preview(packed);
  }

  return (
    <SidePanel title={field?.name() ?? fallbackName ?? m["color_picker.title"]()} onClose={cancel} overlay>
      {/* `tabIndex` so the container itself can hold focus and receive Escape even when the click
       *  that opened the picker landed on a non-focusable element. */}
      <div
        style={styles.body}
        tabIndex={-1}
        onKeyDown={(e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); cancel(); } }}
      >
        <div style={styles.content}>
          <div style={{ ...styles.preview, background: colorWithAlphaBackground(working, workingAlpha) }} data-testid="color-picker-preview" />
          <TextFieldRow
            label={m["color_picker.hex_label"]()}
            value={colorToHex(working)}
            isValid={(raw) => HEX_COLOR_RE.test(raw)}
            onChange={handleHexChange}
            resetButton={
              <FlatIconButton
                title={m["color_picker.eyedropper"]()}
                withTooltip={false}
                aria-pressed={sampling}
                active={sampling}
                layoutStyle={sampling ? { "--flat-icon-active-bg": ui.state.selected, "--flat-icon-active-color": ui.text.primary } as React.CSSProperties : undefined}
                onClick={() => setSampling((v) => !v)}
                data-testid="color-picker-eyedropper"
              >
                <Pipette size={14} />
              </FlatIconButton>
            }
          />
          <div style={styles.modelSwitcher}>
            {MODELS.map(({ key, label }) => (
              <Button
                key={key}
                variant={model === key ? "toggle-selected" : "toggle"}
                onClick={() => setModel(key)}
              >
                {label()}
              </Button>
            ))}
          </div>
          {model === "rgb" && <RgbModelEditor color={working} onChange={setWorkingColor} />}
          {model === "hsl" && <HslModelEditor color={working} onChange={setWorkingColor} />}
          {model === "oklch" && <OklchModelEditor color={working} onChange={setWorkingColor} />}
          {hasAlpha && <AlphaEditor color={working} alpha={workingAlpha} onChange={setAlpha} />}
          {recentColors.length > 0 && (
            <>
              <div style={styles.projectColorsDivider} />
              <div style={styles.recentColors}>
                <span style={styles.recentColorsLabel}>{m["color_picker.recent_colors"]()}</span>
                <div style={styles.swatchRow} data-testid="color-picker-recent-colors">
                  {recentColors.map(({ color, alpha: recentAlpha }, i) => (
                    <Tooltip key={i} content={colorWithAlphaLabel(color, recentAlpha)}><button
                      type="button"
                      className="hoverable"
                      style={{ ...styles.recentSwatch, background: colorWithAlphaBackground(color, recentAlpha) }}
                      onClick={() => pickProjectColor(color, recentAlpha)}
                    /></Tooltip>
                  ))}
                </div>
              </div>
            </>
          )}
          <div style={styles.projectColorsDivider} />
          {showColorWarnings && <PickerWarningsSection warnings={colorWarnings} testId="color-picker-export-warnings" />}
          <ToolsSection seedColor={originalColor} seedAlpha={hasAlpha ? originalAlpha : undefined} workingColor={working} workingAlpha={hasAlpha ? workingAlpha : undefined} onPick={pickProjectColor} />
          {projectColorGroups.total > 0 && (
            <div style={styles.projectColors}>
              <SectionHeader
                label={m["color_picker.project_colors"]({ count: String(projectColorGroups.total) })}
                expanded={projectColorsExpanded}
                onToggle={() => setProjectColorsExpanded((v) => !v)}
              />
              {projectColorsExpanded && (
                <div style={styles.projectColorsBody}>
                  {projectColorGroups.top.map((entry, i) => (
                    <ProjectColorRow key={`top-${i}`} entry={entry} onPick={pickProjectColor} />
                  ))}
                  {projectColorGroups.bottom.length > 0 && (
                    showAllProjectColors ? (
                      <>
                        {projectColorGroups.top.length > 0 && <div style={styles.projectColorsDivider} />}
                        {projectColorGroups.bottom.map((entry, i) => (
                          <ProjectColorRow key={`bottom-${i}`} entry={entry} onPick={pickProjectColor} />
                        ))}
                        <Button variant="secondary" layoutStyle={styles.showAllButton} onClick={() => setShowAllProjectColors(false)}>
                          {m["color_picker.project_colors_hide_unrelated"]()}
                        </Button>
                      </>
                    ) : (
                      <Button variant="secondary" layoutStyle={styles.showAllButton} onClick={() => setShowAllProjectColors(true)}>
                        {m["color_picker.project_colors_show_all"]()}
                      </Button>
                    )
                  )}
                </div>
              )}
            </div>
          )}
        </div>
        <div style={styles.footer}>
          <Button variant="secondary" layoutStyle={styles.footerBtn} onClick={cancel}>
            {m["common.cancel"]()}
          </Button>
          <Button variant="primary" layoutStyle={styles.footerBtn} onClick={apply}>
            {m["common.apply"]()}
          </Button>
        </div>
      </div>
      {sampling && <ColorEyedropperOverlay onPick={pickSampledColor} onCancel={() => setSampling(false)} />}
    </SidePanel>
  );
}

/** De-duplicate the "Project colors" bottom group against the top group (GitHub issue #503):
 *  drop a bottom row whose exact field `key` + `color` pair already appears in the top group. Rows are
 *  never de-duplicated by color value alone — several fields sharing a hex all stay. */
function buildProjectColorGroups(priority: ProjectColorEntry[], all: ProjectColorEntry[]) {
  const topKeys = new Set(priority.map((e) => `${e.key} ${e.color}`));
  const bottom = all.filter((e) => !topKeys.has(`${e.key} ${e.color}`));
  return { top: priority, bottom, total: priority.length + bottom.length };
}

/** One clickable row in the "Project colors" section — a swatch + its name. Clicking sets the
 *  picker's working color (does not commit). */
function ProjectColorRow({ entry, onPick }: { entry: ProjectColorEntry; onPick: (color: number) => void }) {
  return (
    <div
      className="project-color-row"
      role="button"
      tabIndex={0}
      style={styles.projectColorRow}
      onClick={() => onPick(entry.color)}
      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onPick(entry.color); } }}
    >
      <span style={{ ...styles.projectColorSwatch, background: colorToHex(entry.color) }} />
      <span style={styles.projectColorName}>{entry.name}</span>
    </div>
  );
}

const styles: Record<string, React.CSSProperties> = {
  body: { display: "flex", flexDirection: "column", flex: 1, minHeight: 0, outline: "none" },
  content: {
    flex: 1,
    display: "flex",
    flexDirection: "column",
    gap: spacing.groupGap,
    padding: spacing.sectionGap,
    overflowY: "auto",
  },
  preview: {
    width: "100%",
    height: 120,
    flexShrink: 0,
    border: `2px solid ${ui.border.strong}`,
    borderRadius: radius.md,
    boxSizing: "border-box",
  },
  modelSwitcher: { display: "flex", gap: spacing.itemGap },
  recentColors: { display: "flex", flexDirection: "column", gap: spacing.itemGap },
  recentColorsLabel: { fontSize: font.lg, color: ui.text.primary },
  swatchRow: { display: "flex", gap: spacing.itemGap, flexWrap: "wrap" },
  recentSwatch: {
    width: 32, height: 28, flexShrink: 0, borderRadius: 3, padding: 0,
    border: `2px solid ${ui.border.strong}`, boxSizing: "border-box",
  },
  projectColors: { display: "flex", flexDirection: "column", gap: spacing.itemGap },
  projectColorsBody: { display: "flex", flexDirection: "column", gap: spacing.itemGap, paddingLeft: indent.tree },
  projectColorsDivider: { borderTop: `1px solid ${ui.border.default}`, margin: `${spacing.itemGap}px 0` },
  showAllButton: { width: "100%", boxSizing: "border-box" as const, marginTop: spacing.itemGap },
  projectColorRow: {
    display: "flex", alignItems: "center", gap: spacing.groupGap,
    borderRadius: 3, outline: "none", padding: "2px 4px", margin: "0 -4px",
  },
  projectColorSwatch: {
    width: 24, height: 20, flexShrink: 0, borderRadius: 3,
    border: `2px solid ${ui.border.strong}`, boxSizing: "border-box",
  },
  projectColorName: { ...typography.body, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
  footer: {
    display: "flex",
    gap: spacing.groupGap,
    padding: spacing.groupGap,
    borderTop: `1px solid ${ui.border.default}`,
    flexShrink: 0,
  },
  footerBtn: { flex: 1 },
};
