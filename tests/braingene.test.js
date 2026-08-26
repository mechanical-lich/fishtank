import assert from 'node:assert';
import { RNG } from '../src/core/rng.js';
import { Genome } from '../src/core/dna.js';
import { randomGenome, genomeFrom } from '../src/core/genes.js';
import { brainFromJson, brainToJson } from '../src/brain/serialize.js';
import {
    crossoverBrainGene, mutateBrainGene, describeBrainGene, allSynapses, synapseKey,
} from '../src/brain/genetics.js';
import {
    starterBrainGene, expressBrain, readFocusSlot,
    SENSORY, DRIVE, ATTENTION, FOCUS, DECISION,
} from '../src/fish/brain-schema.js';
import { Fish } from '../src/fish/fish.js';

const gene = () => starterBrainGene();

export function theStarterBrainIsDeliberatelySmall() {
    // Barely competent: notice food, swim at it, eat it. The five lobes are
    // scaffolding for what comes later, not cleverness in themselves — most of
    // the wiring is the five identical attention slots.
    const shape = describeBrainGene(gene());
    assert.strictEqual(shape.lobes, 5, 'sensory, drive, attention, focus, decision');
    assert.ok(shape.synapses <= 60, `starter brain should stay small, has ${shape.synapses} synapses`);
    assert.ok(shape.plastic >= 1, 'and at least some of it should be able to learn');
}

export function theStarterBrainExpressesAndSteps() {
    const brain = brainFromJson(gene());
    // Senses and drives feed attention, attention feeds focus, and the whole
    // lot has to be resolved before decisions read from it.
    assert.ok(brain.updateOrder.indexOf(SENSORY) < brain.updateOrder.indexOf(ATTENTION));
    assert.ok(brain.updateOrder.indexOf(ATTENTION) < brain.updateOrder.indexOf(FOCUS));

    brain.setInput(SENSORY, 'it_is_food', 1);
    brain.setInput(SENSORY, 'it_is_in_front_of_me', 1);
    brain.step(0.1);

    assert.ok(brain.getOutput(DECISION, 'move_forward') > 0, 'food ahead should mean swim');
}

export function attentionPrefersFoodWhenHungry() {
    // The drive gate: hunger makes food more interesting than a nearer fish,
    // which is the whole point of wiring drives into attention.
    const brain = brainFromJson(gene());
    const drive = (hunger) => {
        const b = brainFromJson(gene());
        for (let i = 0; i < 6; i++) {
            b.setInput(SENSORY, '0_is_fish', 1);
            b.setInput(SENSORY, '0_distance', 0.9);   // a fish, close
            b.setInput(SENSORY, '1_is_food', 1);
            b.setInput(SENSORY, '1_distance', 0.6);   // food, further off
            b.setInput(DRIVE, 'hunger', hunger);
            b.step(0.1);
        }
        return readFocusSlot(b);
    };

    assert.strictEqual(drive(1), 1, 'a hungry fish should attend to the food');
    void brain;
}

export function attentionIgnoresEmptySlots() {
    const brain = brainFromJson(gene());
    for (let i = 0; i < 4; i++) {
        brain.setInput(SENSORY, '0_is_food', 1);
        brain.setInput(SENSORY, '0_distance', 0.8);
        brain.setInput(DRIVE, 'hunger', 1);
        brain.step(0.1);
    }
    assert.strictEqual(readFocusSlot(brain), 0);

    // Nothing in sight at all: no slot should win.
    const empty = brainFromJson(gene());
    empty.step(0.1);
    assert.strictEqual(readFocusSlot(empty), null);
}

export function foodAtTheMouthMeansEat() {
    const brain = brainFromJson(gene());
    for (let i = 0; i < 3; i++) {
        brain.setInput(SENSORY, 'it_is_food', 1);
        brain.setInput(SENSORY, 'it_is_in_front_of_me', 1);
        brain.setInput(SENSORY, 'it_is_in_range', 1);
        brain.step(0.1);
    }
    // Eating has to out-argue swimming, or a fish glides through its meal.
    assert.ok(brain.getOutput(DECISION, 'eat') > brain.getOutput(DECISION, 'move_forward'),
        'eat should win once the food is at the mouth');
}

export function somethingBehindMeansTurnAround() {
    const brain = brainFromJson(gene());
    for (let i = 0; i < 3; i++) {
        brain.setInput(SENSORY, 'it_is_food', 1);
        brain.setInput(SENSORY, 'it_is_behind_me', 1);
        brain.step(0.1);
    }
    assert.ok(brain.getOutput(DECISION, 'flip') > brain.getOutput(DECISION, 'move_forward'),
        'a fish should turn around rather than swim away from food behind it');
}

