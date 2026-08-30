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
 *
 * The absolute level is a **bootstrap**, not a considered truth about fish. The
 * starter brain forages badly — it eats about a tenth of what it is given — and
 * at three times this cost a tank went extinct in under ten minutes however
 * much food it was shown, which leaves evolution nothing to work with. Set here,
 * a founding population roughly holds its own while deaths still outnumber
 * births, so there is pressure without a wipe. Tighten it as fish get better at
 * feeding themselves; that is the dial that keeps selection honest.
 */
const BASAL_RATE = 0.00159;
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
const SWIM_RATE = 0.000108;

/**
 * Cost of working the mouth, per second held open, scaled like basal cost.
 *
 * Set at roughly five times resting, which sounds severe and is not: a strike
 * lasts about a third of a second, so it costs a couple of hundredths against
 * a flake worth 27. Striking at real food stays worth it by two orders of
 * magnitude. What the cost actually bites on is *holding the mouth open* —
 * that alone takes a fish from twenty minutes of endurance down to three.
 *
 * The point is not the energy. Until now a wasted snap was free, so nothing
 * selected against a fish that chewed at rocks, which is why the starter
 * brain's `eat` wiring fires on anything within reach and has never been
 * pressured to stop. A cost is what makes discriminating — food *and* in
 * range, rather than either — worth evolving.
 *
 * Biting costs more than eating: it is a lunge, not a gulp.
 */
const MOUTH_RATE = 0.008;
const BITE_MULTIPLIER = 3;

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
 * @param {{eating?: number, biting?: number}} mouth how open it is, 0 to 1
 */
export function energyCost(physical, effort, dt, mouth = {}) {
    const scale = Math.pow(physical.volume, BASAL_EXPONENT);
    const basal = BASAL_RATE * scale;
    const swimming = SWIM_RATE * physical.thrust * Math.min(1, Math.abs(effort));
    const working = MOUTH_RATE * scale * (
        Math.min(1, Math.max(0, mouth.eating ?? 0))
        + BITE_MULTIPLIER * Math.min(1, Math.max(0, mouth.biting ?? 0)));
    return (basal + swimming + working) * dt;
}

/**
 * What one strike costs, against what a meal returns. Tests pin the ratio
 * rather than the constant, because the constant is a tuning dial and the
 * ratio is the thing that has to stay true: snapping at food must not be a
 * gamble a fish can lose by taking it.
 */
export const strikeCost = (physical, seconds = 0.3) =>
    MOUTH_RATE * Math.pow(physical.volume, BASAL_EXPONENT) * seconds;

/** Human-readable timings, for tuning and for tests to pin. */
export function describeMetabolism(physical) {
    const capacity = energyCapacity(physical);
    return {
        capacity,
        restingSeconds: capacity / (energyCost(physical, 0, 1) || Infinity),
        swimmingSeconds: capacity / (energyCost(physical, 1, 1) || Infinity),
        // What a fish that never shuts its mouth gets for the habit.
        gapingSeconds: capacity / (energyCost(physical, 0, 1, { eating: 1 }) || Infinity),
        strikeCost: strikeCost(physical),
    };
}
