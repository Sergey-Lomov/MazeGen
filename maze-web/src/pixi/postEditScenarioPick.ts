import type { useMazeStore } from "../store/mazeStore";
import { activeFloorLevel } from "../store/storeHelpers";
import { pickEdgeAtPosition } from "../domain/edgeHitTesting";
import { pointerCellAtConfig } from "../domain/pointerInteraction";
import { encodePoint } from "../domain/tessellationProjection";
import { edgeKey, nodeEndpoint, type PostEditEndpoint } from "../domain/postEditEndpoint";
import type { ScenarioCell, ScenarioPassageKind } from "../scenario/scenarioModel";
import { pickSubjectOf, type PickedScenarioPosition } from "../scenario/scenarioPositionPick";
import type { NodeDto } from "../wasm/types";
import type { PostEditRenderer } from "./PostEditRenderer";
import { NO_POSITION, type PositionResolution } from "./scenarioPositionResolve";

type State = ReturnType<typeof useMazeStore.getState>;

/** The scenario cell a post-edit endpoint stands in. */
export function cellOfPostEditEndpoint(endpoint: PostEditEndpoint, nodes: readonly NodeDto[]): ScenarioCell | null {
  if (endpoint.kind === "split") return { x: endpoint.point[0], y: endpoint.point[1], level: endpoint.level ?? 0, slot: endpoint.slotId };
  const node = nodes.find((n) => n.id === endpoint.id);
  return node ? { x: node.x, y: node.y, level: node.level ?? 0 } : null;
}

function isAt(cell: ScenarioCell | null, point: [number, number], level: number): boolean {
  return cell !== null && cell.x === point[0] && cell.y === point[1] && cell.level === level;
}

/** The ends of a passage as the picked position of a scenario passage: it runs from `from` to `to`. */
function passageOf(from: PostEditEndpoint, to: PostEditEndpoint, nodes: readonly NodeDto[]): PickedScenarioPosition | null {
  const a = cellOfPostEditEndpoint(from, nodes);
  const b = cellOfPostEditEndpoint(to, nodes);
  return a && b ? { target: "passage", from: a, to: b } : null;
}

/** What a click at viewport point (`vpX`, `vpY`) of the post-edit view picks as the position of a scenario component (GitHub issue #1177), the
 *  counterpart of the presets' `resolveScenarioPosition`: a cell for a node event, else the passage of `passageKind` under the pointer. A plain passage
 *  is picked by its side (only an open one: nothing happens on a wall, unless `allowWall`: a carried element may be dropped on a wall, which the move then opens); a teleport, a vertical passage or an elevator by the cell one of its ends is in. */
export function resolvePostEditScenarioPosition(
  state: State,
  renderer: PostEditRenderer,
  vpX: number,
  vpY: number,
  click: boolean,
  target: "cell" | "passage",
  passageKind: ScenarioPassageKind | undefined,
  allowWall = false,
): PositionResolution {
  const cfg = state.floorFields[state.activeFloorId].fieldConfig;
  const level = activeFloorLevel(state) ?? 0;
  const cellSet = renderer.getCachedCellSet();
  const [cx, cy] = pointerCellAtConfig(cfg, vpX, vpY);
  const inField = cellSet.has(encodePoint(cx, cy));
  const nodes = state.nodes;
  const onLevel = (position: PickedScenarioPosition | null): [number, number][] => {
    if (position?.target !== "passage") return [];
    return [position.from, position.to].filter((c) => c.level === level).map((c): [number, number] => [c.x, c.y]);
  };

  switch (pickSubjectOf(target, passageKind)) {
    case "cell":
      return inField ? { ...NO_POSITION, position: { target: "cell", cell: { x: cx, y: cy, level } }, cells: [[cx, cy]] } : NO_POSITION;
    case "basic": {
      const edge = pickEdgeAtPosition(vpX, vpY, cfg, renderer.getCachedCells(), cellSet, !click);
      if (!edge) return NO_POSITION;
      const original = (point: [number, number]) => nodes.find((n) => n.x === point[0] && n.y === point[1] && (n.level ?? 0) === level && n.i === 0);
      const a = original(edge.from);
      const b = original(edge.to);
      const edges = state.postEditDraftEdges ?? {};
      const open = a && b && [edges[edgeKey(nodeEndpoint(a.id), nodeEndpoint(b.id))], edges[edgeKey(nodeEndpoint(b.id), nodeEndpoint(a.id))]]
        .some((e) => e !== undefined && e.kind !== "wall");
      if (!open && !allowWall) return NO_POSITION;
      return { ...NO_POSITION, edge, position: { target: "passage", from: { x: edge.from[0], y: edge.from[1], level }, to: { x: edge.to[0], y: edge.to[1], level } } };
    }
    case "teleport": {
      if (!inField) return NO_POSITION;
      const entry = state.postEditDraftTeleports.find((t) => isAt(cellOfPostEditEndpoint(t.from, nodes), [cx, cy], level) || isAt(cellOfPostEditEndpoint(t.to, nodes), [cx, cy], level));
      if (!entry) return NO_POSITION;
      const backward = entry.direction === "backward";
      const position = passageOf(backward ? entry.to : entry.from, backward ? entry.from : entry.to, nodes);
      return position ? { ...NO_POSITION, position, cells: onLevel(position) } : NO_POSITION;
    }
    case "vertical_passage": {
      if (!inField) return NO_POSITION;
      const entry = state.postEditDraftVerticalPassages.find((p) => isAt(cellOfPostEditEndpoint(p.from, nodes), [cx, cy], level) || isAt(cellOfPostEditEndpoint(p.to, nodes), [cx, cy], level));
      if (!entry) return NO_POSITION;
      const backward = entry.direction === "backward";
      const position = passageOf(backward ? entry.to : entry.from, backward ? entry.from : entry.to, nodes);
      return position ? { ...NO_POSITION, position, cells: onLevel(position) } : NO_POSITION;
    }
    case "elevator": {
      if (!inField) return NO_POSITION;
      const entry = state.postEditDraftElevators.find((e) => e.floors.some((f) => isAt(cellOfPostEditEndpoint(f, nodes), [cx, cy], level)));
      const clicked = entry?.floors.find((f) => isAt(cellOfPostEditEndpoint(f, nodes), [cx, cy], level));
      if (!entry || !clicked) return NO_POSITION;
      const levelOf = (f: PostEditEndpoint) => cellOfPostEditEndpoint(f, nodes)?.level ?? 0;
      const others = entry.floors.filter((f) => f !== clicked);
      const nearest = (list: PostEditEndpoint[]) => list.reduce<PostEditEndpoint | null>((best, f) => (best === null || Math.abs(levelOf(f) - level) < Math.abs(levelOf(best) - level) ? f : best), null);
      const other = nearest(others.filter((f) => levelOf(f) > level)) ?? nearest(others);
      const position = other ? passageOf(clicked, other, nodes) : null;
      return position ? { ...NO_POSITION, position, cells: onLevel(position) } : NO_POSITION;
    }
  }
}
