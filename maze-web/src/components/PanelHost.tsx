import { useLayoutEffect } from "react";
import { useMazeStore } from "../store/mazeStore";
import type { FeatureId } from "../store/tessellationTypes";
import { PanelEntryContext } from "./panelContext";
import { panelView } from "./panelViews";

/** Renders the side panel stack of one feature (GitHub issue #1116), bottom to top. Hidden entries stay
 *  mounted so their own state survives underneath; which one is shown is decided by the store
 *  (`selectActivePanelUid`). The first visit of a feature gives it its initial stack. */
export function PanelHost({ feature }: { feature: FeatureId }) {
  const stack = useMazeStore((s) => s.panelStacks[feature]);
  const ensureInitialStack = useMazeStore((s) => s.ensureInitialStack);
  useLayoutEffect(() => { ensureInitialStack(feature); }, [feature, ensureInitialStack]);
  return (
    <>
      {(stack ?? []).map((entry) => {
        const View = panelView(entry.kind);
        if (!View) return null;
        return (
          <PanelEntryContext.Provider key={entry.uid} value={entry}>
            <View />
          </PanelEntryContext.Provider>
        );
      })}
    </>
  );
}
