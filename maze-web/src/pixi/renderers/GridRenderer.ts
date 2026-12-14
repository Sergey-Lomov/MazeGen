import { Graphics } from "pixi.js";
import type { Container } from "pixi.js";
import type { Viewport } from "../../domain/renderers/types";
import type { FieldConfig } from "../../fieldConfig";
import { makeProjection } from "../../domain/tessellationProjection";
import { cellBounds, cellsInDisplayRect, gridEdgesForCells, gridEdgesNearDisplayRect } from "../../domain/tessellationGeometry";
import { tracePath } from "../../domain/geometry/pathRenderer";
import { TILE_SIZE } from "../../domain/constants";
import { GRID_LINE_ALPHA } from "../../domain/renderConstants";
import { canvas } from "../../domain/colorTokens";

/** Above this count the grid is visually too dense to be useful and too expensive to rebuild. */
export const MAX_VIEWPORT_GRID_CELLS = 50_000;
/// Cells drawn beyond the viewport edge on each side; a cell is at most two tiles across.
const VIEWPORT_CELL_PAD = 6;

export interface GridBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export function viewportGridCellCount(bounds: GridBounds): number {
  const width = Math.max(0, bounds.maxX - bounds.minX + 1);
  const height = Math.max(0, bounds.maxY - bounds.minY + 1);
  return width * height;
}

export function shouldRenderViewportGrid(bounds: GridBounds): boolean {
  return viewportGridCellCount(bounds) <= MAX_VIEWPORT_GRID_CELLS;
}

/**
 * Curves retain sub-pixel accuracy at normal scale with eight chords per quarter arc, then
 * progressively become cheaper while zoomed out.
 */
export function viewportGridMaxChordAngle(scale: number): number {
  return Math.min(Math.PI / 4, Math.PI / (16 * Math.max(scale, 0.125)));
}

/// Extra margin drawn around the viewport, as a fraction of its size. A pan then reuses the
/// geometry until the viewport leaves the drawn area, instead of rebuilding on every cell crossed.
const VIEWPORT_DRAW_MARGIN = 0.2;
/** Wait for navigation to settle before rebuilding expensive viewport geometry. */
export const VIEWPORT_GRID_REBUILD_DELAY_MS = 120;

function isDevBuild(): boolean {
  return (import.meta as { env?: { DEV?: boolean } }).env?.DEV === true;
}

/** Emits Chrome User Timing entries only in development, so a Performance trace can separate core
 * geometry work from Pixi command construction without changing production interaction cost. */
function profileGrid<T>(owner: string, phase: string, work: () => T): T {
  if (!isDevBuild() || typeof performance === "undefined") return work();
  const start = performance.now();
  const value = work();
  const duration = performance.now() - start;
  performance.measure(`Maze grid (${owner}): ${phase}`, { start, duration });
  return value;
}

/** A line of `GridRenderer` is a stroke one world unit wide, so on screen it is `scale` pixels wide. It is sharp when its edges are on whole
 *  pixels. This moves the world coordinate `world` of such a line (under `screen = world * scale + offset`) to the nearest place where its
 *  left edge is a whole pixel; the other lines of the lattice follow when the cell is a whole number of pixels wide. */
export function snapStrokeToPixelEdge(world: number, offset: number, scale: number): number {
  const centre = world * scale + offset;
  const snapped = Math.round(centre - scale / 2) + scale / 2;
  return (snapped - offset) / scale;
}

/** Whether any container from `node` up to the root is rotated. */
export function isTurned(node: { rotation: number; parent: unknown } | null | undefined): boolean {
  for (let current = node; current; current = current.parent as typeof node) {
    if (Math.abs(current.rotation ?? 0) > 1e-9) return true;
  }
  return false;
}

interface WorldRect {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

interface GridRenderState {
  cfg: FieldConfig;
  color: number;
  scale: number;
  cells: readonly [number, number][] | undefined;
  /// World rect the current geometry covers; null for explicit cells or a suppressed grid.
  drawn: WorldRect | null;
  suppressed: boolean;
}

function rectContains(outer: WorldRect, inner: WorldRect): boolean {
  return outer.minX <= inner.minX && outer.maxX >= inner.maxX
    && outer.minY <= inner.minY && outer.maxY >= inner.maxY;
}

export class GridRenderer {
  private readonly g: Graphics;
  private lastRender: GridRenderState | null = null;
  private rebuildTimer: ReturnType<typeof setTimeout> | null = null;
  private pendingRender: { data: { viewport: Viewport; color?: number }; cfg: FieldConfig } | null = null;
  private anchorCfg: FieldConfig | null = null;
  private anchor = { minX: 0, minY: 0, maxX: 0, maxY: 0 };

