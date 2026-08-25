import assert from 'node:assert';
import { decodeBody } from '../src/fish/phenotype.js';
import { generateBody } from '../src/fish/body-gen.js';
import { GRID_W, GRID_H } from '../src/fish/body-schema.js';
import {
    TRANSPARENT, OUTLINE, EYE_WHITE, PUPIL, FIN, FIN_SHADE, PALETTE_SIZE,
} from '../src/fish/palette.js';
import { viabilitySamples, uniformGenome, countComponents, countIndex } from './helpers.js';

const build = (genome) => generateBody(decodeBody(genome));

export function gridHasTheDeclaredDimensions() {
    const { grid, width, height } = build(uniformGenome(0.5));
    assert.strictEqual(width, GRID_W);
    assert.strictEqual(height, GRID_H);
    assert.strictEqual(grid.length, GRID_H);
    for (const row of grid) assert.strictEqual(row.length, GRID_W);
}

export function everyPixelIsAValidPaletteIndex() {
    for (const genome of viabilitySamples()) {
        for (const row of build(genome).grid) {
            for (const v of row) {
                assert.ok(Number.isInteger(v) && v >= 0 && v < PALETTE_SIZE, `bad index ${v}`);
            }
        }
    }
}

export function everyFishHasSubstance() {
    for (const genome of viabilitySamples()) {
        const { area } = build(genome);
        assert.ok(area > 60, `fish is too small to see: ${area} px`);
    }
}

export function everyFishIsOnePiece() {
    for (const genome of viabilitySamples()) {
        const { grid } = build(genome);
        const components = countComponents(grid);
        assert.strictEqual(components, 1,
            `fish came apart into ${components} pieces (${genome.hash()})`);
    }
}

export function everyFishHasAnEye() {
    for (const genome of viabilitySamples()) {
        const { grid } = build(genome);
        assert.ok(countIndex(grid, PUPIL) > 0, `no pupil (${genome.hash()})`);
        assert.ok(countIndex(grid, EYE_WHITE) > 0, `no sclera (${genome.hash()})`);
    }
}

export function theEyeNeverBleedsIntoTheOutline() {
    // The outline pass claims any filled pixel touching empty space. If the eye
    // is flush with the silhouette it gets eaten and the fish looks damaged.
    for (const genome of viabilitySamples()) {
        const { grid } = build(genome);
        for (let y = 0; y < GRID_H; y++) {
            for (let x = 0; x < GRID_W; x++) {
                if (grid[y][x] !== EYE_WHITE && grid[y][x] !== PUPIL) continue;
                for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
                    const nx = x + dx;
                    const ny = y + dy;
                    const outside = nx < 0 || ny < 0 || nx >= GRID_W || ny >= GRID_H ||
                        grid[ny][nx] === TRANSPARENT;
                    assert.ok(!outside, `eye reaches the silhouette edge (${genome.hash()})`);
                }
            }
        }
    }
}

export function finsKeepFillInsideTheirOutline() {
    // The outline pass claims every rim pixel, so a fin only a pixel or two
    // thick comes out as bare dark wires with no colour left inside it.
    for (const genome of viabilitySamples(120)) {
        const { grid } = build(genome);
        const fill = countIndex(grid, FIN) + countIndex(grid, FIN_SHADE);
        assert.ok(fill >= 6,
            `fins rendered as bare outline (${fill}px of fill, ${genome.hash()})`);
    }
}

export function everyFishIsOutlined() {
    for (const genome of viabilitySamples()) {
        const { grid } = build(genome);
        assert.ok(countIndex(grid, OUTLINE) > 20, `outline is too sparse (${genome.hash()})`);
    }
}

