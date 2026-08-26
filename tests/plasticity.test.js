import assert from 'node:assert';
import { Brain } from '../src/brain/brain.js';
import { Lobe } from '../src/brain/lobe.js';
import { Neuron } from '../src/brain/neuron.js';
import { Synapse, normalizeSynapse } from '../src/brain/synapse.js';

/** A source neuron driving a target through one plastic synapse. */
function learner({ plastic = true, weight = 0, traceDecay = 1, reward = 10, punish = 15, inactivity = 0 } = {}) {
    const l = new Lobe({
        name: 'L',
        plasticityConfig: {
            traceDecay, rewardLearningRate: reward, punishLearningRate: punish, inactivityDecay: inactivity,
        },
    });
    l.addNeuron(new Neuron({ id: 'pre' }));
    l.addNeuron(new Neuron({ id: 'post' }));
    const syn = l.connect('pre', 'post', weight, plastic);
    return { lobe: l, syn };
}

/** Drive the lobe for a simulated second at a given tick rate. */
function runOneSecond(lobe, ticksPerSecond, now = { t: 0 }) {
    const dt = 1 / ticksPerSecond;
    for (let i = 0; i < ticksPerSecond; i++) {
        lobe.setNeuronInput('pre', 1);
        lobe.step(dt, ++now.t);
    }
    return now;
}

export function rewardStrengthensAnActivePathway() {
    const { lobe, syn } = learner({ weight: 0.5 });
    lobe.reinforce('dopamine', 1);
    runOneSecond(lobe, 10);
    assert.ok(syn.weight > 0.5, `reward should raise the weight, got ${syn.weight}`);
}

export function punishmentWeakensAnActivePathway() {
    const { lobe, syn } = learner({ weight: 0.5 });
    lobe.reinforce('serotonin', 1);
    runOneSecond(lobe, 10);
    assert.ok(syn.weight < 0.5, `punishment should lower the weight, got ${syn.weight}`);
}

export function learningIsIndependentOfTickRate() {
    // The same simulated second used to produce a weight change of 0.29 at 15
    // ticks per second and a clip-pinned 1.0 at 30 and above.
    const changes = [];
    for (const rate of [15, 30, 60, 120]) {
        // A live starting weight, so the postsynaptic neuron actually fires:
        // the Hebbian trace is pre*post, and a weight of 0 learns nothing.
        const { lobe, syn } = learner({ weight: 0.5 });
        lobe.reinforce('dopamine', 1);
        lobe.modulators.dopamine.decayRate = 0; // isolate plasticity from decay
        runOneSecond(lobe, rate);
        changes.push(syn.weight - 0.5);
    }
    const spread = Math.max(...changes) - Math.min(...changes);
    assert.ok(spread < Math.abs(changes[0]) * 0.15,
        `weight change should barely vary with tick rate: ${changes.map((c) => c.toFixed(4))}`);
}

export function aNonPlasticSynapseNeverChanges() {
    // Hard reflexes ship non-plastic so learning cannot train them away.
    const { lobe, syn } = learner({ plastic: false, weight: 0.5 });
    lobe.reinforce('dopamine', 5);
    runOneSecond(lobe, 20);
    assert.strictEqual(syn.weight, 0.5);
    assert.strictEqual(syn.trace, 0, 'a fixed synapse should not even build trace');
}

export function learningIsBoundedByTheSynapsesLimits() {
    // DNA bounds how far reinforcement can push a weight from its baseline.
    const { lobe, syn } = learner({ weight: 0.5 });
    syn.minWeight = -0.75;
    syn.maxWeight = 0.75;
    lobe.reinforce('dopamine', 10);
    for (let i = 0; i < 5; i++) runOneSecond(lobe, 20);
    assert.ok(syn.weight <= 0.75 + 1e-12, `weight escaped its bound: ${syn.weight}`);
}

