// Dump generated fish as coloured ASCII, for eyeballing shapes without a browser.
//
//   node tools/ascii-preview.js [count] [seed]

import { RNG } from '../src/core/rng.js';
import { randomGenome } from '../src/core/genes.js';
import { decodeBody } from '../src/fish/phenotype.js';
import { generateBody } from '../src/fish/body-gen.js';
import { TRANSPARENT } from '../src/fish/palette.js';
import '../src/fish/body-schema.js';

const count = Number(process.argv[2] ?? 6);
const seed = Number(process.argv[3] ?? 1);
const rng = new RNG(seed);

const GLYPHS = ['  ', '##', '::', '""', '..', '++', '**', '%%', 'OO', '@@'];

for (let i = 0; i < count; i++) {
    const genome = randomGenome(rng);
    const descriptor = decodeBody(genome);
    const { grid, area, aspectRatio } = generateBody(descriptor);

    console.log(`--- fish ${i} (${genome.hash()}) tail=${descriptor.tail.style} ` +
        `stripes=${descriptor.stripes.count} area=${area} aspect=${aspectRatio.toFixed(2)}`);
    for (const row of grid) {
        if (row.every((v) => v === TRANSPARENT)) continue;
        console.log(row.map((v) => GLYPHS[v]).join(''));
    }
    console.log('');
}
