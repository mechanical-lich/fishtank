import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { Brain, CURRENT_FORMAT_VERSION } from '../src/brain/brain.js';
import { Lobe } from '../src/brain/lobe.js';
import { Neuron, ACT_TANH } from '../src/brain/neuron.js';
import { brainFromJson, brainToJson, brainToJsonString } from '../src/brain/serialize.js';
import { TARGET_NEURON, EXCITATORY } from '../src/brain/receptor.js';

const here = dirname(fileURLToPath(import.meta.url));
const critterBrain = () => JSON.parse(readFileSync(join(here, 'fixtures', 'critter_brain.json'), 'utf8'));

function sampleBrain() {
    const brain = new Brain();

    const sensory = new Lobe({ name: 'sensory', x: 10, y: 20 });
    sensory.addNeuron(new Neuron({ id: 'food', bias: 0.1, activation: ACT_TANH, x: 1, y: 2 }));
    sensory.addNeuron(new Neuron({ id: 'pain', threshold: 0.2, persists: true, min: -1, groupId: 3 }));
    sensory.connect('food', 'pain', 0.4, true);
    sensory.addEmitter('reward', 'dopamine', 0.5, 0.1);

    const decision = new Lobe({ name: 'decision', winnerTakesAll: true, persists: true, decayRate: 0.05 });
    decision.addNeuron(new Neuron({ id: 'eat', capacitor: true, max: 2 }));
    decision.addReceptor('dopamine', 0.3, 'eat', TARGET_NEURON, EXCITATORY);

    brain.addLobe(sensory);
    brain.addLobe(decision);
    brain.connect('sensory', 'food', 'decision', 'eat', 0.8, true);
    brain.reinforce('dopamine', 0.25);
    return brain;
}

export function aBrainRoundTripsThroughJson() {
    const original = sampleBrain();
    const restored = brainFromJson(brainToJson(original));
    assert.deepStrictEqual(brainToJson(restored), brainToJson(original));
}

export function roundTrippingPreservesNeuronDetail() {
    const restored = brainFromJson(brainToJson(sampleBrain()));
    const pain = restored.getLobe('sensory').getNeuron('pain');
    assert.strictEqual(pain.threshold, 0.2);
    assert.strictEqual(pain.persists, true);
    assert.strictEqual(pain.min, -1);
    assert.strictEqual(pain.groupId, 3);

    const eat = restored.getLobe('decision').getNeuron('eat');
    assert.strictEqual(eat.capacitor, true);
    assert.strictEqual(eat.max, 2);
}

export function roundTrippingPreservesLobeAndSynapseDetail() {
    const restored = brainFromJson(brainToJson(sampleBrain()));
    const decision = restored.getLobe('decision');
    assert.strictEqual(decision.winnerTakesAll, true);
    assert.strictEqual(decision.persists, true);
    assert.strictEqual(decision.decayRate, 0.05);
    assert.strictEqual(decision.chemicalReceptors.length, 1);

    const sensory = restored.getLobe('sensory');
    assert.strictEqual(sensory.x, 10);
    assert.ok(sensory.getEmitter('reward'), 'emitters should survive');

    const crossLobe = Object.values(restored.synapses)[0];
    assert.strictEqual(crossLobe.fromLobe, 'sensory');
    assert.strictEqual(crossLobe.toLobe, 'decision');
    assert.strictEqual(crossLobe.plastic, true);
}

export function savedBrainsCarryTheFormatVersion() {
    assert.strictEqual(brainToJson(sampleBrain()).format_version, CURRENT_FORMAT_VERSION);
}

export function aNewerFormatIsRefusedRatherThanMisread() {
    assert.throws(() => brainFromJson({ format_version: CURRENT_FORMAT_VERSION + 1 }), /newer than this build/);
}

export function aLobeNameAlwaysMatchesItsKey() {
    // When the two could disagree, a lobe worked as a synapse source but was
    // silently inert as a target.
    const restored = brainFromJson({ lobes: { real: { name: 'stale', neurons: {} } } });
    assert.strictEqual(restored.getLobe('real').name, 'real');
}

export function aLobeWithNoPlasticityConfigInheritsTheBrains() {
    // An all-zero config silently disables that lobe's intra-lobe learning.
    const restored = brainFromJson({ lobes: { L: { neurons: {} } } });
    assert.ok(restored.getLobe('L').plasticityConfig.traceDecay > 0);
}

export function aNullLobeDoesNotBlowUpTheLoader() {
    const restored = brainFromJson({ lobes: { good: { neurons: {} }, bad: null } });
    assert.ok(restored.getLobe('good'));
    assert.strictEqual(restored.getLobe('bad'), null);
}

export function theRealCrittersBrainLoads() {
    // Format-compatibility proof: a brain authored for the Go library.
    const brain = brainFromJson(critterBrain());
    const lobes = Object.keys(brain.lobes).sort();
    assert.ok(lobes.length >= 6, `expected a full brain, got ${lobes}`);
    assert.ok(lobes.includes('decision') && lobes.includes('sensory'));

    // Every lobe should have been given a usable plasticity config.
    for (const lobe of Object.values(brain.lobes)) {
        assert.ok(lobe.plasticityConfig.traceDecay > 0, `${lobe.name} has no plasticity config`);
    }
}

export function theRealCrittersBrainStepsWithoutError() {
    const brain = brainFromJson(critterBrain());
    const sensory = brain.getLobe('sensory');
    const inputs = Object.keys(sensory.neurons).slice(0, 4);

    for (let i = 0; i < 100; i++) {
        for (const id of inputs) brain.setInput('sensory', id, (i % 10) / 10);
        brain.applyChemistry({ dopamine: 0.2 }, 0.1);
        brain.step(0.1);
    }

    for (const lobe of Object.values(brain.lobes)) {
        for (const n of Object.values(lobe.neurons)) {
            assert.ok(Number.isFinite(n.activationVal), `${lobe.name}.${n.id} went to ${n.activationVal}`);
        }
    }
}

export function theRealCrittersBrainRoundTrips() {
    const brain = brainFromJson(critterBrain());
    const once = brainToJson(brain);
    const twice = brainToJson(brainFromJson(once));
    assert.deepStrictEqual(twice, once);
}

export function serializingProducesReadableJson() {
    const text = brainToJsonString(sampleBrain());
    assert.ok(text.includes('"format_version"'));
    assert.ok(text.includes('\n'), 'should be indented for humans');
    assert.doesNotThrow(() => JSON.parse(text));
}
