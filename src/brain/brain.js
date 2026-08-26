// A brain: lobes, the synapses between them, and brain-level chemistry.

import { decayFactor } from './decay.js';
import { Lobe, defaultPlasticityConfig } from './lobe.js';
import { Synapse, buildIncomingIndex } from './synapse.js';
import { ChemicalReceptor, TARGET_NEURON, TARGET_MODULATOR } from './receptor.js';
import { DOPAMINE, SEROTONIN, reinforce } from './modulator.js';

export const CURRENT_FORMAT_VERSION = 1;

export class Brain {
    constructor({
        lobes = {}, synapses = {}, modulators = {},
        chemicalReceptors = [], plasticityConfig = null, tick = 0,
    } = {}) {
        this.lobes = lobes;
        /** Inter-lobe synapses only; intra-lobe ones live on their lobe. */
        this.synapses = synapses;
        this.modulators = modulators;
        this.chemicalReceptors = chemicalReceptors;
        this.plasticityConfig = plasticityConfig ?? defaultPlasticityConfig();
        this.tick = tick;

        this.updateOrder = [];
        this.byTargetLobe = {};
        this.updateLobeOrder();
    }

    addLobe(lobe) {
        this.lobes[lobe.name] = lobe;
        this.updateLobeOrder();
        return lobe;
    }

    getLobe(name) { return this.lobes[name] ?? null; }

    /**
     * Feed chemicals to receptors, brain level first and then lobes in update
     * order.
     *
     * Receptors *consume* from a shared pool, so whoever runs first gets the
     * chemical. Unordered iteration made that a coin flip — with dopamine
     * receptors in two lobes at a high uptake rate, one took nearly the whole
     * pool and which one varied run to run.
     */
    applyChemistry(chemicals, dt) {
        this.updateChemicalReceptors(dt, chemicals);
        for (const name of this.updateOrder) {
            this.lobes[name]?.updateChemicalReceptors(dt, chemicals);
        }
    }

    step(dt) {
        this.tick++;

        for (const m of Object.values(this.modulators)) m.step(dt);

        // One pass: for each lobe in topological order, inject inputs from
        // already-stepped source lobes, then step it.
        for (const lobeId of this.updateOrder) {
            const lobe = this.lobes[lobeId];
            if (!lobe) continue;

            for (const syn of this.byTargetLobe[lobe.name] ?? []) {
                const fromLobe = this.lobes[syn.fromLobe];
                if (!fromLobe) continue;
                const fromNeuron = fromLobe.neurons[syn.from];
                const toNeuron = lobe.neurons[syn.to];
                if (!fromNeuron || !toNeuron) continue;

                toNeuron.externalInput += fromNeuron.activationVal * syn.weight;

                if (fromNeuron.activationVal !== 0) {
                    syn.lastUsed = this.tick;
                    syn.usageCount++;
                }
            }

            lobe.step(dt, this.tick, this.modulators);

            // Traces for plastic cross-lobe synapses, after the target lobe has
            // computed its new activations.
            for (const syn of this.byTargetLobe[lobe.name] ?? []) {
                if (!syn.plastic) continue;
                const fromLobe = this.lobes[syn.fromLobe];
                if (!fromLobe) continue;
                const fromNeuron = fromLobe.neurons[syn.from];
                const toNeuron = lobe.neurons[syn.to];
                if (!fromNeuron || !toNeuron) continue;

                const decay = decayFactor(lobe.plasticityConfig.traceDecay, dt);
                syn.trace = decay * syn.trace + fromNeuron.activationVal * toNeuron.activationVal * dt;
            }
        }

        this.#applyInterLobePlasticity(dt);
    }

