// A lobe: a group of neurons, the synapses between them, and the learning that
// happens on those synapses.

import { decayFactor } from './decay.js';
import { Neuron } from './neuron.js';
import { Synapse, normalizeSynapse, buildIncomingIndex } from './synapse.js';
import { Neuroemitter } from './neuroemitter.js';
import { ChemicalReceptor, TARGET_NEURON, TARGET_MODULATOR } from './receptor.js';
import { Modulator, DOPAMINE, SEROTONIN, reinforce } from './modulator.js';

/**
 * Learning parameters. Every rate here is **per second**.
 *
 * They used to be per simulation step, which made learning depend on frame
 * rate: the same simulated second produced a weight change of 0.29 at 15 ticks
 * per second and a clip-pinned 1.0 at 30 and above.
 */
export function defaultPlasticityConfig() {
    return {
        traceDecay: 1.0,          // ~1 second eligibility window
        rewardLearningRate: 10.0,
        punishLearningRate: 15.0,
        inactivityDecay: 0.00001,
    };
}

export class Lobe {
    constructor({
        name, neurons = {}, synapses = {}, modulators = {},
        persists = false, decayRate = 0, winnerTakesAll = false,
        chemicalReceptors = [], neuroemitters = {},
        plasticityConfig = null, x = 0, y = 0, width = 0, height = 0,
    } = {}) {
        this.name = name;
        this.neurons = neurons;
        this.synapses = synapses;
        this.modulators = modulators;

        this.persists = persists;
        /** Default decay for neurons that set none of their own. */
        this.decayRate = decayRate;
        this.winnerTakesAll = winnerTakesAll;

        this.chemicalReceptors = chemicalReceptors;
        this.neuroemitters = neuroemitters;
        this.plasticityConfig = plasticityConfig ?? defaultPlasticityConfig();

        this.x = x; this.y = y; this.width = width; this.height = height;

        this.updateOrder = [];
        this.incoming = {};
        this.updateNeuronOrder();
    }

    addNeuron(neuron) {
        this.neurons[neuron.id] = neuron;
        this.updateNeuronOrder();
        return neuron;
    }

    addSynapse(synapse) {
        this.synapses[synapse.id] = synapse;
        this.updateNeuronOrder();
        return synapse;
    }

    getNeuron(id) { return this.neurons[id] ?? null; }
    getSynapse(id) { return this.synapses[id] ?? null; }

    removeNeuron(id) {
        delete this.neurons[id];
        for (const [sid, s] of Object.entries(this.synapses)) {
            if (s.from === id || s.to === id) delete this.synapses[sid];
        }
        this.updateNeuronOrder();
    }

    removeSynapse(id) {
        delete this.synapses[id];
        this.updateNeuronOrder();
    }

    /**
     * Setting an input on a neuron that does not exist is a silent no-op, and
     * reading one returns 0. That is the whole sense/action compatibility
     * mechanism: a brain simply ignores senses it has no neuron for.
     */
    setNeuronInput(id, value) {
        const neuron = this.neurons[id];
        if (neuron) neuron.externalInput = value;
    }

    getNeuronOutput(id) {
        return this.neurons[id]?.activationVal ?? 0;
    }

    /**
     * Create an intra-lobe synapse. Connecting the same pair twice gets a
     * numbered suffix rather than silently replacing the first — including
     * whatever weight it had learned.
     */
    connect(fromId, toId, weight, plastic = false) {
        const synapse = new Synapse({
            id: this.#uniqueSynapseId(`${fromId}->${toId}`),
            // Attribution must be filled in: an unattributed synapse is inert.
            fromLobe: this.name,
            toLobe: this.name,
            from: fromId,
            to: toId,
            weight,
            plastic,
            minWeight: -2,
            maxWeight: 2,
            initWeight: weight,
        });
        normalizeSynapse(synapse);
        return this.addSynapse(synapse);
    }

    addReceptor(chemicalName, uptakeRate, target, targetType, receptorType) {
        this.chemicalReceptors.push(new ChemicalReceptor({
            chemicalName, uptakeRate, target, targetType, receptorType,
        }));
    }

