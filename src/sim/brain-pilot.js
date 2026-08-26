// A mind that is an actual brain.
//
// Same contract as the hard-coded Pilot: senses in, actions out. The difference
// is that everything between the two is a neural network grown from DNA, and it
// learns while the fish is alive.

import { createActions } from './actions.js';
import {
    SENSORY, DRIVE, DECISION, DECISION_TO_ACTION, DRIVE_NEURONS,
    expressBrain, readFocusSlot,
} from '../fish/brain-schema.js';
import { DOPAMINE, SEROTONIN } from '../brain/modulator.js';

/** Brains run on their own fixed timestep, independent of the physics tick. */
export const BRAIN_DT = 0.1;

/** Low temperature: the softmax is a tie-break, not a source of randomness. */
const TEMPERATURE = 0.01;

/** Ticks a fish sticks with a choice before reconsidering. */
const COMMITMENT_TICKS = 3;

/**
 * Senses that report a moment rather than a state.
 *
 * These are held at their strongest reading between thoughts, because the
 * world runs six times faster than a brain thinks and a brief event would
 * otherwise fall in the gap. Everything else — direction, distance, drives —
 * is a continuous quantity where only the newest reading is true: holding the
 * maximum of those leaves a fish steering by where the food *was*, which reads
 * as it flip-flopping on the spot.
 */
const EVENT_SENSES = new Set([
    'it_is_in_range',
    'bumped_front', 'bumped_back', 'bumped_above', 'bumped_below',
]);

export class BrainPilot {
    /**
     * @param {import('../fish/fish.js').Fish} fish
     * @param {import('../core/rng.js').RNG} rng
     */
    constructor(fish, rng) {
        this.fish = fish;
        this.rng = rng;
        this.brain = expressBrain(fish.genome);

        /** Chemicals waiting to be taken up, the reinforcement pathway. */
        this.chemicals = {};

        this.decision = { action: null, neuron: 'idle', intensity: 0 };

        /**
         * Which attention slot the focus lobe settled on last tick. The senses
         * read this to decide what "it" refers to, so attention is the brain's
         * own choice rather than a fixed rule.
         */
        this.focusSlot = null;
        this.commitment = 0;
        this.accumulator = 0;

        /** Exposed for the lab and the tank readout. */
        this.target = null;
        this.lastInputs = {};

        /**
         * Senses gathered since the brain last thought.
         *
         * The world runs at 60Hz and a brain thinks at 10, so simply reading
         * the senses at think-time samples one tick in six and misses anything
         * brief. Food touching the mouth is exactly that: measured over a whole
         * run it was true on 1293 ticks and the brain saw it on almost none, so
         * fish swam through their dinner. Holding the strongest value seen
         * since the last thought fixes it, and does the same for the bump
         * senses, which are events by nature.
         */
        this.pending = {};
    }

    /** Reward or punish, which is what makes plastic synapses move. */
    reward(amount = 1) { this.emit(DOPAMINE, amount); }
    punish(amount = 1) { this.emit(SEROTONIN, amount); }

    emit(chemical, amount) {
        this.chemicals[chemical] = (this.chemicals[chemical] ?? 0) + amount;
    }

    /**
     * @param {object} senses from sense()
     * @returns {Record<string, number>} actions
     */
    decide(senses, self, tank, dt) {
        this.target = senses.nearestFood;
        this.lastInputs = senses.inputs;
        this.#gather(senses.inputs);

        // Physics runs far finer than a brain needs to think, so accumulate.
        this.accumulator += dt;
        while (this.accumulator >= BRAIN_DT) {
            this.accumulator -= BRAIN_DT;
            this.#think(this.pending);
            this.pending = {};
        }

        return this.#toActions();
    }

    /** Events keep their strongest reading; states keep their newest. */
    #gather(inputs) {
        for (const [name, value] of Object.entries(inputs)) {
            if (!EVENT_SENSES.has(name)) {
                this.pending[name] = value;
                continue;
            }
            const held = this.pending[name] ?? 0;
            this.pending[name] = Math.abs(value) > Math.abs(held) ? value : held;
        }
    }

    #think(inputs) {
        // Senses are written every tick because external input is consumed by
        // every compute; an input not re-set simply vanishes, which is what
        // makes event senses like `bumped_front` clear themselves.
        for (const [name, value] of Object.entries(inputs)) {
            // Drives live in their own lobe; everything else is a sense. Either
            // way a brain with no neuron for an input simply ignores it.
            if (DRIVE_NEURONS.includes(name)) this.brain.setInput(DRIVE, name, value);
            else this.brain.setInput(SENSORY, name, value);
        }

        this.brain.applyChemistry(this.chemicals, BRAIN_DT);
        for (const key of Object.keys(this.chemicals)) {
            if (this.chemicals[key] <= 1e-9) delete this.chemicals[key];
        }

        this.brain.step(BRAIN_DT);
        this.focusSlot = readFocusSlot(this.brain);
        this.#choose();
    }

    /**
     * Pick an action from the decision lobe.
     *
     * The lobe is winner-takes-all, so at most one neuron is left standing. The
     * softmax is over what survives, at a low temperature, and a fish commits
     * to its choice for a few ticks rather than dithering every frame.
     */
    #choose() {
        if (this.commitment > 0) {
            this.commitment--;
            return;
        }

        const lobe = this.brain.getLobe(DECISION);
        if (!lobe) return;

        const candidates = [];
        for (const id of Object.keys(lobe.neurons).sort()) {
            const value = lobe.neurons[id].activationVal;
            if (value > 0) candidates.push({ id, value });
        }

        if (candidates.length === 0) {
            this.decision = { action: null, neuron: 'idle', intensity: 0 };

        /**
         * Which attention slot the focus lobe settled on last tick. The senses
         * read this to decide what "it" refers to, so attention is the brain's
         * own choice rather than a fixed rule.
         */
        this.focusSlot = null;
            return;
        }

        const best = Math.max(...candidates.map((c) => c.value));
        const weights = candidates.map((c) => Math.exp((c.value - best) / TEMPERATURE));
        const total = weights.reduce((a, b) => a + b, 0);

        let roll = this.rng.next() * total;
        let chosen = candidates[candidates.length - 1];
        for (let i = 0; i < candidates.length; i++) {
            roll -= weights[i];
            if (roll <= 0) { chosen = candidates[i]; break; }
        }

        this.decision = {
            neuron: chosen.id,
            action: DECISION_TO_ACTION[chosen.id] ?? null,
            // Critters executed everything at a fixed magnitude; here the
            // analog activation finally gets used as the action's intensity.
            intensity: Math.max(0, Math.min(1, chosen.value)),
        };
        this.commitment = COMMITMENT_TICKS;
    }

    #toActions() {
        const actions = createActions();
        const { action, intensity } = this.decision;
        if (action) actions[action] = intensity;
        return actions;
    }
}
