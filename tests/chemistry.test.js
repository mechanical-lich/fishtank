import assert from 'node:assert';
import { Brain } from '../src/brain/brain.js';
import { Lobe } from '../src/brain/lobe.js';
import { Neuron } from '../src/brain/neuron.js';
import { Neuroemitter } from '../src/brain/neuroemitter.js';
import {
    ChemicalReceptor, EXCITATORY, INHIBITORY, TARGET_NEURON, TARGET_MODULATOR,
} from '../src/brain/receptor.js';
import { Modulator } from '../src/brain/modulator.js';

const DT = 0.1;

export function aReceptorCannotTakeMoreThanThePoolHolds() {
    // An uptake rate of 5 against a pool of 1 used to deliver 5 while removing
    // 1 — matter from nothing.
    const r = new ChemicalReceptor({ chemicalName: 'dopamine', uptakeRate: 50, target: 'n' });
    const { output, consumed } = r.getOutput({ dopamine: 1 }, DT);
    assert.ok(consumed <= 1, `consumed ${consumed} from a pool of 1`);
    assert.strictEqual(output, consumed, 'unnormalized output is the uptake');
}

export function aReceptorBelowItsThresholdDoesNothing() {
    const r = new ChemicalReceptor({ chemicalName: 'dopamine', uptakeRate: 1, target: 'n', threshold: 0.5 });
    assert.deepStrictEqual(r.getOutput({ dopamine: 0.2 }, DT), { output: 0, consumed: 0 });
    assert.deepStrictEqual(r.getOutput({}, DT), { output: 0, consumed: 0 });
}

export function anInhibitoryReceptorProducesNegativeOutput() {
    const r = new ChemicalReceptor({
        chemicalName: 'serotonin', uptakeRate: 1, target: 'n', receptorType: INHIBITORY,
    });
    assert.ok(r.getOutput({ serotonin: 1 }, DT).output < 0);
    assert.ok(r.getOutput({ serotonin: 1 }, DT).consumed > 0, 'consumption stays positive');
}

export function normalizedOutputIsALevelForNeuronsAndARateForModulators() {
    // A neuron's externalInput is consumed every compute, so it wants a level.
    // dt-scaling there capped the signal at dt itself — at dt 0.1 a saturated
    // receptor delivered 0.1 to a neuron whose peers all run 0..1.
    const shared = {
        chemicalName: 'dopamine', uptakeRate: 1,
        outputNormalizationMin: 0, outputNormalizationMax: 1,
    };
    const toNeuron = new ChemicalReceptor({ ...shared, target: 'n', targetType: TARGET_NEURON });
    const toModulator = new ChemicalReceptor({ ...shared, target: 'm', targetType: TARGET_MODULATOR });

    assert.strictEqual(toNeuron.getOutput({ dopamine: 1 }, DT).output, 1, 'a neuron wants the level');
    assert.ok(Math.abs(toModulator.getOutput({ dopamine: 1 }, DT).output - DT) < 1e-12,
        'a modulator wants a rate');
}

export function receptorsOnlyDrainThePoolWhenTheyFindTheirTarget() {
    const l = new Lobe({ name: 'L' });
    l.addNeuron(new Neuron({ id: 'real' }));
    l.addReceptor('dopamine', 1, 'imaginary', TARGET_NEURON, EXCITATORY);

    const chemicals = { dopamine: 1 };
    l.updateChemicalReceptors(DT, chemicals);
    assert.strictEqual(chemicals.dopamine, 1, 'a receptor with no target should consume nothing');
}

export function receptorsDeliverToNeuronsAndModulators() {
    const l = new Lobe({ name: 'L', modulators: { dopamine: new Modulator({ name: 'dopamine' }) } });
    l.addNeuron(new Neuron({ id: 'n' }));
    l.addReceptor('acetylcholine', 1, 'n', TARGET_NEURON, EXCITATORY);
    l.addReceptor('acetylcholine', 1, 'dopamine', TARGET_MODULATOR, EXCITATORY);

    const chemicals = { acetylcholine: 1 };
    l.updateChemicalReceptors(DT, chemicals);

    assert.ok(l.getNeuron('n').externalInput > 0, 'the neuron should have been driven');
    assert.ok(l.modulators.dopamine.level > 0, 'the modulator should have been raised');
    assert.ok(chemicals.acetylcholine < 1, 'and the pool drained');
}

