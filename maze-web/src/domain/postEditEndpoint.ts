import type { PostEditEdge } from "../store/postEditTypes";

/** The point+slot half of `PostEditEndpoint` (below), standalone — identifies one of a split
 * point's extra nodes by its stable per-point `slotId`. Always describes *some* added slot, never
 * "a point with no slot" (that's `PostEditEndpoint`'s separate `node` variant, or `PresetEndpoint`
 * with `slotId: undefined` — see `presetEndpoint.ts`). Shared between post-edit and preset-stage
 * split-node addressing so both sides compare/key slots identically. */
export interface SplitRef {
  point: [number, number];
  slotId: number;
}

export function splitRefsEqual(a: SplitRef, b: SplitRef): boolean {
  return a.point[0] === b.point[0] && a.point[1] === b.point[1] && a.slotId === b.slotId;
}

export function splitRefKey(ref: SplitRef): string {
  return `${ref.point[0]},${ref.point[1]}:${ref.slotId}`;
}

/** One endpoint of a post-edit edge/teleport/start/finish reference (GitHub issue #221). A tile's
 * point can resolve to more than one graph node ("split point") — a `node` endpoint is a plain
 * already-resolved `NodeId`; a `split` endpoint addresses one of a split point's extra nodes by
 * its stable per-point `slotId`, since the JS side never predicts the real `NodeId` a not-yet-
 * confirmed split node will get (see `postEditSlice.ts`'s `addSplitNode`).
 *
 * `NodeId` is not a stable cross-confirm identifier for a split node: `compute_analytics` rebuilds
 * the graph from scratch on every call, and `NodeId` is `IdGenerator`'s sequential counter — its
 * value depends on how many other nodes were created earlier in that specific call. Any raw
 * `NodeId` kept across two `confirmPostEdit` calls can silently point at the wrong node once the
 * set of split points changes (see the plan for GitHub issue #221, "Ключевое архитектурное
 * решение"). That's why `PostEditEdge`/`PostEditTeleportEntry`/`PostEditMeta`'s `from`/`to`/
 * `start`/`finish` are all `PostEditEndpoint`, not a bare `number` — the point/slotId reference
 * survives across confirms; only the resolved id, looked up fresh each time, doesn't need to. */
export type PostEditEndpoint =
  | { kind: "node"; id: number }
  | ({ kind: "split"; level?: number } & SplitRef);

/** A single maze cell address for a `PostEditHoveredEntity` (below) — `level` `undefined` means
 * floor 0, same convention `PostEditEndpoint`'s own `level` field uses. */
export interface PostEditHoverPoint {
  point: [number, number];
  level?: number;
}

/** A canvas highlight target for a hovered "Changes" panel bubble (GitHub issue #546) or a
 * "Manage split nodes" link bubble (GitHub issue #237, which this supersedes as
 * `postEditHoveredLink`'s replacement) — mirrors `HoveredDebugRef`'s node/edge/region split
 * (`debugArenaTypes.ts`) since every `PostEditCommand` entity reduces to one of these three
 * shapes: a single point (`setMeta`, `addSplitNode`, `rotateSplitPoint`, ...), a from/to pair (an
 * edge, teleport, or vertical passage), or several points with no pairwise structure (an
 * elevator's floor list). Every variant addresses a maze cell directly by `PostEditHoverPoint`
 * (`[x, y]` + `level`) rather than through a `PostEditEndpoint` — both callers (the "Changes"
 * panel, "Manage split nodes"' link bubbles) already have a specific resolved node in hand by the
 * time they set this, and a cell address is all `PostEditRenderer` needs to draw either primitive:
 * a split point's every node (original plus every slot) shares one cell, so "highlight this point"
 * never needs to pick a specific node/slot, and a `link`'s two cells need no slot precision either
 * once the caller has already resolved which node it means. `PostEditRenderer` draws `point`/
 * `points` via the shared `RegionHighlightRenderer` (single-cell fill, same primitive
 * `DebugRefHighlightOverlay` uses for a `node` ref) and `link` via `NodeEdgeHighlightRenderer`
 * (line + end markers, unchanged from the old `postEditHoveredLink`). */
