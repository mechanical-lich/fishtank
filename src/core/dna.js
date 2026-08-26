// Generic genome machinery.
//
// Nothing in this file knows what a fish is. A Genome is an ordered map of named
// Chromosomes; a Chromosome is an ordered map of named genes; a gene is an array
// of numbers normalized to [0, 1]. Meaning is supplied entirely by a schema
// (see genes.js), which maps normalized values onto real units.
//
// Genes may be variable length, because a brain chromosome will need that later.

import { RNG } from './rng.js';

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

/**
 * Gene values carry finite precision, like real base pairs. Every write goes
 * through quantize(), so a genome is bit-identical to itself after a
 * serialize/deserialize round trip and its hash stays a valid cache key.
 */
export const GENE_STEPS = 65536;
const quantize = (v) => Math.round(clamp01(v) * GENE_STEPS) / GENE_STEPS;

/**
 * A schema describes one chromosome's genes:
 *
 *   {
 *     genes: {
 *       bodyLength: { min: 14, max: 24, int: true, desc: '...' },
 *       weights:    { count: 8, min: -1, max: 1, variable: true },
 *     },
 *     crossover(a, b, rng) -> Chromosome   // optional; overrides uniform default
 *   }
 *
 * Gene spec fields, all optional: count (default 1), min (0), max (1),
 * int (false), variable (false), desc.
 */

export class Chromosome {
    /**
     * @param {string} name
     * @param {object} schema
     * @param {Record<string, number[]>} genes raw [0,1] values
     */
    constructor(name, schema, genes) {
        this.name = name;
        this.schema = schema;
        this.genes = genes;
    }

    static random(name, schema, rng) {
        const genes = {};
        for (const [gene, spec] of Object.entries(schema.genes)) {
            const count = spec.count ?? 1;
            genes[gene] = Array.from({ length: count }, () => quantize(rng.next()));
        }
        return new Chromosome(name, schema, genes);
    }

    /** Raw normalized values for a gene. */
    raw(gene) {
        const values = this.genes[gene];
        if (!values) throw new Error(`${this.name}: unknown gene "${gene}"`);
        return values;
    }

    /** Gene value mapped through the schema into real units. */
    value(gene, index = 0) {
        const spec = this.schema.genes[gene];
        if (!spec) throw new Error(`${this.name}: unknown gene "${gene}"`);
        const raw = this.raw(gene)[index];
        const min = spec.min ?? 0;
        const max = spec.max ?? 1;
        const mapped = min + raw * (max - min);
        return spec.int ? Math.round(mapped) : mapped;
    }

    /** All values of a gene, mapped through the schema. */
    values(gene) {
        return this.raw(gene).map((_, i) => this.value(gene, i));
    }

    clone() {
        const genes = {};
        for (const [gene, values] of Object.entries(this.genes)) {
            genes[gene] = values.slice();
        }
        return new Chromosome(this.name, this.schema, genes);
    }

    /**
     * Perturb values in place. Each value has probability `rate` of being
     * shifted by gaussian noise scaled by `strength`, then clamped to [0, 1].
     */
    mutate(rng, rate, strength) {
        for (const values of Object.values(this.genes)) {
            for (let i = 0; i < values.length; i++) {
                if (rng.next() < rate) {
                    values[i] = quantize(values[i] + rng.gaussian() * strength);
                }
            }
        }
        return this;
    }

    /**
     * Default strategy: uniform per-gene crossover. Each gene is taken whole
     * from one parent or the other at 50/50, which keeps co-adapted values
     * (an RGB triple, a neuron's weights) together. Genes of differing length
     * are taken whole from one parent, never spliced.
     */
    static crossover(a, b, rng) {
        if (a.schema.crossover) return a.schema.crossover(a, b, rng);
        const genes = {};
        for (const gene of Object.keys(a.schema.genes)) {
            const from = rng.next() < 0.5 ? a : b;
            genes[gene] = (from.genes[gene] ?? a.genes[gene]).slice();
        }
        return new Chromosome(a.name, a.schema, genes);
    }
}

/**
 * A chromosome whose gene data is a structure rather than an array of numbers.
 *
 * The body chromosome is a fixed set of dials, which the machinery above
 * handles generically. A brain is not: its gene data *is* a description of
 * lobes, neurons and synapses, and it grows and shrinks as evolution adds and
 * removes them. Rather than pretend that fits in [0,1] arrays, a structural
 * schema brings its own strategies:
 *
 *   {
 *     structural: true,
 *     random(rng),                        -> data
 *     crossoverData(a, b, rng),           -> data
 *     mutateData(data, rng, rate, strength) -> data
 *     cloneData(data),                    -> data
 *     serializeData(data), deserializeData(raw)
 *   }
 */
export class StructuralChromosome {
    constructor(name, schema, data) {
        this.name = name;
        this.schema = schema;
        this.data = data;
    }

    static random(name, schema, rng) {
        return new StructuralChromosome(name, schema, schema.random(rng));
    }

    clone() {
        const copy = this.schema.cloneData
            ? this.schema.cloneData(this.data)
            : structuredClone(this.data);
        return new StructuralChromosome(this.name, this.schema, copy);
    }

