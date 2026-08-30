// The running tank, owned by the app rather than by any one view.
//
// This is the whole reason the app is a single page: the world lives here and
// is never torn down, so switching from the tank to the lab does not restart
// the simulation, and the lab can look at the *live* fish rather than a copy.

import { RNG } from '../core/rng.js';
import { World } from '../sim/world.js';
import { Fish } from '../fish/fish.js';

/** Everything the tank is built from. Changing any of it rebuilds the world. */
export const DEFAULT_SETTINGS = {
    seed: 'reef',
    population: 20,
    // Sized so a founding population can actually feed itself. The starter
    // brain only finds food it can see, so a bigger tank is a harder tank:
    // at 90x44 a test population fell from twenty fish to three in five
    // minutes, while the same fish hold their own here. Enlarge it once they
    // forage better — it is a difficulty setting as much as a size.
    widthTiles: 60,
    heightTiles: 34,
    gravity: 320,
    density: 1,
    current: 0,
};

export class Simulation {
    constructor(settings = {}) {
        this.settings = { ...DEFAULT_SETTINGS, ...settings };
        this.running = true;

        /** The fish the user is watching, shared by every view. */
        this.followed = null;

        this.fps = 0;
        this.listeners = new Set();
        this.build();
    }

    /** Tell views something structural changed (a rebuild, a new fish). */
    onChange(fn) {
        this.listeners.add(fn);
        return () => this.listeners.delete(fn);
    }

    #announce() {
        for (const fn of this.listeners) fn(this);
    }

    /** Throw the tank away and make a new one from the current settings. */
    build() {
        const s = this.settings;
        this.world = new World({
            seed: s.seed,
            population: s.population,
            tank: {
                widthTiles: s.widthTiles,
                heightTiles: s.heightTiles,
                tileSize: 16,
                gravity: s.gravity,
                density: s.density,
                current: { x: s.current, y: 0 },
            },
        });

        // A separate stream for anything the user adds later, so dropping food
        // or releasing a fish does not disturb the world's own sequence.
        this.rng = new RNG(`${s.seed}:additions`);
        this.followed = null;
        this.#announce();
        return this.world;
    }

    /** Water properties are live — the tank object is what physics reads. */
    setWater({ gravity, density, current }) {
        if (gravity !== undefined) this.settings.gravity = this.world.tank.gravity = gravity;
        if (density !== undefined) this.settings.density = this.world.tank.density = density;
        if (current !== undefined) this.settings.current = this.world.tank.current.x = current;
    }

    /** Add or remove fish to match a target, without rebuilding the tank. */
    setPopulation(target) {
        const { swimmers } = this.world;
        this.settings.population = target;

        while (swimmers.length > target) this.world.remove(swimmers[swimmers.length - 1]);
        while (swimmers.length < target) {
            if (!this.world.spawn(Fish.random(this.rng))) break;
        }
        if (this.followed && !swimmers.includes(this.followed)) this.followed = null;
        this.#announce();
    }

    /** Put a fish into the tank — from the lab, the hatchery, or a birth. */
    release(fish, position = null) {
        const swimmer = this.world.spawn(fish, position);
        if (swimmer) {
            this.settings.population = this.world.swimmers.length;
            this.#announce();
        }
        return swimmer;
    }

    follow(swimmer) {
        this.followed = swimmer ?? null;
    }

    /** Scatter a pinch of flakes, so feeding needs no pixel accuracy. */
    scatterFood(x, y, flakes = 3) {
        const { tank } = this.world;
        if (!tank.contains(x, y) || tank.isSolidAt(x, y)) return 0;

        let dropped = 0;
        for (let i = 0; i < flakes; i++) {
            const fx = x + (this.rng.next() - 0.5) * 14;
            const fy = y + (this.rng.next() - 0.5) * 10;
            if (tank.isSolidAt(fx, fy) || !tank.contains(fx, fy)) continue;
            this.world.dropFood(fx, fy, { size: 2 + Math.round(this.rng.next()) });
            dropped++;
        }
        return dropped;
    }

    /** One frame of real time. Runs whichever view is on screen. */
    advance(elapsed) {
        if (elapsed > 0) this.fps += (1 / elapsed - this.fps) * 0.1;
        if (!this.running) return 0;

        const steps = this.world.advance(elapsed);
        // A followed fish can die or be removed while a view is not looking.
        if (this.followed && !this.world.swimmers.includes(this.followed)) this.followed = null;
        return steps;
    }

    toggleRunning() {
        this.running = !this.running;
        return this.running;
    }
}
