import React, { useMemo, useState } from "react";
import { Shapes, Trash2 } from "lucide-react";
import { useMazeStore } from "../../store/mazeStore";
import { useMazeStoreHeldWhileConnectorDrag } from "./useHeldWhileConnectorDrag";
import type { ExportOverrideMode, ExportOverrideValue, ZoneOverrideTarget } from "../../store/zonesTypes";
import type { ParamLink } from "../../store/parameterLinks";
import { Bubble } from "../Bubble";
import { Button } from "../Button";
import { ConfirmModal } from "../ConfirmModal";
import { FlatIconButton } from "../FlatIconButton";
import { useOverrideTargets } from "../ZoneOverridesSection";
import { InfoIconButton } from "../InfoIconButton";
import { Modal } from "../Modal";
import { ZoneTargetPanel } from "./ZoneTargetPanel";
import { usePanelEntry } from "../panelContext";
import type { ZoneRowContext } from "./LinkContext";
import { activeExportContext, settingsInContext, zoneLinkToggleChanges } from "../../store/exportZoneContext";
import { exportModeSupportsZones, exportOverrideOf, isExportOverridable, linkEnabledPath } from "../../store/exportZoneOverrides";
import { overrideHasNoZones } from "../../domain/zoneOverrides";
import { getParamValue } from "../../store/slices/parameterLinksEngine";
import { GLOBAL_CONTEXT_COLORS, type OtherContextEntry, type OtherContextOverrides } from "./OtherContextOverrides";
import { typography, spacing, muted, ui, inset } from "../../styles/theme";
import * as m from "~/paraglide/messages";

/** The zone context of the export settings panel (GitHub issue #1040): while a zone or group is chosen, the panel shows
 *  that zone's settings and every edit sets the zone's own value instead of the global one. */

/** The walls settings the panel shows: the global ones, or the chosen zone's on top of them. */
export function useEffectiveWallsSettings() {
  const settings = useMazeStoreHeldWhileConnectorDrag((s) => s.vectorByWallsSettings);
  const target = useMazeStore((s) => activeExportContext(s));
  const overrides = useMazeStore((s) => s.exportZoneOverrides);
  return useMemo(() => (target === null ? settings : settingsInContext(settings, overrides, target, "walls")), [settings, target, overrides]);
}

/** The corridors settings the panel shows: the global ones, or the chosen zone's on top of them. */
export function useEffectiveCorridorsSettings() {
  const settings = useMazeStoreHeldWhileConnectorDrag((s) => s.vectorByCorridorsSettings);
  const target = useMazeStore((s) => activeExportContext(s));
  const overrides = useMazeStore((s) => s.exportZoneOverrides);
  return useMemo(() => (target === null ? settings : settingsInContext(settings, overrides, target, "corridors")), [settings, target, overrides]);
}

/** What the rows of `mode`'s panel need to work in the zone context, or `null` while the panel edits the global settings. */
export function useZoneRowContext(mode: ExportOverrideMode, links: readonly ParamLink[]): ZoneRowContext | null {
  const target = useMazeStore((s) => (exportModeSupportsZones(mode) ? activeExportContext(s) : null));
  const overrides = useMazeStore((s) => s.exportZoneOverrides);
  const setParams = useMazeStore((s) => s.setExportZoneParams);
  return useMemo(() => {
    if (target === null) return null;
    const override = exportOverrideOf(overrides, mode, target);
    return {
      overridden: new Set(Object.keys(override?.params ?? {})),
      canOverride: (path) => isExportOverridable(mode, path, links),
      reset: (path) => setParams(mode, target, { [path]: null }),
      toggleLink: (path, enabled) => setParams(mode, target, zoneLinkToggleChanges(useMazeStore.getState(), path, enabled, mode)),
    };
  }, [mode, target, overrides, links, setParams]);
}

/** What the rows of `mode`'s panel need to show the overrides of the other contexts under a parameter (GitHub issue #1040): while
 *  editing the whole maze, the zones that set the parameter; inside a zone, the other zones and the whole maze. `null` while the
 *  display is off or the panel has no zone contexts. */
