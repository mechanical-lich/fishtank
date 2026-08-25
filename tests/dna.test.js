import assert from 'node:assert';
import { RNG } from '../src/core/rng.js';
import { Chromosome, Genome } from '../src/core/dna.js';

// A throwaway schema so these tests exercise the machinery, not the fish.
const testSchema = {
    genes: {
        size: { min: 10, max: 20 },
        count: { min: 0, max: 3, int: true },
        color: { count: 3 },
        weights: { count: 5, min: -1, max: 1, variable: true },
    },
};

const schemas = { test: testSchema };
const randomGenome = (seed) => Genome.random(schemas, new RNG(seed));

export function randomGenomeMatchesSchemaShape() {
    const g = randomGenome(1);
    const c = g.chromosome('test');
    assert.deepStrictEqual(Object.keys(c.genes), ['size', 'count', 'color', 'weights']);
    assert.strictEqual(c.raw('size').length, 1);
    assert.strictEqual(c.raw('color').length, 3);
    assert.strictEqual(c.raw('weights').length, 5);
    for (const values of Object.values(c.genes)) {
        for (const v of values) assert.ok(v >= 0 && v <= 1, `raw value out of range: ${v}`);
    }
}

export function sameSeedProducesIdenticalGenome() {
    assert.strictEqual(randomGenome(99).toString(), randomGenome(99).toString());
    assert.notStrictEqual(randomGenome(1).toString(), randomGenome(2).toString());
}

export function valuesMapThroughSchemaRanges() {
    const rng = new RNG(5);
    for (let i = 0; i < 200; i++) {
        const c = Genome.random(schemas, rng).chromosome('test');
        const size = c.value('size');
        assert.ok(size >= 10 && size <= 20, `size out of range: ${size}`);
        const count = c.value('count');
        assert.ok(Number.isInteger(count) && count >= 0 && count <= 3, `count: ${count}`);
        for (const w of c.values('weights')) {
            assert.ok(w >= -1 && w <= 1, `weight out of range: ${w}`);
        }
    }
}

export function extremeRawValuesHitRangeEndpoints() {
    const c = new Chromosome('test', testSchema, {
        size: [0],
        count: [1],
        color: [0, 0.5, 1],
        weights: [0, 0, 0, 0, 1],
    });
    assert.strictEqual(c.value('size'), 10);
    assert.strictEqual(c.value('count'), 3);
    assert.strictEqual(c.value('weights', 0), -1);
    assert.strictEqual(c.value('weights', 4), 1);
}

export function unknownGeneThrows() {
    const c = randomGenome(1).chromosome('test');
    assert.throws(() => c.value('nostrils'), /unknown gene/);
    assert.throws(() => randomGenome(1).chromosome('brain'), /no chromosome/);
}

export function serializeRoundTripsExactly() {
    const original = randomGenome(77);
    const restored = Genome.deserialize(original.serialize(), schemas);
    assert.deepStrictEqual(restored.serialize(), original.serialize());
    assert.strictEqual(restored.hash(), original.hash());
    assert.strictEqual(restored.chromosome('test').value('size'),
        original.chromosome('test').value('size'));
}

export function deserializeRejectsUnknownChromosome() {
    assert.throws(() => Genome.deserialize({ gills: { x: [0.5] } }, schemas), /no schema/);
}

export function deserializeRejectsDataThatIsNotThisChromosome() {
    assert.throws(() => Genome.deserialize({ test: { nonsense: [0.5] } }, schemas),
        /no genes this schema recognises/);
}

export function deserializeFillsGenesAddedSinceTheDnaWasSaved() {
    // DNA saved before a later phase introduces a gene must still load.
    const old = randomGenome(6).serialize();
    delete old.test.color;
    const restored = Genome.deserialize(old, schemas);
    assert.deepStrictEqual(restored.chromosome('test').raw('color'), [0.5, 0.5, 0.5]);
    assert.deepStrictEqual(restored.chromosome('test').raw('size'), old.test.size);
}

export function deserializeDropsGenesTheSchemaNoLongerHas() {
    const data = randomGenome(6).serialize();
    data.test.vestigial = [0.9];
    const restored = Genome.deserialize(data, schemas);
    assert.ok(!('vestigial' in restored.chromosome('test').genes));
}

export function deserializeRepairsWrongLengthGenes() {
    const data = randomGenome(6).serialize();
    data.test.color = [0.25]; // truncated to one value
    const restored = Genome.deserialize(data, schemas);
    assert.deepStrictEqual(restored.chromosome('test').raw('color'), [0.25, 0.5, 0.5]);
}

