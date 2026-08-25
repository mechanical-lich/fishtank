// The living tank: terrain, water, and everything swimming in it.
//
// Stepping is on a fixed timestep so the simulation behaves the same whether
// the browser is running at 60fps, 144fps, or stuttering.

import { RNG } from '../core/rng.js';
import { Tank } from '../tank/tank.js';
import { Fish } from '../fish/fish.js';
import { SwimBody } from './body.js';
import { Wander } from './wander.js';

export const FIXED_STEP = 1 / 60;
const MAX_CATCHUP = 5; // steps per frame, so a slow tab cannot spiral

/** One fish, its physics, and whatever is steering it. */
export class Swimmer {
    constructor(fish, body, controller) {
        this.fish = fish;
        this.body = body;
        this.controller = controller;
    }

    get x() { return this.body.x; }
    get y() { return this.body.y; }

    /** Fish sprites are drawn facing left, so swimming right means mirrored. */
    get facingRight() { return Math.cos(this.body.heading) > 0; }

    step(tank, dt) {
        const control = this.controller.control(this.body, tank, dt);
        this.body.step(tank, control, dt);
    }
}

export class World {
    /**
     * @param {{tank?: object, seed?: number|string, population?: number}} options
     */
    constructor({ tank = {}, seed = 1, population = 18 } = {}) {
        this.seed = seed;
        this.rng = new RNG(seed);
        this.tank = new Tank({ seed: this.rng.int(1, 1e9), ...tank });

        this.swimmers = [];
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

        const swimmer = new Swimmer(fish, body, new Wander(fish, this.rng.fork()));
        this.swimmers.push(swimmer);
        return swimmer;
    }

    remove(swimmer) {
        const index = this.swimmers.indexOf(swimmer);
        if (index >= 0) this.swimmers.splice(index, 1);
    }

    /** One fixed step of simulation. */
    stepOnce(dt = FIXED_STEP) {
        for (const swimmer of this.swimmers) swimmer.step(this.tank, dt);
        this.time += dt;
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
