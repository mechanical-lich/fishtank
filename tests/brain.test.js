import assert from 'node:assert';
import { Brain } from '../src/brain/brain.js';
import { Lobe, defaultPlasticityConfig } from '../src/brain/lobe.js';
import { Neuron, ACT_SIGMOID, ACT_TANH } from '../src/brain/neuron.js';
import { Synapse } from '../src/brain/synapse.js';

const lobe = (name, options = {}) => new Lobe({ name, ...options });
const neuron = (id, options = {}) => new Neuron({ id, ...options });

function chain() {
    // a -> b -> c inside one lobe, deliberately added out of order so the
    // topological sort has something to do.
    const l = lobe('L');
    l.addNeuron(neuron('c'));
    l.addNeuron(neuron('b'));
    l.addNeuron(neuron('a'));
    l.connect('a', 'b', 1);
    l.connect('b', 'c', 1);
    return l;
}

export function neuronsUpdateInTopologicalOrder() {
    const l = chain();
    assert.deepStrictEqual(l.updateOrder, ['a', 'b', 'c']);

    // One step should carry the input all the way through the chain.
    l.setNeuronInput('a', 1);
    l.step(0.1, 1);
    assert.strictEqual(l.getNeuronOutput('c'), 1, 'signal did not reach the end in one step');
}

export function externalInputIsConsumedEachStep() {
    const l = lobe('L');
    l.addNeuron(neuron('n'));

    l.setNeuronInput('n', 1);
    l.step(0.1, 1);
    assert.strictEqual(l.getNeuronOutput('n'), 1);

    // Not re-set: the input must have been cleared, not held.
    l.step(0.1, 2);
    assert.strictEqual(l.getNeuronOutput('n'), 0, 'external input persisted past its step');
}

export function settingAnUnknownNeuronIsASilentNoOp() {
    const l = lobe('L');
    l.addNeuron(neuron('real'));
    assert.doesNotThrow(() => l.setNeuronInput('imaginary', 1));
    assert.strictEqual(l.getNeuronOutput('imaginary'), 0);
}

export function winnerTakesAllSilencesEveryoneElse() {
    const l = lobe('D', { winnerTakesAll: true });
    l.addNeuron(neuron('lo'));
    l.addNeuron(neuron('hi'));

    l.setNeuronInput('lo', 0.2);
    l.setNeuronInput('hi', 0.9);
    l.step(0.1, 1);

    assert.strictEqual(l.getNeuronOutput('hi'), 0.9);
    assert.strictEqual(l.getNeuronOutput('lo'), 0);
}

export function winnerTakesAllBreaksTiesByName() {
    const l = lobe('D', { winnerTakesAll: true });
    l.addNeuron(neuron('bbb'));
    l.addNeuron(neuron('aaa'));

    l.setNeuronInput('aaa', 0.5);
    l.setNeuronInput('bbb', 0.5);
    l.step(0.1, 1);

    assert.strictEqual(l.getNeuronOutput('aaa'), 0.5, 'ties should go to the lower id');
    assert.strictEqual(l.getNeuronOutput('bbb'), 0);
}

export function losersAccumulateNoEligibilityTrace() {
    // Winner-takes-all must resolve before traces, or a rejected neuron still
    // builds trace and gets reinforced for a decision the lobe threw away.
    // The drive has to come from outside, since WTA silences everything in the
    // lobe but the single winner — including a source neuron sitting in it.
    const brain = new Brain();
    const source = lobe('source');
    source.addNeuron(neuron('src'));
    const decision = lobe('decision', { winnerTakesAll: true });
    decision.addNeuron(neuron('lo'));
    decision.addNeuron(neuron('hi'));
    brain.addLobe(source);
    brain.addLobe(decision);

    const toLoser = brain.connect('source', 'src', 'decision', 'lo', 0.2, true);
    const toWinner = brain.connect('source', 'src', 'decision', 'hi', 0.9, true);

    for (let i = 0; i < 5; i++) {
        brain.setInput('source', 'src', 1);
        brain.step(0.1);
    }

    assert.strictEqual(brain.getOutput('decision', 'lo'), 0, 'the loser should be silenced');
    assert.strictEqual(toLoser.trace, 0, 'a silenced neuron should build no trace');
    assert.ok(toWinner.trace > 0, 'the winner should build trace');
}

export function crossLobeSynapsesTransmit() {
    const brain = new Brain();
    const source = lobe('source');
    source.addNeuron(neuron('out'));
    const target = lobe('target');
    target.addNeuron(neuron('in'));
    brain.addLobe(source);
    brain.addLobe(target);
    brain.connect('source', 'out', 'target', 'in', 1);

    // Sources must be stepped before targets.
    assert.deepStrictEqual(brain.updateOrder, ['source', 'target']);

    brain.setInput('source', 'out', 1);
    brain.step(0.1);
    assert.strictEqual(brain.getOutput('target', 'in'), 1, 'signal did not cross lobes in one step');
}