    #applyInterLobePlasticity(dt) {
        for (const syn of Object.values(this.synapses)) {
            if (!syn.plastic) continue;

            const toLobe = this.lobes[syn.toLobe];
            if (!toLobe) continue;

            const dopamine = toLobe.modulators[DOPAMINE]?.level ?? this.modulators[DOPAMINE]?.level ?? 0;
            const serotonin = toLobe.modulators[SEROTONIN]?.level ?? this.modulators[SEROTONIN]?.level ?? 0;

            let config = toLobe.plasticityConfig;
            if (config.traceDecay === 0) config = this.plasticityConfig;

            const reward = syn.trace * config.rewardLearningRate * dopamine;
            const punish = -syn.trace * config.punishLearningRate * serotonin;
            syn.weight += (reward + punish) * dt;

            if (this.tick - syn.lastUsed > 0) {
                syn.weight += (syn.initWeight - syn.weight) * config.inactivityDecay * dt;
            }

            syn.clip();
        }
    }

    reinforce(chemicalName, amount) {
        reinforce(this.modulators, chemicalName, amount);
    }

    addReceptor(chemicalName, uptakeRate, target, targetType, receptorType) {
        this.chemicalReceptors.push(new ChemicalReceptor({
            chemicalName, uptakeRate, target, targetType, receptorType,
        }));
    }

    updateChemicalReceptors(dt, chemicals) {
        for (const receptor of this.chemicalReceptors) {
            const { output, consumed } = receptor.getOutput(chemicals, dt);
            if (output === 0) continue;

            let applied = false;
            if (receptor.targetType === TARGET_MODULATOR) {
                const modulator = this.modulators[receptor.target];
                if (modulator) { modulator.add(output); applied = true; }
            } else if (receptor.targetType === TARGET_NEURON) {
                // Addressed as "lobeName.neuronId", or unqualified when unambiguous.
                const split = splitQualifiedNeuron(receptor.target);
                if (split) {
                    const neuron = this.lobes[split.lobe]?.neurons[split.neuron];
                    if (neuron) { neuron.externalInput += output; applied = true; }
                } else {
                    const owner = this.lobeOwningNeuron(receptor.target);
                    if (owner) {
                        this.lobes[owner].neurons[receptor.target].externalInput += output;
                        applied = true;
                    }
                }
            }

            if (applied) chemicals[receptor.chemicalName] -= consumed;
        }
    }

    /**
     * File a synapse. Intra-lobe ones go on their lobe; cross-lobe ones stay
     * here. Missing attribution is recovered first — a synapse with both lobe
     * fields empty is silently inert.
     */
    addSynapse(synapse) {
        if (!synapse.fromLobe) {
            const owner = this.lobeOwningNeuron(synapse.from);
            if (owner) synapse.fromLobe = owner;
        }
        if (!synapse.toLobe) {
            const owner = this.lobeOwningNeuron(synapse.to);
            if (owner) synapse.toLobe = owner;
        }

        if (synapse.fromLobe && synapse.fromLobe === synapse.toLobe) {
            this.lobes[synapse.fromLobe]?.addSynapse(synapse);
        } else {
            this.synapses[synapse.id] = synapse;
        }
        this.updateLobeOrder();
        return synapse;
    }

    /**
     * The single lobe containing a neuron id, or null when none has it or more
     * than one does — with an ambiguous name there is no safe inference.
     */
    lobeOwningNeuron(neuronId) {
        if (!neuronId) return null;
        let found = null;
        for (const name of Object.keys(this.lobes).sort()) {
            if (!this.lobes[name]?.neurons[neuronId]) continue;
            if (found) return null; // ambiguous
            found = name;
        }
        return found;
    }

    getSynapse(id) { return this.synapses[id] ?? null; }

    removeSynapse(id) {
        delete this.synapses[id];
        for (const lobe of Object.values(this.lobes)) {
            if (lobe.synapses[id]) lobe.removeSynapse(id);
        }
        this.updateLobeOrder();
    }

    connect(fromLobe, fromNeuron, toLobe, toNeuron, weight, plastic = false, id = null) {
        return this.addSynapse(new Synapse({
            id: id ?? `${fromLobe}.${fromNeuron}->${toLobe}.${toNeuron}`,
            from: fromNeuron, to: toNeuron,
            fromLobe, toLobe,
            weight, plastic,
            minWeight: -2, maxWeight: 2, initWeight: weight,
        }));
    }

    /**
     * Recompute the lobe update order and the inter-lobe index. Both the seed
     * set and the edge walk are sorted, so the order is reproducible.
     */
    updateLobeOrder() {
        this.byTargetLobe = buildIncomingIndex(this.synapses, (s) => s.toLobe);
        const outgoing = buildIncomingIndex(this.synapses, (s) => s.fromLobe);

        const visited = new Set();
        const order = [];
        const visit = (name) => {
            if (visited.has(name)) return;
            visited.add(name);
            for (const syn of outgoing[name] ?? []) visit(syn.toLobe);
            if (this.lobes[name]) order.push(name);
        };
        for (const name of Object.keys(this.lobes).sort()) visit(name);

        // Reverse so sources come before targets.
        order.reverse();
        this.updateOrder = order;
    }

    refreshUpdateOrder() {
        this.updateLobeOrder();
        for (const lobe of Object.values(this.lobes)) lobe.updateNeuronOrder();
    }

    /** Set a named input anywhere in the brain; unknown names are ignored. */
    setInput(lobeName, neuronId, value) {
        this.lobes[lobeName]?.setNeuronInput(neuronId, value);
    }

    /** Read a named activation; unknown names read as 0. */
    getOutput(lobeName, neuronId) {
        return this.lobes[lobeName]?.getNeuronOutput(neuronId) ?? 0;
    }
}

export function splitQualifiedNeuron(target) {
    const i = target.indexOf('.');
    if (i <= 0 || i === target.length - 1) return null;
    return { lobe: target.slice(0, i), neuron: target.slice(i + 1) };
}
