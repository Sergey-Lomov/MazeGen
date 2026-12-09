import * as m from "~/paraglide/messages";
import type { CompositionState } from "./compositionTypes";
import type { MazeStore } from "../store/storeTypes";
import { MAZE_AREA_TYPE_ID, validateMazeAreaData } from "./mazeAreaData";
import { IMAGE_TYPE_ID, validateImageData } from "./imageData";
import { WALKTHROUGH_TYPE_ID, defaultWalkthroughData, validateWalkthroughData } from "./walkthroughData";
import { GRID_TYPE_ID, defaultGridData, gridElementName, validateGridData } from "./gridData";
import { TEXT_TYPE_ID, defaultTextData, validateTextData } from "./textData";
import {
  CIRCLE_TYPE_ID, CURVE_TYPE_ID, LINE_TYPE_ID, POLYGON_TYPE_ID, RECTANGLE_TYPE_ID, REGULAR_POLYGON_TYPE_ID,
  defaultCircleData, defaultCurveData, defaultLineData, defaultPolygonData, defaultRectangleData, defaultRegularPolygonData,
  validateCircleData, validateCurveData, validateLineData, validatePolygonData, validateRectangleData, validateRegularPolygonData,
} from "./shapeData";

/** A kind of composition element. Adding a type means adding one entry to `ELEMENT_TYPES` and its display factory to
 *  `COMPOSITION_ELEMENT_DISPLAYS` (`pixi/imageExport/compositionElementDisplays.ts`): the list panel, the composition
 *  layer on the main canvas and the project file go through this interface only (GitHub issue #1099). */
export interface CompositionElementType {
  id: string;
  label: () => string;
  /** Name a new element of this type starts with; `ordinal` counts the composition's elements of this type. */
  defaultName: (ordinal: number) => string;
  /** Data of a new element; `ordinal` is the same as for `defaultName`. */
  createData: (ordinal: number) => unknown;
  /** Validates the saved `data` of this type, throwing with `path` in the message. */
  validateData: (raw: unknown, path: string) => unknown;
  /** True for a type that draws the whole maze picture of the active floor, as the editor shows it. Maze areas do not: they
   *  draw their own floor and part, so the active floor's picture stays hidden while a composition holds only areas. */
  rendersMaze?: boolean;
  /** True for a type that cannot make its data alone: it is added only with an `init` (`addCompositionElement`) from its own
   *  flow, and has no plain add button. */
  needsInit?: boolean;
}

/** Free text on the main canvas (GitHub issue #1101): multiline, in a frame of its own size, rotatable. */
export const TEXT_TYPE: CompositionElementType = {
  id: TEXT_TYPE_ID,
  label: () => m["composition.type.text"](),
  defaultName: (ordinal) => m["composition.element.default_name.text"]({ number: ordinal }),
  createData: (ordinal) => defaultTextData(ordinal, m["composition.element.default_name.text"]({ number: ordinal })),
  validateData: validateTextData,
};

/** A floor or a part of it enclosed by gluings (GitHub issue #1100). Added from the area dialog, which fixes the floor, the
 *  part and the first offset. */
export const MAZE_AREA_TYPE: CompositionElementType = {
  id: MAZE_AREA_TYPE_ID,
  label: () => m["composition.type.maze_area"](),
  defaultName: (ordinal) => m["composition.element.default_name.maze_area"]({ number: ordinal }),
  createData: () => {
    throw new Error("A maze area is created from its floor and part");
  },
  validateData: validateMazeAreaData,
  needsInit: true,
};

/** Geometric shapes in absolute world coordinates (GitHub issue #1102). */
export const LINE_TYPE: CompositionElementType = {
  id: LINE_TYPE_ID,
  label: () => m["composition.type.line"](),
  defaultName: (ordinal) => m["composition.element.default_name.line"]({ number: ordinal }),
  createData: defaultLineData,
  validateData: validateLineData,
};

export const CURVE_TYPE: CompositionElementType = {
  id: CURVE_TYPE_ID,
  label: () => m["composition.type.curve"](),
  defaultName: (ordinal) => m["composition.element.default_name.curve"]({ number: ordinal }),
  createData: defaultCurveData,
  validateData: validateCurveData,
};

export const CIRCLE_TYPE: CompositionElementType = {
  id: CIRCLE_TYPE_ID,
  label: () => m["composition.type.circle"](),
  defaultName: (ordinal) => m["composition.element.default_name.circle"]({ number: ordinal }),
  createData: defaultCircleData,
  validateData: validateCircleData,
};

