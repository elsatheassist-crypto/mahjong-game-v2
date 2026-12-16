/**
 * Deterministic PRNG utilities for simulations and seeded runs.
 * mulberry32: small, fast, and stable across runs for a given seed.
 */

/**
 * Create a seeded random function returning values in [0, 1).
 * The returned function is pure with respect to its own internal
 * state: two functions from the same seed produce identical streams.
 */
export function createSeededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Derive an independent seed from a base seed and a salt (e.g. the
 * player seat), so each consumer gets its own deterministic stream.
 */
export function deriveSeed(seed: number, salt: number): number {
  const rng = createSeededRandom(seed ^ Math.imul(salt + 1, 0x9e3779b9));
  return Math.floor(rng() * 4294967296) >>> 0;
}
