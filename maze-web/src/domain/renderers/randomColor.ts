/** Random colors of the vector renderers (GitHub issue #1171): the saturation and lightness come from a prototype color,
 *  the hue from a range; units that touch each other get hues far apart. Deterministic, no randomness involved. */

export type RandomColorPalette = {
  /** Only its saturation and lightness are used. */
  prototype: number;
  /** Degrees 0-360. A minimum above the maximum wraps through 0 (e.g. 300-60 is magenta, red, orange, yellow). */
  hueMin: number;
  hueMax: number;
};

/** Saturation 0.78 and lightness 0.72: the look the random colors had before the prototype color existed, on the default dark background. */
export const DEFAULT_RANDOM_COLOR_PROTOTYPE = 0xef8080;
export const DEFAULT_RANDOM_HUE_MIN = 0;
export const DEFAULT_RANDOM_HUE_MAX = 360;

/** Fine positions a unit may be moved to when its preferred one is too close to a neighbour. */
const FALLBACK_POSITIONS = 120;
/** The least distance (a fraction of the hue range) kept between neighbours when the range allows it. */
const MIN_NEIGHBOUR_DISTANCE = 0.15;
const GOLDEN_FRACTION = 0.618034;

/** A position in [0, 1) along the hue range for every unit. Units walk the range by the golden ratio, so a maze shows many evenly
 *  spread hues. Two units that share a point key are neighbours: a unit whose golden position is too close to a placed neighbour moves
 *  to the nearest position that keeps its distance (or, if none does, to the farthest one). */
export function separatedHueFractions(unitPoints: readonly (readonly string[])[]): number[] {
  const unitsAt = new Map<string, number[]>();
  unitPoints.forEach((points, unit) => {
    for (const point of points) {
      const list = unitsAt.get(point);
      if (list) list.push(unit); else unitsAt.set(point, [unit]);
    }
  });
  // The range may be the whole circle, where both ends are the same hue, so distances wrap.
  const distance = (a: number, b: number) => { const d = Math.abs(a - b); return Math.min(d, 1 - d); };
  const fractions: number[] = [];
  unitPoints.forEach((points, unit) => {
    const neighbours: number[] = [];
    for (const point of points) {
      for (const other of unitsAt.get(point) ?? []) if (other < unit) neighbours.push(fractions[other]);
    }
    const preferred = (unit * GOLDEN_FRACTION) % 1;
    const clearance = (candidate: number) => neighbours.reduce((least, taken) => Math.min(least, distance(candidate, taken)), Infinity);
    if (clearance(preferred) >= MIN_NEIGHBOUR_DISTANCE) { fractions.push(preferred); return; }
    let best = preferred;
    let bestClearance = -1;
    let bestShift = Infinity;
    for (let k = 0; k < FALLBACK_POSITIONS; k++) {
      const candidate = k / FALLBACK_POSITIONS;
      const score = Math.min(clearance(candidate), MIN_NEIGHBOUR_DISTANCE);
      const shift = distance(candidate, preferred);
      if (score > bestClearance + 1e-9 || (Math.abs(score - bestClearance) <= 1e-9 && shift < bestShift)) { best = candidate; bestClearance = score; bestShift = shift; }
    }
    fractions.push(best);
  });
  return fractions;
}

/** The color at `fraction` (0 to 1) along the palette's hue range, with the prototype's saturation and lightness. */
export function randomColorAt(palette: RandomColorPalette, fraction: number): number {
  const min = clampHue(palette.hueMin);
  const max = clampHue(palette.hueMax);
  const span = max >= min ? max - min : max - min + 360;
  const { saturation, lightness } = toHsl(palette.prototype);
  return hslToColor((min + fraction * span) % 360, saturation, lightness);
}

const FIT_LIGHTNESS_STEPS = [0.28, 0.4, 0.6, 0.72];

/** The prototype with its lightness changed to the step that reads best (the highest WCAG contrast of the weakest pair) against
 *  all of `backgrounds`; its hue and saturation stay. */
export function fitPrototypeToBackgrounds(prototype: number, backgrounds: readonly number[]): number {
  const { hue, saturation } = toHsl(prototype);
  const weakest = (color: number) => Math.min(...backgrounds.map((background) => contrastRatio(color, background)));
  return FIT_LIGHTNESS_STEPS.map((lightness) => hslToColor(hue, saturation, lightness))
    .reduce((best, color) => (weakest(color) > weakest(best) ? color : best));
}

function relativeLuminance(color: number): number {
  const linear = (shift: number) => {
    const s = ((color >> shift) & 0xff) / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linear(16) + 0.7152 * linear(8) + 0.0722 * linear(0);
}

function contrastRatio(a: number, b: number): number {
  const [light, dark] = [relativeLuminance(a), relativeLuminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

function clampHue(value: number): number {
  return Number.isFinite(value) ? Math.min(360, Math.max(0, value)) : 0;
}

function toHsl(color: number): { hue: number; saturation: number; lightness: number } {
  const r = ((color >> 16) & 0xff) / 255;
  const g = ((color >> 8) & 0xff) / 255;
  const b = (color & 0xff) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const lightness = (max + min) / 2;
  if (max === min) return { hue: 0, saturation: 0, lightness };
  const d = max - min;
  const sector = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { hue: sector * 60, saturation: d / (1 - Math.abs(2 * lightness - 1)), lightness };
}

function hslToColor(hue: number, saturation: number, lightness: number): number {
  const c = (1 - Math.abs(2 * lightness - 1)) * saturation;
  const x = c * (1 - Math.abs((hue / 60) % 2 - 1));
  const m = lightness - c / 2;
  const [r, g, b] = hue < 60 ? [c, x, 0] : hue < 120 ? [x, c, 0] : hue < 180 ? [0, c, x] :
    hue < 240 ? [0, x, c] : hue < 300 ? [x, 0, c] : [c, 0, x];
  return (Math.round((r + m) * 255) << 16) | (Math.round((g + m) * 255) << 8) | Math.round((b + m) * 255);
}
