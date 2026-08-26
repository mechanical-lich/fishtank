// Breeding brains: crossover and mutation over brain genes.
//
// A brain gene is simply a brain in the brain-lib JSON shape. Keeping the gene
// and the file format identical means a brain can be edited in the lab, saved,
// loaded, bred, and expressed with no conversion step in between.
//
// Nothing here knows what a fish is.

const clone = (value) => structuredClone(value);
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

/** Default probabilities. Every one is per candidate, per breeding. */
export const DEFAULT_MUTATION = {
    weightJitter: 0.25,     // chance a synapse weight is nudged
    weightStrength: 0.15,   // size of that nudge
    biasJitter: 0.15,       // chance a neuron bias is nudged
    biasStrength: 0.1,
    plasticFlip: 0.01,      // chance a synapse's ability to learn flips
    addSynapse: 0.12,       // chance a new connection appears
    removeSynapse: 0.06,    // chance an existing one is lost
    boundsJitter: 0.04,     // chance the learning range widens or narrows
};

const synapseKey = (s) => `${s.from_lobe}:${s.from}->${s.to_lobe}:${s.to}`;

/** Every synapse in a gene, intra-lobe and cross-lobe alike. */
function allSynapses(gene) {
    const out = [];
    for (const [lobeName, lobe] of Object.entries(gene.lobes ?? {})) {
        for (const s of Object.values(lobe.synapses ?? {})) out.push({ s, lobeName });
    }
    for (const s of Object.values(gene.synapses ?? {})) out.push({ s, lobeName: null });
    return out;
}

/** File a synapse in the right place: on its lobe if intra-lobe, else brain level. */
function fileSynapse(gene, syn) {
    if (syn.from_lobe && syn.from_lobe === syn.to_lobe) {
        const lobe = gene.lobes?.[syn.from_lobe];
        if (!lobe) return false;
        (lobe.synapses ??= {})[syn.id] = syn;
    } else {
        (gene.synapses ??= {})[syn.id] = syn;
    }
    return true;
}

function neuronExists(gene, lobeName, neuronId) {
    return !!gene.lobes?.[lobeName]?.neurons?.[neuronId];
}

// --- crossover --------------------------------------------------------------

const average = (a, b) => (a + b) / 2;
const coin = (rng, a, b) => (rng.next() < 0.5 ? a : b);

function crossNeuron(a, b, rng) {
    return {
        ...clone(a),
        // Scalars blend, so a child sits between its parents.
        bias: average(a.bias ?? 0, b.bias ?? 0),
        decay_rate: average(a.decay_rate ?? 0, b.decay_rate ?? 0),
        threshold: average(a.threshold ?? 0, b.threshold ?? 0),
        x: average(a.x ?? 0, b.x ?? 0),
        y: average(a.y ?? 0, b.y ?? 0),
        min_value: average(a.min_value ?? 0, b.min_value ?? 0),
        max_value: average(a.max_value ?? 0, b.max_value ?? 0),
        // Discrete traits cannot be averaged into something meaningless.
        activation: coin(rng, a.activation ?? 0, b.activation ?? 0),
        persists: coin(rng, !!a.persists, !!b.persists),
        capacitor: coin(rng, !!a.capacitor, !!b.capacitor),
        hidden: coin(rng, !!a.hidden, !!b.hidden),
        group_id: coin(rng, a.group_id ?? 0, b.group_id ?? 0),
    };
}

function crossSynapse(a, b, rng) {
    const bothBounded = a.min_weight < a.max_weight && b.min_weight < b.max_weight;
    const weight = average(a.weight ?? 0, b.weight ?? 0);
    return {
        ...clone(a),
        weight,
        // Learning is not inherited: the child starts from the blended DNA
        // baseline, not from whatever its parents learned during their lives.
        init_weight: weight,
        trace: 0,
        last_used: 0,
        usage_count: 0,
        plastic: coin(rng, !!a.plastic, !!b.plastic),
        min_weight: bothBounded ? average(a.min_weight, b.min_weight) : a.min_weight,
        max_weight: bothBounded ? average(a.max_weight, b.max_weight) : a.max_weight,
    };
}

