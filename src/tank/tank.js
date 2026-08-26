// The tank: its dimensions, its water, and the terrain sitting in it.
//
// World units are the same units fish sprites are drawn in — one unit is one
// sprite pixel — so a fish roughly 30 units long lives on a tile grid whose
// tiles are 16 units across.

import { Terrain, isSolidTile } from './terrain.js';

export const DEFAULT_TANK = {
    widthTiles: 72,
    heightTiles: 40,
    tileSize: 16,

    // Water physics. Gravity is in world units per second squared; density is
    // relative, with 1 being ordinary water.
    gravity: 320,
    density: 1,

    /**
     * How much denser the water is at the bottom than at the top, as a
     * fraction of the base density.
     *
     * Real water barely stratifies, but a tank with a uniform column has a
     * nasty property: neutral buoyancy is neutral *everywhere*, so a fish
     * displaced by a tail-flick has nothing bringing it back and drifts until
     * it parks against the surface or the floor. Measured, that was ten of
     * twelve fish pinned at one extreme, starving next to food.
     *
     * With a gradient, a fish's bladder setting picks a depth rather than just
     * cancelling its weight: rise above it and the thinner water lets it sink
     * back, fall below and the denser water lifts it. That is what a swim
     * bladder does in life, and it makes depth stable without the brain having
     * to spend an action on it.
     *
     * Defaults to zero — a uniform column — deliberately.
     *
     * A gradient does hold fish in mid-water and is worth about 19% more meals,
     * but it holds them there for free, which removes the pressure to ever
     * evolve depth control: with it on, no lineage needs to find the one
     * synapse from "it is below me" to "sink", and no fish ever needs to become
     * a bottom feeder. Turning it off costs some feeding in the short term and
     * leaves both niches open.
     *
     * Keep it as a dial rather than a fact. Values above about 0.12 make the
     * middle of the tank a trap that no fish can leave, because the water spans
     * a wider density range than a bladder can cover.
     */
    stratification: 0,

    viscosity: 1, // global multiplier on drag
    current: { x: 0, y: 0 }, // ambient flow in world units per second

    seed: 1,
};

export class Tank {
    constructor(options = {}) {
        const config = { ...DEFAULT_TANK, ...options, current: { ...DEFAULT_TANK.current, ...options.current } };
        Object.assign(this, config);
        this.config = config;

        this.terrain = new Terrain({
            widthTiles: this.widthTiles,
            heightTiles: this.heightTiles,
            seed: this.seed,
            terrain: options.terrain,
        });
    }

    /** Tank size in world units. */
    get width() { return this.widthTiles * this.tileSize; }
    get height() { return this.heightTiles * this.tileSize; }

    /**
     * Water density at a depth. Lightest at the surface, heaviest at the bed.
     * @param {number} worldY
     */
    densityAt(worldY) {
        const depth = Math.min(1, Math.max(0, worldY / this.height));
        return this.density * (1 + this.stratification * (depth - 0.5));
    }

    tileX(worldX) { return Math.floor(worldX / this.tileSize); }
    tileY(worldY) { return Math.floor(worldY / this.tileSize); }

    /** Is this world position inside solid ground? */
    isSolidAt(worldX, worldY) {
        return isSolidTile(this.terrain.tileAt(this.tileX(worldX), this.tileY(worldY)));
    }

    /** World-space y of the ground surface under a world-space x. */
    floorYAt(worldX) {
        return this.terrain.floorAt(this.tileX(worldX)) * this.tileSize;
    }

    /** True when a point is inside the tank's walls at all. */
    contains(worldX, worldY) {
        return worldX >= 0 && worldY >= 0 && worldX < this.width && worldY < this.height;
    }

    /**
     * Somewhere a fish can legally be dropped: open water, clear of the ground
     * and the glass. Returns null if the tank is somehow packed solid.
     */
    findOpenWater(rng, margin = 24) {
        for (let attempt = 0; attempt < 200; attempt++) {
            const x = rng.range(margin, this.width - margin);
            const y = rng.range(margin, this.height - margin);
            if (this.isSolidAt(x, y)) continue;
            if (y > this.floorYAt(x) - margin) continue;
            return { x, y };
        }
        return null;
    }
}
