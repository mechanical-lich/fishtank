import assert from 'node:assert';
import {
    applyActions, createActions, decomposeHeading, composeHeading,
    ACTION_NAMES, MAX_PITCH,
    TILT_UP, TILT_DOWN, MOVE_FORWARD, MOVE_BACKWARD, BRAKE,
    FLIP, FLIP_LEFT, FLIP_RIGHT, FLOAT_UP, SINK, EAT, BITE,
} from '../src/sim/actions.js';
import { makeBody, openTank, drive, DT } from './sim-helpers.js';

const RIGHT = 0;
const LEFT = Math.PI;

// "Up" on screen is negative y, so a nose pointing up has negative sin(heading).
const noseHeight = (body) => -Math.sin(body.heading);

export function everyDocumentedActionExists() {
    // docs/fish_actions.md, in order.
    const documented = [
        TILT_UP, TILT_DOWN, MOVE_FORWARD, MOVE_BACKWARD, BRAKE,
        FLIP_LEFT, FLIP_RIGHT, FLIP, EAT, BITE, FLOAT_UP, SINK,
    ];
    assert.deepStrictEqual([...ACTION_NAMES].sort(), [...documented].sort());

    const actions = createActions();
    for (const name of documented) assert.strictEqual(actions[name], 0, `${name} missing`);
}

export function headingDecomposesAndRecomposes() {
    for (const heading of [0, 0.4, 1.2, Math.PI, Math.PI + 0.5, 5.9]) {
        const { facing, pitch } = decomposeHeading(heading);
        const rebuilt = composeHeading(facing, pitch);
        assert.ok(Math.abs(Math.cos(rebuilt) - Math.cos(heading)) < 1e-9, `x at ${heading}`);
        assert.ok(Math.abs(Math.sin(rebuilt) - Math.sin(heading)) < 1e-9, `y at ${heading}`);
    }
}

export function tiltUpRaisesTheNoseWhicheverWayTheFishFaces() {
    for (const heading of [RIGHT, LEFT]) {
        const body = makeBody({ heading });
        const before = noseHeight(body);
        applyActions(body, { [TILT_UP]: 1 }, DT * 10);
        assert.ok(noseHeight(body) > before,
            `tilting up while facing ${heading} pointed the nose down instead`);
    }
}

export function tiltDownLowersTheNoseWhicheverWayTheFishFaces() {
    for (const heading of [RIGHT, LEFT]) {
        const body = makeBody({ heading });
        const before = noseHeight(body);
        applyActions(body, { [TILT_DOWN]: 1 }, DT * 10);
        assert.ok(noseHeight(body) < before,
            `tilting down while facing ${heading} pointed the nose up instead`);
    }
}

export function tiltingNeverFlipsTheFishOverBackwards() {
    for (const [heading, action] of [[RIGHT, TILT_UP], [RIGHT, TILT_DOWN],
        [LEFT, TILT_UP], [LEFT, TILT_DOWN]]) {
        const body = makeBody({ heading });
        const facingBefore = decomposeHeading(body.heading).facing;

        for (let i = 0; i < 600; i++) applyActions(body, { [action]: 1 }, DT);

        const { facing, pitch } = decomposeHeading(body.heading);
        assert.strictEqual(facing, facingBefore, 'tilting must not turn the fish around');
        assert.ok(Math.abs(pitch) <= MAX_PITCH + 1e-9, `pitch ran away to ${pitch}`);
    }
}

export function tiltingIsGradualNotInstant() {
    const body = makeBody({ heading: RIGHT });
    applyActions(body, { [TILT_UP]: 1 }, DT);
    const { pitch } = decomposeHeading(body.heading);
    assert.ok(Math.abs(pitch) > 0, 'one tick should tilt a little');
    assert.ok(Math.abs(pitch) < MAX_PITCH * 0.5, 'one tick should not tilt all the way');
}

export function opposingTiltsCancel() {
    const body = makeBody({ heading: 0.3 });
    const before = body.heading;
    applyActions(body, { [TILT_UP]: 1, [TILT_DOWN]: 1 }, DT * 10);
    assert.strictEqual(body.heading, before);
}

export function flipTurnsTheFishAround() {
    const body = makeBody({ heading: RIGHT });
    assert.strictEqual(decomposeHeading(body.heading).facing, 1);

    applyActions(body, { [FLIP]: 1 }, DT);
    assert.strictEqual(decomposeHeading(body.heading).facing, -1);
}

export function flipLeftAndRightAreAbsolute() {
    const body = makeBody({ heading: RIGHT });

    applyActions(body, { [FLIP_LEFT]: 1 }, DT);
    assert.strictEqual(decomposeHeading(body.heading).facing, -1);

    // Asking again for the way it already faces changes nothing.
    body.flipCooldown = 0;
    applyActions(body, { [FLIP_LEFT]: 1 }, DT);
    assert.strictEqual(decomposeHeading(body.heading).facing, -1);

    body.flipCooldown = 0;
    applyActions(body, { [FLIP_RIGHT]: 1 }, DT);
    assert.strictEqual(decomposeHeading(body.heading).facing, 1);
}