    mutate(rng, rate, strength) {
        this.data = this.schema.mutateData(this.data, rng, rate, strength);
        return this;
    }

    static crossover(a, b, rng) {
        return new StructuralChromosome(a.name, a.schema, a.schema.crossoverData(a.data, b.data, rng));
    }

    serialize() {
        return this.schema.serializeData ? this.schema.serializeData(this.data) : this.data;
    }

    static deserialize(name, schema, raw) {
        const data = schema.deserializeData ? schema.deserializeData(raw) : raw;
        return new StructuralChromosome(name, schema, data);
    }
}

const isStructural = (schema) => schema?.structural === true;

export class Genome {
    /** @param {Record<string, Chromosome>} chromosomes */
    constructor(chromosomes) {
        this.chromosomes = chromosomes;
    }

    /**
     * @param {Record<string, object>} schemas name -> chromosome schema
     * @param {RNG} rng
     */
    static random(schemas, rng) {
        const chromosomes = {};
        for (const [name, schema] of Object.entries(schemas)) {
            chromosomes[name] = isStructural(schema)
                ? StructuralChromosome.random(name, schema, rng)
                : Chromosome.random(name, schema, rng);
        }
        return new Genome(chromosomes);
    }

    /** @returns {Chromosome} */
    chromosome(name) {
        const c = this.chromosomes[name];
        if (!c) throw new Error(`genome has no chromosome "${name}"`);
        return c;
    }

    clone() {
        const chromosomes = {};
        for (const [name, c] of Object.entries(this.chromosomes)) {
            chromosomes[name] = c.clone();
        }
        return new Genome(chromosomes);
    }

    mutate(rng, rate = 0.1, strength = 0.1) {
        for (const c of Object.values(this.chromosomes)) c.mutate(rng, rate, strength);
        return this;
    }

    /** Sexual reproduction: cross every chromosome the parents share. */
    static crossover(a, b, rng) {
        const chromosomes = {};
        for (const [name, ca] of Object.entries(a.chromosomes)) {
            const cb = b.chromosomes[name];
            if (!cb) { chromosomes[name] = ca.clone(); continue; }
            chromosomes[name] = isStructural(ca.schema)
                ? StructuralChromosome.crossover(ca, cb, rng)
                : Chromosome.crossover(ca, cb, rng);
        }
        return new Genome(chromosomes);
    }

    /** Cross then mutate, the usual way to make one offspring. */
    static breed(a, b, rng, rate = 0.1, strength = 0.1) {
        return Genome.crossover(a, b, rng).mutate(rng, rate, strength);
    }

    /** JSON-safe plain object: { body: { bodyLength: [0.42], ... } }. */
    serialize() {
        const out = {};
        for (const [name, c] of Object.entries(this.chromosomes)) {
            if (isStructural(c.schema)) {
                out[name] = c.serialize();
                continue;
            }
            const genes = {};
            for (const [gene, values] of Object.entries(c.genes)) {
                genes[gene] = values.map(quantize);
            }
            out[name] = genes;
        }
        return out;
    }

    /**
     * Rebuild a genome, reconciling it against the current schemas.
     *
     * DNA gets saved and pasted around, but schemas keep growing as new
     * subsystems arrive. So stored genes are matched by name: ones the schema
     * no longer knows are dropped, and ones it has gained default to mid-range.
     * That keeps DNA saved today readable after later phases add genes, while
     * still rejecting data that is not this chromosome at all.
     *
     * @param {Record<string, object>} schemas name -> chromosome schema
     */
    static deserialize(data, schemas) {
        const chromosomes = {};

        for (const [name, stored] of Object.entries(data)) {
            const schema = schemas[name];
            if (!schema) throw new Error(`no schema registered for chromosome "${name}"`);

            if (isStructural(schema)) {
                chromosomes[name] = StructuralChromosome.deserialize(name, schema, stored);
                continue;
            }

            const genes = {};
            let recognized = 0;

            for (const [gene, spec] of Object.entries(schema.genes)) {
                const count = spec.count ?? 1;
                const values = stored[gene];
                if (Array.isArray(values) && values.length > 0) {
                    recognized++;
                    genes[gene] = Array.from({ length: spec.variable ? values.length : count },
                        (_, i) => quantize(values[i] ?? 0.5));
                } else {
                    genes[gene] = new Array(count).fill(0.5);
                }
            }

            if (recognized === 0) {
                throw new Error(`chromosome "${name}" has no genes this schema recognises`);
            }
            chromosomes[name] = new Chromosome(name, schema, genes);
        }

        return new Genome(chromosomes);
    }

    toString() {
        return JSON.stringify(this.serialize());
    }

    /** Cheap stable key, used to cache rendered sprites. */
    hash() {
        let h = 2166136261 >>> 0;
        const s = this.toString();
        for (let i = 0; i < s.length; i++) {
            h ^= s.charCodeAt(i);
            h = Math.imul(h, 16777619);
        }
        return (h >>> 0).toString(36);
    }
}
