// What a fish can perceive, per docs/fish_senses.md.
//
// The named fields here are the inputs a brain's attention lobe will receive
// (`0_is_food`, `blocked_front`, and so on). They are produced as a flat map so
// the eventual brain port can feed them straight in, dropping any input with no
// matching neuron.
//
// Alongside that map, sense() returns the objects themselves. A neural mind will
// never use those, but the hard-coded pilot needs somewhere to steer toward, and
// building a second lookup path for it would be a lie about how fish see.

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

/** How far a fish can see, as a multiple of its own length. */
const SIGHT_RANGE = 7;

/** How many objects the eyes report, nearest first: one per attention slot. */
export const ATTENTION_SLOTS = 5;

/**
 * @param {import('./world.js').Swimmer} self
 * @param {import('./world.js').World} world
 * @returns {{inputs: Record<string, number>, seen: object[], nearestFood: object|null,
 *            blocked: object, range: number}}
 */
export function sense(self, world, focusSlot = null) {
    const range = self.body.physical.length * SIGHT_RANGE;
    const inputs = {};

    const seen = look(self, world, range);
    for (let i = 0; i < seen.length; i++) describeObject(inputs, i, seen[i], range);
    // Slots beyond what is visible are simply not written. Every neuron clears
    // its own external input each tick, so an empty slot reads as zero.

    const blocked = feelTerrain(self, world.tank, range);
    inputs.blocked_front = blocked.front;
    inputs.blocked_back = blocked.back;
    inputs.blocked_above = blocked.above;
    inputs.blocked_below = blocked.below;

    const touch = feelTouch(self);
    inputs.bumped_front = touch.front;
    inputs.bumped_back = touch.back;
    inputs.bumped_above = touch.above;
    inputs.bumped_below = touch.below;

    const nearestFood = seen.find((o) => o.isFood || o.isMeat) ?? null;

    // Attention slots carry no direction, so spatial relations exist only for
    // the one object the fish is attending to. Without this a brain would know
    // food was nearby and how close, with no way to work out which way to turn.
    //
    // Which slot that is comes from the brain's own focus lobe, decided on the
    // previous tick — a brain cannot attend to something it has not yet seen,
    // so a one-tick lag is inherent. A mind with no focus lobe (the hard-coded
    // pilot) passes null and simply gets the nearest thing.
    const focus = (focusSlot !== null && seen[focusSlot]) ? seen[focusSlot] : (seen[0] ?? null);
    describeFocus(inputs, focus, self, range, world);

    inputs.hunger = self.hunger ?? 0;

    return { inputs, seen, nearestFood, focus, blocked, range };
}

/**
 * Relational predicates about the one object in focus, in the fish's own frame.
 * With no focus every `it_*` input is simply absent, and the neurons that would
 * have received them auto-clear when their external input is consumed.
 */
function describeFocus(inputs, focus, self, range, world) {
    if (!focus) return;

    const heading = self.body.heading;
    const hx = Math.cos(heading);
    const hy = Math.sin(heading);
    const spread = Math.max(1, focus.distance);
    // Unit vector from the fish to the thing it is attending to.
    const tx = focus.dx / spread;
    const ty = focus.dy / spread;

    inputs.it_is_fish = focus.isFish ? 1 : 0;
    inputs.it_is_food = focus.isFood ? 1 : 0;
    inputs.it_is_meat = focus.isMeat ? 1 : 0;
    inputs.it_is_plant = focus.isPlant ? 1 : 0;

    // All four are in the fish's own frame, and proportional rather than flags.
    //
    // World-space versions do not work: tilting does not change where the food
    // is, so "it is below me" stays true no matter how the fish aims, and it
    // latches on tilt_down forever — thrusting never wins again and the fish
    // sinks while it stares. Measured against the fish's heading these go to
    // zero the moment it is pointed at the target, which closes the loop and
    // hands the decision back to swimming.
    const forward = tx * hx + ty * hy;      // 1 when dead ahead
    const offAxis = hx * ty - hy * tx;      // >0 when the nose must come down

    inputs.it_is_in_front_of_me = clamp01(forward);
    inputs.it_is_behind_me = clamp01(-forward);
    inputs.it_is_above_me = clamp01(-offAxis);
    inputs.it_is_below_me = clamp01(offAxis);
    // Measured from the mouth against the same reach the world uses to settle
    // eating. When this was a generous radius from the fish's centre instead,
    // it read true on 95% of the ticks the fish could not actually reach
    // anything — so brains sat chewing on empty water rather than swimming.
    inputs.it_is_in_range = withinMouthReach(focus, self) ? 1 : 0;
    inputs.it_distance = clamp01(1 - focus.distance / range);

    const mySize = self.fish?.area ?? 0;
    const itsSize = focus.isFish ? (focus.ref.fish?.area ?? 0) : 0;
    inputs.it_is_bigger_than_me = itsSize > mySize * 1.2 ? 1 : 0;
}

