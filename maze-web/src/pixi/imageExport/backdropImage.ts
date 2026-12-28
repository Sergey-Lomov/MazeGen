import { Container } from "pixi.js";
import type { ImageFitMode } from "../../composition/imageData";
import { IMAGE_LOADED_EVENT, type ImageLoadedDetail } from "../../composition/imageSource";
import { imageDisplay } from "./imageDisplay";

/** The backdrop picture of a render mode (Vector by walls and Vector by corridors, "Backdrop" in the Background section): what lies under the
 *  maze and shows through the cells when the floor is hidden and through the gaps cut out of the maze's ink. */
export interface BackdropImageSettings {
  backdropUrl: string;
  backdropFit: ImageFitMode;
}

export interface BackdropFrame {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/** Draws the picture scaled to the maze's frame by its fit mode (`imageDisplay`, the picture of a composition image element). The picture
 *  shows up when it has loaded: the layer then calls `onLoaded` (only for its own picture), and the owner draws again. */
export class BackdropImageLayer {
  readonly container = new Container();
  private url = "";
  private readonly handleLoaded = (event: Event) => {
    if (this.url !== "" && (event as CustomEvent<ImageLoadedDetail>).detail?.url === this.url) this.onLoaded();
  };

  constructor(private readonly onLoaded: () => void) {
    window.addEventListener(IMAGE_LOADED_EVENT, this.handleLoaded);
  }

  render(settings: BackdropImageSettings, frame: BackdropFrame | null): void {
    this.clear();
    this.url = settings.backdropUrl;
    if (this.url === "" || !frame) return;
    const width = frame.maxX - frame.minX;
    const height = frame.maxY - frame.minY;
    if (!(width > 0 && height > 0) || !Number.isFinite(width + height)) return;
    this.container.addChild(imageDisplay({ x: frame.minX, y: frame.minY, width, height, url: settings.backdropUrl, fit: settings.backdropFit }));
  }

  clear(): void {
    for (const child of this.container.removeChildren()) child.destroy({ children: true });
  }

  destroy(): void {
    window.removeEventListener(IMAGE_LOADED_EVENT, this.handleLoaded);
    this.clear();
    this.container.destroy();
  }
}
