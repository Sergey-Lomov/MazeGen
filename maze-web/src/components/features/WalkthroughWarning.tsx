import { useMemo, useState, type CSSProperties } from "react";
import { WarningBubble } from "../WarningBubble";
import { Modal } from "../Modal";
import { useMazeStore } from "../../store/mazeStore";
import { walkthroughProblemMessage } from "../../composition/elementProblems";
import { NO_STEPS, projectWalkthroughSteps, walkthroughProblem } from "../../composition/walkthroughRoute";
import type { WalkthroughData } from "../../composition/walkthroughData";
import { presetEndpoint } from "../../domain/presetEndpoint";
import { uniqueCoordinateTargets, type CoordinateWarning } from "../../domain/coordinateWarning";
import { useCoordinateWarningHover } from "../useCoordinateWarningHover";
import { typography, muted } from "../../styles/theme";
import * as m from "~/paraglide/messages";

/** The warning shown while the walkthrough is not fully drawn: no route, letters on a field that is not square, or steps that do
 *  not fit the frame (GitHub issue #1103). The orientation warnings carry an explanation behind the info glyph of the standard warning bubble, and the
 *  ambiguous places light up on the canvas while the warning is hovered (GitHub issue #1135). `name` prefixes the message where
 *  the warning is listed among other elements' (the Compositions card). */
export function WalkthroughWarning({ data, name }: { data: WalkthroughData; name?: string }) {
  const [infoOpen, setInfoOpen] = useState(false);
  const problem = useMazeStore((s) => walkthroughProblem(s, data));
  const message = walkthroughProblemMessage(problem);
  // The memoized steps are a stable selector result; filtering them in the selector would return a new array every time. Only the
  // relative orientation has ambiguous steps to light up, so the other orientations (marks included) do not build steps here.
  const steps = useMazeStore((s) => (data.orientation === "relative" ? projectWalkthroughSteps(s, data.mode, "relative") : NO_STEPS));
  const warning = useMemo<CoordinateWarning>(() => ({
    severity: "warning",
    targets: problem === "relative_ambiguous"
      ? uniqueCoordinateTargets(steps.filter((step) => step.ambiguous).map((step) => presetEndpoint([step.cell.x, step.cell.y], undefined, step.cell.level)))
      : [],
  }), [problem, steps]);
  const hover = useCoordinateWarningHover(warning);
  if (!message) return null;
  const text = name ? `${name}: ${message}` : message;
  const description = problem === "absolute_with_gluings"
    ? m["composition.walkthrough.problem.absolute_with_gluings_info"]()
    : problem === "relative_ambiguous" ? m["composition.walkthrough.problem.relative_ambiguous_info"]() : null;
  const tip = problem === "relative_ambiguous" ? m["composition.walkthrough.problem.relative_ambiguous_tip"]() : null;
  if (description === null) return <WarningBubble message={text} />;
  return (
    <>
      <WarningBubble message={text} onInfo={() => setInfoOpen(true)} onMouseEnter={hover.onMouseEnter} onMouseLeave={hover.onMouseLeave} />
      {infoOpen && (
        <Modal title={message} onClose={() => setInfoOpen(false)}>
          <p style={styles.description}>{description}</p>
          {tip !== null && <p style={{ ...styles.description, marginTop: 12 }}>{tip}</p>}
        </Modal>
      )}
    </>
  );
}

const styles: Record<string, CSSProperties> = {
  description: { margin: 0, ...muted(typography.body), lineHeight: 1.5 },
};