/**
 * Merge two brain genes.
 *
 * Lobes merge by name and neurons by id, so structures the parents share blend
 * and structures only one parent has are inherited whole. Synapses are keyed by
 * what they connect rather than by id, so the same connection found by both
 * parents is recognised as the same connection.
 */
export function crossoverBrainGene(a, b, rng) {
    const child = {
        lobes: {},
        synapses: {},
        modulators: clone(coin(rng, a.modulators, b.modulators) ?? {}),
        chemical_receptors: clone(coin(rng, a.chemical_receptors, b.chemical_receptors) ?? []),
        plasticity_config: crossPlasticity(a.plasticity_config, b.plasticity_config),
        tick: 0,
        format_version: 1,
    };

    const lobeNames = new Set([...Object.keys(a.lobes ?? {}), ...Object.keys(b.lobes ?? {})]);
    for (const name of [...lobeNames].sort()) {
        const la = a.lobes?.[name];
        const lb = b.lobes?.[name];

        // A lobe only one parent has is inherited whole.
        if (!la || !lb) {
            child.lobes[name] = clone(la ?? lb);
            child.lobes[name].synapses = {};
            continue;
        }

        const merged = clone(la);
        merged.synapses = {};
        merged.neurons = {};
        merged.plasticity_config = crossPlasticity(la.plasticity_config, lb.plasticity_config);
        merged.decay_rate = average(la.decay_rate ?? 0, lb.decay_rate ?? 0);

        const neuronIds = new Set([...Object.keys(la.neurons ?? {}), ...Object.keys(lb.neurons ?? {})]);
        for (const id of [...neuronIds].sort()) {
            const na = la.neurons?.[id];
            const nb = lb.neurons?.[id];
            merged.neurons[id] = (na && nb) ? crossNeuron(na, nb, rng) : clone(na ?? nb);
        }
        child.lobes[name] = merged;
    }

    // Synapses, keyed by the connection they make.
    const byKey = new Map();
    for (const { s } of allSynapses(a)) byKey.set(synapseKey(s), { a: s });
    for (const { s } of allSynapses(b)) {
        const key = synapseKey(s);
        byKey.set(key, { ...(byKey.get(key) ?? {}), b: s });
    }

    for (const key of [...byKey.keys()].sort()) {
        const { a: sa, b: sb } = byKey.get(key);
        const syn = (sa && sb) ? crossSynapse(sa, sb, rng) : clone(sa ?? sb);

        // A synapse whose endpoints the child did not inherit is dropped, or it
        // would reference neurons that are not there.
        if (!neuronExists(child, syn.from_lobe, syn.from)) continue;
        if (!neuronExists(child, syn.to_lobe, syn.to)) continue;
        if (!sa || !sb) {
            syn.init_weight = syn.weight;
            syn.trace = 0;
        }
        fileSynapse(child, syn);
    }

    return child;
}

function crossPlasticity(a, b) {
    if (!a || !b) return clone(a ?? b ?? null);
    return {
        trace_decay: average(a.trace_decay ?? 0, b.trace_decay ?? 0),
        reward_learning_rate: average(a.reward_learning_rate ?? 0, b.reward_learning_rate ?? 0),
        punish_learning_rate: average(a.punish_learning_rate ?? 0, b.punish_learning_rate ?? 0),
        inactivity_decay: average(a.inactivity_decay ?? 0, b.inactivity_decay ?? 0),
    };
}

// --- mutation ---------------------------------------------------------------

/**
 * Mutate a brain gene in place-ish (returns a new gene).
 *
 * @param gene brain gene
 * @param rng seeded RNG
 * @param rate scales every probability, so one dial controls mutation pressure
 * @param strength scales how far each jitter moves
 */
