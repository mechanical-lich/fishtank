// Food dropped into the tank.
//
// Flakes sink slowly, drift with the current, and settle on the bottom, where
// they keep until something eats them.

export const FLAKE = 'food';
export const MEAT = 'meat';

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
    constructor({ x, y, kind = FLAKE, size = 3, energy = 1, color = null }) {
        this.x = x;
        this.y = y;
        this.kind = kind;
        this.size = size;
        this.energy = energy;
        this.color = color ?? (kind === MEAT ? [188, 82, 74] : [226, 162, 74]);
        this.settled = false;
        this.eaten = false;
    }

    get isFood() { return this.kind === FLAKE; }
    get isMeat() { return this.kind === MEAT; }

    /** Drift and sink. Food has no engine, so this is not worth a rigid body. */
    step(tank, dt) {
        if (this.eaten) return;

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
