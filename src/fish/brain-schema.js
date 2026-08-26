// The "brain" chromosome.
//
// The starter brain stays deliberately small: enough to notice food, swim at
// it and eat it, with plenty left for evolution to discover. It is built from
// five lobes, because that layout is the scaffolding everything later hangs
// off — mating, fleeing and the rest all need something to attend to and some
// drive that makes it matter.
//
//   sensory  -> what the eyes report, one set of inputs per attention slot
//   drive    -> what the body wants (hunger now; more to come)
//   attention-> how interesting each slot is, drives included
//   focus    -> winner-takes-all over that: the winner becomes "it"
//   decision -> winner-takes-all over actions
//
// Only the focused object gets spatial senses (`it_is_in_front_of_me` and so
// on), which is why attention has to be resolved before a fish can steer.

import { defineChromosome } from '../core/genes.js';
import { brainFromJson } from '../brain/serialize.js';
import { crossoverBrainGene, mutateBrainGene } from '../brain/genetics.js';
import { ATTENTION_SLOTS } from '../sim/senses.js';

export const SENSORY = 'sensory';
export const DRIVE = 'drive';
export const ATTENTION = 'attention';
export const FOCUS = 'focus';
export const DECISION = 'decision';

export { ATTENTION_SLOTS };

/** Per-slot sense inputs, named as docs/fish_senses.md has them. */
export const slotSenses = (i) => [`${i}_is_food`, `${i}_is_fish`, `${i}_distance`];

/** Senses about whichever object is currently in focus. */
export const IT_SENSES = [
    'it_is_food', 'it_is_fish',
    'it_is_in_front_of_me', 'it_is_behind_me',
    'it_is_above_me', 'it_is_below_me',
    'it_is_in_range', 'it_distance',
];

/** Drives: what the body wants. Real values arrive with digestion. */
export const DRIVE_NEURONS = ['hunger'];

/** Everything the sensory lobe has a neuron for. */
export const SENSE_NEURONS = [
    ...Array.from({ length: ATTENTION_SLOTS }, (_, i) => slotSenses(i)).flat(),
    ...IT_SENSES,
    // The vertical terrain senses exist and are reported, but nothing is wired
    // to them yet: a reflex that inflates on "floor below" drives the bladder to
    // its stops and makes fish yo-yo, which measured worse than leaving them be.
    'blocked_front', 'blocked_above', 'blocked_below',
];

/** Every input a lab can drive by hand, drives included. */
export const ALL_INPUT_NEURONS = [...DRIVE_NEURONS, ...SENSE_NEURONS];

/**
 * The actions a brain can decide on, from docs/fish_actions.md, in a stable
 * order. `idle` is explicit rather than letting "no winner" mean anything.
 */
export const DECISION_NEURONS = [
    'idle', 'tilt_up', 'tilt_down', 'move_forward', 'move_backward',
    'brake', 'flip_left', 'flip_right', 'flip', 'eat', 'bite',
];

/** Actions that turn the body and must not outlive the reason for turning. */
const FLIP_DECISIONS = ['flip', 'flip_left', 'flip_right'];

/** Only meaningful for a fish that has the organ. */
export const BLADDER_DECISIONS = ['float_up', 'sink'];

/** Maps a decision neuron name onto the action name the body understands. */
export const DECISION_TO_ACTION = {
    idle: null,
    tilt_up: 'tiltUp',
    tilt_down: 'tiltDown',
    move_forward: 'moveForward',
    move_backward: 'moveBackward',
    brake: 'brake',
    flip_left: 'flipLeft',
    flip_right: 'flipRight',
    flip: 'flip',
    eat: 'eat',
    bite: 'bite',
    float_up: 'floatUp',
    sink: 'sink',
};

const neuron = (id, extra = {}) => ({
    id, bias: 0, activation: 0, activation_val: 0, external_lobe_input: 0,
    learning_rate: 0, decay_rate: 0, max_value: 0, min_value: 0, threshold: 0,
    ...extra,
});

const synapse = (fromLobe, from, toLobe, to, weight, plastic = true) => ({
    id: `${from}->${to}`,
    from, to,
    from_lobe: fromLobe, to_lobe: toLobe,
    weight, init_weight: weight, plastic,
    trace: 0, min_weight: -2, max_weight: 2, min_decay_frac: 0.1,
    last_used: 0, usage_count: 0,
});

const plasticity = () => ({
    trace_decay: 1.0,
    reward_learning_rate: 10.0,
    punish_learning_rate: 15.0,
    inactivity_decay: 0.00001,
});

