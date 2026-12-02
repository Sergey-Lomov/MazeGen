import { Container } from "pixi.js";
import type { FieldConfig as TessellationConfig } from "../../fieldConfig";
import { FLOOR_LABEL_ANCHORS, type FloorLabelAnchor, type FloorLabelPosition, type FloorLabelSettings } from "../../store/imageExportTypes";
import { getCellCenter, nearestCellCoord } from "../../domain/tessellationGeometry";
import { formatIndexLabel } from "../../domain/renderers/indexLabel";
import { makeCenteredLabel } from "./msdfFont";
import { drawTextPlate, textPlateAreaHalfExtents } from "./textPlate";
import { measureText, type TextExtent } from "../textFit";

export interface FloorBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export function floorLabelText(settings: FloorLabelSettings, floorIndex: number, floorTitle?: string): string {
  if (settings.labelMode === "title" && floorTitle?.trim()) return floorTitle;
  return `${settings.prefix}${formatIndexLabel(floorIndex, settings.labelType)}`;
}

/** Horizontal text centre inside the label frame. The frame centre remains the placement anchor. */
export function floorLabelTextX(
  settings: FloorLabelSettings,
  centerX: number,
  textBounds: Pick<TextExtent, "left" | "right">,
): number {
  if (settings.textAlignment === "center") return centerX;
  const { hw } = textPlateAreaHalfExtents(settings, settings.textMargin);
  return settings.textAlignment === "left"
    ? centerX - hw - textBounds.left
    : centerX + hw - textBounds.right;
}

/** Geometric center of the active floor's cell bounds, independent of viewport pan and zoom. */
export function floorLabelCenter(bounds: FloorBounds): { x: number; y: number } | null {
  if (![bounds.minX, bounds.minY, bounds.maxX, bounds.maxY].every(Number.isFinite)) return null;
  return { x: (bounds.minX + bounds.maxX) / 2, y: (bounds.minY + bounds.maxY) / 2 };
}

/** Resolves one floor's persisted placement. Cell coordinates address the infinite tessellation grid. */
export function floorLabelPosition(
  settings: FloorLabelSettings,
  floorId: string,
  bounds: FloorBounds,
  cfg: TessellationConfig,
): { x: number; y: number } | null {
  const fallback = floorLabelCenter(bounds);
  const position = settings.positionsByFloorId[floorId];
  if (!position || position.mode === "anchored") {
    return floorLabelAnchorPoint(bounds, position?.anchor ?? "center", settings.width, settings.height);
  }
  if (position.mode === "free") {
    return Number.isFinite(position.x) && Number.isFinite(position.y) ? { x: position.x, y: position.y } : fallback;
  }
  const [x, y] = position.cell;
  return getCellCenter(x, y, cfg);
}

/** Converts placement modes while keeping the rendered label center as close as the target mode permits. */
export function convertFloorLabelPosition(
  settings: FloorLabelSettings,
  floorId: string,
  targetMode: FloorLabelPosition["mode"],
  bounds: FloorBounds,
  cfg: TessellationConfig,
): FloorLabelPosition {
  const current = settings.positionsByFloorId[floorId] ?? { mode: "anchored" as const, anchor: "center" as const };
  if (current.mode === targetMode) return current.mode === "cell" ? { ...current, cell: [...current.cell] } : { ...current };
  const point = floorLabelPosition(settings, floorId, bounds, cfg) ?? { x: 0, y: 0 };
  if (targetMode === "free") return { mode: "free", x: point.x, y: point.y };
  if (targetMode === "cell") return { mode: "cell", cell: nearestCellCoord(point.x, point.y, cfg) };

  let closest: FloorLabelAnchor = "center";
  let closestDistance = Infinity;
  for (const anchor of FLOOR_LABEL_ANCHORS) {
    const candidate = floorLabelAnchorPoint(bounds, anchor, settings.width, settings.height);
    if (!candidate) continue;
    const distance = (candidate.x - point.x) ** 2 + (candidate.y - point.y) ** 2;
    if (distance < closestDistance) {
      closest = anchor;
      closestDistance = distance;
    }
  }
  return { mode: "anchored", anchor: closest };
}

function floorLabelAnchorPoint(bounds: FloorBounds, anchor: FloorLabelAnchor, width: number, height: number): { x: number; y: number } | null {
  const center = floorLabelCenter(bounds);
  if (!center) return null;
  const halfWidth = Math.max(1, width) / 2;
  const halfHeight = Math.max(1, height) / 2;
  const x = anchor.endsWith("_left") ? bounds.minX + halfWidth : anchor.endsWith("_right") ? bounds.maxX - halfWidth : center.x;
  const y = anchor.startsWith("top_") ? bounds.minY + halfHeight : anchor.startsWith("bottom_") ? bounds.maxY - halfHeight : center.y;
  return { x, y };
}

/** Draws the active floor label at its resolved world-space position. */
export class FloorLabelRenderer {
  private readonly layer: Container;

  constructor(container: Container) {
    this.layer = new Container();
    container.addChild(this.layer);
  }

  clear(): void {
    this.layer.removeChildren().forEach((child) => child.destroy({ children: true }));
  }

  render(
    settings: FloorLabelSettings,
    center: { x: number; y: number } | null,
    floorIndex: number,
    floorCount: number,
    surfaceColor: number,
    floorTitle?: string,
  ): void {
    this.clear();
    if (!settings.enabled || floorCount <= 1 || !center) return;

    const text = floorLabelText(settings, floorIndex, floorTitle);
    const label = makeCenteredLabel(
      text,
      settings.textFont,
      settings.textSize,
      settings.textColor,
    );
    label.x = floorLabelTextX(settings, center.x, measureText(text, settings.textFont, settings.textSize));
    label.y = center.y;

    const body = drawTextPlate(settings, center, surfaceColor);
    if (body) this.layer.addChild(body);
    this.layer.addChild(label);
  }

  destroy(): void {
    this.clear();
    this.layer.destroy({ children: true });
  }
}
