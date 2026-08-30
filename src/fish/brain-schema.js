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
//   act_*    -> one winner-takes-all lobe per actuator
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

/**
 * One output lobe per actuator, rather than one lobe for every action.
 *
 * A single winner-takes-all lobe over all actions says a fish may do exactly
 * one thing per tick, which is not how a fish works: it pitches down *while*
 * swimming, trims its bladder *while* hunting. Worse, it silently made whole
 * actuators unreachable. Buoyancy accumulates — `inflation` integrates over
 * many consecutive ticks — so `float_up` had to beat `move_forward` again and
 * again to do anything at all, and in a lineage that eats by swimming it never
 * could. Depth control was not unevolved, it was unaffordable.
 *
 * Splitting by actuator keeps the half of winner-takes-all that is real — one
 * body cannot tilt up and down at once, one mouth cannot gulp and lunge — and
 * drops the half that was an accident of packaging.
 */
export const LOCOMOTION = 'act_locomotion';
export const PITCH = 'act_pitch';
export const FACING = 'act_facing';
export const BUOYANCY = 'act_buoyancy';
export const MOUTH = 'act_mouth';

export { ATTENTION_SLOTS };

/** Per-slot sense inputs, named as docs/fish_senses.md has them. */
export const slotSenses = (i) => [`${i}_is_food`, `${i}_is_meat`, `${i}_is_fish`, `${i}_distance`];

