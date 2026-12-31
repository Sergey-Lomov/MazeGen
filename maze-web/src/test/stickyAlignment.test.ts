import { describe, expect, it } from "vitest";
import { isCurvePairAligned, dragCurvePoint, moveCurvePoint, stickyAlignment } from "../domain/renderers/connectorPathEdit";

// Point indices: anchor 0, controls 1 and 2, anchor 3, controls 4 and 5, anchor 6.
const aligned = () => [0, 0, 10, 0, 20, 5, 30, 0, 40, -5, 50, 0, 60, 0];
const bent = () => [0, 0, 10, 0, 20, 5, 30, 0, 40, 5, 50, 0, 60, 0];

describe("stickyAlignment (GitHub issue #1120)", () => {
  it("is on when the pair is aligned now, off when it is free and was not locked", () => {
    expect(isCurvePairAligned(aligned(), 2)).toBe(true);
    expect(stickyAlignment(false, aligned(), 2)).toBe(true);
    expect(stickyAlignment(false, bent(), 2)).toBe(false);
  });

  it("drops the lock while Alt breaks the alignment, so the pair stays free after Alt is released", () => {
    expect(stickyAlignment(true, aligned(), 2, true)).toBe(false);
  });

  it("stays on once locked, even when the pair is no longer on its line", () => {
    expect(stickyAlignment(true, bent(), 2)).toBe(true);
  });

  it("keeps the pair free after Alt is released mid-drag, and re-aligns only when the control returns to the line", () => {
    const points = aligned();
    let locked = stickyAlignment(false, points, 2);
    expect(locked).toBe(true);
    // Alt held: the control leaves the line alone, the pair stays put.
    moveCurvePoint(points, 2, [20, 20], false, true, locked);
    locked = stickyAlignment(locked, points, 2, true);
    expect(locked).toBe(false);
    const pairBefore = [points[8], points[9]];
    // Alt released, still far from the line: the pair does not follow.
    moveCurvePoint(points, 2, [22, 25], false, false, locked);
    locked = stickyAlignment(locked, points, 2);
    expect(locked).toBe(false);
    expect([points[8], points[9]]).toEqual(pairBefore);
    // Brought back onto the line: it snaps and the drag keeps the pair aligned.
    moveCurvePoint(points, 2, [20, 5], false, false, locked);
    expect(stickyAlignment(locked, points, 2)).toBe(true);
  });

  it("dragCurvePoint moves the point and returns the lock for the next step", () => {
    const points = aligned();
    expect(dragCurvePoint(points, 2, [20, 8], { symmetric: false, breakAlignment: false }, true)).toBe(true);
    expect(dragCurvePoint(points, 2, [20, 20], { symmetric: false, breakAlignment: true }, true)).toBe(false);
    expect(points.slice(4, 6)).toEqual([20, 20]);
  });
});
