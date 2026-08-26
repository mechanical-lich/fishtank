// Food dropped into the tank.
//
// Flakes sink slowly, drift with the current, and settle on the bottom, where
// they keep until something eats them.

export const FLAKE = 'food';
export const MEAT = 'meat';

/** Energy in a flake, per unit of its size. */
const ENERGY_PER_SIZE = 9;

/**
 * How long a flake lasts before it is gone, in seconds.
 *
 * Long enough to sink, settle and sit on the bottom for a while, so bottom
 * feeding is a real strategy; short enough that uneaten food does not pile up
 * forever. Without this the tank silently accumulates thousands of flakes
 * nobody will ever eat — measured at over a thousand left from thirteen hundred
 * dropped — which is both clutter and a slow leak of frame time.
 */
export const FOOD_LIFESPAN = 150;

/** The share of its life over which a flake visibly rots away. */
const SPOILING_FRACTION = 0.25;

/**
 * How fast a flake settles through still water, in world units per second.
 *
 * Far below swimming speed on purpose. At 14 a flake fell about as fast as a
 * fish could swim, so an approach became a chase the fish could not win —
 * measured at a 4% success rate from a ring of starting angles. A flake should
 * hang in the water long enough to be worth crossing the tank for.
 */
const SINK_SPEED = 2.5;

export class Food {
    /**
     * @param {{x: number, y: number, kind?: string, size?: number,
     *          energy?: number, color?: number[]}} options
     */
    constructor({ x, y, kind = FLAKE, size = 3, energy = null, color = null }) {
        this.x = x;
        this.y = y;
        this.kind = kind;
        this.size = size;
        // A bigger flake feeds a fish for longer. The scale is set so one
        // ordinary flake is worth roughly half a minute of resting life to a
        // mid-sized fish — enough to be worth crossing the tank for, not so
        // much that one mouthful settles the day.
        this.energy = energy ?? size * ENERGY_PER_SIZE;
        this.color = color ?? (kind === MEAT ? [188, 82, 74] : [226, 162, 74]);
        this.settled = false;
        this.eaten = false;

        /** Seconds since it hit the water. */
        this.age = 0;
        this.lifespan = FOOD_LIFESPAN;
    }

    /** Past its life: nothing eats it now, and the world clears it away. */
    get spoiled() { return this.age >= this.lifespan; }

    /** 1 while fresh, falling to 0 as it rots. Drives how it is drawn. */
    get freshness() {
        const spoilingAt = this.lifespan * (1 - SPOILING_FRACTION);
        if (this.age <= spoilingAt) return 1;
        return Math.max(0, 1 - (this.age - spoilingAt) / (this.lifespan - spoilingAt));
    }

    get isFood() { return this.kind === FLAKE; }
    get isMeat() { return this.kind === MEAT; }

    /** Drift and sink. Food has no engine, so this is not worth a rigid body. */
    step(tank, dt) {
        if (this.eaten) return;
        this.age += dt;

        this.x += tank.current.x * dt;
        this.y += (tank.current.y + SINK_SPEED) * dt;

        this.x = Math.min(tank.width - 1, Math.max(1, this.x));

        // Come to rest on whatever is underneath.
        if (tank.isSolidAt(this.x, this.y + this.size) || this.y + this.size >= tank.height) {
            const row = tank.tileY(this.y + this.size);
            this.y = Math.min(row * tank.tileSize - this.size, tank.height - this.size);
            this.settled = true;
        } else {
            this.settled = false;
        }
    }
}
