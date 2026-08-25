// Deterministic value noise, for terrain that regenerates identically from a seed.
//
// Stateless and hash-based rather than table-based, so any (seed, x, y) can be
// sampled in any order and always gives the same answer.

/** Hash three integers into a float in [0, 1). */
function hash2(seed, x, y) {
    let h = (seed ^ Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263)) >>> 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

const smoothstep = (t) => t * t * (3 - 2 * t);
const lerp = (a, b, t) => a + (b - a) * t;

/** Smoothly interpolated value noise in [0, 1). */
export function valueNoise2D(seed, x, y) {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const tx = smoothstep(x - xi);
    const ty = smoothstep(y - yi);

    const top = lerp(hash2(seed, xi, yi), hash2(seed, xi + 1, yi), tx);
    const bottom = lerp(hash2(seed, xi, yi + 1), hash2(seed, xi + 1, yi + 1), tx);
    return lerp(top, bottom, ty);
}

export const valueNoise1D = (seed, x) => valueNoise2D(seed, x, 0.5);

/** Layered noise: several octaves of detail summed into one value in [0, 1). */
export function fbm2D(seed, x, y, { octaves = 4, lacunarity = 2, gain = 0.5 } = {}) {
    let sum = 0;
    let amplitude = 1;
    let total = 0;
    let frequency = 1;

    for (let i = 0; i < octaves; i++) {
        sum += valueNoise2D(seed + i * 7919, x * frequency, y * frequency) * amplitude;
        total += amplitude;
        amplitude *= gain;
        frequency *= lacunarity;
    }
    return sum / total;
}

export const fbm1D = (seed, x, options) => fbm2D(seed, x, 0.5, options);
