import { SCENARIO_KIND_UI } from "../../scenario/scenarioKindUi";
import { cardSizeForContent, type CardSize } from "../../scenario/scenarioGeometry";
import type { ScenarioCell, ScenarioComponent, ScenarioVariable } from "../../scenario/scenarioModel";
import { spacing, typography } from "../../styles/theme";
import { WHOLE_MAZE_ZONE_ID } from "../../domain/scenarioZones";
import { zoneDisplayName, zoneGroupDisplayName } from "../../domain/selectors/zoneSelectors";
import type { Zone } from "../../wasm/mazeService";
import type { ZoneGroup } from "../../store/zonesTypes";
import * as m from "~/paraglide/messages";

/** The kind of a card; an event adds the name of its variable after a comma. */
export function kindLabelOf(component: ScenarioComponent, variables: readonly ScenarioVariable[]): string {
  const label = SCENARIO_KIND_UI[component.kind].label();
  if (component.kind !== "node_event" && component.kind !== "passage_event") return label;
  const variable = variables.find((v) => v.id === component.event?.variable);
  return variable ? `${label}, ${variable.name}` : label;
}

let measuring: CanvasRenderingContext2D | null | undefined;

/** Width of `text` in the font of the card text; an estimate where there is no canvas (tests). */
function textWidth(text: string): number {
  if (measuring === undefined) measuring = typeof document === "undefined" ? null : document.createElement("canvas").getContext("2d");
  if (!measuring) return text.length * typography.body.fontSize * 0.55;
  measuring.font = `${typography.body.fontWeight} ${typography.body.fontSize}px sans-serif`;
  return measuring.measureText(text).width;
}

/** What the first line carries besides the name: the icon or the marker and the delete button, each with its gap. */
const ICON_SLOT = typography.body.fontSize + spacing.itemGap;
const DELETE_SLOT = 17 + spacing.itemGap;
/** The warning icon after the name of a skipped component. */
const WARNING_SLOT = 16 + spacing.itemGap;

/** The name a card's zone bubble shows for an unplaced component, `undefined` for a component with coordinates. A zone or group that no longer
 *  exists shows "Zone deleted". */
export type ZoneLabelOf = (component: ScenarioComponent) => string | undefined;

export function zoneLabelResolver(zones: readonly Zone[], groups: readonly ZoneGroup[], floors: Parameters<typeof zoneDisplayName>[1]): ZoneLabelOf {
  return (c) => {
    if (!c.unplaced) return undefined;
    const target = c.zone ?? { kind: "zone" as const, id: WHOLE_MAZE_ZONE_ID };
    if (target.kind === "group") {
      const group = groups.find((g) => g.id === target.id);
      return group ? `${m["zones.group_prefix"]()} ${zoneGroupDisplayName(group)}` : m["scenario_map.zone_deleted"]();
    }
    const zone = zones.find((z) => z.id === target.id);
    return zone ? zoneDisplayName(zone, floors) : m["scenario_map.zone_deleted"]();
  };
}

/** Width of the position line: its label, the gap and the zone bubble (monospace caption text, the padding and the border). */
function zoneLineWidth(label: string): number {
  return textWidth(`${m["scenario_map.position"]()}:`) + spacing.itemGap + label.length * typography.caption.fontSize * 0.6 + 2 * spacing.itemGap + 2;
}

/** The text of a coordinate bubble: "3:4", with the floor ("L2 3:4") while the maze has several. */
export function cellText(cell: ScenarioCell, floorCount: number): string {
  return `${floorCount > 1 ? `L${cell.level + 1} ` : ""}${cell.x}:${cell.y}`;
}

/** Width of the position line of a component with fixed coordinates: the label and one bubble per cell, an arrow between a passage's two. */
function cellsLineWidth(cells: readonly ScenarioCell[], floorCount: number): number {
  const bubble = (cell: ScenarioCell) => cellText(cell, floorCount).length * typography.caption.fontSize * 0.6 + 2 * spacing.itemGap + 2;
  const arrow = textWidth("->") + 2 * spacing.itemGap;
  return textWidth(`${m["scenario_map.position"]()}:`) + spacing.itemGap + cells.reduce((sum, cell, i) => sum + bubble(cell) + (i > 0 ? arrow : 0) + (i > 0 ? spacing.itemGap : 0), 0);
}

const placedCells = (c: ScenarioComponent): ScenarioCell[] => (c.unplaced ? [] : c.cell ? [c.cell] : c.from && c.to ? [c.from, c.to] : []);

/** The size every card of the map has: it grows with the longest name, kind line or zone name, within the bounds (`cardSizeForContent`). */
export function scenarioCardSizeOf(components: readonly ScenarioComponent[], variables: readonly ScenarioVariable[], zoneLabelOf: ZoneLabelOf = () => undefined, warnedIds: ReadonlySet<string> = new Set(), floorCount = 1): CardSize {
  let content = 0;
  for (const c of components) {
    const zoneLabel = zoneLabelOf(c);
    content = Math.max(content, ICON_SLOT + textWidth(c.name) + DELETE_SLOT + (warnedIds.has(c.id) ? WARNING_SLOT : 0), textWidth(kindLabelOf(c, variables)), zoneLabel === undefined ? 0 : zoneLineWidth(zoneLabel), cellsLineWidth(placedCells(c), floorCount));
  }
  // The side padding and the border.
  return cardSizeForContent(content + 2 * spacing.groupGap + 2);
}