  private deferRebuilds = true;

  constructor(container: Container, private readonly diagnosticOwner = "unknown") {
    this.g = new Graphics();
    container.addChild(this.g);
  }

  /** Off, every viewport change is drawn at once instead of after the idle delay. An export renders its texture right after
   *  the viewport is set, so a rebuild left for the timer would never reach the picture, which then shows the grid of the
   *  previous viewport. */
  setDeferRebuilds(defer: boolean): void {
    this.deferRebuilds = defer;
    // A rebuild already waiting for the timer is drawn now, so the switch never leaves a stale grid behind.
    const pending = this.pendingRender;
    if (defer || !pending) return;
    this.cancelPendingRebuild();
    profileGrid(this.diagnosticOwner, "rebuild", () => this.renderNow(pending.data, pending.cfg));
  }

  render(
    requested: { viewport: Viewport; color?: number },
    cfg: FieldConfig,
    cells?: readonly [number, number][],
  ): void {
    const data = this.placeOnWholePixels(requested, cfg);
    if (this.canReuseViewportGeometry(data, cfg, cells)) return;
    if (cells === undefined && this.shouldDeferViewportRebuild(data, cfg)) {
      this.pendingRender = { data, cfg };
      if (this.rebuildTimer !== null) clearTimeout(this.rebuildTimer);
      this.rebuildTimer = setTimeout(() => {
        this.rebuildTimer = null;
        const pending = this.pendingRender;
        this.pendingRender = null;
        if (pending) profileGrid(this.diagnosticOwner, "rebuild", () => this.renderNow(pending.data, pending.cfg));
      }, VIEWPORT_GRID_REBUILD_DELAY_MS);
      return;
    }
    this.cancelPendingRebuild();
    profileGrid(this.diagnosticOwner, "rebuild", () => this.renderNow(data, cfg, cells));
  }

  /** Moves the grid layer so the first lattice lines (the box of a cell near the origin) sit on whole screen pixels and returns the
   *  request with the viewport the layer now sees. The lines then render sharp at any pan and zoom, at the cost of a
   *  shift under half a pixel against the content. Only axis-aligned lines gain; slanted ones stay antialiased. */
  private placeOnWholePixels<T extends { viewport: Viewport }>(data: T, cfg: FieldConfig): T {
    // Under a turned container (a rotated composition element) the lattice lines are not screen axes, so there is no pixel to land on.
    if (isTurned(this.g)) {
      this.g.position.set(0, 0);
      return data;
    }
    if (this.anchorCfg !== cfg) {
      // Not every lattice coordinate is a cell (Cairo skips some), so take a cell the core reports near the origin.
      const [first] = cellsInDisplayRect({ minX: 0, maxX: 4 * TILE_SIZE, minY: 0, maxY: 4 * TILE_SIZE }, "intersects", cfg);
      this.anchor = first ? cellBounds([first], cfg) : { minX: 0, minY: 0, maxX: 0, maxY: 0 };
      this.anchorCfg = cfg;
    }
    const { x, y, scale } = data.viewport;
    const dx = snapStrokeToPixelEdge(this.anchor.minX, x, scale) - this.anchor.minX;
    const dy = snapStrokeToPixelEdge(this.anchor.minY, y, scale) - this.anchor.minY;
    this.g.position.set(dx, dy);
    return { ...data, viewport: { ...data.viewport, x: x + dx * scale, y: y + dy * scale } };
  }

  private cancelPendingRebuild(): void {
    if (this.rebuildTimer !== null) clearTimeout(this.rebuildTimer);
    this.rebuildTimer = null;
    this.pendingRender = null;
  }

