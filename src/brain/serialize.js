// brain-lib format_version 1 JSON, in snake_case, so brains authored for the Go
// library load here unchanged.

import { Brain, CURRENT_FORMAT_VERSION } from './brain.js';
import { Lobe, defaultPlasticityConfig } from './lobe.js';
import { Neuron } from './neuron.js';
import { Synapse, normalizeSynapse } from './synapse.js';
import { Neuroemitter } from './neuroemitter.js';
import { ChemicalReceptor } from './receptor.js';
import { Modulator } from './modulator.js';

const num = (v, fallback = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);

function plasticityFromJson(raw) {
    if (!raw) return null;
    return {
        traceDecay: num(raw.trace_decay),
        rewardLearningRate: num(raw.reward_learning_rate),
        punishLearningRate: num(raw.punish_learning_rate),
        inactivityDecay: num(raw.inactivity_decay),
    };
}

const plasticityToJson = (p) => ({
    trace_decay: p.traceDecay,
    reward_learning_rate: p.rewardLearningRate,
    punish_learning_rate: p.punishLearningRate,
    inactivity_decay: p.inactivityDecay,
});

const neuronFromJson = (id, raw) => new Neuron({
    id: raw.id ?? id,
    bias: num(raw.bias),
    activation: num(raw.activation),
    activationVal: num(raw.activation_val),
    externalInput: num(raw.external_lobe_input),
    learningRate: num(raw.learning_rate),
    decayRate: num(raw.decay_rate),
    max: num(raw.max_value),
    min: num(raw.min_value),
    threshold: num(raw.threshold),
    persists: !!raw.persists,
    capacitor: !!raw.capacitor,
    x: num(raw.x), y: num(raw.y),
    hidden: !!raw.hidden,
    groupId: num(raw.group_id),
});

const neuronToJson = (n) => ({
    id: n.id,
    bias: n.bias,
    activation: n.activation,
    activation_val: n.activationVal,
    external_lobe_input: n.externalInput,
    learning_rate: n.learningRate,
    decay_rate: n.decayRate,
    max_value: n.max,
    min_value: n.min,
    threshold: n.threshold,
    ...(n.persists ? { persists: true } : {}),
    ...(n.capacitor ? { capacitor: true } : {}),
    ...(n.x ? { x: n.x } : {}),
    ...(n.y ? { y: n.y } : {}),
    ...(n.hidden ? { hidden: true } : {}),
    ...(n.groupId ? { group_id: n.groupId } : {}),
});

const synapseFromJson = (id, raw) => new Synapse({
    id: raw.id ?? id,
    from: raw.from, to: raw.to,
    fromLobe: raw.from_lobe ?? '', toLobe: raw.to_lobe ?? '',
    weight: num(raw.weight),
    plastic: !!raw.plastic,
    trace: num(raw.trace),
    minWeight: num(raw.min_weight),
    maxWeight: num(raw.max_weight),
    initWeight: num(raw.init_weight, num(raw.weight)),
    minDecayFrac: num(raw.min_decay_frac),
    lastUsed: num(raw.last_used),
    usageCount: num(raw.usage_count),
});

const synapseToJson = (s) => ({
    id: s.id,
    from: s.from, to: s.to,
    from_lobe: s.fromLobe, to_lobe: s.toLobe,
    weight: s.weight,
    plastic: s.plastic,
    trace: s.trace,
    min_weight: s.minWeight,
    max_weight: s.maxWeight,
    init_weight: s.initWeight,
    min_decay_frac: s.minDecayFrac,
    last_used: s.lastUsed,
    usage_count: s.usageCount,
});

const receptorFromJson = (raw) => new ChemicalReceptor({
    chemicalName: raw.chemical_name,
    uptakeRate: num(raw.uptake_rate),
    receptorType: raw.receptor_type ?? 'excitatory',
    target: raw.target,
    targetType: raw.target_type ?? 'neuron',
    threshold: num(raw.threshold),
    outputNormalizationMin: num(raw.output_normalization_min),
    outputNormalizationMax: num(raw.output_normalization_max),
});

const receptorToJson = (r) => ({
    chemical_name: r.chemicalName,
    uptake_rate: r.uptakeRate,
    receptor_type: r.receptorType,
    target: r.target,
    target_type: r.targetType,
    threshold: r.threshold,
    output_normalization_min: r.outputNormalizationMin,
    output_normalization_max: r.outputNormalizationMax,
});

const modulatorFromJson = (name, raw) => new Modulator({
    name: raw.name ?? name,
    level: num(raw.level),
    decayRate: num(raw.decay_rate),
});

const modulatorToJson = (m) => ({ name: m.name, level: m.level, decay_rate: m.decayRate });

const emitterFromJson = (id, raw) => new Neuroemitter({
    id: raw.id ?? id,
    chemicalName: raw.chemical_name,
    emissionRate: num(raw.emission_rate),
    threshold: num(raw.threshold),
    accumulatedActivation: num(raw.accumulated_activation),
});