export function useOtherContextOverrides(mode: ExportOverrideMode): OtherContextOverrides | null {
  const display = useMazeStore((s) => s.zoneOverrideDisplay);
  const supported = useMazeStore((s) => s.showZoneOverrideButtons) && exportModeSupportsZones(mode);
  const target = useMazeStore((s) => activeExportContext(s));
  const overrides = useMazeStore((s) => s.exportZoneOverrides);
  const settings = useMazeStoreHeldWhileConnectorDrag((s) => (mode === "walls" ? s.vectorByWallsSettings : s.vectorByCorridorsSettings));
  const zones = useMazeStore((s) => s.zones);
  const groups = useMazeStore((s) => s.zoneGroups);
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  return useMemo(() => {
    if (!supported || display === "none") return null;
    const current = target === null ? undefined : exportOverrideOf(overrides, mode, target);
    const entriesOf = (path: string): OtherContextEntry[] => {
      const flag = linkEnabledPath(path);
      const holders = overrides.filter((o) => o.mode === mode && (o.params[path] !== undefined || o.params[flag] !== undefined) && !overrideHasNoZones(o, zones, groups));
      if (holders.length === 0) return [];
      const others = holders.filter((o) => o.id !== current?.id).map((o): OtherContextEntry => {
        const link = o.params[flag];
        return { key: `o${o.id}`, global: false, zoneIds: o.zoneIds, groupIds: o.groupIds, value: toValue(o.params[path]), linkEnabled: typeof link === "boolean" ? link : undefined };
      });
      if (target === null) return others;
      const value = getParamValue(settings, path);
      const globalLink = settings.links.find((link) => link.target === path);
      const global: OtherContextEntry = {
        key: "global", global: true, zoneIds: [], groupIds: [],
        value: toValue(value),
        linkEnabled: holders.some((o) => typeof o.params[flag] === "boolean") ? globalLink?.enabled : undefined,
      };
      return [global, ...others];
    };
    const toggle = (path: string) => setOpen((prev) => {
      const next = new Set(prev);
      if (!next.delete(path)) next.add(path);
      return next;
    });
    return { mode: display, entriesOf, open, toggle };
  }, [supported, display, target, overrides, settings, zones, groups, mode, open]);
}

const toValue = (v: unknown): ExportOverrideValue | undefined => (typeof v === "number" || typeof v === "boolean" || typeof v === "string" ? v : undefined);

/** One titled block of a contexts info dialog (the panel's and the settings dialog's share the same layout). */
export function ContextsInfoSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <div style={styles.infoSectionTitle}>{title}</div>
      {children}
    </div>
  );
}

/** The mechanism explanation both contexts info dialogs open with, so they describe it identically. */
export function ContextsGeneralInfo() {
  return (
    <ContextsInfoSection title={m["image_export.zone_context.info_section_general"]()}>
      <div style={styles.infoText}>{m["image_export.zone_context.info_what"]()}</div>
      <div style={styles.infoText}>{m["image_export.zone_context.info_rules"]()}</div>
    </ContextsInfoSection>
  );
}