export function steppingIsDeterministic() {
    const build = () => {
        const brain = new Brain();
        for (const name of ['a', 'b', 'c']) {
            const l = lobe(name);
            for (const id of ['x', 'y', 'z']) l.addNeuron(neuron(id, { activation: ACT_TANH }));
            l.connect('x', 'y', 0.7, true);
            l.connect('y', 'z', -0.3, true);
            brain.addLobe(l);
        }
        brain.connect('a', 'z', 'b', 'x', 0.5, true);
        brain.connect('b', 'z', 'c', 'x', 0.5, true);
        brain.connect('c', 'z', 'a', 'x', 0.25, true);
        return brain;
    };

    const snapshot = (brain) => Object.keys(brain.lobes).sort().flatMap((n) =>
        Object.keys(brain.lobes[n].neurons).sort().map((id) => brain.lobes[n].neurons[id].activationVal));

    const first = build();
    const second = build();
    for (let i = 0; i < 50; i++) {
        first.setInput('a', 'x', 0.3);
        second.setInput('a', 'x', 0.3);
        first.step(0.1);
        second.step(0.1);
    }
    assert.deepStrictEqual(snapshot(first), snapshot(second));
}

export function aSynapseToAMissingNeuronAddsNoPhantomToTheOrder() {
    const l = lobe('L');
    l.addNeuron(neuron('real'));
    l.addSynapse(new Synapse({ id: 's', from: 'ghost', to: 'real', fromLobe: 'L', toLobe: 'L', weight: 1 }));
    assert.deepStrictEqual(l.updateOrder, ['real']);
}

export function connectingTheSamePairTwiceKeepsBothSynapses() {
    const l = chain();
    const first = l.connect('a', 'b', 0.5);
    const second = l.connect('a', 'b', 0.9);
    assert.notStrictEqual(first.id, second.id, 'the second connect replaced the first');
    assert.strictEqual(l.getSynapse(first.id).weight, 0.5);
}

export function intraLobeSynapsesAreFiledOnTheirLobe() {
    const brain = new Brain();
    const l = lobe('L');
    l.addNeuron(neuron('a'));
    l.addNeuron(neuron('b'));
    brain.addLobe(l);

    // No attribution given: the brain has to work out where it belongs.
    brain.addSynapse(new Synapse({ id: 's1', from: 'a', to: 'b', weight: 1 }));

    assert.ok(l.getSynapse('s1'), 'synapse should have been filed on the lobe');
    assert.strictEqual(brain.getSynapse('s1'), null, 'and not left at brain level');
    assert.strictEqual(l.getSynapse('s1').fromLobe, 'L', 'attribution should be filled in');
}

export function anAmbiguousNeuronNameIsNotGuessedAt() {
    const brain = new Brain();
    for (const name of ['one', 'two']) {
        const l = lobe(name);
        l.addNeuron(neuron('shared'));
        brain.addLobe(l);
    }
    assert.strictEqual(brain.lobeOwningNeuron('shared'), null);
    assert.strictEqual(brain.lobeOwningNeuron('missing'), null);
}

export function lobeOrderPutsSourcesBeforeTargets() {
    const brain = new Brain();
    for (const name of ['z', 'm', 'a']) {
        const l = lobe(name);
        l.addNeuron(neuron('n'));
        brain.addLobe(l);
    }
    brain.connect('z', 'n', 'm', 'n', 1);
    brain.connect('m', 'n', 'a', 'n', 1);

    assert.deepStrictEqual(brain.updateOrder, ['z', 'm', 'a']);
}

export function aBrainWithNoSynapsesStillStepsEveryLobe() {
    const brain = new Brain();
    for (const name of ['solo', 'other']) {
        const l = lobe(name);
        l.addNeuron(neuron('n'));
        brain.addLobe(l);
    }
    brain.setInput('solo', 'n', 0.5);
    brain.step(0.1);
    assert.strictEqual(brain.getOutput('solo', 'n'), 0.5);
}

export function reinforcementCreatesModulatorsOnDemand() {
    const brain = new Brain();
    brain.reinforce('dopamine', 1);
    assert.strictEqual(brain.modulators.dopamine.level, 1);

    // Levels never go negative, or punishment would invert into reward.
    brain.reinforce('dopamine', -5);
    assert.strictEqual(brain.modulators.dopamine.level, 0);
}

export function modulatorsDecayExponentially() {
    const brain = new Brain();
    brain.reinforce('dopamine', 1);
    brain.modulators.dopamine.decayRate = 3;

    // The old linear form diverged above rate*dt == 2: 1 -> -2 -> 4 -> -8.
    for (let i = 0; i < 10; i++) brain.step(1.0);
    assert.ok(brain.modulators.dopamine.level >= 0, 'level went negative');
    assert.ok(brain.modulators.dopamine.level < 0.001, 'level should have decayed away');
}
