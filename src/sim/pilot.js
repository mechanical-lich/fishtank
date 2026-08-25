// A hard-coded mind, standing in for a brain.
//
// It reads senses and emits the actions in docs/fish_actions.md, which is
// exactly the job a real brain will do. When the brain port lands it replaces
// this class alone: the senses feeding it and the body obeying it do not change.
//
// The behaviour is a small priority ladder — get out of the rock, go eat the
// food, otherwise roam and hold a comfortable depth.

import {
    createActions, decomposeHeading,
    TILT_UP, TILT_DOWN, MOVE_FORWARD, BRAKE, FLIP_LEFT, FLIP_RIGHT,
    EAT, FLOAT_UP, SINK, MAX_PITCH,
} from './actions.js';

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

/** Within this fraction of the fish's length, the mouth is on the food. */
const BITE_REACH = 0.75;

export class Pilot {
    /**
     * @param {import('../fish/fish.js').Fish} fish
     * @param {import('../core/rng.js').RNG} rng
     */
    constructor(fish, rng) {
        this.instinct = fish.instinct;
        this.rng = rng;

        this.courseTimer = 0;
        this.dartTimer = 0;
        this.facing = rng.chance(0.5) ? 1 : -1;
        this.roamPitch = 0;
        this.throttle = this.instinct.cruiseEffort;

        // Spread siblings out rather than stacking them in one horizontal line.
        this.homeDepth = clamp(
            this.instinct.preferredDepth + (rng.next() - 0.5) * this.instinct.depthTolerance,
            0.08, 0.9,
        );

        /** What it is currently going after, for the UI to report. */
        this.target = null;
    }

    /**
     * @param {object} senses from sense()
     * @param {import('./world.js').Swimmer} self
     * @param {import('../tank/tank.js').Tank} tank
     * @param {number} dt
     * @returns {Record<string, number>} actions
     */
    decide(senses, self, tank, dt) {
        this.courseTimer -= dt;
        this.dartTimer -= dt;

        const actions = createActions();
        const body = self.body;

        this.target = senses.nearestFood;

        if (this.target) this.#pursue(actions, body, this.target, tank);
        else this.#roam(actions, body, tank, dt);

        this.#avoid(actions, senses, body, tank);
        return actions;
    }

    // --- going after food ---------------------------------------------------

    #pursue(actions, body, food, tank) {
        const distance = food.distance;

        // Face the food. A fish cannot swim sideways, so turning around first
        // is the whole manoeuvre when the food is behind it.
        this.facing = food.dx >= 0 ? 1 : -1;
        this.#face(actions, body, this.facing);

        // Aim the nose at it, then swim.
        this.#aimAt(actions, body, food.dx, food.dy);

        const closing = clamp(distance / (body.physical.length * 3), 0.25, 1);
        actions[MOVE_FORWARD] = closing;

        // Trim with the bladder as well, so the fish does not have to fight
        // its own buoyancy the whole way down or up.
        this.#trim(actions, body, body.y + food.dy);

        if (distance <= body.physical.length * BITE_REACH) {
            // Close enough to bite: stop swimming through it and eat.
            actions[EAT] = 1;
            actions[BRAKE] = 0.6;
            actions[MOVE_FORWARD] = 0.15;
        }
    }

    // --- roaming ------------------------------------------------------------

    #roam(actions, body, tank, dt) {
        if (this.courseTimer <= 0) this.#chooseCourse();

        this.#face(actions, body, this.facing);

        const margin = Math.max(tank.tileSize, body.physical.length);
        if (body.x < margin) this.facing = 1;
        else if (body.x > tank.width - margin) this.facing = -1;

        const targetY = this.#targetDepth(body, tank, margin);
        this.#aimAt(actions, body, this.facing, this.roamPitch + (targetY - body.y) * 0.03);
        this.#trim(actions, body, targetY);

        actions[MOVE_FORWARD] = this.dartTimer > 0 ? 1 : this.throttle;
    }

    #chooseCourse() {
        const { restlessness, cruiseEffort, boldness } = this.instinct;
        this.courseTimer = (1.2 + this.rng.next() * 3.5) / restlessness;
        this.roamPitch = (this.rng.next() - 0.5) * 0.5;
        this.throttle = clamp(cruiseEffort * (0.7 + this.rng.next() * 0.7), 0.08, 1);

        if (this.rng.chance(0.25)) this.facing = -this.facing;
        if (this.rng.chance(boldness * 0.35)) this.dartTimer = 0.4 + this.rng.next() * 0.8;
    }

    #targetDepth(body, tank, margin) {
        const floorY = tank.floorYAt(body.x);
        return clamp(this.homeDepth * tank.height, margin, Math.max(margin, floorY - margin));
    }

    // --- getting out of the way ---------------------------------------------

    #avoid(actions, senses, body, tank) {
        const { blocked } = senses;
        if (blocked.front < 0.45) return;

        // Something solid ahead. Climb over it if there is room, duck if not,
        // and turn around outright when it is right on the nose.
        const urgency = clamp(blocked.front, 0, 1);
        if (blocked.above < 0.5) {
            actions[TILT_UP] = Math.max(actions[TILT_UP], urgency);
            actions[FLOAT_UP] = Math.max(actions[FLOAT_UP], urgency * 0.6);
            actions[SINK] = 0;
        } else {
            actions[TILT_DOWN] = Math.max(actions[TILT_DOWN], urgency);
        }

        if (blocked.front > 0.85) {
            this.facing = -this.facing;
            this.#face(actions, body, this.facing);
            actions[MOVE_FORWARD] = Math.min(actions[MOVE_FORWARD], 0.4);
        }
    }

    // --- turning senses into the documented actions -------------------------

    /** Ask for a flip if the body is not already facing the way we want. */
    #face(actions, body, wanted) {
        const { facing } = decomposeHeading(body.heading);
        if (facing === wanted) return;
        if (wanted > 0) actions[FLIP_RIGHT] = 1;
        else actions[FLIP_LEFT] = 1;
    }

    /**
     * Tilt toward a direction. Tilt is incremental, so this is a nudge each
     * tick rather than a heading to snap to.
     */
    #aimAt(actions, body, dx, dy) {
        const wanted = clamp(Math.atan2(dy, Math.abs(dx) || 1e-6), -MAX_PITCH, MAX_PITCH);
        const { pitch } = decomposeHeading(body.heading);
        const error = wanted - pitch;

        if (Math.abs(error) < 0.03) return;
        // Positive pitch is downward on screen.
        const strength = clamp(Math.abs(error) * 1.6, 0.15, 1);
        if (error < 0) actions[TILT_UP] = strength;
        else actions[TILT_DOWN] = strength;
    }

    /**
     * Work the swim bladder toward a depth.
     *
     * The bladder saturates: in water too dense or too thin, a fish can empty
     * or fill it completely and still drift. Swimming is what it has left, so
     * a saturated fish also gets a pitch command from #aimAt above.
     */
    #trim(actions, body, targetY) {
        if (!body.hasSwimBladder) return;
        const error = targetY - body.y;
        if (Math.abs(error) < 4) return;

        const strength = clamp(Math.abs(error) / 60, 0.15, 1);
        if (error < 0) actions[FLOAT_UP] = strength;
        else actions[SINK] = strength;
    }
}
