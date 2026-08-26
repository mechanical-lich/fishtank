// A fish: a genome, the body it grows into, and a cached sprite.
//
// Later phases add brains, digestion and physics beside `body`. They read from
// the same genome, so nothing here needs to change to make room for them.

import { Genome } from '../core/dna.js';
import { randomGenome, genomeFrom, genomeFromString } from '../core/genes.js';
import { decodeBody } from './phenotype.js';
import { generateBody } from './body-gen.js';
import { renderToSprite } from './renderer.js';
import './body-schema.js'; // registers the body chromosome
import { decodePhysiology } from './physiology-schema.js';
import { decodeInstinct } from './instinct-schema.js';
import './brain-schema.js'; // registers the brain chromosome

/**
 * Turn the rendered body plus its organs into the numbers the physics needs.
 *
 * The sprite is the source of truth for size: the pixels a fish actually
 * occupies are its volume, and its bounding box gives the areas it presents to
 * the water head-on versus broadside. That is what makes a streamlined fish
 * genuinely cheaper to push forward than a deep-bodied one.
 */
function derivePhysical(pixels, physiology) {
    const volume = pixels.area;
    const { w, h } = pixels.bounds;

    return {
        volume,
        mass: volume * physiology.tissueDensity,
        length: w,
        height: h,

        // Frontal area is what the fish drives through the water nose-first;
        // broadside area is what resists sliding sideways and stalls drifting.
        frontalArea: h,
        lateralArea: w,

        // Elongated bodies slip through the water; disc-shaped ones plough.
        forwardDrag: 0.5 / Math.max(0.6, pixels.aspectRatio),
        lateralDrag: 2.4,

        // Thrust scales with the tail that produces it and the muscle behind it.
        thrust: volume * 3.2 * physiology.thrustPower,
    };
}

export class Fish {
    /** @param {Genome} genome */
    constructor(genome) {
        this.genome = genome;
        this.grow();
    }

    static random(rng) {
        return new Fish(randomGenome(rng));
    }

    /** Sexual reproduction: cross the parents, then mutate the child. */
    static breed(a, b, rng, mutationRate = 0.08, mutationStrength = 0.12) {
        return new Fish(
            Genome.breed(a.genome, b.genome, rng, mutationRate, mutationStrength),
        );
    }

    static fromDNA(source) {
        const genome = typeof source === 'string' ? genomeFromString(source) : genomeFrom(source);
        return new Fish(genome);
    }

    /** Re-decode the genome and rebuild the body. Call after mutating DNA. */
    grow() {
        this.body = decodeBody(this.genome);
        this.pixels = generateBody(this.body);
        this.physiology = decodePhysiology(this.genome);
        this.instinct = decodeInstinct(this.genome);
        this.physical = derivePhysical(this.pixels, this.physiology);
        this.sprites = new Map();
        return this;
    }

    /** Traits the simulation will need once fish start moving. */
    get area() { return this.pixels.area; }
    get aspectRatio() { return this.pixels.aspectRatio; }
    get palette() { return this.body.palette; }

    get dna() { return this.genome.toString(); }
    get id() { return this.genome.hash(); }

    /**
     * A canvas sprite at the given integer scale, cropped to the fish and
     * cached, so redrawing a tank of fish costs one drawImage each.
     */
    sprite(scale = 1) {
        const key = Math.max(1, Math.round(scale));
        let cached = this.sprites.get(key);
        if (!cached) {
            cached = renderToSprite(this.pixels.grid, this.palette, key, {
                trim: this.pixels.bounds,
            });
            this.sprites.set(key, cached);
        }
        return cached;
    }
}
