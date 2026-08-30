// Run tanks headless and fast, and measure whether they evolve.
//
//   node tools/evolve.js                        a default experiment
//   node tools/evolve.js --minutes 90 --seeds 6
//   node tools/evolve.js --no-control           skip the control arm
//   node tools/evolve.js --out data/evolved.json
//
// This is the same World the browser runs — same physics, same brains, same
// genetics — with the real-time cap removed. The browser deliberately steps in
// lockstep with wall-clock time so the tank runs at life speed; here we just
// loop, which is worth about 60x at two dozen fish.
//
// What makes it an experiment rather than a fast tank is the control arm: the
// same run with inheritance switched off, so children are random instead of
// their parents' offspring. Everything else — births, deaths, energy, the lot —
// behaves identically. Without that comparison there is no way to tell
// selection from drift, or from the survivorship artefact where late
// generations only exist in tanks that were doing well anyway.

import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { World, FIXED_STEP } from '../src/sim/world.js';

// --- options ----------------------------------------------------------------

function parseArgs(argv) {
    const options = {
        minutes: 60,
        seeds: 4,
        population: 24,
        maxPopulation: 60,
        widthTiles: 60,
        heightTiles: 34,
        feedEvery: 6,      // seconds between feedings
        flakes: 10,        // flakes per feeding
        control: true,
        out: null,
        quiet: false,
    };

    for (let i = 2; i < argv.length; i++) {
        const arg = argv[i];
        if (arg === '--no-control') { options.control = false; continue; }
        if (arg === '--quiet') { options.quiet = true; continue; }
        const value = argv[++i];
        const key = arg.replace(/^--/, '');
        if (!(key in options)) throw new Error(`unknown option ${arg}`);
        options[key] = key === 'out' ? value : Number(value);
    }
    return options;
}

// --- measurement ------------------------------------------------------------

/**
 * Fitness for one fish: how well it fed itself, per minute it was alive.
 *
 * Per minute rather than in total, because a fish that simply lived longer
 * would otherwise look better fed than one that was genuinely quicker at
 * finding food.
 */
const foraging = (record) => (record.age > 0 ? record.meals / (record.age / 60) : 0);

/** Fish that barely lived tell us nothing; they died before they could forage. */
const MIN_LIFE = 45;

class Census {
    constructor() {
        this.byGeneration = new Map();
        this.extinctions = 0;
        this.tanks = 0;
    }

    record({ generation, meals, age, children }) {
        if (age < MIN_LIFE) return;
        const bucket = this.byGeneration.get(generation) ?? { lives: [], children: 0 };
        bucket.lives.push({ meals, age, children });
        bucket.children += children;
        this.byGeneration.set(generation, bucket);
    }

    /** Mean, spread and count for a generation. */
    summary(generation) {
        const bucket = this.byGeneration.get(generation);
        if (!bucket?.lives.length) return null;

        const scores = bucket.lives.map(foraging);
        const n = scores.length;
        const mean = scores.reduce((a, b) => a + b, 0) / n;
        const sd = Math.sqrt(scores.reduce((a, b) => a + (b - mean) ** 2, 0) / n);
        const life = bucket.lives.reduce((a, l) => a + l.age, 0) / n;

        return { n, mean, sd, life, children: bucket.children / n };
    }

    generations() {
        return [...this.byGeneration.keys()].sort((a, b) => a - b);
    }
}

// --- one tank ---------------------------------------------------------------

function runTank({ seed, options, inheritance, census }) {
    const world = new World({
        seed, population: options.population, minds: 'brain', inheritance,
        maxPopulation: options.maxPopulation,
        tank: {
            widthTiles: options.widthTiles,
            heightTiles: options.heightTiles,
            tileSize: 16,
        },
    });

    const steps = Math.round((options.minutes * 60) / FIXED_STEP);
    const feedTicks = Math.max(1, Math.round(options.feedEvery / FIXED_STEP));
    const width = world.tank.width;
    const depth = world.tank.height * 0.25;

    let extinct = false;
    for (let i = 0; i < steps; i++) {
        // A fixed feeding schedule, so every run faces the same tank.
        if (i % feedTicks === 0) {
            for (let k = 0; k < options.flakes; k++) {
                world.dropFood((width * (k + 0.5)) / options.flakes, depth);
            }
        }
        world.stepOnce();

        for (const { swimmer } of world.obituaries) census.record(swimmer);
        if (world.swimmers.length === 0 && !extinct) extinct = true;
    }

    // Whoever is still alive counts too, or the census only ever sees the dead.
    for (const swimmer of world.swimmers) census.record(swimmer);

    census.tanks++;
    if (extinct) census.extinctions++;
    return world;
}

