import type { ProgressOverrideField } from "../../store/scenarioNodeEventStyle";
import * as m from "~/paraglide/messages";

/** A heading of the override picker with what is under it: parameters and further headings, in display order. */
export interface ProgressOverrideNode {
  heading: () => string;
  items: (ProgressOverrideField | ProgressOverrideNode)[];
}

const labelFields = (prefix: "value" | "repeat", ...names: string[]): ProgressOverrideField[] => names.map((name) => `${prefix}.${name}` as ProgressOverrideField);

const TEXT = ["textFont", "textSize", "textMargin", "textColor"];
const PLATE = ["backgroundShape", "autoWidth", "width", "height", "cornerRadius", "skew", "gap", "borderWidth", "fillColor", "borderColor"];

const text = (): string => m["image_export.progress.text_group"]();
const plate = (): string => m["image_export.progress.plate_group"]();

/** The parameters a variable can override, laid out as the settings panel lays them out (Marker: Body / Icon; Value: Settings / Text / Plate; Repeatability: Text / Plate),
 *  so the picker dialog and the order of the override rows follow the panel. It holds structure only: the labels of the parameters come from their rows. */
export const PROGRESS_OVERRIDE_TREE: ProgressOverrideNode[] = [
  {
    heading: () => m["image_export.progress.marker_group"](),
    items: [
      {
        heading: () => m["image_export.progress.body_group"](),
        items: ["showBody", "shape", "cornerStyle", "size", "sizeAdaptation", "fillColor", "borderColor", "borderWidth"],
      },
      {
        heading: () => m["image_export.progress.icon_group"](),
        items: ["pictogram", "pictogramFilled", "pictogramStrokeWidth", "pictogramColor", "pictogramSize"],
      },
    ],
  },
  {
    heading: () => m["image_export.progress.value_group"](),
    items: [
      { heading: () => m["image_export.progress.settings_group"](), items: labelFields("value", "position") },
      { heading: text, items: labelFields("value", ...TEXT) },
      { heading: plate, items: labelFields("value", ...PLATE) },
    ],
  },
  {
    heading: () => m["image_export.progress.repeat_group"](),
    items: [
      ...labelFields("repeat", "position"),
      { heading: text, items: labelFields("repeat", ...TEXT) },
      { heading: plate, items: labelFields("repeat", ...PLATE) },
    ],
  },
];

/** The headings above `field`, outermost first: where it sits in the tree ("Value", "Text"). */
export function progressOverridePath(field: ProgressOverrideField): string[] {
  const find = (nodes: (ProgressOverrideField | ProgressOverrideNode)[], trail: string[]): string[] | null => {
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
  return find(PROGRESS_OVERRIDE_TREE, []) ?? [];
}

/** Every parameter of the tree, in display order. */
export const PROGRESS_OVERRIDE_ORDER: ProgressOverrideField[] = (function flatten(items: (ProgressOverrideField | ProgressOverrideNode)[]): ProgressOverrideField[] {
  return items.flatMap((item) => (typeof item === "string" ? [item] : flatten(item.items)));
})(PROGRESS_OVERRIDE_TREE.flatMap((node) => node.items));
