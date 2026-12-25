import { createContext, useContext } from "react";
import type React from "react";

const InlineRowLabelsContext = createContext(false);

/** Rows below it keep their label on one line (cut with an ellipsis at its **start** when it does not fit, so the end of a path stays readable) instead of wrapping it, for a list whose labels are long paths
 *  ("Value → Text → Size") and whose rows must stay one line tall. The slider row also drops its track when too little room is left for it. */
export const InlineRowLabels = InlineRowLabelsContext.Provider;

export const useInlineRowLabels = (): boolean => useContext(InlineRowLabelsContext);

/** Merged over the label style of a row under `InlineRowLabels`. The right-to-left direction moves the cut (and its ellipsis) to the start of the text; the text itself is
 *  kept left-to-right by `RowLabelText`. */
export const INLINE_LABEL_STYLE: React.CSSProperties = { whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", minWidth: 0, direction: "rtl", textAlign: "left" };

/** For a flex wrapper around a label under `InlineRowLabels`: lets the label shrink. */
export const INLINE_LABEL_GROUP_STYLE: React.CSSProperties = { minWidth: 0, overflow: "hidden" };

/** The text of a row label: isolated left-to-right under `InlineRowLabels`, where the label's own direction is right-to-left to cut it from the start. */
export function RowLabelText({ children }: { children: string }): React.ReactElement {
  return useInlineRowLabels() ? <bdi dir="ltr">{children}</bdi> : <>{children}</>;
}

/** The style a row's label gets on top of its own. */
export function useInlineLabelStyle(): React.CSSProperties | undefined {
  return useInlineRowLabels() ? INLINE_LABEL_STYLE : undefined;
}