    addEmitter(id, chemicalName, emissionRate, threshold) {
        this.neuroemitters[id] = new Neuroemitter({ id, chemicalName, emissionRate, threshold });
    }

    removeEmitter(id) {
        delete this.neuroemitters[id];
        for (const [sid, s] of Object.entries(this.synapses)) {
            if (s.to === id) delete this.synapses[sid];
        }
        // Deleting synapses invalidates the order and the incoming index.
        this.updateNeuronOrder();
    }

    getEmitter(id) { return this.neuroemitters[id] ?? null; }

    /** Apply every chemical this lobe has receptors for, draining the pool. */
    updateChemicalReceptors(dt, chemicals) {
        for (const receptor of this.chemicalReceptors) {
            const { output, consumed } = receptor.getOutput(chemicals, dt);
            if (output === 0) continue;

            let applied = false;
            if (receptor.targetType === TARGET_NEURON) {
                const neuron = this.neurons[receptor.target];
                if (neuron) { neuron.externalInput += output; applied = true; }
            } else if (receptor.targetType === TARGET_MODULATOR) {
                const modulator = this.modulators[receptor.target];
                if (modulator) { modulator.add(output); applied = true; }
            }

            // Only drain the pool if the receptor found a real target.
            if (applied) chemicals[receptor.chemicalName] -= consumed;
        }
        return chemicals;
    }

    updateNeuroemitters(dt, chemicals) {
        for (const id of Object.keys(this.neuroemitters).sort()) {
            const emission = this.neuroemitters[id].step(dt);
            if (emission > 0) {
                const name = this.neuroemitters[id].chemicalName;
                chemicals[name] = (chemicals[name] ?? 0) + emission;
            }
        }
        return chemicals;
    }

    /**
     * Advance the lobe by dt.
     *
     * @param fallbackModulators brain-level levels for lobes with none of their own
     */
    step(dt, now, fallbackModulators = {}) {
        for (const m of Object.values(this.modulators)) m.step(dt);

        // Neurons, in topological order.
        for (const nid of this.updateOrder) {
            const neuron = this.neurons[nid];
            if (!neuron) continue;

            let sum = 0;
            for (const s of this.incoming[nid] ?? []) {
                const pre = this.neurons[s.from];
                if (!pre) continue;
                sum += pre.activationVal * s.weight;
                // "Used" means the presynaptic neuron was active, not that the
                // product was non-zero: testing the product meant a synapse
                // whose weight was exactly 0 never counted as used, so
                // inactivity decay pinned it at zero forever.
                if (pre.activationVal !== 0) { s.lastUsed = now; s.usageCount++; }
            }

            const persists = this.persists || neuron.persists;
            neuron.compute(sum, dt, persists, neuron.effectiveDecayRate(this.decayRate));
        }

        // Resolve winner-takes-all before anything downstream reads activations.
        // When this ran last, a losing neuron reported 0 while still building
        // eligibility trace and being reinforced.
        this.#applyWinnerTakesAll();

        // Traces use post-WTA activations, so a silenced neuron accumulates nothing.
        this.#updateTraces(dt);

        this.#driveEmitters(dt, now);
        this.#applyReinforcementLearning(dt, fallbackModulators);
        this.#applyInactivityDecay(dt, now);
    }

