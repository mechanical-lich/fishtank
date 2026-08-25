import assert from 'node:assert';
import { Fish } from '../src/fish/fish.js';
import { RNG } from '../src/core/rng.js';
import { uniformGenome } from './helpers.js';

// Fish.sprite() needs a canvas, so it is exercised in the browser demo rather
// than here. Everything below is the DOM-free half: genome, body, traits.

export function randomFishGrowsABody() {
    const fish = Fish.random(new RNG(3));
    assert.ok(fish.area > 60);
    assert.ok(fish.aspectRatio > 1);
    assert.ok(fish.palette.length > 0);
    assert.strictEqual(fish.pixels.grid.length, fish.pixels.height);
}

export function sameSeedGrowsTheSameFish() {
    const a = Fish.random(new RNG(19));
    const b = Fish.random(new RNG(19));
    assert.strictEqual(a.id, b.id);
    assert.deepStrictEqual(a.pixels.grid, b.pixels.grid);
}

export function dnaRoundTripsThroughAString() {
    const original = Fish.random(new RNG(23));
    const restored = Fish.fromDNA(original.dna);
    assert.strictEqual(restored.id, original.id);
    assert.deepStrictEqual(restored.pixels.grid, original.pixels.grid);
}

export function offspringInheritFromBothParents() {
    const rng = new RNG(31);
    const mom = new Fish(uniformGenome(0.15));
    const dad = new Fish(uniformGenome(0.85));

    const children = Array.from({ length: 24 }, () => Fish.breed(mom, dad, rng, 0, 0));
    for (const child of children) {
        for (const gene of Object.keys(child.genome.chromosome('body').genes)) {
            for (const v of child.genome.chromosome('body').raw(gene)) {
                // With mutation off every value must be one parent's, give or
                // take the gene quantization step.
                assert.ok(Math.abs(v - 0.15) < 1e-4 || Math.abs(v - 0.85) < 1e-4,
                    `gene ${gene} value ${v} came from neither parent`);
            }
        }
    }
    assert.ok(new Set(children.map((c) => c.id)).size > 1, 'offspring should vary');
}

export function offspringAreAlwaysViable() {
    const rng = new RNG(37);
    let mom = Fish.random(rng);
    let dad = Fish.random(rng);

    // Breed a lineage, so drift accumulates rather than testing one generation.
    for (let generation = 0; generation < 40; generation++) {
        const child = Fish.breed(mom, dad, rng, 0.25, 0.25);
        assert.ok(child.area > 60, `generation ${generation} withered to ${child.area}px`);
        assert.ok(child.aspectRatio > 0.6 && child.aspectRatio < 4,
            `generation ${generation} drifted to aspect ${child.aspectRatio}`);
        mom = dad;
        dad = child;
    }
}

export function growRebuildsAfterDnaChanges() {
    const fish = Fish.random(new RNG(41));
    const before = JSON.stringify(fish.pixels.grid);
    fish.genome.mutate(new RNG(5), 1, 0.4);
    fish.grow();
    assert.notStrictEqual(JSON.stringify(fish.pixels.grid), before);
}