const lobe = (name, neurons, extra = {}) => ({
    name,
    neurons,
    synapses: {},
    modulators: {},
    persists: false,
    decay_rate: 0,
    chemical_receptors: [],
    neuroemitters: {},
    plasticity_config: plasticity(),
    ...extra,
});

const asMap = (list) => Object.fromEntries(list.map((n) => [n.id, n]));

/**
 * How interesting each slot is.
 *
 * Two neurons per slot. `hungry_food_<i>` is a soft AND — two unit inputs
 * against a bias of -1, so it only speaks up when the slot holds food *and*
 * the fish is hungry. That gate is what lets a drive make one kind of object
 * more interesting than another, rather than raising every slot equally. The
 * same shape will serve mating and fleeing later.
 */
function attentionWiring() {
    const neurons = [];
    const synapses = [];

    for (let i = 0; i < ATTENTION_SLOTS; i++) {
        // Positions are absolute, in the same space as the lobe boxes — the
        // editor lays neurons out on one canvas, not inside each lobe.
        neurons.push(neuron(`hungry_food_${i}`, { bias: -1, x: 300, y: 60 + i * 58 }));
        neurons.push(neuron(`attend_${i}`, { x: 480, y: 74 + i * 58 }));

        // The gate: food AND hunger.
        synapses.push(synapse(SENSORY, `${i}_is_food`, ATTENTION, `hungry_food_${i}`, 1.0, false));
        synapses.push(synapse(DRIVE, 'hunger', ATTENTION, `hungry_food_${i}`, 1.0, false));

        // What makes a slot worth attending to.
        synapses.push(synapse(ATTENTION, `hungry_food_${i}`, ATTENTION, `attend_${i}`, 0.9));
        synapses.push(synapse(SENSORY, `${i}_distance`, ATTENTION, `attend_${i}`, 0.5));
        synapses.push(synapse(SENSORY, `${i}_is_food`, ATTENTION, `attend_${i}`, 0.3));
        // Other fish register faintly. Nothing acts on it yet; it is the hook
        // mating and fleeing will pull on.
        synapses.push(synapse(SENSORY, `${i}_is_fish`, ATTENTION, `attend_${i}`, 0.12));

        // And the winner of all that becomes "it".
        synapses.push(synapse(ATTENTION, `attend_${i}`, FOCUS, `focus_${i}`, 1.0, false));
    }
    return { neurons, synapses };
}

/**
 * Getting to the food and eating it, and nothing else.
 *
 * `eat` is an AND gate in its own right: it needs both a reachable thing and
 * that thing being food, so the bias sits below either input on its own. It
 * also has to out-argue `move_forward`, or a fish swims straight through its
 * dinner — the decision lobe only ever lets one action win.
 */
function decisionWiring(decisions) {
    const synapses = [
        // Swimming is driven by the target actually being ahead, not merely by
        // food existing somewhere. When `it_is_food` alone carried it, a fish
        // that spotted food *behind* itself still voted to swim forward hard
        // enough to out-argue turning around — and swam away from its dinner.
        synapse(SENSORY, 'it_is_in_front_of_me', DECISION, 'move_forward', 1.1),
        synapse(SENSORY, 'it_is_food', DECISION, 'move_forward', 0.25),

        // Aiming has to beat swimming while the fish is off target, and lose to
        // it once lined up; the decision lobe only lets one action win, so the
        // two take turns.
        synapse(SENSORY, 'it_is_above_me', DECISION, 'tilt_up', 1.8),
        synapse(SENSORY, 'it_is_below_me', DECISION, 'tilt_down', 1.8),

        // Turning around has to beat everything, or a fish never recovers from
        // overshooting. A reflex, and non-plastic so learning cannot lose it.
        synapse(SENSORY, 'it_is_behind_me', DECISION, 'flip', 1.5, false),

        // Eating is an AND: a reachable thing, and that thing being food. It
        // also has to out-argue swimming, or the fish glides through its meal.
        synapse(SENSORY, 'it_is_in_range', DECISION, 'eat', 1.8),
        synapse(SENSORY, 'it_is_food', DECISION, 'eat', 1.5),

    ];
    return synapses.filter((s) => decisions.includes(s.to));
}

/**
 * Build the starter brain gene.
 * @param {{withBladder?: boolean}} options
 */
