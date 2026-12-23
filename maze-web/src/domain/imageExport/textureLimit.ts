/** The export renders into one offscreen texture (`PngExporter`), so a side above the GPU's `MAX_TEXTURE_SIZE` cannot be exported
 *  (GitHub issue #1150). */

let cachedLimit: number | null | undefined;

/** The device's maximum texture side in pixels, read once from a throwaway WebGL context; null when it cannot be read (no WebGL), in
 *  which case nothing is blocked. */
export function deviceMaxTextureSize(): number | null {
  if (cachedLimit !== undefined) return cachedLimit;
  cachedLimit = null;
  try {
    const canvas = document.createElement("canvas");
    const gl = canvas.getContext("webgl2") ?? canvas.getContext("webgl");
    const value = gl?.getParameter(gl.MAX_TEXTURE_SIZE);
    if (typeof value === "number" && value > 0) cachedLimit = value;
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
  } catch {
    cachedLimit = null;
  }
  return cachedLimit;
}

/** Test hook: overrides (or, with undefined, clears) the cached device limit. */
export function setDeviceMaxTextureSizeForTest(limit: number | null | undefined): void {
  cachedLimit = limit;
}

export interface TextureLimitExcess {
  width: number;
  height: number;
  limit: number;
}

/** The output size and the limit when a side of the `width`×`height` px output is above `limit`; null when it fits or the limit is unknown. */
export function textureLimitExcess(width: number, height: number, limit: number | null): TextureLimitExcess | null {
  if (limit === null) return null;
  const w = Math.ceil(width);
  const h = Math.ceil(height);
  return w > limit || h > limit ? { width: w, height: h, limit } : null;
}
