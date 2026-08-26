import { RNG } from '../src/core/rng.js';
import { randomGenome, genomeFrom, schemas } from '../src/core/genes.js';
import { TRANSPARENT } from '../src/fish/palette.js';
import '../src/fish/fish.js'; // registers every chromosome a fish has

export { randomGenome, RNG };

/** A genome whose every gene value is the same constant in [0, 1]. */
export function uniformGenome(v, seed = 1) {
    const rng = new RNG(seed);
    const data = {};
    for (const [name, schema] of Object.entries(schemas())) {
        // A structural chromosome has no dials to set uniformly; take its
        // starting structure instead.
        if (schema.structural) {
            data[name] = schema.random(rng);
            continue;
        }
        const genes = {};
        for (const [gene, spec] of Object.entries(schema.genes)) {
            genes[gene] = new Array(spec.count ?? 1).fill(v);
        }
        data[name] = genes;
    }
    return genomeFrom(data);
}

/** Every genome worth checking for viability: both extremes plus a random spread. */
export function viabilitySamples(count = 60, seed = 12345) {
    const rng = new RNG(seed);
    const genomes = [uniformGenome(0), uniformGenome(1), uniformGenome(0.5)];
    for (let i = 0; i < count; i++) genomes.push(randomGenome(rng));
    return genomes;
}

/** Count 4-connected components of non-transparent pixels. */
export function countComponents(grid) {
    const h = grid.length;
    const w = grid[0].length;
    const seen = Array.from({ length: h }, () => new Array(w).fill(false));
    let components = 0;

    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            if (seen[y][x] || grid[y][x] === TRANSPARENT) continue;
            components++;
            const stack = [[x, y]];
            seen[y][x] = true;
            while (stack.length) {
                const [cx, cy] = stack.pop();
                for (const [nx, ny] of [[cx - 1, cy], [cx + 1, cy], [cx, cy - 1], [cx, cy + 1]]) {
                    if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
                    if (seen[ny][nx] || grid[ny][nx] === TRANSPARENT) continue;
                    seen[ny][nx] = true;
                    stack.push([nx, ny]);
                }
            }
        }
    }
    return components;
}

export function countIndex(grid, index) {
    let n = 0;
    for (const row of grid) for (const v of row) if (v === index) n++;
    return n;
}