export type PostEditHoveredEntity =
  // `danger` switches the canvas hover color to the destructive red used by deletion log events.
  // `highlightMode` controls whether the cell highlight is inset (ordinary) or outset (split
  // entities, whose highlight must expand beyond the cell rather than shrink inside it).
  | ({ kind: "point" } & PostEditHoverPoint & { danger?: boolean; highlightMode?: "inset" | "outset" })
  | { kind: "link"; from: PostEditHoverPoint; to: PostEditHoverPoint; highlightStyle?: "line" | "one_way" | "boundary"; color?: number; danger?: boolean; highlightMode?: "inset" | "outset" }
  | { kind: "points"; points: PostEditHoverPoint[]; danger?: boolean; highlightMode?: "inset" | "outset" }
  // Several entities lit at once (GitHub issue #1177: the scenario elements that read a variable); each item draws as it would alone.
  | { kind: "group"; items: PostEditHoveredEntity[]; danger?: boolean; highlightMode?: "inset" | "outset" };

/** Resolves a `PostEditEndpoint` to the `PostEditHoverPoint` `PostEditHoveredEntity` needs — a
 * `split` endpoint already carries its own `point`/`level` directly; a `node` endpoint is looked up
 * in `nodeById` (the confirmed snapshot). `undefined` if a `node` endpoint's id isn't in `nodeById`
 * yet (not yet confirmed, or a stale command after a point-reset pruned the node it referenced) —
 * same "nothing to resolve yet" tolerance `resolveEndpoint` itself has. Shared by
 * `ManageSplitNodesDialog` (resolving a link bubble's hover target) and `postEditCommandLabels.ts`
 * (resolving a "Changes" panel bubble's), so the two panels' hover targets are computed identically. */
export function resolveEndpointToHoverPoint(
  ep: PostEditEndpoint,
  nodeById: ReadonlyMap<number, { x: number; y: number; level?: number }>,
): PostEditHoverPoint | undefined {
  if (ep.kind === "split") return { point: ep.point, level: ep.level };
  const node = nodeById.get(ep.id);
  return node ? { point: [node.x, node.y], level: node.level } : undefined;
}

export function nodeEndpoint(id: number): PostEditEndpoint {
  return { kind: "node", id };
}

/** `level` is the 0-based `floors` array index this slot lives on, `undefined` meaning floor 0
 * (GitHub issue #358, same "undefined = default" convention `PresetEndpoint.level` uses — see
 * `presetEndpoint.ts`). A `node` endpoint never carries a `level` — the resolved `NodeId` already
 * pins it to a real node wherever that node happens to be, no separate floor tag is needed. */
export function splitEndpoint(point: [number, number], slotId: number, level?: number): PostEditEndpoint {
  return { kind: "split", point, slotId, ...(level !== undefined ? { level } : {}) };
}

/** Structural equality (no resolution) — true whether or not either endpoint currently resolves
 * to a real node. Used to find/remove references to a specific split node regardless of confirm
 * state (e.g. `removeSplitNode`'s edge/teleport/start/finish cleanup). */
export function endpointsEqual(a: PostEditEndpoint, b: PostEditEndpoint): boolean {
  if (a.kind !== b.kind) return false;
  if (a.kind === "node") return a.id === (b as { kind: "node"; id: number }).id;
  const bs = b as { kind: "split"; level?: number } & SplitRef;
  return splitRefsEqual(a, bs) && a.level === bs.level;
}

/** True if `ep` belongs to `level` (GitHub issue #358) — a `split` endpoint is checked against its
 * own `level` field directly; a `node` endpoint has no `level` of its own (see `splitEndpoint`'s
 * doc comment), so it's checked against `floorNodeIds`, the resolved id set for that floor's own
 * nodes (e.g. `selectFloorScopedMaze(...).nodes` mapped to ids) — an id outside that set belongs to
 * another floor. Used to filter a maze-wide, `postEditDraftEdges`/`postEditDraftTeleports`-style
 * collection down to one floor's own entries before handing it to a level-agnostic renderer
 * selector, mirroring `presetConnectionsOnLevel` for the preset side. */