export function mutateBrainGene(gene, rng, rate = 1, strength = 1, config = DEFAULT_MUTATION) {
    const child = clone(gene);
    const chance = (p) => rng.next() < p * rate;

    for (const lobe of Object.values(child.lobes ?? {})) {
        for (const neuron of Object.values(lobe.neurons ?? {})) {
            if (chance(config.biasJitter)) {
                neuron.bias = (neuron.bias ?? 0) + rng.gaussian() * config.biasStrength * strength;
            }
        }
    }

    for (const { s } of allSynapses(child)) {
        if (chance(config.weightJitter)) {
            s.weight += rng.gaussian() * config.weightStrength * strength;
            // The DNA baseline moves with the weight: this is the inherited
            // setting, not something learned during a life.
            s.init_weight = s.weight;
        }
        if (chance(config.plasticFlip)) s.plastic = !s.plastic;
        if (chance(config.boundsJitter) && s.min_weight < s.max_weight) {
            const widen = rng.gaussian() * 0.2 * strength;
            s.min_weight -= Math.abs(widen);
            s.max_weight += Math.abs(widen);
        }
        if (s.min_weight < s.max_weight) {
            s.weight = clamp(s.weight, s.min_weight, s.max_weight);
            s.init_weight = clamp(s.init_weight, s.min_weight, s.max_weight);
        }
    }

    if (chance(config.addSynapse)) addRandomSynapse(child, rng);
    if (chance(config.removeSynapse)) removeRandomSynapse(child, rng);

    return child;
}

/** Every (lobe, neuron) pair, sorted, so picks are reproducible. */
function neuronAddresses(gene) {
    const out = [];
    for (const lobeName of Object.keys(gene.lobes ?? {}).sort()) {
        for (const id of Object.keys(gene.lobes[lobeName].neurons ?? {}).sort()) {
            out.push({ lobeName, id });
        }
    }
    return out;
}

/**
 * Grow a new connection between two existing neurons.
 *
 * New structure is where the interesting evolution happens: a fish whose
 * ancestors never linked "food ahead" to "swim forward" can discover it.
 */
function addRandomSynapse(gene, rng) {
    const addresses = neuronAddresses(gene);
    if (addresses.length < 2) return null;

    const from = rng.pick(addresses);
    const to = rng.pick(addresses);
    if (from.lobeName === to.lobeName && from.id === to.id) return null;

    const candidate = {
        id: `syn_${rng.int(0, 0xffffffff).toString(16)}`,
        from: from.id, to: to.id,
        from_lobe: from.lobeName, to_lobe: to.lobeName,
        weight: rng.range(-0.6, 0.9),
        plastic: rng.chance(0.6),
        trace: 0,
        min_weight: -2, max_weight: 2,
        min_decay_frac: 0.1,
        last_used: 0, usage_count: 0,
    };
    candidate.init_weight = candidate.weight;

    // Do not duplicate a connection that already exists.
    const key = synapseKey(candidate);
    for (const { s } of allSynapses(gene)) if (synapseKey(s) === key) return null;

    fileSynapse(gene, candidate);
    return candidate;
}

/**
 * Lose a connection, but never the last one feeding a neuron: severing that
 * leaves a neuron that can never fire, which is a dead end rather than a
 * variation worth exploring.
 */
function removeRandomSynapse(gene, rng) {
    const all = allSynapses(gene);
    if (all.length === 0) return null;

    const incomingCount = new Map();
    for (const { s } of all) {
        const key = `${s.to_lobe}:${s.to}`;
        incomingCount.set(key, (incomingCount.get(key) ?? 0) + 1);
    }

    const removable = all.filter(({ s }) => incomingCount.get(`${s.to_lobe}:${s.to}`) > 1);
    if (removable.length === 0) return null;

    const { s, lobeName } = rng.pick(removable);
    if (lobeName) delete gene.lobes[lobeName].synapses[s.id];
    else delete gene.synapses[s.id];
    return s;
}

/** Count everything, for lab diffs and tests. */
export function describeBrainGene(gene) {
    let neurons = 0;
    for (const lobe of Object.values(gene.lobes ?? {})) neurons += Object.keys(lobe.neurons ?? {}).length;
    const synapses = allSynapses(gene);
    return {
        lobes: Object.keys(gene.lobes ?? {}).length,
        neurons,
        synapses: synapses.length,
        plastic: synapses.filter(({ s }) => s.plastic).length,
    };
}

export { allSynapses, synapseKey };
