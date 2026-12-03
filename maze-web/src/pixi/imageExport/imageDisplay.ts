import { Container, Graphics, Sprite, Texture } from "pixi.js";
import { imagePlacement, type ImageData } from "../../composition/imageData";
import { loadedImage } from "../../composition/imageSource";

/** One texture per loaded picture: a display is built again on every edit of its element (a drag rebuilds it per pointer move), and
 *  a texture made each time would leave its GPU source behind. */
const textures = new WeakMap<HTMLImageElement, Texture>();

function textureOf(element: HTMLImageElement): Texture {
  let texture = textures.get(element);
  if (!texture) {
    texture = Texture.from(element);
    textures.set(element, texture);
  }
  return texture;
}

/** The picture of an image element in its frame (GitHub issue #1113). While the picture is not loaded, or when it failed, the
 *  display is empty: `CompositionLayer` builds it again when a load finishes. A `fill` picture overflows the frame, so it is
 *  masked to it. */
export function imageDisplay(data: ImageData): Container {
  const root = new Container();
  const element = loadedImage(data.url);
  if (!element) return root;
  const place = imagePlacement(data, { width: element.naturalWidth, height: element.naturalHeight });
  const sprite = new Sprite(textureOf(element));
  sprite.position.set(place.x, place.y);
  sprite.width = place.width;
  sprite.height = place.height;
  root.addChild(sprite);
  if (data.fit === "fill") {
    const mask = new Graphics().rect(data.x, data.y, data.width, data.height).fill({ color: 0xffffff });
    root.addChild(mask);
    root.mask = mask;
  }
  return root;
}
