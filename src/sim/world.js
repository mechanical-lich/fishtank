// The living tank: terrain, water, food, and everything swimming in it.
//
// Stepping is on a fixed timestep so the simulation behaves the same whether
// the browser is running at 60fps, 144fps, or stuttering.
//
// Each fish runs the same loop every tick: sense the world, decide on actions,
// have the body carry them out. Only the middle step will change when brains
// replace the hard-coded pilot.

import { RNG } from '../core/rng.js';
import { Tank } from '../tank/tank.js';
import { Fish } from '../fish/fish.js';
import { SwimBody } from './body.js';
import { Pilot } from './pilot.js';
import { BrainPilot } from './brain-pilot.js';
import { sense } from './senses.js';
import { applyActions, EAT, BITE } from './actions.js';
import { Food, FLAKE, MEAT } from './food.js';
import { energyCapacity, startingEnergy, energyCost, DIGESTIVE_EFFICIENCY } from './metabolism.js';
import {
    causeOfDeath, readyToBreed, meatEnergy, MEAT_LIFESPAN,
    BREEDING_COST, HATCH_EFFICIENCY, COURTSHIP_RANGE, DEFAULT_MAX_POPULATION,
} from './lifecycle.js';

export const FIXED_STEP = 1 / 60;
const MAX_CATCHUP = 5; // steps per frame, so a slow tab cannot spiral

/** One fish, its physics, and whatever is steering it. */
export class Swimmer {
    constructor(fish, body, controller) {
        this.fish = fish;
        this.body = body;
        this.controller = controller;
        this.actions = {};
        this.meals = 0;

        /**
         * What it last perceived. Kept so the view can show what a fish is
         * considering and what it settled on — attention is invisible
         * otherwise, and it decides everything downstream.
         */
        this.senses = null;

        /** What it has left to spend on living. Food is the only source. */
        this.energy = startingEnergy(fish.physical);
        this.capacity = energyCapacity(fish.physical);

        /** Total burned over its life, so a fish's history is inspectable. */
        this.burned = 0;

        /** Seconds lived, and how far down the family tree it sits. */
        this.age = 0;
        this.generation = 0;
        this.children = 0;

        /** When it last bred, so it cannot spawn every tick it is well fed. */
        this.lastBredAt = -Infinity;
    }

    /**
     * Hunger is not a clock — it is how empty the tank is. That means a brain
     * driven by hunger is driven by something its own behaviour changes.
     */
    get hunger() {
        return Math.min(1, Math.max(0, 1 - this.energy / this.capacity));
    }

    /** 0 to 1, for readouts and later for deciding who is fit to breed. */
    get condition() {
        return Math.min(1, Math.max(0, this.energy / this.capacity));
    }

    /** Take in a meal, capped at what the fish can actually hold. */
    feed(amount) {
        this.energy = Math.min(this.capacity, this.energy + amount * DIGESTIVE_EFFICIENCY);
        this.meals++;
    }

    get x() { return this.body.x; }
    get y() { return this.body.y; }

    /** Fish sprites are drawn facing left, so swimming right means mirrored. */
    get facingRight() { return Math.cos(this.body.heading) > 0; }

    /** Sense, decide, act — and pay for it. */
    step(world, dt) {
        this.age += dt;
        // The mind's attention, decided last tick, chooses what 'it' refers to.
        const senses = sense(this, world, this.controller.focusSlot ?? null);
        this.senses = senses;
        this.actions = this.controller.decide(senses, this, world.tank, dt);
        applyActions(this.body, this.actions, dt);

        // Read the effort before the body consumes and clears it.
        const effort = Math.abs(this.body.thrustCommand);
        this.body.step(world.tank, dt);

        // The mouth is charged for being open, not for finding anything: a
        // fish pays for the snap either way, which is the whole point.
        const spent = energyCost(this.body.physical, effort, dt, {
            eating: this.actions[EAT] ?? 0,
            biting: this.actions[BITE] ?? 0,
        });
        this.energy = Math.max(0, this.energy - spent);
        this.burned += spent;
    }
}