export function endpointOnLevel(ep: PostEditEndpoint, level: number | undefined, floorNodeIds: ReadonlySet<number>): boolean {
  return ep.kind === "node" ? floorNodeIds.has(ep.id) : (ep.level ?? 0) === (level ?? 0);
}

/** Strips a `split` endpoint's own `level` field after `endpointOnLevel` has already confirmed it
 * belongs to the active floor — mirrors `presetConnectionsOnLevel`'s inline `{ ...entry.from, level:
 * undefined }` for the preset side. Every resolver a floor-scoped caller builds afterwards
 * (`buildSplitNodeResolver`'s `nodeMap`/`splitPoints`, via `recordOnLevel`) is keyed by bare
 * `"x,y"` — resolving through `resolveEndpoint` without stripping first would pass the endpoint's
 * original non-zero `level` straight into `resolveSplit`, which then looks up a `"x,y@level"` key
 * that doesn't exist in the already-scoped (suffix-stripped) map, silently failing to resolve every
 * split reference on any floor above the first (GitHub issue #425). A `node` endpoint is returned
 * unchanged (it never carries a `level` of its own). */
export function stripEndpointLevel(ep: PostEditEndpoint): PostEditEndpoint {
  if (ep.kind === "node") return ep;
  return { kind: "split", point: ep.point, slotId: ep.slotId };
}

/** Combines `endpointOnLevel` + `stripEndpointLevel` into one call — returns the level-stripped
 * endpoint when `ep` belongs to `level`, `undefined` otherwise. Prefer this over calling the two
 * separately: every caller that resolves a maze-wide `PostEditEndpoint` against a floor-scoped
 * (bare-keyed) resolver needs both steps together, in this order, and forgetting the strip step
 * after checking on-level silently reintroduces GitHub issue #425's failure mode (a `split`
 * endpoint's own non-zero `level` makes `resolveSplit` look for a `"x,y@level"` key that doesn't
 * exist in the already-scoped map) with no compiler signal, since `stripEndpointLevel` returns the
 * same `PostEditEndpoint` type as its input. `PostEditController.ts` and
 * `ManageSplitNodesDialog.tsx` both had exactly this omission before being fixed to use this
 * helper. */
export function floorScopedEndpoint(
  ep: PostEditEndpoint,
  level: number | undefined,
  floorNodeIds: ReadonlySet<number>,
): PostEditEndpoint | undefined {
  return endpointOnLevel(ep, level, floorNodeIds) ? stripEndpointLevel(ep) : undefined;
}

/** Stable string key for one endpoint: "n42" for a node, "s3,5:7" for a split (point "3,5",
 * slotId 7), "s3,5:7@2" when that split lives on floor index 2. The "n"/"s" prefix keeps the two
 * variants' key spaces disjoint. */
export function endpointKey(ep: PostEditEndpoint): string {
  if (ep.kind === "node") return `n${ep.id}`;
  const base = `s${splitRefKey(ep)}`;
  return ep.level === undefined ? base : `${base}@${ep.level}`;
}

/** Builds a Record key for an edge between two endpoints — replaces every hand-built
 * `${from}-${to}` template literal that assumed `from`/`to` were bare numbers. */
export function edgeKey(from: PostEditEndpoint, to: PostEditEndpoint): string {
  return `${endpointKey(from)}-${endpointKey(to)}`;
}