/** Senses about whichever object is currently in focus. */
export const IT_SENSES = [
    'it_is_food', 'it_is_meat', 'it_is_fish',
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
export const ACTION_GROUPS = [
    // `idle` is explicit rather than letting "no winner" mean anything. The
    // other groups need no equivalent: nothing above zero simply means the
    // actuator is not being driven this tick, which is a real resting state.
    { lobe: LOCOMOTION, neurons: ['idle', 'move_forward', 'move_backward', 'brake'] },
    { lobe: PITCH, neurons: ['tilt_up', 'tilt_down'] },
    { lobe: FACING, neurons: ['flip', 'flip_left', 'flip_right'] },
    { lobe: BUOYANCY, neurons: ['float_up', 'sink'], organ: true },
    { lobe: MOUTH, neurons: ['eat', 'bite'] },
];

export const DECISION_LOBES = ACTION_GROUPS.map((g) => g.lobe);

export const DECISION_NEURONS = ACTION_GROUPS
    .filter((g) => !g.organ).flatMap((g) => g.neurons);

/** Actions that turn the body and must not outlive the reason for turning. */
const FLIP_DECISIONS = ACTION_GROUPS.find((g) => g.lobe === FACING).neurons;

/** Only meaningful for a fish that has the organ. */
export const BLADDER_DECISIONS = ACTION_GROUPS.find((g) => g.organ).neurons;

/** Which actuator lobe a given action neuron lives in. */
export function lobeOfDecision(name) {
    const group = ACTION_GROUPS.find((g) => g.neurons.includes(name));
    return group ? group.lobe : null;
}

/** Read one action neuron without the caller needing to know its lobe. */
export function decisionOutput(brain, name) {
    const lobe = lobeOfDecision(name);
    return lobe ? brain.getOutput(lobe, name) : 0;
}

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

/**
 * One action neuron, with the biases that make the starter brain behave.
 */
const actionNeuron = (id, y) => neuron(id, {
    x: 860, y,
    // A standing nudge to swim, so a brain with nothing to say still moves,
    // and eat's AND bias, which keeps it quiet unless both inputs are up.
    bias: id === 'move_forward' ? 0.15 : id === 'eat' ? -1.6 : id === 'idle' ? 0.05 : 0,
    // Turning around is a one-shot: it has to stop wanting it the instant it
    // is done. The lobe persists so that steady choices do not flicker, but a
    // lingering flip makes a fish spin on the spot — it turns, the stale urge
    // is still there a tick later, and it turns straight back. A fast decay of
    // its own lets this one neuron follow its input down.
    decay_rate: FLIP_DECISIONS.includes(id) ? 25 : 0,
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

        // The gate: something edible AND hunger. Meat counts — a corpse is
        // food to whatever is still swimming, which is the whole reason a dead
        // fish leaves one.
        synapses.push(synapse(SENSORY, `${i}_is_food`, ATTENTION, `hungry_food_${i}`, 1.0, false));
        synapses.push(synapse(SENSORY, `${i}_is_meat`, ATTENTION, `hungry_food_${i}`, 1.0, false));
        synapses.push(synapse(DRIVE, 'hunger', ATTENTION, `hungry_food_${i}`, 1.0, false));

        // What makes a slot worth attending to. Distance carries real weight:
        // among several equally edible things, the near one should win clearly,
        // or the fish dithers between them.
        synapses.push(synapse(ATTENTION, `hungry_food_${i}`, ATTENTION, `attend_${i}`, 0.9));
        synapses.push(synapse(SENSORY, `${i}_distance`, ATTENTION, `attend_${i}`, 0.9));
        synapses.push(synapse(SENSORY, `${i}_is_food`, ATTENTION, `attend_${i}`, 0.3));
        synapses.push(synapse(SENSORY, `${i}_is_meat`, ATTENTION, `attend_${i}`, 0.3));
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
 * that thing being food, so the bias sits below either input on its own. That
 * gate is still a fake — three weights and a bias cannot express a real
 * conjunction, so `it_is_in_range` at 1.8 clears the -1.6 bias by itself and a
 * fish snaps at anything within reach. It is left as it is deliberately: the
 * mouth now costs energy to work, so wasted snaps are finally selected
 * against, which is the gradient a concept neuron would climb.
 */
function decisionWiring(decisions) {
    // Each action neuron knows which actuator lobe it lives in, so the wiring
    // below reads as "sense drives action" without naming lobes at every line.
    const drive = (from, to, weight, plastic = true) =>
        synapse(SENSORY, from, lobeOfDecision(to), to, weight, plastic);

    const synapses = [
        // Swimming is driven by the target actually being ahead, not merely by
        // food existing somewhere. When `it_is_food` alone carried it, a fish
        // that spotted food *behind* itself still voted to swim forward hard
        // enough to out-argue turning around — and swam away from its dinner.
        drive('it_is_in_front_of_me', 'move_forward', 1.1),
        drive('it_is_food', 'move_forward', 0.25),

        // Aiming has to beat swimming while the fish is off target, and lose to
        // it once lined up; the decision lobe only lets one action win, so the
        // two take turns.
        drive('it_is_above_me', 'tilt_up', 1.8),
        drive('it_is_below_me', 'tilt_down', 1.8),

        // Turning around has to beat everything, or a fish never recovers from
        // overshooting. A reflex, and non-plastic so learning cannot lose it.
        drive('it_is_behind_me', 'flip', 1.5, false),

        // Eating is an AND: a reachable thing, and that thing being food. It
        // also has to out-argue swimming, or the fish glides through its meal.
        drive('it_is_in_range', 'eat', 1.8),
        drive('it_is_food', 'eat', 1.5),
        // Scavenging. Without this a fish starves beside a corpse: `eat` needs
        // both a reachable thing and that thing being edible, and meat was not
        // on the list of things it could recognise as edible.
        drive('it_is_meat', 'eat', 1.5),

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

    // Actuator lobes, stacked down the right-hand side in group order.
    const actuators = {};
    let top = 20;
    for (const group of ACTION_GROUPS) {
        const ids = group.neurons.filter((id) => decisions.includes(id));
        if (ids.length === 0) continue;

        const height = 46 + ids.length * 30;
        actuators[group.lobe] = lobe(group.lobe, asMap(ids.map((id, i) => actionNeuron(id, top + 40 + i * 30))), {
            x: 820, y: top, width: 190, height,
            // Choices persist a little, so a fish does not flicker between
            // actions every tick.
            persists: true, decay_rate: 2.5, winner_takes_all: true,
        });
        top += height + 22;
    }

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
            ...actuators,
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

/**
 * The slot index a name belongs to, or null. `2_distance` and `attend_2` are
 * both slot 2.
 */
function slotOf(name) {
    const match = /(?:^|_)(\d+)(?:_|$)/.exec(name ?? '');
    return match ? Number(match[1]) : null;
}

/** The same name with its slot index blanked, so slots can be compared. */
const roleOf = (name) => (name ?? '').replace(/(?:^|_)\d+(?:_|$)/, (m) => m.replace(/\d+/, '#'));

/**
 * Make the attention slots identical to one another.
 *
 * The slots are arbitrary positions in a list — slot 3 means nothing except
 * "the fourth nearest thing right now". Wiring them as five independent copies
 * lets mutation drift them apart, and then a fish prefers whatever happens to
 * land in its best-weighted slot rather than whatever is actually nearest.
 * Measured, that had fish attending to a *further* flake 79% of the time, which
 * looks exactly like being unable to decide between two pieces of food.
 *
 * So the five slots share one set of weights, the way one filter is applied
 * across an image. Evolution still tunes attention — it just tunes all five
 * slots together, which is the only version of the question that means anything.
 */
export function tieAttentionSlots(gene) {
    const isSlotNeuron = (name) => /^(?:hungry_food|attend|focus)_\d+$/.test(name ?? '');
    const withSlot = (name, i) => (slotOf(name) === null ? name : name.replace(/\d+/, String(i)));

    // Bias is part of the question a slot asks, so it ties too.
    const biasGroups = new Map();
    for (const lobe of Object.values(gene.lobes ?? {})) {
        for (const neuron of Object.values(lobe.neurons ?? {})) {
            if (!isSlotNeuron(neuron.id)) continue;
            const key = roleOf(neuron.id);
            if (!biasGroups.has(key)) biasGroups.set(key, []);
            biasGroups.get(key).push(neuron);
        }
    }
    for (const members of biasGroups.values()) {
        const bias = members.reduce((a, n) => a + (n.bias ?? 0), 0) / members.length;
        for (const n of members) n.bias = bias;
    }

    // Only the per-slot attention machinery is tied: anything feeding a
    // hungry_food/attend/focus neuron. Wiring elsewhere is left alone.
    const groups = new Map();
    const visit = (syn) => {
        if (!isSlotNeuron(syn.to)) return;
        const key = `${roleOf(syn.from)}->${roleOf(syn.to)}`;
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(syn);
    };
    for (const lobe of Object.values(gene.lobes ?? {})) {
        for (const syn of Object.values(lobe.synapses ?? {})) visit(syn);
    }
    for (const syn of Object.values(gene.synapses ?? {})) visit(syn);

    for (const members of groups.values()) {
        const weight = members.reduce((a, x) => a + (x.weight ?? 0), 0) / members.length;
        const template = members[0];

        for (const syn of members) {
            syn.weight = weight;
            syn.init_weight = weight;
            syn.plastic = template.plastic;
            syn.min_weight = template.min_weight;
            syn.max_weight = template.max_weight;
        }

        // A connection mutation found for one slot becomes a connection for all
        // of them, so a discovery about attention applies to everything the
        // fish might attend to rather than to an arbitrary list position.
        const covered = new Set(members.map((x) => slotOf(x.to)));
        for (let i = 0; i < ATTENTION_SLOTS; i++) {
            if (covered.has(i)) continue;
            const from = withSlot(template.from, i);
            const to = withSlot(template.to, i);
            if (!neuronExists(gene, template.from_lobe, from)) continue;
            if (!neuronExists(gene, template.to_lobe, to)) continue;

            const copy = structuredClone(template);
            copy.from = from;
            copy.to = to;
            copy.id = `${from}->${to}`;
            copy.weight = weight;
            copy.init_weight = weight;
            copy.trace = 0;
            copy.last_used = 0;
            copy.usage_count = 0;
            file(gene, copy);
        }
    }
    return gene;
}

/** Does a lobe in this gene have that neuron? */
function neuronExists(gene, lobeName, neuronId) {
    return !!gene.lobes?.[lobeName]?.neurons?.[neuronId];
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
        return tieAttentionSlots(mutateBrainGene(starterBrainGene(), rng, 1, 1));
    },

    crossoverData(a, b, rng) {
        return tieAttentionSlots(crossoverBrainGene(a, b, rng));
    },

    mutateData(data, rng, rate, strength) {
        // The genome's overall mutation rate scales the brain's own
        // probabilities, so one dial drives every chromosome. Attention slots
        // are re-tied afterwards so they keep answering the same question.
        return tieAttentionSlots(
            mutateBrainGene(data, rng, Math.max(0, rate) * 3, Math.max(0.01, strength) * 6));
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