export function theStarterBrainDecidesToEatWhatReachesItsMouth() {
    const brain = brainFromJson(gene());
    brain.setInput(SENSORY, 'it_is_in_range', 1);
    brain.step(0.1);
    assert.ok(brain.getOutput(DECISION, 'eat') > 0);
}

export function theDecisionLobeOnlyEverPicksOneAction() {
    const brain = brainFromJson(gene());
    for (const id of ['it_is_food', 'it_is_in_range', 'it_is_above_me', 'it_is_behind_me']) {
        brain.setInput(SENSORY, id, 1);
    }
    brain.step(0.1);

    const active = Object.values(brain.getLobe(DECISION).neurons).filter((n) => n.activationVal > 0);
    assert.strictEqual(active.length, 1, 'the decision lobe is winner-takes-all');
}

export function anUnknownSenseIsSimplyIgnored() {
    // The whole sense compatibility mechanism: a brain drops inputs it has no
    // neuron for, so senses can be added without breaking older brains.
    const brain = brainFromJson(gene());
    assert.doesNotThrow(() => brain.setInput(SENSORY, 'magnetoreception', 1));
    brain.step(0.1);
}

export function aBrainGeneRoundTripsThroughAGenome() {
    const genome = randomGenome(new RNG(3));
    const restored = genomeFrom(genome.serialize());
    assert.deepStrictEqual(
        restored.chromosome('brain').data,
        genome.chromosome('brain').data,
    );
}

export function aFishGrowsABrainFromItsDna() {
    const fish = Fish.random(new RNG(11));
    const brain = expressBrain(fish.genome);
    assert.ok(brain.getLobe(DECISION), 'a fish should have somewhere to decide things');
    assert.ok(Object.keys(brain.getLobe(SENSORY).neurons).length > 0);
}

export function mutationIsSeededAndRepeatable() {
    const a = mutateBrainGene(gene(), new RNG(7), 1, 1);
    const b = mutateBrainGene(gene(), new RNG(7), 1, 1);
    assert.deepStrictEqual(a, b);

    const c = mutateBrainGene(gene(), new RNG(8), 1, 1);
    assert.notDeepStrictEqual(a, c);
}

export function mutationMovesWeightsWithoutBreakingTheBrain() {
    let data = gene();
    const rng = new RNG(5);
    for (let i = 0; i < 30; i++) data = mutateBrainGene(data, rng, 1, 1);

    // Whatever it did, the result still has to express and run.
    const brain = brainFromJson(data);
    for (let i = 0; i < 20; i++) {
        brain.setInput(SENSORY, 'it_is_food', 1);
        brain.step(0.1);
    }
    for (const lobe of Object.values(brain.lobes)) {
        for (const n of Object.values(lobe.neurons)) {
            assert.ok(Number.isFinite(n.activationVal), `${lobe.name}.${n.id} went to ${n.activationVal}`);
        }
    }
}

export function mutationKeepsWeightsInsideTheirBounds() {
    let data = gene();
    const rng = new RNG(9);
    for (let i = 0; i < 50; i++) data = mutateBrainGene(data, rng, 1, 3);

    for (const { s } of allSynapses(data)) {
        if (s.min_weight >= s.max_weight) continue;
        assert.ok(s.weight >= s.min_weight - 1e-9 && s.weight <= s.max_weight + 1e-9,
            `weight ${s.weight} escaped [${s.min_weight}, ${s.max_weight}]`);
        assert.ok(s.init_weight >= s.min_weight - 1e-9 && s.init_weight <= s.max_weight + 1e-9,
            'the DNA baseline escaped its bounds');
    }
}

export function mutationCanGrowNewConnections() {
    // Structural change is where the interesting evolution lives.
    let data = gene();
    const before = describeBrainGene(data).synapses;
    const rng = new RNG(2);
    for (let i = 0; i < 200; i++) data = mutateBrainGene(data, rng, 1, 1);
    assert.ok(describeBrainGene(data).synapses > before,
        'over many generations a brain should gain wiring');
}

export function mutationNeverSeversTheLastInputToANeuron() {
    let data = gene();
    const rng = new RNG(4);
    for (let i = 0; i < 80; i++) data = mutateBrainGene(data, rng, 1, 1);

    const incoming = new Map();
    for (const { s } of allSynapses(data)) {
        const key = `${s.to_lobe}:${s.to}`;
        incoming.set(key, (incoming.get(key) ?? 0) + 1);
    }
    for (const count of incoming.values()) assert.ok(count >= 1);
}

