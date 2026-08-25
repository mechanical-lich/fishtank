// The "instinct" chromosome: the little that stands in for a brain right now.
//
// These genes feed the hard-coded wander controller in src/sim/wander.js. When
// real brains arrive they take over steering, and these become biases the brain
// starts from rather than direct controls — so they live in their own
// chromosome, apart from the organs in "physiology".

import { defineChromosome } from '../core/genes.js';

export const INSTINCT = defineChromosome('instinct', {
    genes: {
        preferredDepth: { min: 0.12, max: 0.86, desc: 'depth it settles at, as a fraction of the tank' },
        depthTolerance: { min: 0.06, max: 0.3, desc: 'how far it drifts from that depth' },
        restlessness: { min: 0.35, max: 2.2, desc: 'how often it picks a new heading' },
        cruiseEffort: { min: 0.25, max: 0.85, desc: 'throttle it settles into' },
        boldness: { min: 0, max: 1, desc: 'chance of a sudden dart' },
    },
});

/** @returns {object} instinct traits in real units */
export function decodeInstinct(genome) {
    const c = genome.chromosome('instinct');
    return {
        preferredDepth: c.value('preferredDepth'),
        depthTolerance: c.value('depthTolerance'),
        restlessness: c.value('restlessness'),
        cruiseEffort: c.value('cruiseEffort'),
        boldness: c.value('boldness'),
    };
}
