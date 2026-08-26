// Exponential decay, shared by modulators, neurons and eligibility traces.

/**
 * The multiplier for decay at `rate` per second applied over `dt` seconds.
 *
 * This is deliberately not the linear form `x -= x * rate * dt`. That is a
 * first-order Euler step: accurate only while `rate*dt` is small, and above
 * `rate*dt == 2` it diverges outright — a modulator with a decay rate of 3 at
 * dt 1.0 went 1 -> -2 -> 4 -> -8 -> 16, and a runaway dopamine level slams
 * every plastic weight to its clip.
 *
 * Math.exp(-rate*dt) is the exact solution at any step size, so it needs no
 * clamp and gives identical results whatever the frame rate.
 */
export function decayFactor(rate, dt) {
    if (rate <= 0 || dt <= 0) return 1;
    return Math.exp(-rate * dt);
}

export const clampFloat = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