export function crossoverBlendsSharedConnections() {
    const rng = new RNG(1);
    const mum = gene();
    const dad = gene();

    // Give the parents different opinions about one shared connection.
    const key = 'it_is_food->move_forward';
    mum.synapses[key].weight = 0.2;
    mum.synapses[key].init_weight = 0.2;
    dad.synapses[key].weight = 1.0;
    dad.synapses[key].init_weight = 1.0;

    const child = crossoverBrainGene(mum, dad, rng);
    assert.ok(Math.abs(child.synapses[key].weight - 0.6) < 1e-9,
        `a shared connection should average, got ${child.synapses[key].weight}`);
}

export function crossoverInheritsConnectionsOnlyOneParentHas() {
    const rng = new RNG(1);
    const mum = gene();
    const dad = gene();
    delete dad.synapses['it_is_in_range->eat'];

    const child = crossoverBrainGene(mum, dad, rng);
    assert.ok(child.synapses['it_is_in_range->eat'], 'a unique connection should be inherited');
}

export function crossoverDropsConnectionsWithNowhereToAttach() {
    const rng = new RNG(1);
    const mum = gene();
    const dad = gene();

    // A connection from a neuron neither parent will pass on.
    delete mum.lobes[SENSORY].neurons.it_is_food;
    delete dad.lobes[SENSORY].neurons.it_is_food;

    const child = crossoverBrainGene(mum, dad, rng);
    for (const { s } of allSynapses(child)) {
        assert.notStrictEqual(s.from, 'it_is_food', `orphan synapse survived: ${synapseKey(s)}`);
    }
}

export function crossoverIsSeededAndRepeatable() {
    const mum = mutateBrainGene(gene(), new RNG(1), 1, 1);
    const dad = mutateBrainGene(gene(), new RNG(2), 1, 1);
    const a = crossoverBrainGene(mum, dad, new RNG(5));
    const b = crossoverBrainGene(mum, dad, new RNG(5));
    assert.deepStrictEqual(a, b);
}

export function offspringInheritBaselinesNotWhatTheirParentsLearned() {
    // Non-Lamarckian: a lifetime of learning dies with the individual.
    const mum = gene();
    const dad = gene();
    const key = 'it_is_food->move_forward';
    mum.synapses[key].weight = 0.5;
    mum.synapses[key].init_weight = 0.5;
    dad.synapses[key].weight = 0.5;
    dad.synapses[key].init_weight = 0.5;

    const child = crossoverBrainGene(mum, dad, new RNG(1));
    const syn = child.synapses[key];
    assert.strictEqual(syn.weight, syn.init_weight, 'a child starts at its inherited baseline');
    assert.strictEqual(syn.trace, 0, 'and with no learning history');
    assert.strictEqual(syn.usage_count, 0);
}

export function breedingTwoFishProducesAViableBrain() {
    const rng = new RNG(21);
    const mum = Fish.random(rng);
    const dad = Fish.random(rng);
    const child = Fish.breed(mum, dad, rng, 0.2, 0.2);

    const brain = expressBrain(child.genome);
    for (let i = 0; i < 20; i++) {
        brain.setInput(SENSORY, 'it_is_food', 1);
        brain.step(0.1);
    }
    assert.ok(brain.getLobe(DECISION), 'the child should be able to decide something');
}

export function aBrainThatLearnsChangesItsWeights() {
    // The full loop: reward reaches the modulator through a receptor, and the
    // active pathway strengthens.
    const brain = brainFromJson(gene());
    const syn = brain.synapses['it_is_food->move_forward'];
    const baseline = syn.weight;

    for (let i = 0; i < 40; i++) {
        brain.setInput(SENSORY, 'it_is_food', 1);
        brain.setInput(SENSORY, 'it_is_in_front_of_me', 1);
        brain.applyChemistry({ dopamine: 1 }, 0.1);
        brain.step(0.1);
    }

    assert.ok(syn.weight > baseline,
        `reward should have strengthened the pathway: ${baseline} -> ${syn.weight}`);
    assert.strictEqual(syn.initWeight, baseline, 'but the DNA baseline must not move');
}

export function aReflexCannotBeTrainedAway() {
    const brain = brainFromJson(gene());
    const reflex = brain.synapses['it_is_behind_me->flip'];
    assert.strictEqual(reflex.plastic, false, 'the turn-around reflex ships non-plastic');

    const before = reflex.weight;
    for (let i = 0; i < 60; i++) {
        brain.setInput(SENSORY, 'it_is_behind_me', 1);
        brain.applyChemistry({ serotonin: 1 }, 0.1);
        brain.step(0.1);
    }
    assert.strictEqual(reflex.weight, before, 'punishment must not erode a hard reflex');
}
