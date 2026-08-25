// Tile-based terrain for the tank floor.
//
// Pure data: a grid of tile types plus queries against it. No canvas here, so
// terrain generation and collision are testable under node.

import { fbm1D, fbm2D, valueNoise2D } from '../core/noise.js';

export const WATER = 0;
export const SAND = 1;
export const GRAVEL = 2;
export const ROCK = 3;
export const PLANT = 4;

/** Tiles a fish cannot swim through. Plants are decoration and are passable. */
const SOLID_TILES = new Set([SAND, GRAVEL, ROCK]);
export const isSolidTile = (tile) => SOLID_TILES.has(tile);

/** Knobs for the shape of the landscape, all overridable per tank. */
export const DEFAULT_TERRAIN = {
    // Fraction of the tank's height that is open water above the floor. Short
    // tanks are seen whole on a phone, where a thick bed of sediment crowds out
    // the water, so the default leaves most of the height swimmable.
    waterFraction: 0.8,
    roughness: 0.16, // how much the floor height varies, as a fraction of height
    scale: 0.045,    // horizontal frequency of the floor profile
    rockiness: 0.55, // 0 = bare sand, 1 = heavy rock outcrops
    plantDensity: 0.22,
};

export class Terrain {
    /**
     * @param {{widthTiles: number, heightTiles: number, seed: number,
     *          terrain?: Partial<typeof DEFAULT_TERRAIN>}} options
     */
    constructor({ widthTiles, heightTiles, seed = 1, terrain = {} }) {
        this.widthTiles = widthTiles;
        this.heightTiles = heightTiles;
        this.seed = seed >>> 0;
        this.options = { ...DEFAULT_TERRAIN, ...terrain };

        this.tiles = new Uint8Array(widthTiles * heightTiles);
        /** Floor surface row per column, for quick "where is the ground" queries. */
        this.floor = new Int16Array(widthTiles);

        this.generate();
    }

    generate() {
        const { waterFraction, roughness, scale, rockiness, plantDensity } = this.options;
        const baseline = this.heightTiles * waterFraction;
        const amplitude = this.heightTiles * roughness;

        for (let tx = 0; tx < this.widthTiles; tx++) {
            const profile = fbm1D(this.seed, tx * scale, { octaves: 4 });
            const floorY = Math.round(baseline + (profile - 0.5) * 2 * amplitude);
            this.floor[tx] = Math.max(2, Math.min(this.heightTiles - 1, floorY));

            for (let ty = 0; ty < this.heightTiles; ty++) {
                this.tiles[ty * this.widthTiles + tx] = this.#tileFor(tx, ty, this.floor[tx], rockiness);
            }
        }

        this.#growPlants(plantDensity);
    }

    #tileFor(tx, ty, floorY, rockiness) {
        const depth = ty - floorY;

        if (depth >= 0) {
            if (depth < 2) return SAND;
            if (depth < 5) return GRAVEL;
            return ROCK;
        }

        // Outcrops: rock pushing up through the sand just above the floor line.
        if (depth > -6) {
            const blob = fbm2D(this.seed + 991, tx * 0.11, ty * 0.16, { octaves: 3 });
            // Nearer the floor, less noise is needed to become rock.
            const threshold = 0.52 + (1 - rockiness) * 0.3 + (-depth) * 0.035;
            if (blob > threshold) return ROCK;
        }

        return WATER;
    }

    #growPlants(density) {
        for (let tx = 0; tx < this.widthTiles; tx++) {
            const roll = valueNoise2D(this.seed + 4242, tx * 0.7, 3.5);
            if (roll > 1 - density) {
                const height = 1 + Math.floor(valueNoise2D(this.seed + 77, tx * 1.3, 9.5) * 3);
                for (let i = 1; i <= height; i++) {
                    const ty = this.floor[tx] - i;
                    if (ty < 1 || this.tileAt(tx, ty) !== WATER) break;
                    this.tiles[ty * this.widthTiles + tx] = PLANT;
                }
            }
        }
    }

    /** Tile type at a tile coordinate. Out of bounds reads as solid rock. */
    tileAt(tx, ty) {
        if (tx < 0 || ty < 0 || tx >= this.widthTiles || ty >= this.heightTiles) return ROCK;
        return this.tiles[ty * this.widthTiles + tx];
    }

    isSolid(tx, ty) {
        return isSolidTile(this.tileAt(tx, ty));
    }

    /** Row index of the ground surface in a column. */
    floorAt(tx) {
        if (tx < 0 || tx >= this.widthTiles) return 0;
        return this.floor[tx];
    }
}
