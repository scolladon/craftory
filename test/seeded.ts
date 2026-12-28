const MODULUS = 2_147_483_647;
const MULTIPLIER = 48_271;

// The same numbers on each run: a failure can be read again.
export const seeded = (seed: number) => {
  let state = seed;
  return (below: number): number => {
    state = (state * MULTIPLIER) % MODULUS;
    return state % below;
  };
};