/** The bar on top of the panel that picks the zone context: the whole maze, or one zone or group. */
export function ExportZoneContextBar({ mode }: { mode: ExportOverrideMode }) {
  const show = useMazeStore((s) => s.showZoneOverrideButtons);
  const target = useMazeStore((s) => s.exportOverrideContext);
  const overrides = useMazeStore((s) => s.exportZoneOverrides);
  const removeOverride = useMazeStore((s) => s.removeExportZoneOverride);
  const { targets, hover } = useOverrideTargets();
  const pushPanel = useMazeStore((s) => s.pushPanel);
  const openPicker = () => pushPanel("export-zone-context", {});
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);
  if (!show || !exportModeSupportsZones(mode)) return null;

  const override = target === null ? undefined : exportOverrideOf(overrides, mode, target);
  const chosen = target === null ? [] : targets({ zoneIds: target.kind === "zone" ? [target.id] : [], groupIds: target.kind === "group" ? [target.id] : [] });
  return (
    <div style={styles.bar}>
      <span style={styles.label}>{m["image_export.zone_context.label"]()}</span>
      <div style={styles.targets}>
        {chosen.length === 0 && (
          <Bubble data-testid="export-zone-context-target" colors={GLOBAL_CONTEXT_COLORS} interactive title={m["image_export.zone_context.choose"]()} onClick={openPicker}>
            {m["image_export.zone_context.global_current"]()}
          </Bubble>
        )}
        {chosen.map((t) => (
          <Bubble
            key={t.key}
            data-testid="export-zone-context-target"
            colors={t.colors}
            interactive
            title={m["image_export.zone_context.choose"]()}
            onMouseEnter={() => hover(t.target)}
            onMouseLeave={() => hover(null)}
            onClick={openPicker}
          >
            {t.label}
          </Bubble>
        ))}
      </div>
      <InfoIconButton onClick={() => setInfoOpen(true)} />
      {override && (
        <FlatIconButton title={m["image_export.zone_context.delete_all_params"]()} onClick={() => setConfirmingDelete(true)}>
          <Trash2 size={16} />
        </FlatIconButton>
      )}
      <FlatIconButton title={m["image_export.zone_context.choose"]()} onClick={openPicker}>
        <Shapes size={16} />
      </FlatIconButton>
      {infoOpen && (
        <Modal title={m["image_export.zone_context.info_title"]()} onClose={() => setInfoOpen(false)}>
          <ContextsGeneralInfo />
          <ContextsInfoSection title={m["image_export.zone_context.info_section_panel"]()}>
            <div style={styles.infoText}>{m["image_export.zone_context.info_how"]()}</div>
          </ContextsInfoSection>
        </Modal>
      )}
      {confirmingDelete && override && (
        <ConfirmModal
          message={m["image_export.zone_context.delete_all_confirm"]()}
          onConfirm={() => { removeOverride(override.id); setConfirmingDelete(false); }}
          onCancel={() => setConfirmingDelete(false)}
        />
      )}
    </div>
  );
}

/** The panel view of an `export-zone-context` entry: picking the zone or group the panel edits (null: the whole maze). */
export function ExportZoneContextView() {
  const entry = usePanelEntry("export-zone-context");
  const setContext = useMazeStore((s) => s.setExportOverrideContext);
  const closePanel = useMazeStore((s) => s.closePanel);
  const { hover } = useOverrideTargets();
  const pick = (picked: ZoneOverrideTarget | null) => {
    setContext(picked);
    closePanel(entry.uid, "done");
  };
  return (
    <ZoneTargetPanel
      title={m["image_export.zone_context.choose"]()}
      onPick={pick}
      footer={
        <Button variant="secondary" layoutStyle={{ width: "100%" }} onClick={() => { hover(null); pick(null); }}>
          {m["image_export.zone_context.leave"]()}
        </Button>
      }
    />
  );
}

const styles: Record<string, React.CSSProperties> = {
  // Pinned above the scrolling settings, so the context being edited is always in view. It spans the panel's full width and
  // carries the panel's own inset as padding (pulled back by the margin), so it looks the same pinned as at the top.
  // The bottom margin keeps a collapsed section header's hover box (it reaches `itemGap` above the row) off the bar's border, as it is off the divider below.
  bar: { position: "sticky", top: 0, zIndex: 5, background: ui.bg.panel, display: "flex", alignItems: "center", gap: spacing.itemGap, flexWrap: "wrap", margin: `${-inset.panelInsetY}px ${-inset.panelInsetX}px ${spacing.itemGap}px`, padding: `${inset.panelInsetY}px ${inset.panelInsetX}px ${spacing.itemGap}px`, borderBottom: `1px solid ${ui.border.default}` },
  // A line as tall as a bubble (14px text plus its border), so the label and the bubbles centre on one line.
  label: { ...muted(typography.body), lineHeight: "16px" },
  infoText: { ...typography.body, marginBottom: spacing.itemGap },
  infoSectionTitle: { ...typography.body, fontWeight: "bold", marginBottom: spacing.itemGap },
  targets: { flex: 1, minWidth: 0, display: "flex", flexWrap: "wrap", alignItems: "center", gap: spacing.itemGap },
};
