/** Range of the generation seed: what "random seed" draws from, and what the seed field accepts. */
export const MIN_SEED = 0;
export const MAX_SEED = 999_999;

/** A uniformly random seed in `[MIN_SEED, MAX_SEED]`. */
export function randomSeedValue(): number {
  return MIN_SEED + Math.floor(Math.random() * (MAX_SEED - MIN_SEED + 1));
}
