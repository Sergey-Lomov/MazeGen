import {
  curveControls,
  manualPathMode,
  straightCubicControls,
  type ManualTeleportConnectorMode,
  type ManualTeleportConnectorPath,
} from "./teleportConnectorManual";

/** The pure editing of a manual connector path (polyline or cubic Bezier), shared by every editor that edits such a path: the
 *  teleport connector editor and the composition line (GitHub issue #1102). A path is edited as one flat list of coordinates
 *  (`editableCurvePoints` for a curve, the nodes for a polyline); in a curve every third point from the first is an anchor and
 *  the two points around it are its controls. */

/** The path in `mode`. Going to a curve keeps its controls or makes smooth ones; going back to a polyline keeps them for later. */
export function pathInMode(path: ManualTeleportConnectorPath, mode: ManualTeleportConnectorMode): ManualTeleportConnectorPath {
  return {
    mode,
    nodes: path.nodes,
    controls: mode === "curve" ? path.controls ?? straightCubicControls(path.nodes) : path.controls,
  };
}

/** The flat coordinate list as pairs. */
export function pairsOf(points: readonly number[]): [number, number][] {
  const pairs: [number, number][] = [];
  for (let i = 0; i + 1 < points.length; i += 2) pairs.push([points[i], points[i + 1]]);
  return pairs;
}

/** A path of `mode` from its flat editable coordinates: a curve's anchors and controls are told apart by position. */
export function pathFromPoints(mode: ManualTeleportConnectorMode, points: readonly number[]): ManualTeleportConnectorPath {
  const sequence = pairsOf(points);
  if (mode === "curve") return { mode, nodes: sequence.filter((_, i) => i % 3 === 0), controls: sequence.filter((_, i) => i % 3 !== 0) };
  return { mode, nodes: sequence };
}

/** Splits segment `segment` of a curve at parameter `t`, keeping its shape, and returns the new nodes and controls. */
export function splitCurveSegment(
  path: { nodes: [number, number][]; controls?: [number, number][] },
  segment: number,
  t: number,
): { nodes: [number, number][]; controls: [number, number][] } {
  const nodes = [...path.nodes], controls = [...curveControls(path)];
  const a = nodes[segment], c1 = controls[segment * 2], c2 = controls[segment * 2 + 1], b = nodes[segment + 1];
  const mix = (from: [number, number], to: [number, number]): [number, number] => [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t];
  const ac1 = mix(a, c1), c1c2 = mix(c1, c2), c2b = mix(c2, b);
  const leftControl2 = mix(ac1, c1c2), rightControl1 = mix(c1c2, c2b), node = mix(leftControl2, rightControl1);
  nodes.splice(segment + 1, 0, node);
  controls.splice(segment * 2, 2, ac1, leftControl2, rightControl1, c2b);
  return { nodes, controls };
}

/** Whether the control at `index` and the one on the other side of its anchor lie on one line through the anchor. */
export function isCurvePairAligned(points: readonly number[], index: number): boolean {
  if (index % 3 === 0) return false;
  const anchor = index % 3 === 1 ? index - 1 : index + 1;
  const paired = index % 3 === 1 ? index - 2 : index + 2;
  if (paired < 0 || paired >= points.length / 2) return false;
  const ax = points[anchor * 2], ay = points[anchor * 2 + 1];
  const dx = points[index * 2] - ax, dy = points[index * 2 + 1] - ay;
  const pdx = points[paired * 2] - ax, pdy = points[paired * 2 + 1] - ay;
  const lengths = Math.hypot(dx, dy) * Math.hypot(pdx, pdy);
  return lengths > 0 && dx * pdx + dy * pdy < 0 && Math.abs(dx * pdy - dy * pdx) / lengths < .02;
}