export function anUnusedWeightDriftsBackTowardItsDnaBaseline() {
    // Inactivity decay pulls toward initWeight, never toward zero, so an
    // unreinforced habit fades and innate behavior reasserts itself.
    const { lobe, syn } = learner({ weight: 0.4, inactivity: 5 });
    syn.weight = 1.5; // as if it had learned
    // Never drive `pre`, so the synapse counts as unused every tick.
    for (let i = 0; i < 200; i++) lobe.step(0.1, i + 1);

    assert.ok(syn.weight < 1.5, 'an idle weight should have decayed');
    assert.ok(syn.weight > 0.4 - 1e-9, 'but not past its baseline');
    assert.ok(Math.abs(syn.weight - 0.4) < 0.05, `should approach the baseline, at ${syn.weight}`);
}

export function aSynapseCountsAsUsedWhenItsSourceFires() {
    // "Used" keys off the presynaptic activation, not the product: a synapse
    // whose weight is exactly 0 would otherwise never count as used, so decay
    // pinned it at zero and it could never learn again.
    const { lobe, syn } = learner({ weight: 0 });
    lobe.setNeuronInput('pre', 1);
    lobe.step(0.1, 7);
    assert.strictEqual(syn.lastUsed, 7);
    assert.ok(syn.usageCount > 0);
}

export function aBaselineOutsideItsBoundsIsRepairedOnLoad() {
    // Decay toward an out-of-range baseline points away from the legal range,
    // so idling would strengthen the synapse until it pinned against the clip.
    const syn = normalizeSynapse(new Synapse({
        id: 's', from: 'a', to: 'b', weight: 50, initWeight: 50, minWeight: -2, maxWeight: 2,
    }));
    assert.strictEqual(syn.initWeight, 2);
    assert.strictEqual(syn.weight, 2);
}

export function unboundedSynapsesAreLeftAlone() {
    const syn = normalizeSynapse(new Synapse({
        id: 's', from: 'a', to: 'b', weight: 50, initWeight: 50, minWeight: 0, maxWeight: 0,
    }));
    assert.strictEqual(syn.weight, 50, 'inverted or unset bounds mean unbounded');
    assert.ok(syn.unbounded);
}

export function crossLobeSynapsesLearnToo() {
    const brain = new Brain();
    const source = new Lobe({ name: 'source' });
    source.addNeuron(new Neuron({ id: 'out' }));
    const target = new Lobe({ name: 'target' });
    target.addNeuron(new Neuron({ id: 'in' }));
    brain.addLobe(source);
    brain.addLobe(target);
    const syn = brain.connect('source', 'out', 'target', 'in', 0.3, true);

    brain.reinforce('dopamine', 1);
    brain.modulators.dopamine.decayRate = 0;
    for (let i = 0; i < 20; i++) {
        brain.setInput('source', 'out', 1);
        brain.step(0.1);
    }
    assert.ok(syn.weight > 0.3, `an inter-lobe synapse should learn, got ${syn.weight}`);
}

export function aGlobalRewardReachesIntraLobeSynapsesToo() {
    // Brain-level modulators fall through to lobes with none of their own;
    // without that, a global dopamine signal left intra-lobe weights untouched.
    const brain = new Brain();
    const { lobe, syn } = learner({ weight: 0.2 });
    brain.addLobe(lobe);

    brain.reinforce('dopamine', 1);
    brain.modulators.dopamine.decayRate = 0;
    for (let i = 0; i < 20; i++) {
        brain.setInput('L', 'pre', 1);
        brain.step(0.1);
    }
    assert.ok(syn.weight > 0.2, `global reward should reach intra-lobe synapses, got ${syn.weight}`);
}

export function tracesDecayAwayWhenActivityStops() {
    const { lobe, syn } = learner({ weight: 0.5, traceDecay: 5 });
    runOneSecond(lobe, 20);
    assert.ok(syn.trace > 0);

    const peak = syn.trace;
    for (let i = 0; i < 100; i++) lobe.step(0.05, 1000 + i);
    assert.ok(syn.trace < peak * 0.01, `trace should have faded, at ${syn.trace}`);
}
