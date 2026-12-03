import { assertObject, optEnum, optNumber } from "../validation/validatePrimitives";

export const IMAGE_TYPE_ID = "image";

/** How the picture sits in the frame: `stretch` fills it ignoring the picture's proportions, `fit` scales the whole picture to
 *  lie inside the frame, `fill` scales it to cover the frame (the overflow is cut off). */
export const IMAGE_FIT_MODES = ["stretch", "fit", "fill"] as const;
export type ImageFitMode = (typeof IMAGE_FIT_MODES)[number];

/** An image on the main canvas (GitHub issue #1113): a frame in world units and the picture's URL. A file picked from the device
 *  is kept as a local (blob) URL, so such an image loads only where it was picked. */
export interface ImageData {
  x: number;
  y: number;
  width: number;
  height: number;
  url: string;
  fit: ImageFitMode;
}

/** The frame a new image has until its natural size is known. */
const DEFAULT_SIZE = { width: 200, height: 150 };

function origin(ordinal: number): number {
  return 20 + 40 * ((ordinal - 1) % 8);
}

export function defaultImageData(ordinal: number, url = "", size: { width: number; height: number } = DEFAULT_SIZE): ImageData {
  const o = origin(ordinal);
  return { x: o, y: o, width: size.width, height: size.height, url, fit: "fit" };
}

function positive(obj: Record<string, unknown>, key: string, fallback: number): number {
  const n = optNumber(obj, key, fallback);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

function finite(obj: Record<string, unknown>, key: string, fallback: number): number {
  const n = optNumber(obj, key, fallback);
  return Number.isFinite(n) ? n : fallback;
}

/** Read leniently like the shapes': a missing or invalid field takes its default; only data that is not an object is refused. */
export function validateImageData(raw: unknown, path: string): ImageData {
  const obj = assertObject(raw, path);
  const d = defaultImageData(1);
  return {
    x: finite(obj, "x", d.x),
    y: finite(obj, "y", d.y),
    width: positive(obj, "width", d.width),
    height: positive(obj, "height", d.height),
    url: typeof obj.url === "string" ? obj.url : d.url,
    fit: optEnum(obj, "fit", IMAGE_FIT_MODES, d.fit),
  };
}

/** Where the picture lies inside the frame for a fit mode, given the picture's natural size. `fill` overflows the frame. */
export function imagePlacement(d: Pick<ImageData, "x" | "y" | "width" | "height" | "fit">, natural: { width: number; height: number }): { x: number; y: number; width: number; height: number } {
  if (d.fit === "stretch" || natural.width <= 0 || natural.height <= 0) return { x: d.x, y: d.y, width: d.width, height: d.height };
  const scale = (d.fit === "fit" ? Math.min : Math.max)(d.width / natural.width, d.height / natural.height);
  const width = natural.width * scale;
  const height = natural.height * scale;
  return { x: d.x + (d.width - width) / 2, y: d.y + (d.height - height) / 2, width, height };
}