/** Whether the pair of the dragged control stays on one line for the rest of a drag: it was aligned when the drag began, or it is
 *  aligned now (a released pair brought back onto its line by `moveCurvePoint` keeps to it). Alt (`breakAlignment`) drops the lock, so the pair stays free after Alt is released. Shared by the connector editor and the
 *  curve element, so Alt, Shift and the alignment behave alike; the drag takes `alignmentLocked` as it was before the move and
 *  stores the result after it. */
export function stickyAlignment(alignmentLocked: boolean, points: readonly number[], index: number, breakAlignment = false): boolean {
  return !breakAlignment && (alignmentLocked || isCurvePairAligned(points, index));
}

/** One step of dragging a curve point, shared by the connector editor and the curve element so they behave alike: moves the point
 *  (`moveCurvePoint`) and returns the pair's alignment lock for the next step (`stickyAlignment`). */
export function dragCurvePoint(points: number[], index: number, point: readonly [number, number], modifiers: { symmetric: boolean; breakAlignment: boolean }, alignmentLocked: boolean): boolean {
  moveCurvePoint(points, index, point, modifiers.symmetric, modifiers.breakAlignment, alignmentLocked);
  return stickyAlignment(alignmentLocked, points, index, modifiers.breakAlignment);
}

/** Moves point `index` of a curve's flat list to `point`, in place. An anchor takes its controls along. A control moves alone,
 *  except that its pair across the anchor follows to keep the line smooth (`alignmentLocked`, a pair that was aligned when the
 *  drag began) or mirrors it (`symmetric`); `breakAlignment` moves it alone. A free pair snaps the dragged control onto the line
 *  when it comes close. */
export function moveCurvePoint(points: number[], index: number, point: readonly [number, number], symmetric: boolean, breakAlignment: boolean, alignmentLocked: boolean): void {
  const offset = index * 2, before: [number, number] = [points[offset], points[offset + 1]];
  points[offset] = point[0]; points[offset + 1] = point[1];
  if (index % 3 === 0) {
    const dx = point[0] - before[0], dy = point[1] - before[1];
    for (const control of [index - 1, index + 1]) if (control >= 0 && control < points.length / 2 && control % 3 !== 0) {
      points[control * 2] += dx; points[control * 2 + 1] += dy;
    }
    return;
  }
  const anchor = index % 3 === 1 ? index - 1 : index + 1;
  const paired = index % 3 === 1 ? index - 2 : index + 2;
  if (breakAlignment || paired < 0 || paired >= points.length / 2) return;
  const ax = points[anchor * 2], ay = points[anchor * 2 + 1];
  const dx = point[0] - ax, dy = point[1] - ay, length = Math.hypot(dx, dy);
  const pairedLength = Math.hypot(points[paired * 2] - ax, points[paired * 2 + 1] - ay);
  if (length === 0 || pairedLength === 0) return;
  const pdx = points[paired * 2] - ax, pdy = points[paired * 2 + 1] - ay;
  const snap = (dx * pdx + dy * pdy) < 0 && Math.abs(dx * pdy - dy * pdx) / (length * pairedLength) < .14;
  if (alignmentLocked || symmetric) {
    const otherLength = symmetric ? length : pairedLength;
    points[paired * 2] = ax - dx / length * otherLength;
    points[paired * 2 + 1] = ay - dy / length * otherLength;
  } else if (snap) {
    // A free (already broken) pair only snaps the dragged point for this pointer position.
    points[offset] = ax - pdx / pairedLength * length;
    points[offset + 1] = ay - pdy / pairedLength * length;
  }
}

/** The path without the node at `nodeIndex`, with smooth controls remade for a curve; `null` for an end node, which is kept. */
export function pathWithoutNode(path: ManualTeleportConnectorPath, nodeIndex: number): ManualTeleportConnectorPath | null {
  if (nodeIndex <= 0 || nodeIndex >= path.nodes.length - 1) return null;
  const nodes = path.nodes.filter((_, i) => i !== nodeIndex);
  return manualPathMode(path) === "curve" ? { mode: "curve", nodes, controls: straightCubicControls(nodes) } : { mode: "polyline", nodes };
}
