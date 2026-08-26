// What living costs a fish, and what food pays back.
//
// Energy is the whole point of the sense-decide-act loop: it is what makes a
// brain that finds food worth more than one that does not. Without it, hunger
// is a timer and every fish has the same future no matter how it behaves.
//
// Units are arbitrary but chosen to read well: a mid-sized fish stores about a
// hundred, and the constants below are tuned so that the numbers in
// `describeMetabolism()` come out at human-legible timescales.

/** Energy a fish can store, as a multiple of its volume. */
const CAPACITY_PER_VOLUME = 0.5;

/**
 * Resting cost, per second.
 *
 * Scaled by volume^0.75 rather than volume, following the metabolic scaling
 * real animals show: a big fish costs more to run than a small one, but less
 * per unit of body. That gives size a genuine trade-off — bulk is efficient to
 * maintain but expensive to accelerate — instead of making small always better.
 */
const BASAL_RATE = 0.0053;
const BASAL_EXPONENT = 0.75;

/**
 * Cost of swimming, per unit of thrust force actually used, per second.
 *
 * Set against the resting cost so that swimming is clearly expensive without
 * being the whole budget: a fish driving its tail flat out burns through its
 * reserve in roughly a couple of minutes, against six or so idling. Fish swim
 * most of the time, so this is the number that really sets how long one lives
 * between meals.
 */
const SWIM_RATE = 0.00036;

/** Fish hatch with a decent reserve, not a full tank and not on the edge. */
const STARTING_FRACTION = 0.7;

/** How much of a flake's energy a fish actually gets out of it. */
export const DIGESTIVE_EFFICIENCY = 1;

export const energyCapacity = (physical) => physical.volume * CAPACITY_PER_VOLUME;

export const startingEnergy = (physical) => energyCapacity(physical) * STARTING_FRACTION;

/**
 * Energy burned over one step.
 *
 * @param {object} physical the fish's physical traits
 * @param {number} effort how hard it is driving its tail, 0 to 1
 * @param {number} dt seconds
 */
export function energyCost(physical, effort, dt) {
    const basal = BASAL_RATE * Math.pow(physical.volume, BASAL_EXPONENT);
    const swimming = SWIM_RATE * physical.thrust * Math.min(1, Math.abs(effort));
    return (basal + swimming) * dt;
}

/** Human-readable timings, for tuning and for tests to pin. */
export function describeMetabolism(physical) {
    const capacity = energyCapacity(physical);
    return {
        capacity,
        restingSeconds: capacity / (energyCost(physical, 0, 1) || Infinity),
        swimmingSeconds: capacity / (energyCost(physical, 1, 1) || Infinity),
    };
}