/** Exactly the test World uses when it settles what a mouth can reach. */
function withinMouthReach(focus, self) {
    const mouth = self.body.mouth;
    const reach = self.body.physical.length * 0.45;
    const size = focus.ref?.size ?? 0;
    return Math.hypot(focus.ref.x - mouth.x, focus.ref.y - mouth.y) <= reach + size;
}

/** Everything within sight, nearest first. */
function look(self, world, range) {
    const found = [];

    for (const food of world.food) {
        if (food.eaten || food.spoiled) continue;
        const dx = food.x - self.body.x;
        const dy = food.y - self.body.y;
        const distance = Math.hypot(dx, dy);
        if (distance > range) continue;
        found.push({
            ref: food, dx, dy, distance,
            isFish: false,
            isFood: food.isFood,
            isMeat: food.isMeat,
            isPlant: false,
            color: food.color,
        });
    }

    for (const other of world.swimmers) {
        if (other === self) continue;
        const dx = other.x - self.body.x;
        const dy = other.y - self.body.y;
        const distance = Math.hypot(dx, dy);
        if (distance > range) continue;
        found.push({
            ref: other, dx, dy, distance,
            isFish: true,
            isFood: false,
            isMeat: false,
            isPlant: false,
            color: other.fish.palette[2],
        });
    }

    found.sort((a, b) => a.distance - b.distance);
    return found.slice(0, ATTENTION_SLOTS);
}

function describeObject(inputs, i, object, range) {
    const [r, g, b] = object.color ?? [0, 0, 0];
    inputs[`${i}_is_fish`] = object.isFish ? 1 : 0;
    inputs[`${i}_is_food`] = object.isFood ? 1 : 0;
    inputs[`${i}_is_meat`] = object.isMeat ? 1 : 0;
    inputs[`${i}_is_plant`] = object.isPlant ? 1 : 0;
    // 0 at the edge of vision, 1 when it is right there.
    inputs[`${i}_distance`] = clamp01(1 - object.distance / range);
    inputs[`${i}_color_r`] = r / 255;
    inputs[`${i}_color_g`] = g / 255;
    inputs[`${i}_color_b`] = b / 255;
}

/**
 * How close the ground is in each direction: 0 is clear, 1 is right there.
 * Front and back are relative to the fish; above and below are absolute.
 */
function feelTerrain(self, tank, range) {
    const { body } = self;
    const reach = Math.min(range, body.physical.length * 3);
    const cos = Math.cos(body.heading);
    const sin = Math.sin(body.heading);

    return {
        front: castRay(tank, body.x, body.y, cos, sin, reach),
        back: castRay(tank, body.x, body.y, -cos, -sin, reach),
        above: castRay(tank, body.x, body.y, 0, -1, reach),
        below: castRay(tank, body.x, body.y, 0, 1, reach),
    };
}

/**
 * Step along a direction until something solid or the glass stops us.
 *
 * The water surface and the tank floor count: to a fish they are as real a
 * boundary as rock, and they are what it needs to feel in order to stay off.
 */
function castRay(tank, x, y, dx, dy, reach) {
    const steps = 8;
    for (let i = 1; i <= steps; i++) {
        const distance = (reach * i) / steps;
        const px = x + dx * distance;
        const py = y + dy * distance;
        if (tank.isSolidAt(px, py) || !tank.contains(px, py)) {
            return clamp01(1 - distance / reach);
        }
    }
    return 0;
}

/** Which way the fish was hit, from the collision the body already recorded. */
function feelTouch(self) {
    const { body } = self;
    const touch = { front: 0, back: 0, above: 0, below: 0 };
    if (!body.bumped) return touch;

    if (body.grounded) touch.below = 1;
    // Running into something head-on shows up as the body having been stopped.
    if (body.bumped && !body.grounded) touch.front = 1;
    return touch;
}
