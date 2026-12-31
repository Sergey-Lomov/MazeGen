import { Container, Graphics } from "pixi.js";
import { createModeRenderer, type ModeRenderer } from "./modeRendererFactory";
import type { RenderModeId } from "../../store/storeTypes";
import type { CutPlan } from "./cutLines";
import { resolveActiveCutPlan } from "./exportContent";
import type { ModeRendererCard } from "./modeRendererCard";
import type { StateSource } from "../floorView";

type CopyLayer = "content" | "overlay" | "highlight";
const COPY_LAYERS: readonly CopyLayer[] = ["content", "overlay", "highlight"];

/** One shifted copy of the mode's picture on a cut sheet: a renderer building the geometry once, whose content and
 *  overlay layers sit in the sheet's shared layers, each inside its own holder that carries the copy's offset. */
interface SheetCopy {
  /** Only the first Rendering copy shows its backdrop. */
  root: Container;
  renderer: ModeRenderer;
  holders: Container[];
}

function createSheetCopy(
  mode: RenderModeId,
  layers: Record<CopyLayer, Container>,
  viewport: SheetViewport,
  source: StateSource,
  card: ModeRendererCard,
  backdrop: boolean,
): SheetCopy {
  const root = new Container();
  const renderer = createModeRenderer(mode, root, source, card);
  if (!backdrop) renderer.setRenderPass("foreground");
  renderer.onViewportChanged(viewport.x, viewport.y, viewport.w, viewport.h, viewport.scale);
  const holders = COPY_LAYERS.map((layer) => {
    const holder = new Container();
    holder.addChild(renderer.layers[layer]);
    layers[layer].addChild(holder);
    return holder;
  });
  return { root, renderer, holders };
}

function destroySheetCopy(copy: SheetCopy): void {
  copy.renderer.destroy();
  for (const holder of copy.holders) holder.destroy({ children: true });
  copy.root.destroy({ children: true });
}

type SheetViewport = { x: number; y: number; w: number; h: number; scale: number };

/** Shares the foreground copies and cut mask between Rendering and every composition area.
 * Rendering keeps one full-viewport backdrop. Areas supply their own framed backdrop. */
export class FloorSheet {
  private readonly foreground = new Container();
  private readonly layers = { content: new Container(), overlay: new Container(), highlight: new Container() };
  private readonly region = new Graphics();
  private readonly copies: SheetCopy[] = [];
  private plan: CutPlan | null = null;
  private mode: RenderModeId | null = null;

  constructor(private readonly parent: Container, private readonly source: StateSource, private readonly card: ModeRendererCard) {
    for (const layer of COPY_LAYERS) this.foreground.addChild(this.layers[layer]);
    parent.addChild(this.foreground, this.region);
  }

  get cutPlan(): CutPlan | null {
    return this.plan;
  }

  get renderer(): ModeRenderer | undefined {
    return this.copies[0]?.renderer;
  }

  setViewport({ x, y, w, h, scale }: SheetViewport): void {
    for (const copy of this.copies) copy.renderer.onViewportChanged(x, y, w, h, scale);
  }

  sync(mode: RenderModeId, viewport: SheetViewport): void {
    if (mode !== this.mode) {
      this.clear();
      this.mode = mode;
      const backdrop = this.card === "rendering";
      const first = createSheetCopy(mode, this.layers, viewport, this.source, this.card, backdrop);
      if (backdrop) this.parent.addChildAt(first.root, 0);
      this.copies.push(first);
    }
    // Only a renderer of this floor can measure the margin needed for its cut region.
    const plan = resolveActiveCutPlan(this.source(), () => this.copies[0].renderer.getRequiredExportMargin());
    if (!plan && !this.plan) return;
    this.plan = plan;
    const offsets = plan?.offsets ?? [[0, 0] as const];
    while (this.copies.length > offsets.length) destroySheetCopy(this.copies.pop()!);
    while (this.copies.length < offsets.length) {
      this.copies.push(createSheetCopy(mode, this.layers, viewport, this.source, this.card, false));
    }
    this.copies.forEach((copy, i) => copy.holders.forEach((holder) => holder.position.set(...offsets[i])));
    this.region.clear();
    if (plan) this.region.poly(plan.region.flat()).fill(0xffffff);
    this.foreground.mask = plan ? this.region : null;
  }

  /** A hidden mode retains its base renderer, without subscriptions for unused repeats. */
  releaseRepeats(): void {
    while (this.copies.length > 1) destroySheetCopy(this.copies.pop()!);
  }

  clear(): void {
    this.plan = null;
    this.foreground.mask = null;
    this.region.clear();
    for (const copy of this.copies) destroySheetCopy(copy);
    this.copies.length = 0;
    this.mode = null;
  }
}
