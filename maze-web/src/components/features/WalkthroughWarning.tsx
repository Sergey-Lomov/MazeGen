import { WarningBubble } from "../WarningBubble";
import { useMazeStore } from "../../store/mazeStore";
import { elementProblem } from "../../composition/elementProblems";
import type { WalkthroughData } from "../../composition/walkthroughData";
import { WALKTHROUGH_TYPE_ID } from "../../composition/walkthroughData";

/** The warning shown while the walkthrough is not fully drawn: no route, letters on a field that is not square, or steps that do
 *  not fit the frame (GitHub issue #1103). */
export function WalkthroughWarning({ data }: { data: WalkthroughData }) {
  const message = useMazeStore((s) => elementProblem({ id: "", type: WALKTHROUGH_TYPE_ID, name: "", visible: true, locked: false, rotation: 0, data }, s));
  return message ? <WarningBubble message={message} /> : null;
}
