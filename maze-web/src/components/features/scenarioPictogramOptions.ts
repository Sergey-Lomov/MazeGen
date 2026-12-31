import { SCENARIO_PICTOGRAMS, type ScenarioPictogram } from "../../domain/scenarioPictograms";
import * as m from "~/paraglide/messages";

const PICTOGRAM_LABEL = Object.fromEntries(SCENARIO_PICTOGRAMS.map((id) => [id, () => (m as unknown as Record<string, () => string>)[`image_export.scenario.pictogram_${id}`]()])) as Record<ScenarioPictogram, () => string>;

/** The options of every pictogram select (GitHub issues #1157, #1162): the marker symbol of the renderer and the icon of a scenario variable. */
export const pictogramOptions = () => SCENARIO_PICTOGRAMS.map((value) => ({ value, label: PICTOGRAM_LABEL[value]() }));
