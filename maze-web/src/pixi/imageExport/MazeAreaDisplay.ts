import { Container, Graphics } from "pixi.js";
import type { MazeStore } from "../../store/storeTypes";
import type { MazeAreaData } from "../../composition/mazeAreaData";
import { resolveMazeArea } from "../../composition/mazeArea";
import { areaFrameBox } from "../../composition/mazeAreaFrame";
import { ModeBackdrop } from "./ModeBackdrop";
import { cellBounds, getCellVertices } from "../../domain/tessellationGeometry";
import type { ExportMargin } from "../../domain/imageExport/exportMargins";
import { floorStateSource, floorViewOf, type StateSource, type StateView } from "../floorView";
import { watchStoreInputs } from "../storeWatch";
import { NO_MARGIN, activeFloorNodes, resolveCutPlan } from "./exportContent";
import { mazeAreaPictureBox } from "./compositionBounds";
import { GlueTabRenderer } from "../renderers/GlueTabRenderer";
import { selectExportGlueTabs, tabsOfCells } from "./glueTabExport";
import { COPY_LAYERS, createSheetCopy, destroySheetCopy, type CopyLayer, type SheetCopy } from "./sheetCopies";
import { CutLinesOverlay } from "./CutLinesOverlay";
import { CreaseExportOverlay } from "./CreaseExportOverlay";
import type { RenderModeId } from "../../store/storeTypes";
import type { CompositionDisplay } from "./compositionElementDisplays";
import { exportPictureCard } from "./modeRendererCard";

/** What the area is built from: it is rebuilt only when one of these changes (the mode renderers follow the rest themselves). The last
 *  entry is whether a card that shows the composition is open: a hidden area is not rebuilt (GitHub issue #1130), and when it comes back it
 *  is rebuilt only if something else changed meanwhile. */
function areaInputs(st: MazeStore): readonly unknown[] {
  return [...areaDataInputs(st), exportPictureCard(st.openCard)];
}

function areaDataInputs(st: MazeStore): readonly unknown[] {
  return [
    st.activeRenderMode, st.nodes, st.floors, st.activeFieldConfig, st.floorTopology, st.floorFields, st.smoothPrimitives,
    st.pngExportSettings.cuts,
    // The mode's margin, which the cut region keeps around the field, follows its settings.
    st.vectorByWallsSettings, st.vectorByCorridorsSettings,
  ];
}

const MASK_FILL = 0xffffff;

/** A maze area element on the main canvas (GitHub issue #1100, `Specs/composition.md`): the picture of one floor, as the
 *  Image Export canvas shows it, restricted to the cells of the area and moved by the element's offset.
 *
 *  The floor is drawn by the active render mode's own renderer, given a floor view of the state (`floorView.ts`), without
 *  its backdrop. With cut lines the picture follows the floor's `CutPlan` like the active floor does: once per plan offset,
 *  clipped to the plan's region, with the crease lines and the cut lines over it (both from the same overlays the active
 *  floor uses). Everything is then clipped to the area's cells, grown by the mode's margin so walls and markers on the
 *  border are not cut in half. A whole floor has no such clip. An area that cannot be resolved (the floor or the part is
 *  gone) draws nothing.
 *
 *  The area sits in the middle of its frame (`MazeAreaData.frame`, the picture's own box when absent): the mode's backdrop,
 *  its background and grid, fills the frame behind the picture, and the picture is clipped to the frame. The glue tabs lie
 *  outside the cells and are not clipped by it. With `backdropRadius` the backdrop is also limited to that many cells around the
 *  area's cells; the frame bounds it either way. */
