import { useCallback, useEffect, useRef } from "react";

/** Tells the color-picker model editors (`RgbModelEditor`, `HslModelEditor`, `OklchModelEditor`) apart an *outside* change of
 *  the working color from their own commits.
 *
 *  "Outside" vs "this editor's own edit" is told apart by an internal `expectedColor` ref: every commit the editor makes
 *  must call `markSelfEdit(nextColor)` so the matching `color` prop update is recognised as self-inflicted and left alone.
 *  Any other `color` change runs `onExternalChange` (for editors that keep derived model state, e.g. HSL).
 *
 *  @param color            the working color prop, watched for outside changes
 *  @param onExternalChange optional — run when `color` changes from outside
 */
export function useChannelInputs(
  color: number,
  onExternalChange?: (color: number) => void,
) {
  const expectedColor = useRef(color);
  const onExternalRef = useRef(onExternalChange);
  onExternalRef.current = onExternalChange;

  useEffect(() => {
    if (color !== expectedColor.current) {
      expectedColor.current = color;
      onExternalRef.current?.(color);
    }
  }, [color]);

  /** Record a color this editor itself just produced so its `color` prop update isn't treated as
   *  an outside change. Call it on every commit before / with `onChange`. */
  const markSelfEdit = useCallback((nextColor: number) => {
    expectedColor.current = nextColor;
  }, []);

  return { markSelfEdit };
}
