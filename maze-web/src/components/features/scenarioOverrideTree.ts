import type { ScenarioOverrideField } from "../../store/scenarioNodeEventStyle";
import * as m from "~/paraglide/messages";

/** A heading of the override picker with what is under it: parameters and further headings, in display order. */
export interface ScenarioOverrideNode {
  heading: () => string;
  items: (ScenarioOverrideField | ScenarioOverrideNode)[];
}

const labelFields = (prefix: "value" | "repeat", ...names: string[]): ScenarioOverrideField[] => names.map((name) => `${prefix}.${name}` as ScenarioOverrideField);

const TEXT = ["textFont", "textSize", "textMargin", "textColor"];
const PLATE = ["backgroundShape", "autoWidth", "width", "height", "cornerRadius", "skew", "gap", "borderWidth", "fillColor", "borderColor"];

const text = (): string => m["image_export.scenario.text_group"]();
const plate = (): string => m["image_export.scenario.plate_group"]();

/** The parameters a variable can override, laid out as the settings panel lays them out (Marker: Body / Icon; Value: Settings / Text / Plate; Repeatability: Text / Plate),
 *  so the picker dialog and the order of the override rows follow the panel. It holds structure only: the labels of the parameters come from their rows. */
export const SCENARIO_OVERRIDE_TREE: ScenarioOverrideNode[] = [
  {
    heading: () => m["image_export.scenario.marker_group"](),
    items: [
      {
        heading: () => m["image_export.scenario.body_group"](),
        items: ["showBody", "shape", "cornerStyle", "size", "sizeAdaptation", "fillColor", "borderColor", "borderWidth"],
      },
      {
        heading: () => m["image_export.scenario.icon_group"](),
        items: ["pictogram", "pictogramFilled", "pictogramStrokeWidth", "pictogramColor", "pictogramSize"],
      },
    ],
  },
  {
    heading: () => m["image_export.scenario.value_group"](),
    items: [
      { heading: () => m["image_export.scenario.settings_group"](), items: labelFields("value", "position") },
      { heading: text, items: labelFields("value", ...TEXT) },
      { heading: plate, items: labelFields("value", ...PLATE) },
    ],
  },
  {
    heading: () => m["image_export.scenario.repeat_group"](),
    items: [
      ...labelFields("repeat", "position"),
      { heading: text, items: labelFields("repeat", ...TEXT) },
      { heading: plate, items: labelFields("repeat", ...PLATE) },
    ],
  },
];

/** The headings above `field`, outermost first: where it sits in the tree ("Value", "Text"). */
export function scenarioOverridePath(field: ScenarioOverrideField): string[] {
  const find = (nodes: (ScenarioOverrideField | ScenarioOverrideNode)[], trail: string[]): string[] | null => {
    for (const item of nodes) {
      if (typeof item === "string") {
        if (item === field) return trail;
      } else {
        const found = find(item.items, [...trail, item.heading()]);
        if (found) return found;
      }
    }
    return null;
  };
  return find(SCENARIO_OVERRIDE_TREE, []) ?? [];
}

/** Every parameter of the tree, in display order. */
export const SCENARIO_OVERRIDE_ORDER: ScenarioOverrideField[] = (function flatten(items: (ScenarioOverrideField | ScenarioOverrideNode)[]): ScenarioOverrideField[] {
  return items.flatMap((item) => (typeof item === "string" ? [item] : flatten(item.items)));
})(SCENARIO_OVERRIDE_TREE.flatMap((node) => node.items));
