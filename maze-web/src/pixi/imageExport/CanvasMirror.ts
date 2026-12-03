import type { Application } from "pixi.js";
import { useMazeStore } from "../../store/mazeStore";
import type { MazeState } from "../../store/storeTypes";
import { isPrintMirrorOn } from "./mirrorCanvas";

/** Whether the on-screen canvas shows the sheet mirrored (GitHub issue #1112): the Image Export card
 * is open in print mode with "Mirror for double-sided printing" on. */
export function isCanvasMirrored(state: Pick<MazeState, "openCard" | "pngExportSettings">): boolean {
  return state.openCard === "image_export" && isPrintMirrorOn(state.pngExportSettings);
}

/** `region` (RGBA, `width` columns) with its columns reversed and `centerX` moved to match: the loupe
 * of the eyedropper reads the unmirrored buffer but must show what the flipped canvas shows. */
export function mirrorRegionColumns(
  region: { pixels: Uint8ClampedArray; width: number; height: number; centerX: number; centerY: number },
): { pixels: Uint8ClampedArray; width: number; height: number; centerX: number; centerY: number } {
  const { pixels, width, height } = region;
  const out = new Uint8ClampedArray(pixels.length);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const from = (y * width + x) * 4;
      const to = (y * width + (width - 1 - x)) * 4;
      out.set(pixels.subarray(from, from + 4), to);
    }
  }
  return { pixels: out, width, height, centerX: width - 1 - region.centerX, centerY: region.centerY };
}

/** Previews the print mirror on the live canvas by flipping the canvas element horizontally (CSS), so
 * everything on it (picture, frame, overlays, text) reads as it will in the exported file.
 *
 * The scene itself stays unmirrored, so pointer input is mapped back: Pixi's pointer mapping
 * (`EventSystem.mapPositionToPoint`) is wrapped to mirror x while flipped, and DOM handlers that read
 * `clientX` use `mirrorClientX`. Without this, panning and editing would run against the visual. */
export class CanvasMirror {
  private mirrored = false;
  private readonly unsubscribe: () => void;
  private readonly restoreMapping: () => void;

  constructor(private readonly app: Application) {
    const events = app.renderer?.events;
    if (events) {
      const original = events.mapPositionToPoint.bind(events);
      events.mapPositionToPoint = (point, x, y) => {
        original(point, x, y);
        if (this.mirrored) point.x = this.app.screen.width - point.x;
      };
      this.restoreMapping = () => { events.mapPositionToPoint = original; };
    } else {
      this.restoreMapping = () => {};
    }
    this.apply(useMazeStore.getState());
    this.unsubscribe = useMazeStore.subscribe((state) => this.apply(state));
  }

  isMirrored(): boolean {
    return this.mirrored;
  }

  /** `clientX` as it lies on the unmirrored scene. */
  mirrorClientX(clientX: number): number {
    if (!this.mirrored) return clientX;
    const rect = this.app.canvas.getBoundingClientRect();
    return rect.left + rect.right - clientX;
  }

  private apply(state: Pick<MazeState, "openCard" | "pngExportSettings">): void {
    const mirrored = isCanvasMirrored(state);
    if (mirrored === this.mirrored) return;
    this.mirrored = mirrored;
    this.app.canvas.style.transform = mirrored ? "scaleX(-1)" : "";
  }

  destroy(): void {
    this.unsubscribe();
    this.restoreMapping();
    this.app.canvas.style.transform = "";
  }
}
