// Chromosome schema registry.
//
// Each subsystem (body now; brain, digestion, swim bladder later) registers its
// chromosome schema here. The registry is what random genome creation and
// deserialization consult, so a newly registered chromosome automatically shows
// up in new genomes without touching core/dna.js.

import { Genome } from './dna.js';

/** @type {Record<string, object>} */
const registry = {};

/**
 * Register a chromosome schema.
 * @param {string} name
 * @param {object} schema { genes: {...}, crossover?: (a, b, rng) => Chromosome }
 */
export function defineChromosome(name, schema) {
    if (registry[name]) throw new Error(`chromosome "${name}" already defined`);

    // A structural chromosome carries its own strategies instead of a gene map
    // — its data is a structure that grows and shrinks, not a fixed set of dials.
    if (schema.structural) {
        for (const required of ['random', 'crossoverData', 'mutateData']) {
            if (typeof schema[required] !== 'function') {
                throw new Error(`structural chromosome "${name}" needs a ${required}() strategy`);
            }
        }
        registry[name] = schema;
        return schema;
    }

    for (const [gene, spec] of Object.entries(schema.genes)) {
        if (spec.count !== undefined && (!Number.isInteger(spec.count) || spec.count < 1)) {
            throw new Error(`${name}.${gene}: count must be a positive integer`);
        }
        if ((spec.min ?? 0) > (spec.max ?? 1)) {
            throw new Error(`${name}.${gene}: min must be <= max`);
        }
    }
    registry[name] = schema;
    return schema;
}

export function getSchema(name) {
    const schema = registry[name];
    if (!schema) throw new Error(`no chromosome named "${name}"`);
    return schema;
}

/** All registered schemas, as dna.js wants them. */
export function schemas() {
    return { ...registry };
}

/** A fresh random genome containing every registered chromosome. */
export function randomGenome(rng) {
    return Genome.random(schemas(), rng);
}

/** Rebuild a genome from serialize() output. */
export function genomeFrom(data) {
    return Genome.deserialize(data, schemas());
}

/** Rebuild a genome from its JSON string form. */
export function genomeFromString(str) {
    return genomeFrom(JSON.parse(str));
}