function runArm({ label, options, inheritance }) {
    const census = new Census();
    const survivors = [];
    /** Per-tank outcomes. A tank is the unit of replication, not a fish. */
    const tanks = [];

    for (let i = 0; i < options.seeds; i++) {
        const world = runTank({ seed: `evolve-${i}`, options, inheritance, census });
        survivors.push(...world.swimmers);
        tanks.push({ births: world.births, depth: world.generation, alive: world.swimmers.length });
        if (!options.quiet) {
            process.stdout.write(
                `  ${label} tank ${i + 1}/${options.seeds}: ` +
                `alive ${String(world.swimmers.length).padStart(2)}  ` +
                `births ${String(world.births).padStart(3)}  deaths ${String(world.deaths).padStart(3)}  ` +
                `gen ${world.generation}\n`);
        }
    }
    return { census, survivors, tanks };
}

// --- reporting --------------------------------------------------------------

function report(label, census) {
    console.log(`\n${label}`);
    console.log('  gen    n   forage/min     sd    lifespan   children');

    for (const generation of census.generations()) {
        const s = census.summary(generation);
        if (!s) continue;
        console.log(
            `  ${String(generation).padStart(3)}  ${String(s.n).padStart(3)}   ` +
            `${s.mean.toFixed(3).padStart(9)}  ${s.sd.toFixed(3).padStart(5)}   ` +
            `${s.life.toFixed(0).padStart(6)}s   ${s.children.toFixed(2).padStart(6)}` +
            `${s.n < 10 ? '   (thin)' : ''}`);
    }
    console.log(`  extinctions: ${census.extinctions}/${census.tanks} tanks`);
}

/**
 * Compare the two arms generation by generation.
 *
 * The obvious comparison — each arm's first generation against its own last
 * one — is not a comparison at all. Heredity keeps tanks alive longer, so the
 * inherited arm's "last" generation is far deeper than the control's, and the
 * two numbers describe different amounts of elapsed selection. Matching on
 * generation is the only way the difference means heredity rather than depth.
 */
function matched(a, b) {
    const rows = [];
    for (const generation of a.generations()) {
        const x = a.summary(generation);
        const y = b.summary(generation);
        if (!x || !y || x.n < 5 || y.n < 5) continue;

        // Standard error of the difference, so the reader can see whether a
        // gap is bigger than the noise it sits in. These distributions are
        // wildly overdispersed — most fish eat nothing at all — so a gap
        // under about two sigma is not worth believing.
        const sem = Math.sqrt((x.sd * x.sd) / x.n + (y.sd * y.sd) / y.n);
        rows.push({
            generation, inherited: x.mean, control: y.mean, n: Math.min(x.n, y.n),
            sigma: sem > 0 ? (x.mean - y.mean) / sem : 0,
        });
    }
    return rows;
}

/**
 * Wilcoxon signed-rank, two-tailed, over the per-tank outcomes.
 *
 * The design is *paired*: both arms run seeds `evolve-0` through `evolve-n`,
 * so tank i in one arm has the same terrain and the same founding fish as tank
 * i in the other. The only difference between a pair is heredity. Comparing
 * the two arms as independent samples throws that away and makes the test
 * answer a weaker question — with six tanks, seed-to-seed variation is far
 * larger than the effect, so an unpaired test mostly measures which seeds got
 * lucky. Pairing cancels the seed out.
 */
function signedRank(a, b) {
    const diffs = a.map((v, i) => v - b[i]).filter((d) => d !== 0);
    const n = diffs.length;
    if (n === 0) return { positive: 0, n: 0, p: 1 };

    const order = diffs
        .map((d, i) => ({ d, mag: Math.abs(d), i }))
        .sort((p, q) => p.mag - q.mag);

    // Ties share the average of the ranks they span.
    for (let i = 0; i < order.length;) {
        let j = i;
        while (j < order.length && order[j].mag === order[i].mag) j++;
        const rank = (i + j + 1) / 2;
        for (let k = i; k < j; k++) order[k].rank = rank;
        i = j;
    }

    const wPlus = order.filter((e) => e.d > 0).reduce((t, e) => t + e.rank, 0);
    const w = Math.min(wPlus, (n * (n + 1)) / 2 - wPlus);

    // Normal approximation with a continuity correction. Genuinely crude at
    // n=6 — it is here to say "about this likely by chance", never as a gate.
    const mean = (n * (n + 1)) / 4;
    const sd = Math.sqrt((n * (n + 1) * (2 * n + 1)) / 24);
    const z = sd > 0 ? (Math.abs(w - mean) - 0.5) / sd : 0;
    return {
        positive: diffs.filter((d) => d > 0).length,
        n,
        p: Math.min(1, 2 * (1 - normalCdf(z))),
    };
}

