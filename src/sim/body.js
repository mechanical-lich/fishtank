// Thrust-based body physics for a swimming fish.
//
// There are no muscles or joints here. A fish is a point mass with a heading
// that pushes itself forward, and the interesting behaviour comes from three
// forces fighting each other: thrust along the heading, the gap between weight
// and buoyancy, and drag that depends on which way the body is pointing.
//
// Screen conventions: +x is right, +y is down, heading 0 points right.

const TAU = Math.PI * 2;

/** Shortest signed angle from a to b, in (-PI, PI]. */
export function angleDelta(a, b) {
    let d = (b - a) % TAU;
    if (d > Math.PI) d -= TAU;
    if (d < -Math.PI) d += TAU;
    return d;
}

export class SwimBody {
    /**
     * @param {{x: number, y: number, heading?: number, physical: object,
     *          physiology: object}} options
     */
    constructor({ x, y, heading = 0, physical, physiology }) {
        this.x = x;
        this.y = y;
        this.vx = 0;
        this.vy = 0;
        this.heading = heading;

        this.physical = physical;
        this.physiology = physiology;

        // How full the swim bladder is, 0 to 1. Starts neutral-ish.
        this.inflation = 0.5;

        this.grounded = false;
        this.bumped = false;
    }

    get speed() { return Math.hypot(this.vx, this.vy); }

    /** Half extents used for collision, a little tighter than the sprite. */
    get halfWidth() { return this.physical.length * 0.32; }
    get halfHeight() { return this.physical.height * 0.32; }

    /**
     * Advance one fixed step.
     * @param {import('../tank/tank.js').Tank} tank
     * @param {{targetHeading: number, throttle: number, inflation: number}} control
     * @param {number} dt seconds
     */
    step(tank, control, dt) {
        this.#turnToward(control.targetHeading, dt);
        this.#breatheBladder(control.inflation, dt);

        const { fx, fy } = this.#forces(tank, control.throttle);

        // Semi-implicit Euler: velocity first, then position, which stays
        // stable with strong drag far better than the explicit form.
        const mass = this.physical.mass;
        this.vx += (fx / mass) * dt;
        this.vy += (fy / mass) * dt;
        this.x += this.vx * dt;
        this.y += this.vy * dt;

        this.#resolveCollisions(tank);
    }

    #turnToward(targetHeading, dt) {
        const { turnAgility } = this.physiology;
        // Long bodies swing around more slowly than stubby ones.
        const agility = turnAgility * (20 / Math.max(12, this.physical.length));
        const maxTurn = 2.4 * agility * dt;

        const delta = angleDelta(this.heading, targetHeading);
        this.heading += Math.abs(delta) <= maxTurn ? delta : Math.sign(delta) * maxTurn;
        this.heading = ((this.heading % TAU) + TAU) % TAU;
    }

    #breatheBladder(target, dt) {
        const rate = this.physiology.bladderResponse * dt;
        const delta = (target ?? 0.5) - this.inflation;
        this.inflation += Math.abs(delta) <= rate ? delta : Math.sign(delta) * rate;
        this.inflation = Math.min(1, Math.max(0, this.inflation));
    }

    #forces(tank, throttle) {
        const { volume, mass, forwardDrag, lateralDrag, frontalArea, lateralArea } = this.physical;
        const { bladderCapacity } = this.physiology;

        const cos = Math.cos(this.heading);
        const sin = Math.sin(this.heading);

        // Drag acts on motion through the water, not motion over the ground.
        const rvx = this.vx - tank.current.x;
        const rvy = this.vy - tank.current.y;

        // Split that into "along the fish" and "across the fish". Broadside
        // drag is much higher, which is what keeps a fish tracking its heading
        // instead of sliding around like a hockey puck.
        const forward = rvx * cos + rvy * sin;
        const lateral = -rvx * sin + rvy * cos;

        const q = 0.5 * tank.density * tank.viscosity;
        const dragForward = -q * forwardDrag * frontalArea * Math.abs(forward) * forward;
        const dragLateral = -q * lateralDrag * lateralArea * Math.abs(lateral) * lateral;

        const thrust = this.physical.thrust * Math.max(0, Math.min(1, throttle));

        let fx = (thrust + dragForward) * cos - dragLateral * sin;
        let fy = (thrust + dragForward) * sin + dragLateral * cos;

        // Weight pulls down; the water pushes back on whatever the fish
        // displaces. The swim bladder adds displacement without adding mass,
        // which is the whole point of the organ.
        const displacement = volume * (1 + this.inflation * bladderCapacity);
        fy += tank.gravity * (mass - tank.density * displacement);

        return { fx, fy };
    }

    /** Keep the fish out of the ground and inside the glass. */
    #resolveCollisions(tank) {
        const hw = this.halfWidth;
        const hh = this.halfHeight;
        const bounce = 0.15;

        this.grounded = false;
        this.bumped = false;

        // The glass.
        if (this.x < hw) { this.x = hw; this.vx = Math.abs(this.vx) * bounce; this.bumped = true; }
        if (this.x > tank.width - hw) {
            this.x = tank.width - hw;
            this.vx = -Math.abs(this.vx) * bounce;
            this.bumped = true;
        }
        if (this.y < hh) { this.y = hh; this.vy = Math.abs(this.vy) * bounce; this.bumped = true; }
        if (this.y > tank.height - hh) {
            this.y = tank.height - hh;
            this.vy = -Math.abs(this.vy) * bounce;
            this.bumped = true;
            this.grounded = true;
        }

        // The terrain, probed at the four extremes of the body.
        const size = tank.tileSize;

        if (tank.isSolidAt(this.x + hw, this.y)) {
            this.x = tank.tileX(this.x + hw) * size - hw - 0.01;
            this.vx = Math.min(this.vx, 0) * bounce;
            this.bumped = true;
        }
        if (tank.isSolidAt(this.x - hw, this.y)) {
            this.x = (tank.tileX(this.x - hw) + 1) * size + hw + 0.01;
            this.vx = Math.max(this.vx, 0) * bounce;
            this.bumped = true;
        }
        if (tank.isSolidAt(this.x, this.y + hh)) {
            this.y = tank.tileY(this.y + hh) * size - hh - 0.01;
            this.vy = Math.min(this.vy, 0) * bounce;
            this.bumped = true;
            this.grounded = true;
        }
        if (tank.isSolidAt(this.x, this.y - hh)) {
            this.y = (tank.tileY(this.y - hh) + 1) * size + hh + 0.01;
            this.vy = Math.max(this.vy, 0) * bounce;
            this.bumped = true;
        }

        // Resting on the bed only registers on the frame the fish actually
        // sinks into it, which flickers once it settles. Probe just below
        // instead, so "am I on the ground" is a question about where the fish
        // is rather than what happened this frame.
        if (!this.grounded) {
            this.grounded = tank.isSolidAt(this.x, this.y + hh + 1) ||
                this.y + hh + 1 >= tank.height;
        }
    }
}
