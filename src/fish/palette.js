// Colour helpers and the fixed palette layout every fish sprite uses.
//
// A body grid stores palette indices rather than colours, so the same grid can
// be re-coloured (illness, breeding preview, selection highlight) without
// regenerating any geometry.

export const TRANSPARENT = 0;
export const OUTLINE = 1;
export const BODY = 2;
export const SHADE = 3;
export const BELLY = 4;
export const FIN = 5;
export const FIN_SHADE = 6;
export const STRIPE = 7;
export const EYE_WHITE = 8;
export const PUPIL = 9;

export const PALETTE_SIZE = 10;

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const wrapHue = (h) => ((h % 360) + 360) % 360;

/**
 * HSL to RGB.
 * @param {number} h degrees, any value (wrapped)
 * @param {number} s 0..1
 * @param {number} l 0..1
 * @returns {[number, number, number]} 0..255 each
 */
export function hslToRgb(h, s, l) {
    h = wrapHue(h) / 360;
    s = clamp(s, 0, 1);
    l = clamp(l, 0, 1);

    if (s === 0) {
        const v = Math.round(l * 255);
        return [v, v, v];
    }

    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    const channel = (t) => {
        if (t < 0) t += 1;
        if (t > 1) t -= 1;
        if (t < 1 / 6) return p + (q - p) * 6 * t;
        if (t < 1 / 2) return q;
        if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
        return p;
    };

    return [
        Math.round(channel(h + 1 / 3) * 255),
        Math.round(channel(h) * 255),
        Math.round(channel(h - 1 / 3) * 255),
    ];
}

export const toCss = ([r, g, b]) => `rgb(${r},${g},${b})`;

/** Perceived brightness, 0..255. */
export const luma = ([r, g, b]) => 0.299 * r + 0.587 * g + 0.114 * b;

/**
 * Derive a full sprite palette from the handful of colour genes.
 * The outline is a very dark, slightly desaturated version of the body hue,
 * which is what makes the flat fills read as pixel art rather than as blobs.
 */
export function buildPalette({ hue, saturation, lightness, finHueShift, bellyLightness,
    stripeHueShift, stripeLightness }) {
    const palette = new Array(PALETTE_SIZE);

    palette[TRANSPARENT] = null;
    palette[BODY] = hslToRgb(hue, saturation, lightness);
    palette[SHADE] = hslToRgb(hue + 4, Math.min(1, saturation * 1.05), lightness - 0.12);
    palette[BELLY] = hslToRgb(hue - 6, saturation * 0.8, lightness + bellyLightness);
    palette[FIN] = hslToRgb(hue + finHueShift, saturation * 0.9, lightness - 0.04);
    palette[FIN_SHADE] = hslToRgb(hue + finHueShift, saturation * 0.95, lightness - 0.16);
    palette[STRIPE] = hslToRgb(hue + stripeHueShift, saturation, lightness + stripeLightness);
    palette[EYE_WHITE] = [246, 246, 240];
    palette[PUPIL] = [26, 22, 30];
    palette[OUTLINE] = deriveOutline(hue, saturation, lightness, palette);

    return palette;
}

/**
 * The outline has to stay clearly darker than every fill, or the silhouette
 * stops reading. Hue and saturation both move perceived brightness around, so
 * rather than assume a fixed lightness works, darken until it measurably does.
 */
function deriveOutline(hue, saturation, lightness, palette) {
    const fills = [BODY, SHADE, BELLY, FIN, FIN_SHADE, STRIPE].map((i) => luma(palette[i]));
    const darkestFill = Math.min(...fills);
    const target = darkestFill * 0.55;

    let l = Math.min(0.13, lightness * 0.22);
    let outline = hslToRgb(hue, saturation * 0.55, l);
    while (luma(outline) > target && l > 0.02) {
        l -= 0.01;
        outline = hslToRgb(hue, saturation * 0.55, l);
    }
    return outline;
}
