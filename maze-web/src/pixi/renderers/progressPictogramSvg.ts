import {
  Apple, Bomb, Clock, Coins, Crown, Droplet, Eye, Flag, Flame, Footprints, Gem, Gift, Hammer, Heart, KeyRound, Leaf, Lock, Moon, Package,
  Scroll, Shield, Skull, Snowflake, Sparkles, Star, Sun, Swords, Target, Trophy, Zap, type IconNode,
} from "lucide";
import type { ProgressPictogram } from "../../domain/progressPictograms";

/** The Lucide icon of every pictogram of the progress effect markers (GitHub issue #1157) but `none`. */
const ICONS: Record<Exclude<ProgressPictogram, "none">, IconNode> = {
  coins: Coins, key: KeyRound, heart: Heart, star: Star, gem: Gem, zap: Zap, shield: Shield, flag: Flag, skull: Skull, swords: Swords,
  crown: Crown, lock: Lock, flame: Flame, droplet: Droplet, clock: Clock, bomb: Bomb, package: Package, gift: Gift, trophy: Trophy,
  target: Target, sparkles: Sparkles, leaf: Leaf, moon: Moon, sun: Sun, snowflake: Snowflake, footprints: Footprints, eye: Eye,
  hammer: Hammer, scroll: Scroll, apple: Apple,
};

/** The line width of a filled pictogram (the stroke only rounds its outline). */
const FILLED_STROKE_WIDTH = 2;

/** Side of the square the Lucide icons are drawn in. */
export const PICTOGRAM_VIEWBOX = 24;

const PATH_ARGUMENTS: Record<string, number> = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 };

/** `d` with every command spelled out: a command followed by several argument sets becomes one command per set (an implicit lineto after a moveto included: `M3.29 7 12 12` is
 *  `M3.29 7 L12 12`). The Pixi SVG parser takes the extra arguments of a moveto for one more moveto and draws stray lines across the icon (the "package" pictogram). */
export function explicitPathData(d: string): string {
  const out: string[] = [];
  for (const [, letter, rest] of d.matchAll(/([a-zA-Z])([^a-zA-Z]*)/g)) {
    const upper = letter.toUpperCase();
    const count = PATH_ARGUMENTS[upper];
    const numbers = rest.match(/-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) ?? [];
    if (count === undefined || count === 0 || numbers.length <= count) {
      out.push(`${letter}${numbers.join(" ")}`);
      continue;
    }
    // After the first set a moveto continues as a lineto of the same kind (relative stays relative).
    const next = upper === "M" ? (letter === "M" ? "L" : "l") : letter;
    for (let i = 0; i < numbers.length; i += count) out.push(`${i === 0 ? letter : next}${numbers.slice(i, i + count).join(" ")}`);
  }
  return out.join("");
}

const hex = (color: number): string => `#${(color & 0xffffff).toString(16).padStart(6, "0")}`;

/** The SVG source of `pictogram` stroked in `color` with the line `strokeWidth` (and filled with it when `filled`, which ignores the width), in a `PICTOGRAM_VIEWBOX` square; `null` for `none`. The style
 *  is written on each element because the Pixi SVG parser does not inherit it from the root. An icon's own attributes win over the style, one attribute
 *  once; its `currentColor` (a filled dot, say) becomes `color`, as the Pixi parser cannot resolve it. */
export function pictogramSvg(pictogram: ProgressPictogram, color: number, filled = false, strokeWidth = FILLED_STROKE_WIDTH): string | null {
  if (pictogram === "none") return null;
  const style: Record<string, string> = {
    fill: filled ? hex(color) : "none", stroke: hex(color), "stroke-width": String(filled ? FILLED_STROKE_WIDTH : strokeWidth), "stroke-linecap": "round", "stroke-linejoin": "round",
  };
  const body = ICONS[pictogram]
    .map(([tag, attrs]) => {
      const merged = { ...style, ...Object.fromEntries(Object.entries(attrs).map(([key, value]) => [key, key === "d" ? explicitPathData(String(value)) : String(value)])) };
      return `<${tag} ${Object.entries(merged).map(([key, value]) => `${key}="${value === "currentColor" ? hex(color) : value}"`).join(" ")}/>`;
    })
    .join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${PICTOGRAM_VIEWBOX} ${PICTOGRAM_VIEWBOX}" width="${PICTOGRAM_VIEWBOX}" height="${PICTOGRAM_VIEWBOX}">${body}</svg>`;
}