  private canReuseViewportGeometry(
    data: { viewport: Viewport; color?: number },
    cfg: FieldConfig,
    cells: readonly [number, number][] | undefined,
  ): boolean {
    const { x, y, w, h, scale } = data.viewport;
    const color = data.color ?? canvas.grid.line;
    const view: WorldRect = {
      minX: -x / scale,
      maxX: (-x + w) / scale,
      minY: -y / scale,
      maxY: (-y + h) / scale,
    };
    const previous = this.lastRender;
    return !!(previous
      && previous.cfg === cfg
      && previous.color === color
      && previous.scale === scale
      && previous.cells === cells
      && (cells ? !previous.suppressed : previous.suppressed || (previous.drawn !== null && rectContains(previous.drawn, view))));
  }

  private shouldDeferViewportRebuild(data: { viewport: Viewport; color?: number }, cfg: FieldConfig): boolean {
    const previous = this.lastRender;
    // A changed field/configuration must appear immediately. During navigation the old grid already
    // follows the viewport transform, so its expensive path geometry can safely wait for the idle
    // edge of the gesture.
    return this.deferRebuilds
      && previous !== null
      && previous.cfg === cfg
      && previous.color === (data.color ?? canvas.grid.line)
      && previous.cells === undefined;
  }

  private renderNow(
    data: { viewport: Viewport; color?: number },
    cfg: FieldConfig,
    cells?: readonly [number, number][],
  ): void {
    const { x, y, w, h, scale } = data.viewport;
    const color = data.color ?? canvas.grid.line;
    const view: WorldRect = {
      minX: -x / scale,
      maxX: (-x + w) / scale,
      minY: -y / scale,
      maxY: (-y + h) / scale,
    };
    const previous = this.lastRender;

    const bounds = profileGrid(this.diagnosticOwner, "viewport bounds", () => cells
      ? null
      : makeProjection(cfg).gridBounds(x, y, w, h, scale));
    const suppressed = bounds !== null && !shouldRenderViewportGrid(bounds);

    // Clearing an already-suppressed grid on every pointermove still needlessly touches Pixi's
    // graphics object. The first transition to the suppressed state is enough.
    if (suppressed) {
      if (!previous?.suppressed) this.g.clear();
      this.lastRender = { cfg, color, scale, cells, drawn: null, suppressed };
      return;
    }

    const padX = Math.max(VIEWPORT_CELL_PAD * TILE_SIZE, VIEWPORT_DRAW_MARGIN * (view.maxX - view.minX));
    const padY = Math.max(VIEWPORT_CELL_PAD * TILE_SIZE, VIEWPORT_DRAW_MARGIN * (view.maxY - view.minY));
    const drawn: WorldRect | null = cells ? null : {
      minX: view.minX - padX,
      maxX: view.maxX + padX,
      minY: view.minY - padY,
      maxY: view.maxY + padY,
    };

    this.g.clear();

    // Grid strokes live in world space like the cells they outline. Do not compensate for viewport
    // zoom: the grid inside a field and the surrounding viewport grid must scale together.
    this.g.setStrokeStyle({ width: 1, color, alpha: GRID_LINE_ALPHA });
    if (cells) {
      // Export renderers supply the actual maze cells so the optional grid does not bleed into
      // the viewport/export margin around an irregular field. Core returns each edge separately,
      // just like the viewport grid, avoiding miter joins at sharp cell corners.
      const edges = profileGrid(this.diagnosticOwner, "core cell edges", () => gridEdgesForCells(cells, cfg));
      profileGrid(this.diagnosticOwner, "trace paths", () => tracePath(this.g, edges, undefined, viewportGridMaxChordAngle(scale)));
    } else if (drawn) {
      // Not every lattice coordinate is a cell (Cairo skips some), so ask core which cells the
      // drawn area touches instead of walking the coordinate box. Core answers with the edges of
      // those cells directly, each shared edge once.
      const chunks = profileGrid(this.diagnosticOwner, "core region and edges", () => gridEdgesNearDisplayRect(drawn, cfg));
      profileGrid(this.diagnosticOwner, "trace paths", () => {
        for (const edges of chunks) tracePath(this.g, edges, undefined, viewportGridMaxChordAngle(scale));
      });
    }
    profileGrid(this.diagnosticOwner, "Pixi stroke", () => this.g.stroke());
    this.lastRender = { cfg, color, scale, cells, drawn, suppressed };
  }

  destroy(): void {
    this.cancelPendingRebuild();
    this.g.destroy();
  }
}