function normalCdf(z) {
    // Abramowitz & Stegun 7.1.26, plenty for a reported p value.
    const t = 1 / (1 + 0.2316419 * Math.abs(z));
    const d = 0.3989422804014327 * Math.exp(-z * z / 2);
    const poly = t * (0.319381530 + t * (-0.356563782 + t * (1.781477937
        + t * (-1.821255978 + t * 1.330274429))));
    const upper = d * poly;
    return z >= 0 ? 1 - upper : upper;
}

function mean(values) {
    return values.length ? values.reduce((t, v) => t + v, 0) / values.length : 0;
}

// --- main -------------------------------------------------------------------

const options = parseArgs(process.argv);
const started = Date.now();

console.log(`Evolving: ${options.seeds} tanks x ${options.minutes} simulated minutes, ` +
    `${options.population} fish, feeding ${options.flakes} flakes every ${options.feedEvery}s`);

console.log('\ninherited (offspring take after their parents)');
const evolved = runArm({ label: 'evolved', options, inheritance: true });

let control = null;
if (options.control) {
    console.log('\ncontrol (offspring are random — the same tank without heredity)');
    control = runArm({ label: 'control', options, inheritance: false });
}

report('INHERITED', evolved.census);
if (control) report('CONTROL', control.census);

if (control) {
    console.log('\nForaging, matched generation against generation');
    console.log('  gen   inherited   control    sigma');
    const rows = matched(evolved.census, control.census);
    for (const r of rows) {
        console.log(
            `  ${String(r.generation).padStart(3)}   ${r.inherited.toFixed(3).padStart(9)}` +
            `   ${r.control.toFixed(3).padStart(7)}   ${r.sigma.toFixed(1).padStart(6)}`);
    }
    const convincing = rows.filter((r) => r.sigma >= 2).length;
    console.log(rows.length === 0
        ? '  The control arm never reached a comparable generation.'
        : `  ${rows.filter((r) => r.sigma > 0).length}/${rows.length} generations favour heredity, ` +
          `${convincing} of them by more than 2 sigma.`);
    if (rows.length > 0 && convincing === 0) {
        console.log('  Per-fish foraging leans the right way but stays inside the noise:\n' +
            '  most fish eat nothing at all, so the spread swamps the means.');
    }

    console.log('\nTank outcomes, paired by seed (the unit that actually replicates, n=' +
        `${evolved.tanks.length})`);
    for (const [name, key] of [['births   ', 'births'], ['gen depth', 'depth']]) {
        const a = evolved.tanks.map((t) => t[key]);
        const b = control.tanks.map((t) => t[key]);
        const { positive, n, p } = signedRank(a, b);
        console.log(`  ${name}: inherited ${mean(a).toFixed(1)} vs control ${mean(b).toFixed(1)}` +
            `   ${positive}/${n} seeds favour heredity` +
            `   (signed-rank p ${p < 0.001 ? '< 0.001' : '= ' + p.toFixed(3)})`);
    }
    console.log(`  extinctions: inherited ${evolved.census.extinctions}/${evolved.census.tanks}` +
        `, control ${control.census.extinctions}/${control.census.tanks}`);
}

if (options.out) {
    // Keep the best foragers so they can be dropped into the live tank.
    const best = evolved.survivors
        .filter((s) => s.age >= MIN_LIFE)
        .sort((a, b) => foraging(b) - foraging(a))
        .slice(0, 20);

    mkdirSync(dirname(options.out), { recursive: true });
    writeFileSync(options.out, JSON.stringify({
        producedBy: 'tools/evolve.js',
        options,
        fish: best.map((s) => ({
            id: s.fish.id,
            generation: s.generation,
            foragePerMinute: Number(foraging(s).toFixed(3)),
            age: Math.round(s.age),
            dna: s.fish.serialize ? s.fish.serialize() : JSON.parse(s.fish.dna),
        })),
    }, null, 2));
    console.log(`\nSaved ${best.length} genomes to ${options.out}`);
}

console.log(`\nDone in ${((Date.now() - started) / 1000).toFixed(1)}s wall clock.`);
