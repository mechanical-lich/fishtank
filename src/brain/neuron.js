// A compact unit that accumulates input and produces an output.
//
// Neurons are used as logic gates throughout a brain — an AND is two weight-1
// inputs and a bias of -1 — so the rectification and threshold rules below are
// load-bearing, not incidental.

import { decayFactor } from './decay.js';

export const ACT_LINEAR = 0;
export const ACT_SIGMOID = 1;
export const ACT_TANH = 2;

export const ACTIVATION_NAMES = { [ACT_LINEAR]: 'linear', [ACT_SIGMOID]: 'sigmoid', [ACT_TANH]: 'tanh' };

export function applyActivation(kind, x) {
    switch (kind) {
        case ACT_SIGMOID: return 1 / (1 + Math.exp(-x));
        case ACT_TANH: return Math.tanh(x);
        default: return x;
    }
}

export class Neuron {
    constructor({
        id, bias = 0, activation = ACT_LINEAR, activationVal = 0, externalInput = 0,
        learningRate = 0, decayRate = 0, max = 0, min = 0, threshold = 0,
        persists = false, capacitor = false, x = 0, y = 0, hidden = false, groupId = 0,
    } = {}) {
        this.id = id;
        this.bias = bias;
        this.activation = activation;
        this.activationVal = activationVal;

        /**
         * Input from outside this lobe — senses, cross-lobe synapses, receptors.
         * Reset to 0 by every compute(), so callers must re-set it every tick.
         * That auto-clearing is what makes event senses like `bumped_front`
         * work without anyone having to clear them.
         */
        this.externalInput = externalInput;

        // Serialized but never read; plasticity is driven by the lobe config.
        this.learningRate = learningRate;

        this.decayRate = decayRate;
        this.max = max;
        this.min = min;
        this.threshold = threshold;
        this.persists = persists;
        this.capacitor = capacitor;

        // Layout hints for the editor.
        this.x = x;
        this.y = y;
        this.hidden = hidden;

        /** Integer group id (0 = no group); constrains rewiring targets. */
        this.groupId = groupId;
    }

    /**
     * Resolve this neuron's decay rate against its lobe's.
     *
     * A lobe's rate is a *default* for neurons that set none of their own, not
     * an extra decay on top. When it was both, the two stacked and a neuron
     * could only ever decay faster than its lobe, never slower — which made a
     * long-lived memory impossible to express in a lobe of short-lived ones.
     */
    effectiveDecayRate(lobeRate) {
        return this.decayRate > 0 ? this.decayRate : lobeRate;
    }

    /**
     * Update the activation from summed synaptic input.
     *
     * @param sum total weighted input from incoming synapses
     * @param dt seconds
     * @param persists the lobe's persists OR'd with this neuron's own
     * @param decayRate the already-resolved rate from effectiveDecayRate
     */
    compute(sum, dt, persists, decayRate) {
        const v = sum + this.bias + this.externalInput;
        let out = applyActivation(this.activation, v);
        this.externalInput = 0; // consumed

        // Threshold gates on magnitude, so it suppresses weak signals of either
        // sign rather than discarding every negative one.
        if (Math.abs(out) < this.threshold) out = 0;

        if (this.capacitor) {
            // Integrate over time, then leak. Scaled by dt so charge builds per
            // second rather than per frame.
            this.activationVal += out * dt;
            this.activationVal *= decayFactor(decayRate, dt);
        } else if (persists) {
            // Asymmetric: a stronger signal is taken immediately, a weaker one
            // is relaxed toward with decayRate as the time constant.
            //
            // Smoothing both directions was measurably wrong: a near object
            // appearing beside an established far one took ~5.75 simulated
            // seconds to win focus, and proximity never reached its true value
            // at all. Rising instantly restores that; falling still relaxes,
            // which is the point — the pre-rewrite code could only ratchet
            // upward and then decay to zero, never follow input down to a
            // lower non-zero value.
            //
            // Compared by magnitude, so a neuron opted into signed activation
            // responds to strong inhibition as promptly as to strong excitation.
            if (Math.abs(out) >= Math.abs(this.activationVal)) {
                this.activationVal = out;
            } else {
                const f = decayFactor(decayRate, dt);
                this.activationVal = out + (this.activationVal - out) * f;
            }
        } else {
            this.activationVal = out;
        }

        if (this.max !== 0 && this.activationVal > this.max) this.activationVal = this.max;

        // Rectify at zero unless a negative min is explicitly configured.
        // Sub-threshold sums must rectify to 0 or every logic gate inverts;
        // setting min below zero opts a neuron into signed activation, which is
        // what lets an inhibitory synapse invert rather than merely cancel.
        const floor = this.min < 0 ? this.min : 0;
        if (this.activationVal < floor) this.activationVal = floor;

        return this.activationVal;
    }
}
