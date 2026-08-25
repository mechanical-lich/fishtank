import assert from 'node:assert';
import { decodeBody, insideBody, bodyProfile, tailStyle, WEDGE, FAN, FORKED } from '../src/fish/phenotype.js';
import { hslToRgb, buildPalette, PALETTE_SIZE, TRANSPARENT } from '../src/fish/palette.js';
import { GRID_W, GRID_H } from '../src/fish/body-schema.js';
import { viabilitySamples, uniformGenome } from './helpers.js';

export function decodeStaysWithinTheGrid() {
    for (const genome of viabilitySamples()) {
        const d = decodeBody(genome);
        assert.ok(d.body.left >= 0, `body starts off-grid: ${d.body.left}`);
        assert.ok(d.tail.x + d.tail.size < GRID_W, 'tail runs off the grid');
        assert.ok(d.body.cy - d.body.height / 2 - d.dorsal.height > 0, 'dorsal clears the top');
        assert.ok(d.body.cy + d.body.height / 2 < GRID_H, 'belly clears the bottom');
        assert.ok(d.tail.height <= GRID_H - 6, 'tail is too tall for the grid');
    }
}

export function bodyDimensionsStayReasonable() {
    for (const genome of viabilitySamples()) {
        const { body } = decodeBody(genome);
        assert.ok(body.length >= 12 && body.length <= GRID_W - 8, `length ${body.length}`);
        assert.ok(body.height >= 7 && body.height <= GRID_H - 6, `height ${body.height}`);
        assert.ok(body.exponent > 1, 'exponent must exceed 1 to stay convex-ish');
        assert.ok(body.taper > 0 && body.taper < 1, 'taper must narrow, not invert');
    }
}

export function eyeAlwaysSitsInsideTheBody() {
    for (const genome of viabilitySamples()) {
        const { eye, body } = decodeBody(genome);
        assert.ok(eye.radius >= 1, `eye vanished: ${eye.radius}`);
        assert.ok(insideBody(eye.x, eye.y, body), 'eye centre escaped the body');
        // The rim matters more than the centre: a half-floating eye looks broken.
        for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
            const px = eye.x + dx * eye.radius;
            const py = eye.y + dy * eye.radius;
            assert.ok(insideBody(px, py, body), `eye rim escaped at ${dx},${dy}`);
        }
    }
}

export function eyeSitsInTheFrontHalf() {
    for (const genome of viabilitySamples()) {
        const { eye, body } = decodeBody(genome);
        assert.ok(eye.x <= body.cx, 'eye drifted behind the midpoint');
        assert.ok(eye.x >= body.left, 'eye drifted off the nose');
    }
}

export function bodyProfileIsNullOutsideAndPositiveInside() {
    const d = decodeBody(uniformGenome(0.5));
    assert.strictEqual(bodyProfile(d.body.left - 1, d.body), null);
    assert.strictEqual(bodyProfile(d.body.right + 1, d.body), null);
    const mid = bodyProfile(d.body.cx, d.body);
    assert.ok(mid.up > 0 && mid.down > 0);
}

export function bodyTapersTowardTheTail() {
    for (const genome of viabilitySamples(20)) {
        const { body } = decodeBody(genome);
        const front = bodyProfile(body.cx - body.length * 0.25, body);
        const rear = bodyProfile(body.cx + body.length * 0.25, body);
        assert.ok(rear.up + rear.down < front.up + front.down,
            'the rear should be narrower than the front');
    }
}

export function bellyHangsLowerThanTheBackRises() {
    const d = decodeBody(uniformGenome(1));
    const profile = bodyProfile(d.body.cx, d.body);
    assert.ok(profile.down > profile.up, 'a full bellyBulge should hang below the spine');
}

export function tailStyleCoversAllThreeShapes() {
    assert.strictEqual(tailStyle(0), WEDGE);
    assert.strictEqual(tailStyle(0.5), FAN);
    assert.strictEqual(tailStyle(1), FORKED);
    const styles = new Set(viabilitySamples(80).map((g) => decodeBody(g).tail.style));
    assert.strictEqual(styles.size, 3, `expected all three tail styles, saw ${[...styles]}`);
}

export function hslConversionProducesValidRgb() {
    for (let h = -400; h <= 760; h += 17) {
        for (const s of [0, 0.5, 1]) {
            for (const l of [0, 0.3, 0.7, 1]) {
                const rgb = hslToRgb(h, s, l);
                assert.strictEqual(rgb.length, 3);
                for (const c of rgb) {
                    assert.ok(Number.isInteger(c) && c >= 0 && c <= 255, `bad channel ${c}`);
                }
            }
        }
    }
}

export function hslHueWrapsConsistently() {
    assert.deepStrictEqual(hslToRgb(10, 0.6, 0.5), hslToRgb(370, 0.6, 0.5));
    assert.deepStrictEqual(hslToRgb(-20, 0.6, 0.5), hslToRgb(340, 0.6, 0.5));
}

export function paletteIsCompleteAndOutlineIsDarkest() {
    for (const genome of viabilitySamples()) {
        const { palette } = decodeBody(genome);
        assert.strictEqual(palette.length, PALETTE_SIZE);
        assert.strictEqual(palette[TRANSPARENT], null);

        const luma = ([r, g, b]) => 0.299 * r + 0.587 * g + 0.114 * b;
        for (let i = 1; i < PALETTE_SIZE; i++) {
            assert.ok(Array.isArray(palette[i]), `palette slot ${i} is empty`);
        }
        const outline = luma(palette[1]);
        for (const i of [2, 3, 4, 5, 7, 8]) {
            assert.ok(outline < luma(palette[i]),
                `outline must stay darker than palette slot ${i}`);
        }
    }
}

export function decodeIsDeterministic() {
    const genome = uniformGenome(0.42);
    assert.deepStrictEqual(decodeBody(genome), decodeBody(genome));
}
