// A weighted connection between two neurons, and the learning state on it.

import { clampFloat } from './decay.js';

export class Synapse {
    constructor({
        id, from, to, fromLobe = '', toLobe = '',
        weight = 0, plastic = false, trace = 0,
        minWeight = -2, maxWeight = 2, initWeight = null,
        minDecayFrac = 0.1, lastUsed = 0, usageCount = 0,
    } = {}) {
        this.id = id;
        this.from = from;
        this.to = to;
        // Lobe attribution is required, not optional: a synapse with empty
        // attribution is silently inert, because the brain files it at brain
        // level and Step skips it.
        this.fromLobe = fromLobe;
        this.toLobe = toLobe;

        this.weight = weight;
        this.plastic = plastic;
        this.trace = trace;
        this.minWeight = minWeight;
        this.maxWeight = maxWeight;

        /** The DNA baseline. Inactivity decay pulls back toward this, not zero. */
        this.initWeight = initWeight === null ? weight : initWeight;

        // Serialized but never read; kept so existing files round-trip intact.
        this.minDecayFrac = minDecayFrac;

        this.lastUsed = lastUsed;
        this.usageCount = usageCount;
    }

    clip() {
        if (this.weight < this.minWeight) this.weight = this.minWeight;
        if (this.weight > this.maxWeight) this.weight = this.maxWeight;
    }

    /** True when the bounds are unset or inverted, meaning "unbounded". */
    get unbounded() { return this.minWeight >= this.maxWeight; }
}

/**
 * Repair a synapse whose baseline sits outside its own bounds.
 *
 * Inactivity decay moves an unused weight toward initWeight. If initWeight is
 * outside [minWeight, maxWeight] that pull points away from the legal range, so
 * idling *strengthens* the synapse until it pins against the clip — an
 * initWeight of 50 with a [-2,2] clip drove an idle weight to +2.
 */
export function normalizeSynapse(syn) {
    if (!syn || syn.minWeight >= syn.maxWeight) return syn;
    syn.initWeight = clampFloat(syn.initWeight, syn.minWeight, syn.maxWeight);
    syn.weight = clampFloat(syn.weight, syn.minWeight, syn.maxWeight);
    return syn;
}

/**
 * Group synapses by a key, each list sorted by synapse id so float
 * accumulation order — and therefore rounding — is reproducible.
 */
export function buildIncomingIndex(synapses, key) {
    const index = {};
    for (const id of Object.keys(synapses).sort()) {
        const s = synapses[id];
        const k = key(s);
        (index[k] ??= []).push(s);
    }
    for (const list of Object.values(index)) list.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    return index;
}