/** Resolves which node of a split `neighborPoint` genuinely connects back toward the point being
 * (re)built — used when wiring a face automatically (blueprint apply), where the correct partner
 * is whichever of the neighbor's nodes already has an edge, in `draftEdges`, toward any of that
 * point's *pre-blueprint* endpoints (`pointOldEndpoints` — the point is about to be rebuilt by its
 * own blueprint too, so its old identity, not the fresh endpoint the caller is about to write, is
 * what any pre-existing neighbor edge was recorded against), not whichever node happens to be the
 * neighbor's currently active UI slot (GitHub issue #243 — picking "the" active node here silently
 * wired a connection to the wrong node while leaving the neighbor's real connecting node's entry
 * orphaned). Falls back to the active-slot resolution when no such edge exists yet — mirrors the
 * preset-stage `resolvePresetPartnerAt` and the renderer's own `resolveOther`
 * (`buildSplitPassagesCore`). `neighborNodeIds` is every real node currently at `neighborPoint`, in
 * snapshot order (index 0 = original); `neighborSplitSlots` is that point's declared slotId list
 * (sorted order lines up with `neighborNodeIds`' extra entries, same contract as
 * `buildSplitNodeResolver`). `level` is the 0-based floor index `neighborPoint` lives on
 * (`undefined` = floor 0, GitHub issue #358) — folded into the `activeMap` lookup key so a
 * same-(x,y) point's active slot on a different floor isn't picked up by mistake. */
export function resolvePostEditPartnerAt(
  pointOldEndpoints: PostEditEndpoint[],
  neighborPoint: [number, number],
  neighborNodeIds: number[],
  draftEdges: Readonly<Record<string, PostEditEdge>>,
  neighborSplitSlots: number[],
  activeMap: Readonly<Record<string, PostEditEndpoint>>,
  level?: number,
): PostEditEndpoint | null {
  if (neighborNodeIds.length === 0) return null;
  const candidates = buildLogicalCandidates(neighborPoint, neighborNodeIds, neighborSplitSlots, level);
  const result = resolvePartnerForPlacement(pointOldEndpoints, candidates, draftEdges, activeMap, neighborPoint, level);
  return result?.endpoint ?? null;
}

/** True if `ep` is a plain node endpoint equal to `id` — replaces ad-hoc `x === nodeId` checks
 * that assumed a bare number. */
export function endpointIsNode(ep: PostEditEndpoint, id: number): boolean {
  return ep.kind === "node" && ep.id === id;
}

/** One real node at a (possibly split) point, addressable by either of its two equivalent
 * `PostEditEndpoint` forms — `nodeEndpoint(nodeId)` (the resolved id, how a user-drawn edge is
 * keyed) and, for a non-original node, `splitEndpoint(point, slotId, level)` (how a
 * generation-time edge to that same node is keyed, see `resolverForNodeId`'s doc comment). A
 * resolver that only tries one form silently misses an edge recorded under the other (GitHub
 * issue #580). */
export interface LogicalCandidate {
  nodeId: number;
  slotId?: number;
  forms: PostEditEndpoint[];
}

/** Canonical candidate list for one point: original node first, then each slot ascending by
 * `slotId` — the tie-break order every resolver built on `LogicalCandidate` relies on. Built from
 * the same (nodeIds-in-snapshot-order, sorted-slotIds) contract `buildSplitNodeResolver`/
 * `resolverForNodeId` already document (index 0 = original, index k+1 = the k-th sorted slot) —
 * never re-derives node<->slot pairing ad hoc from two independently-ordered arrays. */
export function buildLogicalCandidates(
  point: [number, number],
  nodeIdsInSnapshotOrder: number[],
  splitSlots: number[],
  level?: number,
): LogicalCandidate[] {
  const sortedSlots = [...splitSlots].sort((a, b) => a - b);
  return nodeIdsInSnapshotOrder.map((nodeId, i) => {
    const slotId = i === 0 ? undefined : sortedSlots[i - 1];
    const forms: PostEditEndpoint[] = [nodeEndpoint(nodeId)];
    if (slotId !== undefined) forms.push(splitEndpoint(point, slotId, level));
    return { nodeId, slotId, forms };
  });
}

