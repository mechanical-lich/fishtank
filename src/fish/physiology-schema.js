// The "physiology" chromosome: the organs that move a fish through water.
//
// Body shape already decides how much water a fish has to shove aside; these
// genes decide how hard it can shove and how well it fights gravity.

import { defineChromosome } from '../core/genes.js';

export const PHYSIOLOGY = defineChromosome('physiology', {
    genes: {
        thrustPower: { min: 0.6, max: 1.7, desc: 'tail muscle strength multiplier' },

        // The swim bladder adds displacement without adding mass, which is how
        // a fish cancels its own weight. Capacity is the share of its volume
        // the organ can add when fully inflated.
        bladderCapacity: { min: 0.02, max: 0.13, desc: 'displacement the bladder can add' },
        bladderResponse: { min: 0.3, max: 1.6, desc: 'how fast it inflates, per second' },

        turnAgility: { min: 0.5, max: 1.7, desc: 'turn rate multiplier' },

        // Flesh is slightly denser than water, so a fish with an empty bladder
        // sinks. Where in this range it sits decides how much work floating is.
        tissueDensity: { min: 1.01, max: 1.06, desc: 'body density relative to water' },
    },
});

/** @returns {object} physiology traits in real units */
export function decodePhysiology(genome) {
    const c = genome.chromosome('physiology');
    return {
        thrustPower: c.value('thrustPower'),
        bladderCapacity: c.value('bladderCapacity'),
        bladderResponse: c.value('bladderResponse'),
        turnAgility: c.value('turnAgility'),
        tissueDensity: c.value('tissueDensity'),
    };
}
