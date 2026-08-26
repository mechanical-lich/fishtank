// Neuromodulators: the chemical levels that drive learning.

import { decayFactor } from './decay.js';

export const DOPAMINE = 'dopamine';           // reward / pleasure
export const SEROTONIN = 'serotonin';         // punishment / pain
export const ENDORPHIN = 'endorphin';         // wellbeing / satisfaction
export const ACETYLCHOLINE = 'acetylcholine'; // attention / focus

export class Modulator {
    constructor({ name, level = 0, decayRate = 0.5 } = {}) {
        this.name = name;
        this.level = level;
        this.decayRate = decayRate;
    }

    /**
     * Change the level, clamping at zero.
     *
     * Levels must never go negative: plasticity multiplies them by a learning
     * rate and applies the result with a fixed sign (reward positive,
     * punishment negative). A negative level would invert that sign, turning
     * punishment into reward. Inhibitory receptors targeting a modulator make
     * this reachable, so the floor lives here rather than at each call site.
     */
    add(delta) {
        this.level += delta;
        if (this.level < 0) this.level = 0;
    }

    step(dt) {
        this.level *= decayFactor(this.decayRate, dt);
        // A brain loaded from an older file may carry a negative level.
        if (this.level < 0) this.level = 0;
    }
}

/** The per-second decay a modulator gets when reinforce() creates one. */
export function defaultDecayRate(chemicalName) {
    switch (chemicalName) {
        case SEROTONIN: return 0.3; // pain lingers longer
        case ENDORPHIN: return 0.8; // satisfaction fades quickly
        default: return 0.5;
    }
}

/**
 * Add to a named modulator in a set, creating it if absent.
 *
 * Brain.reinforce and Lobe.reinforce both route here: in the Go original they
 * were verbatim copies, so a fix to one silently missed the other.
 */
export function reinforce(modulators, chemicalName, amount) {
    let m = modulators[chemicalName];
    if (!m) {
        m = new Modulator({ name: chemicalName, level: 0, decayRate: defaultDecayRate(chemicalName) });
        modulators[chemicalName] = m;
    }
    m.add(amount);
}
