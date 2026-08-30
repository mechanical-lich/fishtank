// The actions a fish can take, per docs/fish_actions.md.
//
// This is the whole vocabulary a mind has for driving a body. A brain will
// eventually emit these as neuron activations; for now the hard-coded pilot in
// pilot.js emits them. Either way the body only ever sees actions, so swapping
// the mind out changes nothing below this line.
//
// Every action carries an amount in [0, 1]. Booleans in the doc ("Flip", "Eat")
// are just actions whose amount is either 0 or 1.

export const TILT_UP = 'tiltUp';
export const TILT_DOWN = 'tiltDown';
export const MOVE_FORWARD = 'moveForward';
export const MOVE_BACKWARD = 'moveBackward';
export const BRAKE = 'brake';
export const FLIP_LEFT = 'flipLeft';
export const FLIP_RIGHT = 'flipRight';
export const FLIP = 'flip';
export const EAT = 'eat';
export const BITE = 'bite';
export const FLOAT_UP = 'floatUp';
export const SINK = 'sink';

export const ACTION_NAMES = [
    TILT_UP, TILT_DOWN, MOVE_FORWARD, MOVE_BACKWARD, BRAKE,
    FLIP_LEFT, FLIP_RIGHT, FLIP, EAT, BITE, FLOAT_UP, SINK,
];

/** Actions only a fish with a swim bladder can take. */
export const BLADDER_ACTIONS = [FLOAT_UP, SINK];

/** A fresh set of actions, all off. */
export function createActions() {
    const actions = {};
    for (const name of ACTION_NAMES) actions[name] = 0;
    return actions;
}

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const amount = (actions, name) => clamp(actions[name] ?? 0, 0, 1);

/** Fish cannot tilt past this far from horizontal, so they never swim inverted. */
/**
 * How close to vertical a fish can aim. Real fish point straight up and down,
 * and this used to sit at 1.2 (69 degrees), which left a 21-degree cone above
 * and below that a fish physically could not swim into — food directly
 * overhead was unreachable by tail alone.
 *
 * Not pi/2, though. Heading is one angle, split into a facing and a pitch by
 * the sign of its cosine; at exactly vertical that cosine is zero and the
 * facing flips on floating-point noise, so the sprite would mirror at random
 * and `flip` would fire against a direction that keeps changing. At 1.5 the
 * cosine is still 0.07 — a clear sign, no flicker — and the fish is within
 * four degrees of vertical, which is straight up for every purpose that
 * matters here.
 */
export const MAX_PITCH = 1.5; // radians, within 4 degrees of vertical

/** Backing up is much weaker than swimming forward; fins are not built for it. */
const BACKWARD_EFFICIENCY = 0.35;

/** How hard braking bleeds off speed, per second. */
const BRAKE_STRENGTH = 3.5;

/** Seconds a fish must wait between flips, so a twitchy mind cannot vibrate. */
const FLIP_COOLDOWN = 0.25;

/**
 * Split a heading into which way the fish faces and how steeply it is angled.
 * Pitch is positive downward, matching screen coordinates.
 */
export function decomposeHeading(heading) {
    const cos = Math.cos(heading);
    const sin = Math.sin(heading);
    const facing = cos >= 0 ? 1 : -1;
    return { facing, pitch: Math.atan2(sin, facing * cos) };
}

/** The inverse: rebuild a heading from a facing and a pitch. */
export function composeHeading(facing, pitch) {
    return Math.atan2(Math.sin(pitch), facing * Math.cos(pitch));
}

/**
 * Apply one tick of actions to a body.
 *
 * Movement actions set commands the physics step consumes; tilt, flip and the
 * swim bladder change the body's state directly. Eating and biting are resolved
 * by the world, which is the only thing that knows what is in front of a mouth.
 *
 * @param {import('./body.js').SwimBody} body
 * @param {Record<string, number>} actions
 * @param {number} dt
 */
export function applyActions(body, actions, dt) {
    body.flipCooldown = Math.max(0, body.flipCooldown - dt);

    applyTilt(body, actions, dt);
    applyFlip(body, actions);
    applyBladder(body, actions, dt);

    // Thrust is a single signed command: forward wins ties with backward.
    const forward = amount(actions, MOVE_FORWARD);
    const backward = amount(actions, MOVE_BACKWARD);
    if (forward > 0) body.thrustCommand = forward;
    else if (backward > 0) body.thrustCommand = -backward * BACKWARD_EFFICIENCY;
    else body.thrustCommand = 0;

    // Braking negates thrust outright, then actively sheds speed.
    const braking = amount(actions, BRAKE);
    if (braking > 0) body.thrustCommand = 0;
    body.brakeCommand = braking * BRAKE_STRENGTH;
}

function applyTilt(body, actions, dt) {
    const net = amount(actions, TILT_UP) - amount(actions, TILT_DOWN);
    if (net === 0) return;

    const { facing, pitch } = decomposeHeading(body.heading);
    // Up is negative pitch on screen, so tilting up subtracts.
    const next = clamp(pitch - net * body.turnRate * dt, -MAX_PITCH, MAX_PITCH);
    body.heading = composeHeading(facing, next);
}

function applyFlip(body, actions) {
    if (body.flipCooldown > 0) return;

    const { facing, pitch } = decomposeHeading(body.heading);
    let wanted = facing;

    if (amount(actions, FLIP) > 0) wanted = -facing;
    if (amount(actions, FLIP_LEFT) > 0) wanted = -1;
    if (amount(actions, FLIP_RIGHT) > 0) wanted = 1;

    if (wanted === facing) return;

    // Flipping mirrors the body about the vertical, which keeps the fish
    // angled exactly as it was and simply pointed the other way.
    body.heading = composeHeading(wanted, pitch);
    body.flipCooldown = FLIP_COOLDOWN;
}

function applyBladder(body, actions, dt) {
    if (!body.hasSwimBladder) return;

    const net = amount(actions, FLOAT_UP) - amount(actions, SINK);
    if (net === 0) return; // no command holds the current trim

    const rate = body.physiology.bladderResponse * dt;
    body.inflation = clamp(body.inflation + net * rate, 0, 1);
}