export const RECTANGLE_TYPE: CompositionElementType = {
  id: RECTANGLE_TYPE_ID,
  label: () => m["composition.type.rectangle"](),
  defaultName: (ordinal) => m["composition.element.default_name.rectangle"]({ number: ordinal }),
  createData: defaultRectangleData,
  validateData: validateRectangleData,
};

export const REGULAR_POLYGON_TYPE: CompositionElementType = {
  id: REGULAR_POLYGON_TYPE_ID,
  label: () => m["composition.type.regular_polygon"](),
  defaultName: (ordinal) => m["composition.element.default_name.regular_polygon"]({ number: ordinal }),
  createData: defaultRegularPolygonData,
  validateData: validateRegularPolygonData,
};

export const POLYGON_TYPE: CompositionElementType = {
  id: POLYGON_TYPE_ID,
  label: () => m["composition.type.polygon"](),
  defaultName: (ordinal) => m["composition.element.default_name.polygon"]({ number: ordinal }),
  createData: defaultPolygonData,
  validateData: validatePolygonData,
};

/** A picture by URL (GitHub issue #1113). Added from the image dialog, which fixes the URL and the first frame. */
export const IMAGE_TYPE: CompositionElementType = {
  id: IMAGE_TYPE_ID,
  label: () => m["composition.type.image"](),
  defaultName: (ordinal) => m["composition.element.default_name.image"]({ number: ordinal }),
  createData: () => {
    throw new Error("An image is created from its URL");
  },
  validateData: validateImageData,
  needsInit: true,
};

/** The written solution of the maze as a table of symbols (GitHub issue #1103). */
export const WALKTHROUGH_TYPE: CompositionElementType = {
  id: WALKTHROUGH_TYPE_ID,
  label: () => m["composition.type.walkthrough"](),
  defaultName: (ordinal) => m["composition.element.default_name.walkthrough"]({ number: ordinal }),
  createData: defaultWalkthroughData,
  validateData: validateWalkthroughData,
};

/** The tessellation's grid as a background element (GitHub issue #1104). */
export const GRID_TYPE: CompositionElementType = {
  id: GRID_TYPE_ID,
  label: () => m["composition.type.grid"](),
  defaultName: gridElementName,
  createData: defaultGridData,
  validateData: validateGridData,
};

export const ELEMENT_TYPES: readonly CompositionElementType[] = [
  TEXT_TYPE, LINE_TYPE, CURVE_TYPE, CIRCLE_TYPE, RECTANGLE_TYPE, REGULAR_POLYGON_TYPE, POLYGON_TYPE, IMAGE_TYPE, WALKTHROUGH_TYPE, GRID_TYPE, MAZE_AREA_TYPE,
];

export function resolveElementType(id: string): CompositionElementType | null {
  return ELEMENT_TYPES.find((t) => t.id === id) ?? null;
}

/** The composition is part of the Compositions and Image Export features only: in every other feature the canvas is what it
 *  always was. It is drawn on both cards and edited on the Compositions card alone (GitHub issue #1120). */
export function compositionActive(state: Pick<MazeStore, "openCard">): boolean {
  return state.openCard === "compositions" || state.openCard === "image_export";
}

/** Whether the canvas edits the composition: on the Compositions card, where its panels live. */
export function compositionEditing(state: Pick<MazeStore, "openCard">): boolean {
  return state.openCard === "compositions";
}

/** Whether the active floor's own picture and its overlays are drawn: always outside the export feature, and there only
 *  while the composition shows it (`compositionShowsMaze`). */
export function floorPictureShown(state: Pick<MazeStore, "openCard" | "compositions" | "activeCompositionId">): boolean {
  return !compositionActive(state) || compositionShowsMaze(state);
}

/** The maze picture belongs to the composition: it is drawn only while the active composition has a visible
 *  element of a type that renders it. With no such element the canvas shows only the composition's elements. */
export function compositionShowsMaze(
  state: Pick<CompositionState, "compositions" | "activeCompositionId">,
  resolve: (id: string) => CompositionElementType | null = resolveElementType,
): boolean {
  const composition = state.compositions.find((c) => c.id === state.activeCompositionId);
  return !!composition?.elements.some((e) => e.visible && resolve(e.type)?.rendersMaze);
}