export class World {
    /**
     * @param {{tank?: object, seed?: number|string, population?: number}} options
     */
    constructor({
        tank = {}, seed = 1, population = 18, minds = 'brain',
        maxPopulation = DEFAULT_MAX_POPULATION, breeding = true, inheritance = true,
    } = {}) {
        /** A tank has room for only so many fish. */
        this.maxPopulation = maxPopulation;
        this.breeding = breeding;

        /**
         * Whether children resemble their parents.
         *
         * Turning this off is the control arm for any claim that the tank is
         * evolving: births, deaths, energy and population all behave exactly as
         * before, and the *only* difference is that offspring are random rather
         * than inherited. If a measurement improves with it off as well, what
         * was measured was drift or a survivorship artefact, not selection.
         */
        this.inheritance = inheritance;
        this.seed = seed;
        /** 'brain' grows a neural mind from DNA; 'pilot' uses the hard-coded one. */
        this.minds = minds;
        this.rng = new RNG(seed);
        this.tank = new Tank({ seed: this.rng.int(1, 1e9), ...tank });

        this.swimmers = [];
        this.food = [];

        /** A running tally, so a tank's history is visible without watching it. */
        this.births = 0;
        this.deaths = 0;
        this.generation = 0;
        /** Deaths this step, for a view that wants to mark them. */
        this.obituaries = [];
        /** Bites landed this step, for a health system that does not exist yet. */
        this.bites = [];

        this.time = 0;
        this.accumulator = 0;

        this.populate(population);
    }

    populate(count) {
        for (let i = 0; i < count; i++) this.spawn(Fish.random(this.rng));
    }

    /** Drop a fish into open water. Returns the swimmer, or null if there is no room. */
    spawn(fish, position = null) {
        const spot = position ?? this.tank.findOpenWater(this.rng, Math.max(24, fish.pixels.bounds.w));
        if (!spot) return null;

        const body = new SwimBody({
            x: spot.x,
            y: spot.y,
            heading: this.rng.chance(0.5) ? 0 : Math.PI,
            physical: fish.physical,
            physiology: fish.physiology,
            waterDensity: this.tank.densityAt(spot.y),
        });

        const controller = this.minds === 'pilot'
            ? new Pilot(fish, this.rng.fork())
            : new BrainPilot(fish, this.rng.fork());
        const swimmer = new Swimmer(fish, body, controller);
        this.swimmers.push(swimmer);
        return swimmer;
    }

    remove(swimmer) {
        const index = this.swimmers.indexOf(swimmer);
        if (index >= 0) this.swimmers.splice(index, 1);
    }

    /** Drop a flake of food at a world position. */
    dropFood(x, y, options = {}) {
        const food = new Food({ x, y, kind: FLAKE, ...options });
        this.food.push(food);
        return food;
    }

    /** One fixed step of simulation. */
    stepOnce(dt = FIXED_STEP) {
        this.bites.length = 0;

        for (const swimmer of this.swimmers) swimmer.step(this, dt);
        for (const food of this.food) food.step(this.tank, dt);

        this.#resolveMouths();
        this.#resolveDeaths();
        if (this.breeding) this.#resolveBreeding();

        // Clear away anything eaten or rotted.
        if (this.food.some((f) => f.eaten || f.spoiled)) {
            this.food = this.food.filter((f) => !f.eaten && !f.spoiled);
        }
        this.time += dt;
    }