export class MazeAreaDisplay extends Container implements CompositionDisplay {
  private readonly floorOf: StateView;
  private readonly source: StateSource;
  /** Clips everything the area draws to its cells. */
  private readonly areaMask = new Graphics();
  /** The mode's background and grid behind the picture, clipped to the frame (and to the radius around the area when one is set). */
  private readonly backdrop = new Container();
  private readonly backdropClip = new Container();
  private readonly backdropMask = new Graphics();
  private readonly radiusMask = new Graphics();
  private readonly backdropLayer: ModeBackdrop;
  /** Holds the picture, clipped to the frame. */
  private readonly frameClip = new Container();
  private readonly frameClipMask = new Graphics();
  /** The glue tabs: drawn once, under the picture, and not clipped by the cut region nor the area (they lie outside its cells). */
  private readonly tabs = new Container();
  private readonly glueTabRenderer = new GlueTabRenderer(this.tabs);
  private readonly content = new Container();
  /** The copies of the cut sheet, masked by the cut region. */
  private readonly sheet = new Container();
  private readonly layers: Record<CopyLayer, Container> = { content: new Container(), overlay: new Container(), highlight: new Container() };
  private readonly regionMask = new Graphics();
  private readonly guides = new Container();
  private readonly cutLines: CutLinesOverlay;
  private readonly creases: CreaseExportOverlay;
  private copies: SheetCopy[] = [];
  private copiesMode: RenderModeId | null = null;
  /** What the picture was last built from; `null` while it is not built. */
  private builtInputs: readonly unknown[] | null = null;
  private viewport = { x: 0, y: 0, w: 0, h: 0, scale: 1 };
  private readonly unsubscribe: () => void;

  constructor(private readonly data: MazeAreaData) {
    super();
    this.floorOf = floorViewOf(data.floorId);
    this.source = floorStateSource(data.floorId);
    this.backdropLayer = new ModeBackdrop(this.backdrop, this.source);
    this.position.set(data.offset.x, data.offset.y);
    this.addChild(this.areaMask);
    this.addChild(this.backdropMask);
    this.addChild(this.radiusMask);
    this.addChild(this.frameClipMask);
    this.backdropClip.mask = this.backdropMask;
    this.frameClip.mask = this.frameClipMask;
    this.addChild(this.backdropClip);
    this.backdropClip.addChild(this.backdrop);
    this.addChild(this.tabs);
    this.addChild(this.frameClip);
    this.frameClip.addChild(this.content);
    this.content.addChild(this.sheet);
    for (const layer of COPY_LAYERS) this.sheet.addChild(this.layers[layer]);
    this.content.addChild(this.regionMask);
    this.content.addChild(this.guides);
    this.cutLines = new CutLinesOverlay(this.guides, this.floorOf);
    this.creases = new CreaseExportOverlay(this.guides, () => this.margin(), this.floorOf);
    this.unsubscribe = watchStoreInputs(areaInputs, () => this.rebuild(), this.floorOf);
  }

  private margin(): ExportMargin {
    return this.copies[0]?.renderer.getRequiredExportMargin() ?? NO_MARGIN;
  }

  /** The viewport as the area's own coordinates see it: the element's offset moves the picture within the canvas. */
  private localViewport(): { x: number; y: number; w: number; h: number; scale: number } {
    const { x, y, w, h, scale } = this.viewport;
    return { x: x + this.data.offset.x * scale, y: y + this.data.offset.y * scale, w, h, scale };
  }

  prepareForExport(): void {
    this.backdropLayer.drawImmediately();
  }

  onViewportChanged(x: number, y: number, w: number, h: number, scale: number): void {
    this.viewport = { x, y, w, h, scale };
    const local = this.localViewport();
    for (const copy of this.copies) copy.renderer.onViewportChanged(local.x, local.y, local.w, local.h, local.scale);
    this.cutLines.onViewportChanged(local.x, local.y, local.w, local.h, local.scale);
    this.backdropLayer.onViewportChanged(local);
  }

  private clear(): void {
    this.builtInputs = null;
    this.destroyCopies();
    this.sheet.mask = null;
    this.content.mask = null;
    this.regionMask.clear();
    this.areaMask.clear();
    this.backdropMask.clear();
    this.radiusMask.clear();
    this.frameClipMask.clear();
    this.backdrop.mask = null;
    this.backdropLayer.clear();
    this.visible = false;
  }

  private destroyCopies(): void {
    for (const copy of this.copies) destroySheetCopy(copy);
    this.copies = [];
    this.copiesMode = null;
  }