export function deserializePreservesVariableLengthGenes() {
    const data = randomGenome(6).serialize();
    data.test.weights = [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7]; // grew past the default 5
    const restored = Genome.deserialize(data, schemas);
    assert.strictEqual(restored.chromosome('test').raw('weights').length, 7);
}

export function cloneIsDeepAndIndependent() {
    const original = randomGenome(4);
    const copy = original.clone();
    copy.chromosome('test').genes.size[0] = 0.123;
    assert.notStrictEqual(original.chromosome('test').genes.size[0], 0.123);
    assert.strictEqual(original.hash(), randomGenome(4).hash());
}

export function mutationStaysInUnitIntervalAndRespectsRate() {
    const rng = new RNG(8);

    const untouched = randomGenome(3);
    const before = untouched.toString();
    untouched.mutate(rng, 0, 0.5);
    assert.strictEqual(untouched.toString(), before, 'rate 0 must change nothing');

    const shifted = randomGenome(3);
    shifted.mutate(rng, 1, 0.3);
    assert.notStrictEqual(shifted.toString(), before, 'rate 1 must change something');

    const wild = randomGenome(3);
    wild.mutate(rng, 1, 10);
    for (const values of Object.values(wild.chromosome('test').genes)) {
        for (const v of values) assert.ok(v >= 0 && v <= 1, `mutation escaped [0,1]: ${v}`);
    }
}

export function crossoverTakesEveryGeneWholeFromOneParent() {
    const rng = new RNG(21);
    const mom = randomGenome(100);
    const dad = randomGenome(200);

    for (let i = 0; i < 50; i++) {
        const child = Genome.crossover(mom, dad, rng).chromosome('test');
        for (const gene of Object.keys(testSchema.genes)) {
            const fromMom = mom.chromosome('test').raw(gene);
            const fromDad = dad.chromosome('test').raw(gene);
            const got = child.raw(gene);
            const matches =
                JSON.stringify(got) === JSON.stringify(fromMom) ||
                JSON.stringify(got) === JSON.stringify(fromDad);
            assert.ok(matches, `gene ${gene} is not intact from either parent`);
        }
    }
}

export function crossoverDrawsFromBothParentsOverTime() {
    const rng = new RNG(31);
    const mom = randomGenome(100);
    const dad = randomGenome(200);
    const seen = new Set();
    for (let i = 0; i < 60; i++) {
        seen.add(Genome.crossover(mom, dad, rng).chromosome('test').raw('size')[0]);
    }
    assert.strictEqual(seen.size, 2, 'expected size gene to come from each parent sometimes');
}

export function crossoverOfIdenticalParentsIsThatParent() {
    const rng = new RNG(5);
    const mom = randomGenome(15);
    const child = Genome.crossover(mom, mom.clone(), rng);
    assert.strictEqual(child.toString(), mom.toString());
}

export function schemaCanOverrideCrossoverStrategy() {
    let called = 0;
    const custom = {
        genes: { x: { count: 2 } },
        crossover(a, b, rng) {
            called++;
            return a.clone();
        },
    };
    const rng = new RNG(1);
    const a = Genome.random({ c: custom }, rng);
    const b = Genome.random({ c: custom }, rng);
    const child = Genome.crossover(a, b, rng);
    assert.strictEqual(called, 1);
    assert.deepStrictEqual(child.chromosome('c').genes, a.chromosome('c').genes);
}

export function breedCrossesAndMutates() {
    const rng = new RNG(64);
    const mom = randomGenome(100);
    const dad = randomGenome(200);
    const child = Genome.breed(mom, dad, rng, 1, 0.2);
    assert.notStrictEqual(child.toString(), mom.toString());
    assert.notStrictEqual(child.toString(), dad.toString());
    for (const values of Object.values(child.chromosome('test').genes)) {
        for (const v of values) assert.ok(v >= 0 && v <= 1);
    }
}

export function missingChromosomeInPartnerIsInherited() {
    const rng = new RNG(2);
    const two = Genome.random({ test: testSchema, extra: { genes: { y: {} } } }, rng);
    const one = Genome.random(schemas, rng);
    const child = Genome.crossover(two, one, rng);
    assert.ok(child.chromosomes.extra, 'child should keep the unmatched chromosome');
}

export function hashDiffersForDifferentGenomes() {
    assert.notStrictEqual(randomGenome(1).hash(), randomGenome(2).hash());
    assert.strictEqual(randomGenome(1).hash(), randomGenome(1).hash());
}