export function chemistryIsAppliedInAStableOrder() {
    // Receptors consume from a shared pool, so whoever runs first gets it.
    // Unordered iteration made which lobe won vary run to run.
    const build = () => {
        const brain = new Brain();
        for (const name of ['attention', 'decision']) {
            const l = new Lobe({ name });
            l.addNeuron(new Neuron({ id: 'n' }));
            l.addReceptor('dopamine', 5, 'n', TARGET_NEURON, EXCITATORY);
            brain.addLobe(l);
        }
        return brain;
    };

    const readings = [];
    for (let run = 0; run < 5; run++) {
        const brain = build();
        brain.applyChemistry({ dopamine: 1 }, DT);
        readings.push([
            brain.getLobe('attention').getNeuron('n').externalInput,
            brain.getLobe('decision').getNeuron('n').externalInput,
        ]);
    }
    for (const reading of readings) assert.deepStrictEqual(reading, readings[0]);
}

export function brainLevelReceptorsCanTargetAQualifiedNeuron() {
    const brain = new Brain();
    const l = new Lobe({ name: 'sensory' });
    l.addNeuron(new Neuron({ id: 'alarm' }));
    brain.addLobe(l);
    brain.addReceptor('serotonin', 1, 'sensory.alarm', TARGET_NEURON, EXCITATORY);

    const chemicals = { serotonin: 1 };
    brain.applyChemistry(chemicals, DT);
    assert.ok(l.getNeuron('alarm').externalInput > 0, 'qualified target should resolve');
    assert.ok(chemicals.serotonin < 1);
}

export function anEmitterOnlyFiresAboveItsThreshold() {
    const e = new Neuroemitter({ id: 'e', chemicalName: 'dopamine', emissionRate: 1, threshold: 0.5 });

    e.receiveInput(0.2);
    assert.strictEqual(e.step(DT), 0, 'below threshold should emit nothing');

    e.receiveInput(1);
    assert.ok(e.step(DT) > 0, 'above threshold should emit');
}

export function anEmitterResetsItsChargeAfterStepping() {
    const e = new Neuroemitter({ id: 'e', chemicalName: 'dopamine', emissionRate: 1, threshold: 0 });
    e.receiveInput(1);
    e.step(DT);
    assert.strictEqual(e.accumulatedActivation, 0);
    assert.strictEqual(e.step(DT), 0, 'a spent emitter should emit nothing');
}

export function emittersFeedTheChemistryPool() {
    const l = new Lobe({ name: 'L' });
    l.addNeuron(new Neuron({ id: 'src' }));
    l.addEmitter('reward', 'dopamine', 1, 0);
    l.connect('src', 'reward', 1);

    l.setNeuronInput('src', 1);
    l.step(DT, 1);

    const chemicals = {};
    l.updateNeuroemitters(DT, chemicals);
    assert.ok(chemicals.dopamine > 0, 'neural activity should have produced dopamine');
}

export function aModulatorLevelNeverGoesNegative() {
    // Plasticity multiplies levels by a learning rate and applies a fixed sign,
    // so a negative level would turn punishment into reward.
    const l = new Lobe({ name: 'L', modulators: { dopamine: new Modulator({ name: 'dopamine', level: 0.1 }) } });
    l.addReceptor('serotonin', 1, 'dopamine', TARGET_MODULATOR, INHIBITORY);

    for (let i = 0; i < 20; i++) l.updateChemicalReceptors(DT, { serotonin: 1 });
    assert.ok(l.modulators.dopamine.level >= 0, `level went to ${l.modulators.dopamine.level}`);
}
