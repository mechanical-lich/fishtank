// Being born, breeding and dying.
//
// This is what turns a tank into an evolving population. Without it every fish
// has the same future no matter how it behaves, so nothing selects and the
// genetics — crossover, mutation, the lot — has nothing to act on.
//
// The chain is: a brain that finds food keeps its energy up, energy is what
// keeps a fish alive and what it must spend to breed, and breeding is what
// copies its wiring into the next generation.

/** Fish die of old age eventually, so a lineage has to turn over. */
export const MAX_AGE = 900;

/** How full a fish must be before it can afford to breed. */
export const BREEDING_CONDITION = 0.7;

/** And how old, so newborns cannot immediately breed again. */
export const BREEDING_AGE = 45;

/** Seconds a parent waits before it can breed again. */
export const BREEDING_COOLDOWN = 60;

/** Share of its capacity each parent spends on a child. */
export const BREEDING_COST = 0.35;

/** Share of a parent's spend the child actually hatches with. */
export const HATCH_EFFICIENCY = 0.8;

/** How close two fish must be, as a multiple of the larger one's length. */
export const COURTSHIP_RANGE = 1.5;

/** A corpse is worth this much energy per unit of body volume. */
export const MEAT_PER_VOLUME = 0.22;

/** Meat lasts longer than a flake — there is more of it to rot. */
export const MEAT_LIFESPAN = 240;

/** Nothing eats a fish that has only just died, so the tank cannot run away. */
export const DEFAULT_MAX_POPULATION = 60;

/** Has this fish run out, or run out of time? */
export function causeOfDeath(swimmer) {
    if (swimmer.energy <= 0) return 'starved';
    if (swimmer.age >= MAX_AGE) return 'old age';
    return null;
}

/**
 * Can this fish afford a child?
 *
 * Deliberately demanding: well fed, grown up, and not just having bred. A fish
 * that can clear this bar is one that has been feeding itself successfully for
 * a while, which is exactly the thing worth selecting for.
 */
export function readyToBreed(swimmer, now) {
    return swimmer.condition >= BREEDING_CONDITION
        && swimmer.age >= BREEDING_AGE
        && now - swimmer.lastBredAt >= BREEDING_COOLDOWN;
}

/** What a corpse leaves behind. */
export const meatEnergy = (physical) => physical.volume * MEAT_PER_VOLUME;