const emitterToJson = (e) => ({
    id: e.id,
    chemical_name: e.chemicalName,
    emission_rate: e.emissionRate,
    threshold: e.threshold,
    ...(e.accumulatedActivation ? { accumulated_activation: e.accumulatedActivation } : {}),
});

const mapObject = (raw, fn) => {
    const out = {};
    for (const key of Object.keys(raw ?? {})) {
        if (raw[key] == null) continue;
        out[key] = fn(key, raw[key]);
    }
    return out;
};

/** @param {object|string} data parsed JSON or a JSON string */
export function brainFromJson(data) {
    const raw = typeof data === 'string' ? JSON.parse(data) : data;

    const formatVersion = num(raw.format_version);
    if (formatVersion > CURRENT_FORMAT_VERSION) {
        throw new Error(
            `brain: file format version ${formatVersion} is newer than this build supports (${CURRENT_FORMAT_VERSION})`);
    }

    const brainPlasticity = plasticityFromJson(raw.plasticity_config);
    const plasticityConfig = brainPlasticity?.traceDecay ? brainPlasticity : defaultPlasticityConfig();

    const lobes = {};
    for (const key of Object.keys(raw.lobes ?? {})) {
        const rawLobe = raw.lobes[key];
        if (!rawLobe) continue; // a JSON null lobe would blow up below

        const lobePlasticity = plasticityFromJson(rawLobe.plasticity_config);
        const lobe = new Lobe({
            // The lobe's name is the map key. When the two could disagree, a
            // lobe worked as a synapse source but was silently inert as a target.
            name: key,
            neurons: mapObject(rawLobe.neurons, neuronFromJson),
            synapses: mapObject(rawLobe.synapses, synapseFromJson),
            modulators: mapObject(rawLobe.modulators, modulatorFromJson),
            persists: !!rawLobe.persists,
            decayRate: num(rawLobe.decay_rate),
            winnerTakesAll: !!rawLobe.winner_takes_all,
            chemicalReceptors: (rawLobe.chemical_receptors ?? []).map(receptorFromJson),
            neuroemitters: mapObject(rawLobe.neuroemitters, emitterFromJson),
            // A lobe whose JSON omits plasticity loads with an all-zero config,
            // so its intra-lobe learning would be silently off.
            plasticityConfig: lobePlasticity?.traceDecay ? lobePlasticity : { ...plasticityConfig },
            x: num(rawLobe.x), y: num(rawLobe.y),
            width: num(rawLobe.width), height: num(rawLobe.height),
        });

        for (const syn of Object.values(lobe.synapses)) normalizeSynapse(syn);
        lobes[key] = lobe;
    }

    const synapses = mapObject(raw.synapses, synapseFromJson);
    for (const syn of Object.values(synapses)) normalizeSynapse(syn);

    const brain = new Brain({
        lobes,
        synapses,
        modulators: mapObject(raw.modulators, modulatorFromJson),
        chemicalReceptors: (raw.chemical_receptors ?? []).map(receptorFromJson),
        plasticityConfig,
        tick: num(raw.tick),
    });

    brain.refreshUpdateOrder();
    return brain;
}

export function brainToJson(brain) {
    const lobes = {};
    for (const name of Object.keys(brain.lobes).sort()) {
        const lobe = brain.lobes[name];
        lobes[name] = {
            name: lobe.name,
            neurons: mapObject(lobe.neurons, (_, n) => neuronToJson(n)),
            synapses: mapObject(lobe.synapses, (_, s) => synapseToJson(s)),
            modulators: mapObject(lobe.modulators, (_, m) => modulatorToJson(m)),
            persists: lobe.persists,
            decay_rate: lobe.decayRate,
            chemical_receptors: lobe.chemicalReceptors.map(receptorToJson),
            neuroemitters: mapObject(lobe.neuroemitters, (_, e) => emitterToJson(e)),
            plasticity_config: plasticityToJson(lobe.plasticityConfig),
            ...(lobe.x ? { x: lobe.x } : {}),
            ...(lobe.y ? { y: lobe.y } : {}),
            ...(lobe.width ? { width: lobe.width } : {}),
            ...(lobe.height ? { height: lobe.height } : {}),
            ...(lobe.winnerTakesAll ? { winner_takes_all: true } : {}),
        };
    }

    return {
        lobes,
        synapses: mapObject(brain.synapses, (_, s) => synapseToJson(s)),
        modulators: mapObject(brain.modulators, (_, m) => modulatorToJson(m)),
        chemical_receptors: brain.chemicalReceptors.map(receptorToJson),
        plasticity_config: plasticityToJson(brain.plasticityConfig),
        tick: brain.tick,
        format_version: CURRENT_FORMAT_VERSION,
    };
}

export const brainToJsonString = (brain) => JSON.stringify(brainToJson(brain), null, 2);