    #driveEmitters(dt, now) {
        // Emitters accumulate a float sum, so contributions must arrive in a
        // stable order, same as neuron inputs.
        for (const emitterId of Object.keys(this.neuroemitters).sort()) {
            const emitter = this.neuroemitters[emitterId];
            for (const s of this.incoming[emitterId] ?? []) {
                const pre = this.neurons[s.from];
                if (!pre) continue;
                const contribution = pre.activationVal * s.weight;

                // Emitter-targeted synapses get usage and traces exactly like
                // neuron-targeted ones; otherwise inactivity decay sees them as
                // permanently unused and drags them back to initWeight forever.
                if (pre.activationVal !== 0) { s.lastUsed = now; s.usageCount++; }
                if (s.plastic) {
                    // The postsynaptic term is the emitter's input, which is
                    // pre*weight. Using pre*contribution made this
                    // pre^2*weight — a trace growing with the square of the
                    // source, that could never be negative.
                    const decay = decayFactor(this.plasticityConfig.traceDecay, dt);
                    s.trace = decay * s.trace + pre.activationVal * dt;
                }

                emitter.receiveInput(contribution);
            }
        }
    }

    #applyReinforcementLearning(dt, fallback) {
        const dopamine = modulatorLevel(this.modulators, fallback, DOPAMINE);
        const serotonin = modulatorLevel(this.modulators, fallback, SEROTONIN);

        for (const s of Object.values(this.synapses)) {
            if (!s.plastic) continue;
            const reward = s.trace * this.plasticityConfig.rewardLearningRate * dopamine;
            const punish = -s.trace * this.plasticityConfig.punishLearningRate * serotonin;
            // Scaled by dt so learning rates are per second.
            s.weight += (reward + punish) * dt;
            s.clip();
        }
    }

    /** Synaptic homeostasis: unused weights drift back toward their baseline. */
    #applyInactivityDecay(dt, now) {
        for (const s of Object.values(this.synapses)) {
            if (!s.plastic) continue;
            if (now - s.lastUsed <= 0) continue;

            // Toward initWeight — the DNA baseline — never toward zero, so an
            // unreinforced habit fades and innate behavior reasserts itself.
            const rate = this.plasticityConfig.inactivityDecay * dt;
            s.weight += (s.initWeight - s.weight) * rate;
            s.clip();
        }
    }

    /**
     * Recompute the topological update order and the incoming index.
     *
     * Both are sorted: within a cycle, iteration order changes the *semantic*
     * order neurons update in, not merely float rounding. Only real neurons
     * enter the order, so a synapse referencing a missing neuron cannot add a
     * phantom entry.
     */
    updateNeuronOrder() {
        this.incoming = buildIncomingIndex(this.synapses, (s) => s.to);

        const ids = Object.keys(this.neurons).sort();
        this.updateOrder = [];
        const visited = new Set();

        const visit = (nid) => {
            if (visited.has(nid)) return;
            visited.add(nid);
            for (const s of this.incoming[nid] ?? []) {
                if (this.neurons[s.from]) visit(s.from);
            }
            if (this.neurons[nid]) this.updateOrder.push(nid);
        };
        for (const nid of ids) visit(nid);
    }

    reinforce(chemicalName, amount) {
        reinforce(this.modulators, chemicalName, amount);
    }

    /** Zero every neuron but the most active. Ties break by id. */
    #applyWinnerTakesAll() {
        if (!this.winnerTakesAll) return;

        let winner = '';
        let best = 0;
        for (const id of Object.keys(this.neurons).sort()) {
            const value = this.neurons[id].activationVal;
            if (winner === '' || value > best) { winner = id; best = value; }
        }
        for (const [id, neuron] of Object.entries(this.neurons)) {
            if (id !== winner) neuron.activationVal = 0;
        }
    }

    /**
     * Advance eligibility traces as leaky integrators:
     *   dTrace/dt = -Trace/tau + pre*post
     * Without dt, both the accumulation and the time constant scaled with frame
     * rate: the same simulated second gave a trace of 16 at 15 ticks/s and 326
     * at 600.
     */
    #updateTraces(dt) {
        const decay = decayFactor(this.plasticityConfig.traceDecay, dt);
        for (const s of Object.values(this.synapses)) {
            if (!s.plastic) continue;
            const pre = this.neurons[s.from];
            const post = this.neurons[s.to];
            if (!pre || !post) continue; // emitter targets handled at emission
            s.trace = decay * s.trace + pre.activationVal * post.activationVal * dt;
        }
    }

    #uniqueSynapseId(base) {
        if (!this.synapses[base]) return base;
        for (let n = 2; ; n++) {
            const candidate = `${base}#${n}`;
            if (!this.synapses[candidate]) return candidate;
        }
    }
}

/** Read a modulator from the lobe's own set, falling back to the brain's. */
export function modulatorLevel(own, fallback, name) {
    if (own?.[name]) return own[name].level;
    if (fallback?.[name]) return fallback[name].level;
    return 0;
}
