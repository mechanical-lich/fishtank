import assert from 'node:assert';
import { Neuron, ACT_LINEAR, ACT_SIGMOID, ACT_TANH, applyActivation } from '../src/brain/neuron.js';

const DT = 0.1;
const fire = (n, sum, { dt = DT, persists = false, decay = 0 } = {}) => n.compute(sum, dt, persists, decay);

export function activationFunctions() {
    assert.strictEqual(applyActivation(ACT_LINEAR, 2.5), 2.5);
    assert.ok(Math.abs(applyActivation(ACT_SIGMOID, 0) - 0.5) < 1e-12);
    assert.strictEqual(applyActivation(ACT_TANH, 0), 0);
    assert.ok(applyActivation(ACT_TANH, 10) < 1);
}

export function biasIsAddedBeforeActivation() {
    const n = new Neuron({ id: 'n', bias: 0.5 });
    assert.strictEqual(fire(n, 0.25), 0.75);
}

export function andGateNeedsBothInputs() {
    // Two weight-1 inputs and a bias of -1 is an AND.
    const and = new Neuron({ id: 'and', bias: -1 });
    assert.strictEqual(fire(and, 2), 1, 'both inputs should fire it');
    assert.strictEqual(fire(and, 1), 0, 'one input should not');
    assert.strictEqual(fire(and, 0), 0, 'neither should not');
}

export function notGateInvertsItsInput() {
    // Bias +1 with a negative incoming weight is a NOT.
    const not = new Neuron({ id: 'not', bias: 1 });
    assert.strictEqual(fire(not, -1), 0, 'an active input should silence it');
    assert.strictEqual(fire(not, 0), 1, 'no input should fire it');
}

export function subThresholdSumsRectifyToZero() {
    // If a sub-threshold sum went negative instead of to 0, every gate inverts.
    const n = new Neuron({ id: 'n', bias: -1 });
    assert.strictEqual(fire(n, 0), 0);
    assert.strictEqual(fire(n, -5), 0);
}

export function aNegativeMinOptsIntoSignedActivation() {
    const n = new Neuron({ id: 'n', min: -2 });
    assert.strictEqual(fire(n, -1), -1, 'inhibition should invert, not merely cancel');
    assert.strictEqual(fire(n, -5), -2, 'and clamp at min');
}

export function maxClampsOnlyWhenSet() {
    const unclamped = new Neuron({ id: 'a' });
    assert.strictEqual(fire(unclamped, 50), 50, 'max of 0 means unset, not a clamp at zero');

    const clamped = new Neuron({ id: 'b', max: 1.5 });
    assert.strictEqual(fire(clamped, 50), 1.5);
}

export function thresholdGatesOnMagnitude() {
    // It suppresses weak signals of either sign, rather than discarding every
    // negative one.
    const n = new Neuron({ id: 'n', threshold: 0.5, min: -1 });
    assert.strictEqual(fire(n, 0.4), 0);
    assert.strictEqual(fire(n, -0.4), 0);
    assert.strictEqual(fire(n, 0.6), 0.6);
    assert.strictEqual(fire(n, -0.6), -0.6);
}

export function aStatelessNeuronForgetsImmediately() {
    const n = new Neuron({ id: 'n' });
    fire(n, 1);
    assert.strictEqual(fire(n, 0), 0);
}

export function aCapacitorAccumulatesChargeOverTime() {
    const n = new Neuron({ id: 'n', capacitor: true });
    const first = fire(n, 1);
    const second = fire(n, 1);
    assert.ok(second > first, 'charge should build');
    // Scaled by dt: a second of charge at 1.0 approaches 1, not 10 frames' worth.
    assert.ok(Math.abs(second - 0.2) < 1e-9, `expected ~0.2 after two 0.1s ticks, got ${second}`);
}

export function aCapacitorLeaksWhenTheInputStops() {
    const n = new Neuron({ id: 'n', capacitor: true });
    for (let i = 0; i < 10; i++) fire(n, 1, { decay: 0 });
    const charged = n.activationVal;
    for (let i = 0; i < 10; i++) fire(n, 0, { decay: 2 });
    assert.ok(n.activationVal < charged, 'a leaky capacitor should discharge');
}

export function aPersistingNeuronRisesInstantlyAndFallsSlowly() {
    const n = new Neuron({ id: 'n' });

    // Rising: takes the stronger signal immediately, from the very first tick.
    assert.strictEqual(fire(n, 0.8, { persists: true, decay: 0.05 }), 0.8);

    // Falling: relaxes toward the weaker signal rather than snapping to it.
    const after = fire(n, 0.2, { persists: true, decay: 0.05 });
    assert.ok(after > 0.2 && after < 0.8, `should be relaxing, got ${after}`);
}

export function aPersistingNeuronDoesReachItsLowerInput() {
    // The pre-rewrite code could only ratchet up and decay toward zero, so it
    // could never follow its input down to a lower non-zero value.
    const n = new Neuron({ id: 'n' });
    fire(n, 0.9, { persists: true, decay: 2 });
    for (let i = 0; i < 200; i++) fire(n, 0.3, { persists: true, decay: 2 });
    assert.ok(Math.abs(n.activationVal - 0.3) < 1e-6, `settled at ${n.activationVal}, expected 0.3`);
}

export function aPersistingNeuronRespondsToStrongInhibitionPromptly() {
    // Compared by magnitude, so a signed neuron reacts to inhibition as fast as
    // to excitation.
    const n = new Neuron({ id: 'n', min: -1 });
    fire(n, 0.2, { persists: true, decay: 0.05 });
    assert.strictEqual(fire(n, -0.9, { persists: true, decay: 0.05 }), -0.9);
}

export function aNeuronsOwnDecayRateReplacesItsLobes() {
    // The lobe's rate is a default, not an extra decay stacked on top.
    const slow = new Neuron({ id: 'slow', decayRate: 0.005 });
    assert.strictEqual(slow.effectiveDecayRate(0.05), 0.005, 'the neuron should win');

    const unset = new Neuron({ id: 'unset' });
    assert.strictEqual(unset.effectiveDecayRate(0.05), 0.05, 'an unset neuron should take the lobe rate');
}

export function externalInputIsAddedThenCleared() {
    const n = new Neuron({ id: 'n' });
    n.externalInput = 0.5;
    assert.strictEqual(fire(n, 0.25), 0.75);
    assert.strictEqual(n.externalInput, 0, 'external input must be consumed');
    assert.strictEqual(fire(n, 0.25), 0.25);
}