/** True for a real connection (`basic`/one-way) — false for `wall`. A typed predicate instead of
 * ad hoc `kind === "basic" || kind.startsWith("one_way")` checks scattered across resolvers. */
export function isDecidedPostEditEdge(edge: PostEditEdge): boolean {
  return edge.kind === "basic" || edge.kind === "one_way_forward" || edge.kind === "one_way_backward";
}

export type PairState = "decided" | "wall" | "none";

/** Generic two-pass tiering selector shared by every "which candidate is my partner" resolver
 * (post-edit and preset alike, each supplying its own `classifyPair`). Pass 1 scans every
 * candidate/form/target combination for `"decided"` before Pass 2 even looks at `"wall"` —
 * tiering is structural (two full passes), never a per-iteration priority check, so a later-found
 * decided match always beats an earlier-found wall match regardless of which form of which
 * candidate happened to be tried first. */
export function selectByTiering<C, F>(
  candidates: { forms: F[]; identity: C }[],
  targetForms: F[],
  classifyPair: (target: F, form: F) => PairState,
): { identity: C; form: F; state: "decided" | "wall" } | null {
  for (const pass of ["decided", "wall"] as const) {
    for (const candidate of candidates) {
      for (const form of candidate.forms) {
        for (const target of targetForms) {
          if (classifyPair(target, form) === pass) return { identity: candidate.identity, form, state: pass };
        }
      }
    }
  }
  return null;
}

function classifyPostEditPair(
  draftEdges: Readonly<Record<string, PostEditEdge>>,
  target: PostEditEndpoint,
  form: PostEditEndpoint,
): PairState {
  const fwd = draftEdges[edgeKey(target, form)];
  const bwd = draftEdges[edgeKey(form, target)];
  if ((fwd && isDecidedPostEditEdge(fwd)) || (bwd && isDecidedPostEditEdge(bwd))) return "decided";
  if (fwd?.kind === "wall" || bwd?.kind === "wall") return "wall";
  return "none";
}

/** Whether `neighborPoint`'s nodes already have a decided/wall connection toward one of
 * `targetForms` — no active-slot/original fallback (see `resolvePartnerForPlacement` for that).
 * `null` means no evidence at all, not "no connection" — `resolvePartnerForPlacement` (this
 * module's sole caller) falls through to the active-slot/original tiers when this returns `null`. */
function findFacePartnerEvidence(
  targetForms: PostEditEndpoint[],
  candidates: LogicalCandidate[],
  draftEdges: Readonly<Record<string, PostEditEdge>>,
): { endpoint: PostEditEndpoint; state: "decided" | "wall" } | null {
  const result = selectByTiering(
    candidates.map((c) => ({ forms: c.forms, identity: c })),
    targetForms,
    (target, form) => classifyPostEditPair(draftEdges, target, form),
  );
  return result ? { endpoint: result.form, state: result.state } : null;
}

/** `findFacePartnerEvidence` plus an active-slot/original fallback for callers that need SOME
 * partner regardless of whether real evidence exists (face preview, blueprint-apply) — the
 * fallback is validated against `candidates` first, so a stale `activeMap` entry (referencing a
 * node that no longer exists at `neighborPoint`) is never returned (falls through to `original`
 * instead). `source` tells the caller which tier actually produced the result. */