export function flippingKeepsTheAngleOfTheBody() {
    const body = makeBody({ heading: 0 });
    for (let i = 0; i < 20; i++) applyActions(body, { [TILT_UP]: 1 }, DT);
    const pitchBefore = decomposeHeading(body.heading).pitch;

    body.flipCooldown = 0;
    applyActions(body, { [FLIP]: 1 }, DT);

    const { pitch } = decomposeHeading(body.heading);
    assert.ok(Math.abs(pitch - pitchBefore) < 1e-9,
        `flipping changed the pitch from ${pitchBefore} to ${pitch}`);
}

export function flippingHasACooldownSoAFishCannotVibrate() {
    const body = makeBody({ heading: RIGHT });
    applyActions(body, { [FLIP]: 1 }, DT);
    const after = decomposeHeading(body.heading).facing;

    // Immediately asking again is ignored.
    applyActions(body, { [FLIP]: 1 }, DT);
    assert.strictEqual(decomposeHeading(body.heading).facing, after);

    // Once the cooldown lapses it works again.
    for (let i = 0; i < 30; i++) applyActions(body, {}, DT);
    applyActions(body, { [FLIP]: 1 }, DT);
    assert.strictEqual(decomposeHeading(body.heading).facing, -after);
}

export function moveForwardAndBackwardOppose() {
    const forward = makeBody({ heading: RIGHT });
    applyActions(forward, { [MOVE_FORWARD]: 1 }, DT);
    assert.ok(forward.thrustCommand > 0);

    const backward = makeBody({ heading: RIGHT });
    applyActions(backward, { [MOVE_BACKWARD]: 1 }, DT);
    assert.ok(backward.thrustCommand < 0);

    assert.ok(Math.abs(backward.thrustCommand) < forward.thrustCommand,
        'backing up should be weaker than swimming forward');
}

export function backingUpMovesTheFishTailFirst() {
    const tank = openTank();
    const body = makeBody({ x: 300, heading: RIGHT });
    drive(body, tank, { [MOVE_BACKWARD]: 1 }, 2);
    assert.ok(body.x < 300, 'a fish backing up should end up behind where it started');
    assert.strictEqual(decomposeHeading(body.heading).facing, 1, 'without turning around');
}

export function throttleIsGraded() {
    const gentle = makeBody();
    const hard = makeBody();
    applyActions(gentle, { [MOVE_FORWARD]: 0.25 }, DT);
    applyActions(hard, { [MOVE_FORWARD]: 1 }, DT);
    assert.ok(hard.thrustCommand > gentle.thrustCommand * 3);
}

export function brakeNegatesThrustAndShedsSpeed() {
    const tank = openTank();
    const body = makeBody({ heading: RIGHT });
    drive(body, tank, { [MOVE_FORWARD]: 1 }, 3);
    const cruising = Math.abs(body.vx);
    assert.ok(cruising > 1, 'should have got moving first');

    // Braking while still asking to move forward: the brake wins.
    applyActions(body, { [MOVE_FORWARD]: 1, [BRAKE]: 1 }, DT);
    assert.strictEqual(body.thrustCommand, 0, 'brake should negate thrust');

    drive(body, tank, { [MOVE_FORWARD]: 1, [BRAKE]: 1 }, 1.5);
    assert.ok(Math.abs(body.vx) < cruising * 0.5,
        `braking should have shed speed: ${cruising} then ${Math.abs(body.vx)}`);
}

export function floatAndSinkWorkTheBladder() {
    const body = makeBody({ bladderResponse: 1 });
    body.inflation = 0.5;

    applyActions(body, { [FLOAT_UP]: 1 }, 0.2);
    assert.ok(body.inflation > 0.5, 'floating should inflate');

    const inflated = body.inflation;
    applyActions(body, { [SINK]: 1 }, 0.2);
    assert.ok(body.inflation < inflated, 'sinking should deflate');
}

export function theBladderStaysWithinItsLimits() {
    const body = makeBody({ bladderResponse: 5 });
    for (let i = 0; i < 200; i++) applyActions(body, { [FLOAT_UP]: 1 }, DT);
    assert.strictEqual(body.inflation, 1);

    for (let i = 0; i < 400; i++) applyActions(body, { [SINK]: 1 }, DT);
    assert.strictEqual(body.inflation, 0);
}

export function aFishWithNoBladderCannotFloatOrSink() {
    const body = makeBody({ bladderCapacity: 0 });
    assert.strictEqual(body.hasSwimBladder, false);

    const before = body.inflation;
    applyActions(body, { [FLOAT_UP]: 1 }, 1);
    assert.strictEqual(body.inflation, before, 'no bladder means no buoyancy control');
}

export function amountsAreClampedToTheUnitRange() {
    const body = makeBody();
    applyActions(body, { [MOVE_FORWARD]: 99 }, DT);
    assert.strictEqual(body.thrustCommand, 1);

    const other = makeBody();
    applyActions(other, { [MOVE_FORWARD]: -5 }, DT);
    assert.strictEqual(other.thrustCommand, 0);
}

export function theMouthSitsAtTheNose() {
    const right = makeBody({ x: 100, y: 100, heading: RIGHT });
    assert.ok(right.mouth.x > 100, 'a fish facing right has its mouth to the right');

    const left = makeBody({ x: 100, y: 100, heading: LEFT });
    assert.ok(left.mouth.x < 100, 'a fish facing left has its mouth to the left');
}
