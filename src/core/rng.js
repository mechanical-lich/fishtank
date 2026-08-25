// Seeded pseudo-random number generation.
//
// Every random decision in the simulation goes through an RNG instance so that
// any result (a genome, a mutation, a whole tank) can be reproduced from a seed.

/** Hash an arbitrary string into a 32-bit integer seed. */
export function hashSeed(str) {
    let h = 2166136261 >>> 0;
    for (let i = 0; i < str.length; i++) {
        h ^= str.charCodeAt(i);
        h = Math.imul(h, 16777619);
    }
    return h >>> 0;
}

export class RNG {
    /** @param {number|string} seed */
    constructor(seed = 1) {
        this.seed = typeof seed === 'string' ? hashSeed(seed) : seed >>> 0;
        this.state = this.seed;
    }

    /** Uniform float in [0, 1). mulberry32. */
    next() {
        this.state = (this.state + 0x6d2b79f5) >>> 0;
        let t = this.state;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    }

    /** Uniform float in [min, max). */
    range(min, max) {
        return min + this.next() * (max - min);
    }

    /** Uniform integer in [min, max] inclusive. */
    int(min, max) {
        return Math.floor(this.range(min, max + 1));
    }

    /** True with probability p. */
    chance(p) {
        return this.next() < p;
    }

    /** Uniformly pick one element of an array. */
    pick(arr) {
        return arr[this.int(0, arr.length - 1)];
    }

    /** Standard normal sample (Box-Muller), mean 0 stddev 1. */
    gaussian() {
        let u = 0;
        while (u === 0) u = this.next();
        const v = this.next();
        return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
    }

    /** A fresh independent RNG, derived deterministically from this one. */
    fork() {
        return new RNG(Math.floor(this.next() * 4294967296));
    }
}