export function resolvePartnerForPlacement(
  targetForms: PostEditEndpoint[],
  candidates: LogicalCandidate[],
  draftEdges: Readonly<Record<string, PostEditEdge>>,
  activeMap: Readonly<Record<string, PostEditEndpoint>>,
  neighborPoint: [number, number],
  level?: number,
): { endpoint: PostEditEndpoint; source: "decided" | "wall" | "active" | "original" } | null {
  const evidence = findFacePartnerEvidence(targetForms, candidates, draftEdges);
  if (evidence) return { endpoint: evidence.endpoint, source: evidence.state };
  const key = level === undefined ? `${neighborPoint[0]},${neighborPoint[1]}` : `${neighborPoint[0]},${neighborPoint[1]}@${level}`;
  const active = activeMap[key];
  if (active) {
    // A stale/unresolved active entry (e.g. a not-yet-confirmed split slot) is only normalized to
    // its candidate's canonical `nodeEndpoint` form once it's confirmed matching one of
    // `candidates`' own forms — same as `resolvePostEditPartnerAt` always did, so the returned
    // endpoint stays consistent with every other candidate this function returns. A `node`-kind
    // active is already canonical either way. An unresolved `split`-kind active matching no
    // candidate (its slot isn't confirmed into `candidates` yet) is returned as-is — there is
    // nothing to resolve it against yet, and falling through to `original` here would silently
    // discard a real (if not yet confirmed) active choice.
    const match = candidates.find((c) => c.forms.some((f) => endpointsEqual(f, active)));
    return match ? { endpoint: nodeEndpoint(match.nodeId), source: "active" } : { endpoint: active, source: "active" };
  }
  return candidates[0] ? { endpoint: candidates[0].forms[0], source: "original" } : null;
}

/** Resolves an endpoint to a real `NodeId`, if possible. A `node` endpoint resolves trivially;
 * a `split` endpoint resolves via `resolveSplit`, built by the caller from the latest confirmed
 * snapshot (see `PostEditController`'s `buildNodeMap`). Returns `undefined` if it doesn't resolve
 * (yet) — see the module doc comment on when that happens and how each caller handles it:
 * - Canvas/renderer (`postEditTeleportsToDto`/`postEditEdgesToDto`): silently drops any entry with
 *   an unresolved endpoint from the resulting `EdgeDto[]` — the same "nothing to draw yet" pattern
 *   already used when `nodeById` has no match today.
 * - WASM call (`confirmPostEdit`): edges/teleports never need to resolve on the JS side at all —
 *   `split_points` is sent alongside edges in the same call, so by the time WASM resolves a
 *   `Split` endpoint, the node has already been created by that same call. `start`/`finish` are
 *   the one exception (`ComputeAnalyticsConfig.start`/`.finish` stay a plain `Option<u32>` on the
 *   wire) — an unresolved `start`/`finish` endpoint is sent as `null` for that call.
 * - "Manage split nodes" dialog: shows the added node right away (already in
 *   `postEditDraftSplitPoints`/`postEditActiveSplitNode`, which need no resolution), but its list
 *   of "current links" is empty until the first confirm — expected, not an error. */
export function resolveEndpoint(
  ep: PostEditEndpoint,
  resolveSplit: (point: [number, number], slotId: number, level?: number) => number | undefined,
): number | undefined {
  return ep.kind === "node" ? ep.id : resolveSplit(ep.point, ep.slotId, ep.level);
}

/** Builds the `(point, slotId, level) -> NodeId` resolver `resolveEndpoint` needs for `split`
 * endpoints, from the latest confirmed snapshot's node list (grouped by point, `nodeMap`, e.g.
 * `PostEditController`'s per-cell id list) and the current `postEditDraftSplitPoints` (slotId
 * list per point).
 *
 * Relies on `nodeMap`'s per-point node order matching `Field::nodes_at`'s contract — the point's
 * original node first, then each confirmed extra node in creation order (see
 * `maze-wasm/src/analytics.rs`'s `nodes: Vec<NodeDto>` construction) — so slot `k` in
 * `postEditDraftSplitPoints`'s *sorted* slotId list lines up with `nodeMap`'s (k+1)-th entry for
 * that point (index 0 is always the original node). Returns `undefined` for a slotId that either
 * isn't in the draft list, or hasn't been confirmed into the snapshot yet.
 *
 * `nodeMap`/`splitPoints` may either be already scoped to one floor (bare `"x,y"` keys — the
 * returned resolver's own `level` argument is then ignored, since a bare-keyed map has no
 * `"@level"` entry to look up in the first place) or span every floor at once (GitHub issue #358,
 * `"x,y"`/`"x,y@level"` keys, matching `postEditDraftSplitPoints`'s own convention). When `level`
 * is non-`undefined` (a genuinely multi-floor call), the lookup is strictly `"x,y@level"` — no
 * silent fallback to the bare `"x,y"` key, which would otherwise resolve a floor-2 slot against
 * floor 0's own node whenever the two happen to share a coordinate (the exact cross-floor
 * collision this whole level-tagging scheme exists to prevent). The bare key is only ever tried
 * when `level` itself is `undefined` (floor 0, or an already-scoped caller). */
