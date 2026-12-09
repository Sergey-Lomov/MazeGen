/** "Recently used" colors for the color picker (GitHub issue #506, sub-issue of #498).
 *
 * A session convenience, not project data — persisted in `localStorage`, global to the app (not
 * per project), so the project file is untouched. Same imperative-store + `useSyncExternalStore`
 * pattern as `pixi/imageExport/screenCalibration.ts`. Reads/writes are wrapped in try/catch; on
 * any failure (storage unavailable, corrupt JSON) the list is treated as empty. */

/** A recently used color with its opacity (1 for a color that has none). */
export interface RecentColor {
  color: number;
  alpha: number;
}

const STORAGE_KEY = "colorPicker.recentColors";
export const MAX_RECENT_COLORS = 12;

// Cached so getSnapshot() returns a stable reference between calls (useSyncExternalStore
// requirement). `undefined` = not yet read from localStorage.
let cached: RecentColor[] | undefined;

/** A stored entry: an object with a color and an opacity, or a bare color number as older versions stored it (opaque). */
function parseEntry(value: unknown): RecentColor | null {
  if (typeof value === "number" && Number.isFinite(value)) return { color: value, alpha: 1 };
  if (typeof value !== "object" || value === null) return null;
  const { color, alpha } = value as { color?: unknown; alpha?: unknown };
  if (typeof color !== "number" || !Number.isFinite(color)) return null;
  const valid = typeof alpha === "number" && Number.isFinite(alpha);
  return { color, alpha: valid ? Math.min(1, Math.max(0, alpha)) : 1 };
}

function readStorage(): RecentColor[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw === null) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map(parseEntry).filter((e): e is RecentColor => e !== null).slice(0, MAX_RECENT_COLORS);
  } catch {
    return [];
  }
}

function writeStorage(colors: RecentColor[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(colors));
  } catch {
    // Storage unavailable (private mode, quota) — keep the in-memory value, drop persistence.
  }
}

/** Most-recent-first list of colors (with their opacity) committed via Apply, de-duplicated, capped to
 * `MAX_RECENT_COLORS`. */
export function loadRecentColors(): RecentColor[] {
  if (cached === undefined) cached = readStorage();
  return cached;
}

/** Record a newly-applied color and its opacity as most recent — moves it to the front if already present (same color and
 * opacity), caps the list, and persists. */
export function pushRecentColor(color: number, alpha = 1): void {
  const current = loadRecentColors();
  const next = [{ color, alpha }, ...current.filter((c) => c.color !== color || c.alpha !== alpha)].slice(0, MAX_RECENT_COLORS);
  cached = next;
  writeStorage(next);
  notify();
}

const subscribers = new Set<() => void>();

export function subscribe(fn: () => void): () => void {
  subscribers.add(fn);
  return () => {
    subscribers.delete(fn);
  };
}

function notify(): void {
  subscribers.forEach((fn) => fn());
}

/** For `useSyncExternalStore` — returns the cached array (stable reference until the next push). */
export function getSnapshot(): RecentColor[] {
  return loadRecentColors();
}

/** For `useSyncExternalStore`'s server snapshot — no recent colors exist server-side. */
export function getServerSnapshot(): RecentColor[] {
  return [];
}

/** Drops the in-memory cache so the next read re-hits `localStorage` — tests only. */
export function __resetRecentColorsCacheForTests(): void {
  cached = undefined;
}