export function noFilledPixelTouchesTheGridEdge() {
    for (const genome of viabilitySamples()) {
        const { grid } = build(genome);
        for (let x = 0; x < GRID_W; x++) {
            assert.strictEqual(grid[0][x], TRANSPARENT, 'fish touches the top edge');
            assert.strictEqual(grid[GRID_H - 1][x], TRANSPARENT, 'fish touches the bottom edge');
        }
        for (let y = 0; y < GRID_H; y++) {
            assert.strictEqual(grid[y][0], TRANSPARENT, 'fish touches the left edge');
            assert.strictEqual(grid[y][GRID_W - 1], TRANSPARENT, 'fish touches the right edge');
        }
    }
}

export function outlineFullyWrapsTheSilhouette() {
    // Any filled pixel bordering empty space must be an outline pixel, or the
    // sprite will show a raw fill colour against the water.
    for (const genome of viabilitySamples(20)) {
        const { grid } = build(genome);
        const empty = (x, y) =>
            x < 0 || y < 0 || x >= GRID_W || y >= GRID_H || grid[y][x] === TRANSPARENT;

        for (let y = 0; y < GRID_H; y++) {
            for (let x = 0; x < GRID_W; x++) {
                if (grid[y][x] === TRANSPARENT) continue;
                const onRim = empty(x - 1, y) || empty(x + 1, y) || empty(x, y - 1) || empty(x, y + 1);
                if (onRim) assert.strictEqual(grid[y][x], OUTLINE, `bare edge pixel at ${x},${y}`);
            }
        }
    }
}

export function noStraySpecksBesideTheFish() {
    for (const genome of viabilitySamples()) {
        const { grid } = build(genome);
        for (let y = 0; y < GRID_H; y++) {
            for (let x = 0; x < GRID_W; x++) {
                if (grid[y][x] === TRANSPARENT) continue;
                const filled = (nx, ny) =>
                    nx >= 0 && ny >= 0 && nx < GRID_W && ny < GRID_H &&
                    grid[ny][nx] !== TRANSPARENT;
                const neighbours =
                    Number(filled(x - 1, y)) + Number(filled(x + 1, y)) +
                    Number(filled(x, y - 1)) + Number(filled(x, y + 1));
                assert.ok(neighbours >= 2, `dangling pixel at ${x},${y} (${genome.hash()})`);
            }
        }
    }
}

export function boundsAndAreaDescribeTheSprite() {
    for (const genome of viabilitySamples(20)) {
        const { grid, area, bounds, aspectRatio } = build(genome);
        assert.ok(bounds.w > 0 && bounds.h > 0);
        assert.ok(area <= bounds.w * bounds.h, 'area cannot exceed its bounding box');
        assert.ok(aspectRatio > 0.5 && aspectRatio < 5, `odd aspect ratio ${aspectRatio}`);

        let counted = 0;
        for (const row of grid) for (const v of row) if (v !== TRANSPARENT) counted++;
        assert.strictEqual(counted, area, 'reported area disagrees with the grid');
    }
}

export function proportionsStayInAPlausibleBand() {
    // Deep, tall fish are legitimate (angelfish, discus), so the rule is not
    // "wider than tall" — only that nothing becomes a ribbon or a pancake.
    for (const genome of viabilitySamples()) {
        const { aspectRatio } = build(genome);
        assert.ok(aspectRatio > 0.6 && aspectRatio < 4, `implausible fish: ${aspectRatio}`);
    }
}

export function mostFishAreLongerThanTheyAreTall() {
    const ratios = viabilitySamples(80).map((g) => build(g).aspectRatio);
    const elongated = ratios.filter((r) => r > 1).length;
    assert.ok(elongated / ratios.length > 0.7,
        `only ${elongated}/${ratios.length} fish are longer than tall`);
}

export function generationIsDeterministic() {
    const genome = uniformGenome(0.37);
    assert.deepStrictEqual(build(genome).grid, build(genome).grid);
}

export function differentDnaProducesDifferentBodies() {
    const a = JSON.stringify(build(uniformGenome(0.2)).grid);
    const b = JSON.stringify(build(uniformGenome(0.8)).grid);
    assert.notStrictEqual(a, b);
}
