import { SCENARIO_KIND_UI } from "../../scenario/scenarioKindUi";
import { cardSizeForContent, type CardSize } from "../../scenario/scenarioGeometry";
import type { ScenarioComponent, ScenarioVariable } from "../../scenario/scenarioModel";
import { spacing, typography } from "../../styles/theme";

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

/** The size every card of the map has: it grows with the longest name or kind line, within the bounds (`cardSizeForContent`). */
export function scenarioCardSizeOf(components: readonly ScenarioComponent[], variables: readonly ScenarioVariable[]): CardSize {
  let content = 0;
  for (const c of components) {
    content = Math.max(content, ICON_SLOT + textWidth(c.name) + DELETE_SLOT, textWidth(kindLabelOf(c, variables)));
  }
  // The side padding and the border.
  return cardSizeForContent(content + 2 * spacing.groupGap + 2);
}
