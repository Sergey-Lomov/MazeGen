/** Fired on `window` when a picture finishes loading or fails; `detail` is an `ImageLoadedDetail`. */
export const IMAGE_LOADED_EVENT = "mazegen:composition-image-loaded";
export interface ImageLoadedDetail { url: string }

/** Whether the URL points at something on this computer only: a file picked from the device (`blob:`), embedded data or a file path. */
export function isLocalImageUrl(url: string): boolean {
  return /^(blob:|data:|file:)/i.test(url.trim());
}

/** Whether the URL embeds the picture itself (a file picked from the device is stored this way, GitHub issue #1136). */
export function isDataImageUrl(url: string): boolean {
  return /^data:/i.test(url.trim());
}

export type ImageLoadStatus = "loading" | "ready" | "failed";

interface Entry {
  status: ImageLoadStatus;
  element: HTMLImageElement | null;
}

const entries = new Map<string, Entry>();
const listeners = new Set<() => void>();
let version = 0;

function settle(url: string, entry: Entry): void {
  entries.set(url, entry);
  version++;
  for (const listener of listeners) listener();
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent<ImageLoadedDetail>(IMAGE_LOADED_EVENT, { detail: { url } }));
}

/** Starts loading `url` unless it is known already (loading, loaded or failed). An empty URL fails at once. */
export function ensureImageLoaded(url: string): void {
  if (entries.has(url)) return;
  if (url.trim() === "" || typeof Image === "undefined") {
    entries.set(url, { status: "failed", element: null });
    return;
  }
  entries.set(url, { status: "loading", element: null });
  const element = new Image();
  element.onload = () => settle(url, element.naturalWidth > 0 && element.naturalHeight > 0 ? { status: "ready", element } : { status: "failed", element: null });
  element.onerror = () => settle(url, { status: "failed", element: null });
  // A cross-origin picture without CORS cannot be uploaded to a WebGL texture (it taints), so it is requested with CORS and a
  // server that does not allow it counts as unavailable. Local blob and data URLs are unaffected.
  element.crossOrigin = "anonymous";
  element.src = url;
}

/** The load status of `url`, starting the load when it was never asked for. */
export function imageStatus(url: string): ImageLoadStatus {
  ensureImageLoaded(url);
  return entries.get(url)!.status;
}

/** The loaded picture, or `null` while it is loading or when it failed. */
export function loadedImage(url: string): HTMLImageElement | null {
  ensureImageLoaded(url);
  return entries.get(url)!.element;
}

export function imageNaturalSize(url: string): { width: number; height: number } | null {
  const element = loadedImage(url);
  return element ? { width: element.naturalWidth, height: element.naturalHeight } : null;
}

/** Forgets a failed load so the next ask tries again (a URL may start working, e.g. a file server coming up). */
export function retryImage(url: string): void {
  if (entries.get(url)?.status === "failed") entries.delete(url);
}

/** For `useSyncExternalStore`: a count that changes whenever any image finishes loading or fails. */
export function subscribeImageStatus(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function imageStatusVersion(): number {
  return version;
}