export function starterBrainGene({ withBladder = true } = {}) {
    const decisions = withBladder
        ? [...DECISION_NEURONS, ...BLADDER_DECISIONS]
        : [...DECISION_NEURONS];

    const sensory = SENSE_NEURONS.map((id, i) => neuron(id, { x: 60, y: 50 + i * 26 }));
    const drives = DRIVE_NEURONS.map((id, i) => neuron(id, { x: 60, y: 760 + i * 30 }));

    const attention = attentionWiring();

    const focus = Array.from({ length: ATTENTION_SLOTS }, (_, i) =>
        neuron(`focus_${i}`, { x: 650, y: 74 + i * 58 }));

    const decisionNeurons = decisions.map((id, i) => neuron(id, {
        x: 860, y: 54 + i * 30,
        // A standing nudge to swim, so a brain with nothing to say still moves,
        // and eat's AND bias, which keeps it quiet unless both inputs are up.
        bias: id === 'move_forward' ? 0.15 : id === 'eat' ? -1.6 : id === 'idle' ? 0.05 : 0,
        // Turning around is a one-shot: it has to stop wanting it the instant
        // it is done. The lobe persists so that steady choices do not flicker,
        // but a lingering flip makes a fish spin on the spot — it turns, the
        // stale urge is still there a tick later, and it turns straight back.
        // A fast decay of its own lets this one neuron follow its input down.
        decay_rate: FLIP_DECISIONS.includes(id) ? 25 : 0,
    }));

    const gene = {
        lobes: {
            [SENSORY]: lobe(SENSORY, asMap(sensory),
                { x: 20, y: 20, width: 190, height: 50 + sensory.length * 26 }),
            [DRIVE]: lobe(DRIVE, asMap(drives),
                { x: 20, y: 730, width: 190, height: 50 + drives.length * 30 }),
            [ATTENTION]: lobe(ATTENTION, asMap(attention.neurons),
                { x: 250, y: 20, width: 320, height: 60 + ATTENTION_SLOTS * 58 }),
            [FOCUS]: lobe(FOCUS, asMap(focus),
                { x: 610, y: 20, width: 160, height: 60 + ATTENTION_SLOTS * 58,
                  winner_takes_all: true }),
            [DECISION]: lobe(DECISION, asMap(decisionNeurons), {
                x: 820, y: 20, width: 190, height: 50 + decisions.length * 30,
                // Decisions persist a little, so a fish does not flicker between
                // actions every tick.
                persists: true, decay_rate: 2.5, winner_takes_all: true,
            }),
        },
        synapses: {},
        modulators: {
            dopamine: { name: 'dopamine', level: 0, decay_rate: 0.5 },
            serotonin: { name: 'serotonin', level: 0, decay_rate: 0.3 },
        },
        // Without these the reward signal has nowhere to go: dopamine would sit
        // in the pool unabsorbed, every modulator would stay at zero, and no
        // plastic weight would ever move.
        chemical_receptors: [
            receptor('dopamine', 'dopamine'),
            receptor('serotonin', 'serotonin'),
        ],
        plasticity_config: plasticity(),
        tick: 0,
        format_version: 1,
    };

    for (const s of [...attention.synapses, ...decisionWiring(decisions)]) {
        file(gene, structuredClone(s));
    }
    return gene;
}

/** Intra-lobe synapses live on their lobe; cross-lobe ones at brain level. */
function file(gene, syn) {
    if (syn.from_lobe === syn.to_lobe) gene.lobes[syn.from_lobe].synapses[syn.id] = syn;
    else gene.synapses[syn.id] = syn;
}

/** Takes a chemical out of the pool and into the modulator of the same name. */
const receptor = (chemical, modulator) => ({
    chemical_name: chemical,
    uptake_rate: 0.8,
    receptor_type: 'excitatory',
    target: modulator,
    target_type: 'modulator',
    threshold: 0,
    output_normalization_min: 0,
    output_normalization_max: 1,
});

export const BRAIN = defineChromosome('brain', {
    structural: true,

    /** Every fish starts from the same tiny brain, then mutation varies it. */
    random(rng) {
        return mutateBrainGene(starterBrainGene(), rng, 1, 1);
    },

    crossoverData(a, b, rng) {
        return crossoverBrainGene(a, b, rng);
    },

    mutateData(data, rng, rate, strength) {
        // The genome's overall mutation rate scales the brain's own
        // probabilities, so one dial drives every chromosome.
        return mutateBrainGene(data, rng, Math.max(0, rate) * 3, Math.max(0.01, strength) * 6);
    },
});

/** Grow a runtime brain from the gene. */
export function expressBrain(genome) {
    return brainFromJson(genome.chromosome('brain').data);
}

/**
 * Which attention slot won, or null if nothing is worth attending to.
 * The focus lobe is winner-takes-all, so at most one neuron is left standing.
 */
export function readFocusSlot(brain) {
    const lobe = brain.getLobe(FOCUS);
    if (!lobe) return null;

    for (let i = 0; i < ATTENTION_SLOTS; i++) {
        if ((lobe.neurons[`focus_${i}`]?.activationVal ?? 0) > 0) return i;
    }
    return null;
}
