// A hard-coded stand-in for a brain.
//
// This produces the same three controls a real brain will eventually produce —
// where to point, how hard to swim, and how much to inflate the swim bladder —
// so when brains arrive they replace this class and nothing else changes.
//
// The behaviour is deliberately simple: cruise roughly sideways, hold a
// preferred depth, turn away from walls and rock, and occasionally dart.

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

export class Wander {
    /**
     * @param {import('../fish/fish.js').Fish} fish
     * @param {import('../core/rng.js').RNG} rng
     */
    constructor(fish, rng) {
        this.instinct = fish.instinct;
        this.rng = rng;

        this.facing = rng.chance(0.5) ? 1 : -1;
        this.pitch = 0;
        this.courseTimer = 0;
        this.dartTimer = 0;

        // Spread fish out around their inherited depth so a school of siblings
        // does not stack up in one horizontal line.
        this.homeDepth = clamp(
            this.instinct.preferredDepth + (rng.next() - 0.5) * this.instinct.depthTolerance,
            0.08, 0.9,
        );
        this.throttle = this.instinct.cruiseEffort;
    }

    /**
     * @param {import('./body.js').SwimBody} body
     * @param {import('../tank/tank.js').Tank} tank
     * @param {number} dt
     */
    control(body, tank, dt) {
        this.courseTimer -= dt;
        this.dartTimer -= dt;

        if (this.courseTimer <= 0) this.#chooseCourse();

        const margin = Math.max(tank.tileSize, body.physical.length);

        this.#avoidWalls(body, tank, margin);
        const escape = this.#avoidObstacles(body, tank);
        const depthPitch = this.#holdDepth(body, tank, margin);

        // Obstacle avoidance overrides the leisurely depth-keeping pitch.
        const pitch = escape !== null ? escape : clamp(this.pitch + depthPitch, -0.9, 0.9);

        const throttle = this.dartTimer > 0 ? 1 : this.throttle;

        return {
            targetHeading: Math.atan2(pitch, this.facing),
            throttle,
            inflation: this.#bladder(body, tank),
        };
    }

    #chooseCourse() {
        const rng = this.rng;
        const { restlessness, cruiseEffort, boldness } = this.instinct;

        // Restless fish change their minds more often.
        this.courseTimer = (1.2 + rng.next() * 3.5) / restlessness;

        // Fish cruise roughly sideways; steep climbs are the exception.
        this.pitch = (rng.next() - 0.5) * 0.6;
        this.throttle = clamp(cruiseEffort * (0.7 + rng.next() * 0.7), 0.08, 1);

        // Occasionally turn around for no reason at all.
        if (rng.chance(0.25)) this.facing = -this.facing;

        // A bold fish bursts now and then.
        if (rng.chance(boldness * 0.35)) this.dartTimer = 0.4 + rng.next() * 0.8;
    }

    #avoidWalls(body, tank, margin) {
        if (body.x < margin && this.facing < 0) this.facing = 1;
        else if (body.x > tank.width - margin && this.facing > 0) this.facing = -1;
    }

    /**
     * Look along the heading for ground. Returns a pitch to escape with, or
     * null when the way ahead is clear.
     */
    #avoidObstacles(body, tank) {
        const reach = Math.max(tank.tileSize * 1.5, body.physical.length * 1.4);
        const cos = Math.cos(body.heading);
        const sin = Math.sin(body.heading);

        for (const fraction of [0.45, 0.75, 1]) {
            const distance = reach * fraction;
            const px = body.x + cos * distance;
            const py = body.y + sin * distance;
            if (!tank.isSolidAt(px, py) && tank.contains(px, py)) continue;

            // Something is in the way. Prefer going over it, but if there is
            // rock overhead too, duck instead.
            const clearAbove = !tank.isSolidAt(body.x, body.y - tank.tileSize * 1.5);
            const urgency = 1 / fraction;
            if (fraction <= 0.45) this.facing = -this.facing;
            return clamp(clearAbove ? -0.75 * urgency : 0.75 * urgency, -0.95, 0.95);
        }
        return null;
    }

    /** A gentle pitch back toward the depth this fish likes. */
    #holdDepth(body, tank, margin) {
        const target = this.#targetDepth(body, tank, margin);
        const error = (target - body.y) / tank.height;
        return clamp(error * 2.2, -0.5, 0.5);
    }

    #targetDepth(body, tank, margin) {
        const floorY = tank.floorYAt(body.x);
        const preferred = this.homeDepth * tank.height;
        // Never aim at a depth that is inside the ground.
        return clamp(preferred, margin, Math.max(margin, floorY - margin));
    }

    /**
     * Swim bladder control. Inflating adds displacement and the fish rises;
     * letting it out and the fish sinks. Fish whose flesh is dense relative to
     * their bladder capacity simply cannot float, and have to swim to stay up.
     */
    #bladder(body, tank) {
        const margin = Math.max(tank.tileSize, body.physical.length);
        const target = this.#targetDepth(body, tank, margin);
        const error = (target - body.y) / (tank.height * 0.25);
        return clamp(0.5 - error * 1.5, 0, 1);
    }
}
