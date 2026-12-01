import type { Container } from "pixi.js";
import type { MazeAreaData } from "../../composition/mazeAreaData";
import type { TestTextData } from "../../composition/elementTypes";
import { makeCenteredLabel } from "../renderers/msdfFont";
import { TEST_TEXT_FONT, testTextLayout } from "./testTextLayout";
import { MazeAreaDisplay } from "./MazeAreaDisplay";

/** The Pixi object of one composition element. One that draws the maze follows the canvas viewport (culling, pixel-sized
 *  strokes) through `onViewportChanged`, which `CompositionLayer` calls with the viewport in world units. */
export type CompositionDisplay = Container & { onViewportChanged?(x: number, y: number, w: number, h: number, scale: number): void };

/** Builds the Pixi object of one composition element from its type's `data`, positioned in the canvas's world units. */
export type CompositionElementDisplay = (data: unknown) => CompositionDisplay;

function testTextDisplay(raw: unknown): Container {
  const d = raw as TestTextData;
  const label = makeCenteredLabel(d.text, TEST_TEXT_FONT, d.fontSize, Number.parseInt(d.color.slice(1), 16));
  const { originX, originY } = testTextLayout(d);
  label.position.set(originX, originY);
  return label;
}

/** One display factory per registered element type id (`ELEMENT_TYPES`); a test fails when a type has none. */
export const COMPOSITION_ELEMENT_DISPLAYS: Record<string, CompositionElementDisplay> = {
  test_text: testTextDisplay,
  maze_area: (data) => new MazeAreaDisplay(data as MazeAreaData),
};
