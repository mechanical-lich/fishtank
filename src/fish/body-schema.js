// The "body" chromosome: everything about how a fish looks.
//
// Ranges are expressed in the units the body generator works in — grid pixels,
// degrees of hue, 0..1 fractions — so this file is the single source of truth
// for what any given gene can mean.

import { defineChromosome } from '../core/genes.js';

/** The pixel grid every fish is drawn on. Fish face left, as the art does. */
// Sized so that the largest legal body, plus its tallest fins and longest tail,
// still fits with a pixel of margin — no DNA can produce a clipped fish.
export const GRID_W = 36;
export const GRID_H = 26;

export const BODY = defineChromosome('body', {
    genes: {
        // --- silhouette ---
        bodyLength: { min: 13, max: 23, desc: 'body length in grid pixels' },
        bodyHeight: { min: 8, max: 15, desc: 'body height in grid pixels' },
        bodyCurve: { min: 0, max: 1, desc: 'pointed torpedo (0) to round disc (1)' },
        bellyBulge: { min: 0, max: 1, desc: 'how much the belly droops below center' },

        // --- tail ---
        // Floors here keep the smallest legal tail thick enough to still have
        // colour inside it once the outline pass claims its rim.
        tailSize: { min: 4, max: 8, desc: 'tail fin length in grid pixels' },
        tailSpread: { min: 0.7, max: 1.15, desc: 'tail height relative to body height' },
        tailShape: { min: 0, max: 1, desc: 'wedge (0) to fan (0.5) to forked (1)' },

        // --- fins ---
        dorsalSize: { min: 0, max: 4.5, desc: 'dorsal fin height; ~0 means finless' },
        dorsalPos: { min: 0.25, max: 0.7, desc: 'dorsal position along the back' },
        dorsalLength: { min: 0.32, max: 0.62, desc: 'dorsal length as a fraction of body' },
        pectoralSize: { min: 0, max: 1, desc: 'side fin size' },

        // --- face ---
        // The floor keeps room for a pupil and some white around it; below this
        // the whole eye collapses into a single dark pixel.
        eyeSize: { min: 1.4, max: 2.8, desc: 'eye radius in grid pixels' },
        eyePos: { count: 2, desc: 'eye placement, forward-to-back and top-to-bottom' },

        // --- colour ---
        hue: { min: 0, max: 360, desc: 'base body hue' },
        saturation: { min: 0.35, max: 0.95 },
        lightness: { min: 0.4, max: 0.72 },
        finHueShift: { min: -40, max: 40, desc: 'fin hue offset from the body' },
        bellyLightness: { min: 0.06, max: 0.3, desc: 'how much lighter the belly is' },

        // --- markings ---
        stripeCount: { min: 0, max: 3, int: true },
        stripeWidth: { min: 1, max: 4, desc: 'stripe thickness in grid pixels' },
        stripeHueShift: { min: -70, max: 70 },
        stripeLightness: { min: -0.3, max: 0.25, desc: 'stripe lightness vs the body' },
    },
});