export function buildSplitNodeResolver(
  nodeMap: ReadonlyMap<string, number[]>,
  splitPoints: Readonly<Record<string, number[]>>,
): (point: [number, number], slotId: number, level?: number) => number | undefined {
  return (point, slotId, level) => {
    const bareKey = `${point[0]},${point[1]}`;
    const key = level === undefined ? bareKey : `${bareKey}@${level}`;
    const ids = nodeMap.get(key);
    const slots = splitPoints[key];
    if (ids === undefined || slots === undefined) return undefined;
    const sortedSlots = [...slots].sort((a, b) => a - b);
    const slotIndex = sortedSlots.indexOf(slotId);
    if (slotIndex === -1) return undefined;
    return ids[slotIndex + 1];
  };
}

/** The inverse of `buildSplitNodeResolver`: builds a real `NodeId` -> `PostEditEndpoint` resolver.
 * A plain node whose point has no split-slot registered for it resolves to `nodeEndpoint(id)` as
 * usual; a node that IS one of a split point's extra nodes (per `pointNodeMap`'s per-point order
 * and `splitPoints`' sorted slot list — same contract as `buildSplitNodeResolver`, index 0 is
 * always the original node) resolves to `splitEndpoint(point, slotId)` instead.
 *
 * Needed because a `NodeId` a WASM `generate()` call minted for an automatic split (GitHub issue
 * #222) is only meaningful for *that* call — `compute_analytics` (driving `confirmPostEdit`)
 * rebuilds the graph from scratch on every confirm, assigning ids in its own deterministic order
 * (`tessellation.points` order, then `split_points` in sorted `(point, slot_id)` order), which
 * generally does NOT match the id an auto-split node happened to get mid-traversal. A `node`
 * endpoint pinned to that stale id would silently resolve to the wrong node (or none) on the next
 * confirm — see the GitHub issue #222 post-load-isolated-node bug. Addressing it as
 * `(point, slotId)` instead sidesteps the mismatch entirely: `compute_analytics` resolves a
 * `split` endpoint through the very same `split_points` list it was just given, so it's always
 * self-consistent regardless of what raw id the node ends up with. */
export function resolverForNodeId(
  pointNodeMap: ReadonlyMap<string, number[]>,
  splitPoints: Readonly<Record<string, number[]>>,
): (id: number) => PostEditEndpoint {
  const pointOfId = new Map<number, [string, number[]]>();
  for (const [key, ids] of pointNodeMap) {
    for (const id of ids) pointOfId.set(id, [key, ids]);
  }
  return (id) => {
    const entry = pointOfId.get(id);
    if (!entry) return nodeEndpoint(id);
    const [key, ids] = entry;
    const index = ids.indexOf(id);
    if (index <= 0) return nodeEndpoint(id);
    const slots = splitPoints[key];
    const sortedSlots = slots ? [...slots].sort((a, b) => a - b) : [];
    const slotId = sortedSlots[index - 1];
    if (slotId === undefined) return nodeEndpoint(id);
    // `key` carries an `"@level"` suffix for any floor above 0 (`buildMultiFloorPointNodeMap`'s own
    // convention) — stripped before parsing coordinates, or `Number("0@1")` (GitHub issue #550 ninth
    // follow-up) silently produced `NaN` for the y (or x) coordinate on every floor above the first.
    const bareKey = key.split("@")[0];
    const [xStr, yStr] = bareKey.split(",");
    return splitEndpoint([Number(xStr), Number(yStr)], slotId);
  };
}
