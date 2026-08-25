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
