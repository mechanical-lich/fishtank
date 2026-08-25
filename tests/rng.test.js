import assert from 'node:assert';
import { RNG, hashSeed } from '../src/core/rng.js';

export function sameSeedSameSequence() {
    const a = new RNG(1234);
    const b = new RNG(1234);
    for (let i = 0; i < 100; i++) assert.strictEqual(a.next(), b.next());
}

export function differentSeedsDiverge() {
    const a = new RNG(1);
    const b = new RNG(2);
    const seqA = Array.from({ length: 20 }, () => a.next());
    const seqB = Array.from({ length: 20 }, () => b.next());
    assert.notDeepStrictEqual(seqA, seqB);
}

export function stringSeedsAreStable() {
    assert.strictEqual(hashSeed('fish'), hashSeed('fish'));
    assert.notStrictEqual(hashSeed('fish'), hashSeed('fisi'));
    const a = new RNG('guppy');
    const b = new RNG('guppy');
    assert.strictEqual(a.next(), b.next());
}

export function valuesStayInUnitInterval() {
    const rng = new RNG(7);
    for (let i = 0; i < 10000; i++) {
        const v = rng.next();
        assert.ok(v >= 0 && v < 1, `out of range: ${v}`);
    }
}

export function rangeAndIntRespectBounds() {
    const rng = new RNG(9);
    for (let i = 0; i < 5000; i++) {
        const f = rng.range(-3, 5);
        assert.ok(f >= -3 && f < 5, `range out of bounds: ${f}`);
        const n = rng.int(2, 6);
        assert.ok(Number.isInteger(n) && n >= 2 && n <= 6, `int out of bounds: ${n}`);
    }
}

export function intCoversItsWholeInclusiveRange() {
    const rng = new RNG(11);
    const seen = new Set();
    for (let i = 0; i < 2000; i++) seen.add(rng.int(0, 3));
    assert.deepStrictEqual([...seen].sort(), [0, 1, 2, 3]);
}

export function gaussianIsRoughlyStandardNormal() {
    const rng = new RNG(3);
    const n = 20000;
    let sum = 0;
    let sumSq = 0;
    for (let i = 0; i < n; i++) {
        const v = rng.gaussian();
        sum += v;
        sumSq += v * v;
    }
    const mean = sum / n;
    const stddev = Math.sqrt(sumSq / n - mean * mean);
    assert.ok(Math.abs(mean) < 0.05, `mean drifted: ${mean}`);
    assert.ok(Math.abs(stddev - 1) < 0.05, `stddev off: ${stddev}`);
}

export function forkIsDeterministicButIndependent() {
    const parentA = new RNG(42);
    const parentB = new RNG(42);
    assert.strictEqual(parentA.fork().next(), parentB.fork().next());

    const rng = new RNG(42);
    const first = rng.fork();
    const second = rng.fork();
    assert.notStrictEqual(first.next(), second.next());
}
