import type { ComponentType } from "react";
import {
  Apple, Bomb, Clock, Coins, Crown, Droplet, Eye, Flag, Flame, Footprints, Gem, Gift, Hammer, Heart, KeyRound, Leaf, Lock, Moon, Package,
  Scroll, Shield, Skull, Snowflake, Sparkles, Star, Sun, Swords, Target, Trophy, Zap, type LucideProps,
} from "lucide-react";
import type { ScenarioPictogram } from "../../domain/scenarioPictograms";

const ICONS: Record<Exclude<ScenarioPictogram, "none">, ComponentType<LucideProps>> = {
  coins: Coins, key: KeyRound, heart: Heart, star: Star, gem: Gem, zap: Zap, shield: Shield, flag: Flag, skull: Skull, swords: Swords,
  crown: Crown, lock: Lock, flame: Flame, droplet: Droplet, clock: Clock, bomb: Bomb, package: Package, gift: Gift, trophy: Trophy,
  target: Target, sparkles: Sparkles, leaf: Leaf, moon: Moon, sun: Sun, snowflake: Snowflake, footprints: Footprints, eye: Eye,
  hammer: Hammer, scroll: Scroll, apple: Apple,
};

/** The pictogram of a scenario variable as a UI icon (the same Lucide set the renderer draws); nothing for `none`. */
export function ScenarioPictogramIcon({ pictogram, size = 16 }: { pictogram: ScenarioPictogram; size?: number }) {
  if (pictogram === "none") return null;
  const Icon = ICONS[pictogram];
  return <Icon size={size} aria-hidden style={{ flexShrink: 0 }} />;
}