    /**
     * Settle everything that happens at a mouth. The world does this rather
     * than the body, because only the world knows what is floating in front of
     * a given fish.
     */
    #resolveMouths() {
        for (const swimmer of this.swimmers) {
            const eating = (swimmer.actions[EAT] ?? 0) > 0;
            const biting = (swimmer.actions[BITE] ?? 0) > 0;
            if (!eating && !biting) continue;

            const mouth = swimmer.body.mouth;
            const reach = swimmer.body.physical.length * 0.45;

            if (eating) {
                for (const food of this.food) {
                    if (food.eaten) continue;
                    if (Math.hypot(food.x - mouth.x, food.y - mouth.y) > reach + food.size) continue;
                    food.eaten = true;
                    swimmer.feed(food.energy);
                    // Eating is the reward signal: dopamine strengthens
                    // whatever pathway was active when the food went in.
                    swimmer.controller.reward?.(1);
                    break; // one mouthful at a time
                }
            }

            if (biting) {
                for (const other of this.swimmers) {
                    if (other === swimmer) continue;
                    const gap = Math.hypot(other.x - mouth.x, other.y - mouth.y);
                    if (gap > reach + other.body.physical.length * 0.4) continue;
                    // Nothing consumes this yet; it is here so a later health
                    // system has the event rather than having to infer it.
                    this.bites.push({ biter: swimmer, target: other });
                    break;
                }
            }
        }
    }

    /**
     * Clear out anything that has starved or run out of years.
     *
     * A dead fish leaves meat behind, which the living can eat — so a die-off
     * feeds the survivors, and the `bite` action and the `it_is_meat` sense
     * finally refer to something real.
     */
    #resolveDeaths() {
        this.obituaries.length = 0;

        for (let i = this.swimmers.length - 1; i >= 0; i--) {
            const swimmer = this.swimmers[i];
            const cause = causeOfDeath(swimmer);
            if (!cause) continue;

            this.swimmers.splice(i, 1);
            this.deaths++;
            this.obituaries.push({ swimmer, cause, x: swimmer.x, y: swimmer.y });

            this.food.push(new Food({
                x: swimmer.x,
                y: swimmer.y,
                kind: MEAT,
                size: Math.max(3, Math.round(swimmer.body.physical.height * 0.35)),
                energy: meatEnergy(swimmer.body.physical),
            }));
            this.food[this.food.length - 1].lifespan = MEAT_LIFESPAN;
        }
    }

    /**
     * Pair up any two fish that are well fed, grown, off cooldown and close
     * enough to meet. Nothing in the brain seeks a mate yet, so breeding is a
     * consequence of two successful fish happening to be in the same water —
     * which still selects, because only successful fish get there.
     */
    #resolveBreeding() {
        if (this.swimmers.length >= this.maxPopulation) return;

        const ready = this.swimmers.filter((s) => readyToBreed(s, this.time));
        if (ready.length < 2) return;

        for (let i = 0; i < ready.length; i++) {
            for (let j = i + 1; j < ready.length; j++) {
                if (this.swimmers.length >= this.maxPopulation) return;

                const a = ready[i];
                const b = ready[j];
                // Both may have bred earlier in this same pass.
                if (!readyToBreed(a, this.time) || !readyToBreed(b, this.time)) continue;

                const reach = Math.max(a.body.physical.length, b.body.physical.length) * COURTSHIP_RANGE;
                if (Math.hypot(a.x - b.x, a.y - b.y) > reach) continue;

                this.#breed(a, b);
            }
        }
    }

    #breed(a, b) {
        const child = this.inheritance
            ? Fish.breed(a.fish, b.fish, this.rng, 0.12, 0.15)
            : Fish.random(this.rng);

        // Both parents pay, whether or not the child finds room.
        const spend = (parent) => {
            const cost = parent.capacity * BREEDING_COST;
            parent.energy = Math.max(0, parent.energy - cost);
            parent.lastBredAt = this.time;
            parent.children++;
            return cost;
        };
        const dowry = (spend(a) + spend(b)) * HATCH_EFFICIENCY;

        const swimmer = this.spawn(child, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
        if (!swimmer) return null;

        // A child starts on what its parents put into it, not a full tank.
        swimmer.energy = Math.min(swimmer.capacity, dowry);
        swimmer.generation = Math.max(a.generation, b.generation) + 1;
        this.generation = Math.max(this.generation, swimmer.generation);
        this.births++;
        return swimmer;
    }

    /**
     * Advance by real elapsed time, running as many fixed steps as fit.
     * @param {number} elapsed seconds since the last frame
     */
    advance(elapsed) {
        this.accumulator += Math.min(elapsed, FIXED_STEP * MAX_CATCHUP);
        let steps = 0;
        while (this.accumulator >= FIXED_STEP && steps < MAX_CATCHUP) {
            this.stepOnce(FIXED_STEP);
            this.accumulator -= FIXED_STEP;
            steps++;
        }
        return steps;
    }
}