  private rebuild(): void {
    const st = this.source();
    if (!exportPictureCard(st.openCard)) return;
    const inputs = areaDataInputs(st);
    const built = this.builtInputs;
    if (built && built.length === inputs.length && built.every((ref, i) => Object.is(ref, inputs[i]))) return;
    this.builtInputs = inputs;
    const mode = st.activeRenderMode;
    const area = resolveMazeArea(st, this.data);
    if (mode === null || st.nodes.length === 0 || !area.ok) {
      this.clear();
      return;
    }
    this.visible = true;
    const local = this.localViewport();
    // The plan needs the mode's margin, which only a renderer of the floor can measure: build the first copy before it.
    if (this.copiesMode !== mode) {
      this.destroyCopies();
      this.copies.push(createSheetCopy(mode, this.layers, local, this.source));
      this.copiesMode = mode;
    }
    this.backdropLayer.sync(mode, local);
    const plan = resolveCutPlan({
      cfg: st.activeFieldConfig,
      floorId: this.data.floorId,
      topology: st.floorTopology[this.data.floorId],
      cuts: st.pngExportSettings.cuts,
      floorNodes: activeFloorNodes(st),
      margin: () => this.margin(),
    });
    const offsets = plan?.offsets ?? [[0, 0] as [number, number]];
    while (this.copies.length > offsets.length) destroySheetCopy(this.copies.pop()!);
    while (this.copies.length < offsets.length) this.copies.push(createSheetCopy(mode, this.layers, local, this.source));
    this.copies.forEach((copy, i) => copy.holders.forEach((holder) => holder.position.set(...offsets[i])));

    this.regionMask.clear();
    if (plan) {
      this.regionMask.poly(plan.region.flat()).fill(MASK_FILL);
      this.sheet.mask = this.regionMask;
    } else {
      this.sheet.mask = null;
    }

    const tabStyle = mode === "vector_by_walls" ? st.vectorByWallsSettings.glueTabs : st.vectorByCorridorsSettings.glueTabs;
    const floorTabs = selectExportGlueTabs(st, tabStyle);
    this.glueTabRenderer.render(
      area.whole ? floorTabs : tabsOfCells(floorTabs, area.cells.map(([x, y]) => getCellVertices(x, y, area.cfg).map((v): [number, number] => [v.x, v.y]))),
      tabStyle,
    );

    const picture = mazeAreaPictureBox(this.data, st, () => this.margin());
    for (const mask of [this.backdropMask, this.frameClipMask]) {
      mask.clear();
      if (!picture) continue;
      const frame = areaFrameBox(picture, this.data.frame);
      mask.rect(frame.minX, frame.minY, frame.maxX - frame.minX, frame.maxY - frame.minY).fill(MASK_FILL);
    }

    this.radiusMask.clear();
    const { backdropRadius } = this.data;
    if (backdropRadius === undefined || area.cells.length === 0) {
      this.backdrop.mask = null;
    } else {
      const one = cellBounds([area.cells[0]], area.cfg);
      const reach = backdropRadius * (one.maxX - one.minX);
      for (const [x, y] of area.cells) {
        const cell = this.radiusMask.poly(getCellVertices(x, y, area.cfg).flatMap((v) => [v.x, v.y])).fill(MASK_FILL);
        // The stroke grows the cell outwards by half its width: twice the reach makes the backdrop reach that far around.
        if (reach > 0) cell.stroke({ width: 2 * reach, color: MASK_FILL, join: "round" });
      }
      this.backdrop.mask = this.radiusMask;
    }

    this.areaMask.clear();
    if (area.whole) {
      this.content.mask = null;
    } else {
      const margin = this.margin();
      const grow = 2 * Math.max(margin.left, margin.right, margin.top, margin.bottom);
      for (const [x, y] of area.cells) {
        const cell = this.areaMask.poly(getCellVertices(x, y, area.cfg).flatMap((v) => [v.x, v.y])).fill(MASK_FILL);
        // The stroke grows the cell outwards by half its width, so a wall on the border keeps its outer half.
        if (grow > 0) cell.stroke({ width: grow, color: MASK_FILL, join: "miter" });
      }
      this.content.mask = this.areaMask;
    }
  }

  override destroy(options?: Parameters<Container["destroy"]>[0]): void {
    this.unsubscribe();
    this.cutLines.destroy();
    this.creases.destroy();
    this.glueTabRenderer.destroy();
    this.destroyCopies();
    this.backdropLayer.clear();
    this.backdrop.mask = null;
    this.sheet.mask = null;
    this.content.mask = null;
    super.destroy(options ?? { children: true });
  }
}
