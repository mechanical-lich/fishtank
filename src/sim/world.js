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
import { Food, FLAKE } from './food.js';

export const FIXED_STEP = 1 / 60;

/** How fast an unfed fish gets hungry, per second. */
const HUNGER_RATE = 1 / 90;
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
         * How hungry it is, 0 to 1. Rises with time and drops when it eats.
         * A placeholder for the digestive system, but enough to give the brain
         * a drive to act on and a reason for food to matter.
         */
        this.hunger = 0.5;
    }

    get x() { return this.body.x; }
    get y() { return this.body.y; }

    /** Fish sprites are drawn facing left, so swimming right means mirrored. */
    get facingRight() { return Math.cos(this.body.heading) > 0; }

    /** Sense, decide, act. */
    step(world, dt) {
        this.hunger = Math.min(1, this.hunger + dt * HUNGER_RATE);
        // The mind's attention, decided last tick, chooses what 'it' refers to.
        const senses = sense(this, world, this.controller.focusSlot ?? null);
        this.actions = this.controller.decide(senses, this, world.tank, dt);
        applyActions(this.body, this.actions, dt);
        this.body.step(world.tank, dt);
    }
}

export class World {
    /**
     * @param {{tank?: object, seed?: number|string, population?: number}} options
     */
    constructor({ tank = {}, seed = 1, population = 18, minds = 'brain' } = {}) {
        this.seed = seed;
        /** 'brain' grows a neural mind from DNA; 'pilot' uses the hard-coded one. */
        this.minds = minds;
        this.rng = new RNG(seed);
        this.tank = new Tank({ seed: this.rng.int(1, 1e9), ...tank });

        this.swimmers = [];
        this.food = [];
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

        if (this.food.some((f) => f.eaten)) {
            this.food = this.food.filter((f) => !f.eaten);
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
                    swimmer.meals++;
                    swimmer.hunger = Math.max(0, swimmer.hunger - 0.5);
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
