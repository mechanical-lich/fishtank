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

/** How many objects the eyes report, nearest first. */
const MAX_SEEN = 4;

/**
 * @param {import('./world.js').Swimmer} self
 * @param {import('./world.js').World} world
 * @returns {{inputs: Record<string, number>, seen: object[], nearestFood: object|null,
 *            blocked: object, range: number}}
 */
export function sense(self, world) {
    const range = self.body.physical.length * SIGHT_RANGE;
    const inputs = {};

    const seen = look(self, world, range);
    for (let i = 0; i < seen.length; i++) describeObject(inputs, i, seen[i], range);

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

    return { inputs, seen, nearestFood, blocked, range };
}

/** Everything within sight, nearest first. */
function look(self, world, range) {
    const found = [];

    for (const food of world.food) {
        if (food.eaten) continue;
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
    return found.slice(0, MAX_SEEN);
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

/** Step along a direction until something solid or the glass stops us. */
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
