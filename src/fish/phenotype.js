// Decode the "body" chromosome into a concrete layout.
//
// Everything downstream of here works in grid pixels: the body generator only
// rasterizes what this file lays out. Keeping the morphology decisions here
// (and out of the rasterizer) is what makes them testable without a canvas.

import { GRID_W, GRID_H } from './body-schema.js';
import { buildPalette } from './palette.js';

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

/** Small enough to fit any legal body, big enough to hold a pupil and some white. */
const MIN_EYE_RADIUS = 1.4;

/** Tail styles, chosen by the tailShape gene. */
export const WEDGE = 'wedge';
export const FAN = 'fan';
export const FORKED = 'forked';

export function tailStyle(t) {
    if (t < 0.34) return WEDGE;
    if (t < 0.67) return FAN;
    return FORKED;
}

/**
 * @param {import('../core/dna.js').Genome} genome
 * @returns {object} body descriptor in grid-pixel coordinates
 */
export function decodeBody(genome) {
    const c = genome.chromosome('body');

    const bodyLength = clamp(Math.round(c.value('bodyLength')), 12, GRID_W - 8);
    const bodyHeight = clamp(Math.round(c.value('bodyHeight')), 7, GRID_H - 6);
    const curve = c.value('bodyCurve');
    const bellyBulge = c.value('bellyBulge');

    const tailSize = clamp(Math.round(c.value('tailSize')), 3, GRID_W - bodyLength - 2);
    const tailSpread = c.value('tailSpread');
    const style = tailStyle(c.value('tailShape'));

    // Fish face left: the body sits at the left, the tail trails to the right.
    const totalWidth = bodyLength + tailSize;
    const left = Math.floor((GRID_W - totalWidth) / 2);
    const right = left + bodyLength;
    const cy = GRID_H / 2 + (bellyBulge - 0.5) * 0.8;

    const body = {
        left,
        right,
        cx: left + bodyLength / 2,
        cy,
        length: bodyLength,
        height: bodyHeight,
        // Superellipse exponent: low is a pointed torpedo, high is a round disc.
        exponent: 1.7 + curve * 1.4,
        // Rounder bodies keep a stubbier tail stalk; sleek ones taper hard.
        taper: 0.42 + (1 - curve) * 0.3,
        upperScale: 1 - bellyBulge * 0.16,
        lowerScale: 1 + bellyBulge * 0.16,
        bellyBulge,
    };

    const tail = {
        style,
        size: tailSize,
        // Attach inside the caudal peduncle so body and fin share pixels.
        x: right - 2,
        y: cy,
        height: clamp(bodyHeight * tailSpread, 4, GRID_H - 6),
    };
    // Start the fin exactly as wide as the stalk it grows out of, so the joint
    // reads as one creature rather than a fish towing a triangle.
    const stalk = bodyProfile(tail.x, body);
    tail.startHalf = stalk ? Math.max(1, (stalk.up + stalk.down) / 2) : 1.1;

    const dorsalSize = c.value('dorsalSize');
    const dorsal = {
        // Below a pixel of height there is nothing to draw; some fish are finless.
        present: dorsalSize >= 1,
        height: dorsalSize,
        // Along the back, measured from the nose.
        x: left + bodyLength * c.value('dorsalPos'),
        length: Math.max(3, bodyLength * c.value('dorsalLength')),
    };

    const pectoralGene = c.value('pectoralSize');
    const pectoral = {
        present: pectoralGene >= 0.15,
        // Sits just behind and below the eye, on the body's flank.
        x: left + bodyLength * 0.38,
        y: cy + bodyHeight * 0.16,
        length: 2 + pectoralGene * (bodyLength * 0.22),
        height: 1.5 + pectoralGene * (bodyHeight * 0.22),
    };

    const [eyeFwd, eyeUp] = c.raw('eyePos');
    const eyeRadius = c.value('eyeSize');
    const eye = {
        x: left + bodyLength * (0.14 + eyeFwd * 0.14),
        y: cy - bodyHeight * (0.04 + eyeUp * 0.22),
        radius: eyeRadius,
    };
    shrinkEyeToFit(eye, body);

    const stripes = {
        count: Math.round(c.value('stripeCount')),
        width: c.value('stripeWidth'),
    };

    const colors = {
        hue: c.value('hue'),
        saturation: c.value('saturation'),
        lightness: c.value('lightness'),
        finHueShift: c.value('finHueShift'),
        bellyLightness: c.value('bellyLightness'),
        stripeHueShift: c.value('stripeHueShift'),
        stripeLightness: c.value('stripeLightness'),
    };

    return {
        grid: { width: GRID_W, height: GRID_H },
        body,
        tail,
        dorsal,
        pectoral,
        eye,
        stripes,
        colors,
        palette: buildPalette(colors),
    };
}

/**
 * Fit the eye inside the silhouette, so no DNA can produce a floating eyeball.
 *
 * The head is the narrowest part of the body, so the room available depends on
 * the profile at the eye's own x, not on the body's overall height. Slide it
 * back toward the deepest part of the body first, and only shrink it when
 * sliding is not enough.
 */
function shrinkEyeToFit(eye, body) {
    const clearance = 0.6;
    const rimFits = () =>
        insideBody(eye.x - eye.radius - clearance, eye.y, body) &&
        insideBody(eye.x + eye.radius + clearance, eye.y, body) &&
        insideBody(eye.x, eye.y - eye.radius - clearance, body) &&
        insideBody(eye.x, eye.y + eye.radius + clearance, body);

    for (let guard = 0; guard < 40; guard++) {
        eye.x = clamp(eye.x, body.left + eye.radius + 1, body.cx);

        const profile = bodyProfile(eye.x, body);
        if (profile) {
            const room = (side) => Math.max(0, side - eye.radius - clearance);
            eye.y = clamp(eye.y, body.cy - room(profile.up), body.cy + room(profile.down));
        }

        if (rimFits()) return;

        if (eye.x < body.cx) eye.x = Math.min(body.cx, eye.x + 0.5);
        else if (eye.radius > MIN_EYE_RADIUS) eye.radius -= 0.2;
        else break;
    }

    // Last resort: the middle of the body is always the roomiest place there is.
    eye.x = body.cx;
    eye.y = body.cy;
    eye.radius = MIN_EYE_RADIUS;
}

/**
 * Half-heights of the silhouette above and below the spine at a given x, or
 * null past the nose and tail joint.
 *
 * A plain superellipse is symmetric front-to-back and reads as a rounded
 * rectangle. Two corrections make it read as a fish: a taper that narrows the
 * rear into a caudal peduncle (which is also what lets the tail attach without
 * a seam), and a belly that hangs lower than the back rises.
 */
export function bodyProfile(x, body) {
    const nx = (x - body.cx) / (body.length / 2);
    if (Math.abs(nx) >= 1) return null;

    const base = Math.pow(1 - Math.pow(Math.abs(nx), body.exponent), 1 / body.exponent);
    const taper = 1 - body.taper * Math.pow(Math.max(0, nx), 1.3);
    const half = base * taper * (body.height / 2);

    return { up: half * body.upperScale, down: half * body.lowerScale };
}

/** Silhouette membership test, shared by the layout and the rasterizer. */
export function insideBody(x, y, body) {
    const profile = bodyProfile(x, body);
    if (!profile) return false;
    const dy = y - body.cy;
    return dy <= 0 ? -dy <= profile.up : dy <= profile.down;
}
