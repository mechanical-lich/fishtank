import assert from 'node:assert';
import { SwimBody, angleDelta } from '../src/sim/body.js';
import { applyActions, MOVE_FORWARD, FLOAT_UP, SINK } from '../src/sim/actions.js';
import { Tank } from '../src/tank/tank.js';
import { makeBody, openTank, drive, DT } from './sim-helpers.js';

export function anEmptyBladderSinks() {
    const tank = openTank();
    const body = makeBody({ y: 100 });
    body.inflation = 0;
    const startY = body.y;
    drive(body, tank, {}, 2);
    assert.ok(body.y > startY + 5, `should have sunk, moved ${body.y - startY}`);
    assert.ok(body.vy > 0, 'should still be sinking');
}

export function aFullBladderLiftsAFishThatHasTheCapacity() {
    const tank = openTank();
    // Displacement at full inflation (1.13) beats its density (1.02), so it rises.
    const body = makeBody({ y: 200, tissueDensity: 1.02, bladderCapacity: 0.13 });
    body.inflation = 1;
    const startY = body.y;
    drive(body, tank, {}, 2);
    assert.ok(body.y < startY - 5, `should have risen, moved ${body.y - startY}`);
}

export function aFishTooDenseForItsBladderCannotFloat() {
    const tank = openTank();
    // Full inflation only reaches 1.02 displacement against 1.06 density.
    const body = makeBody({ y: 150, tissueDensity: 1.06, bladderCapacity: 0.02 });
    const startY = body.y;
    drive(body, tank, { [FLOAT_UP]: 1 }, 2);
    assert.ok(body.y > startY, 'a dense fish with a small bladder must still sink');
    assert.strictEqual(body.inflation, 1, 'it should at least have tried');
}

export function thereIsAnInflationThatHovers() {
    const tank = openTank();
    const tissueDensity = 1.04;
    const bladderCapacity = 0.08;

    // The water is stratified, so the setting that hovers depends on the depth
    // it is hovering at: displacement must match density *there*.
    const depth = 150;
    const water = tank.densityAt(depth);
    const neutral = (tissueDensity / water - 1) / bladderCapacity;

    const body = makeBody({ y: depth, tissueDensity, bladderCapacity });
    body.inflation = neutral;
    drive(body, tank, {}, 3);

    assert.ok(Math.abs(body.y - depth) < 1, `should have hovered, drifted ${body.y - depth}`);
    assert.ok(Math.abs(body.vy) < 0.5, `should be at rest vertically, vy=${body.vy}`);
}

export function aBladderSettingPicksADepthToHoverAt() {
    // The point of a stratified column: trim decides *where* a fish sits, and
    // it is pushed back toward that depth from either side.
    const tank = openTank({ stratification: 0.08 });
    const settle = (startY) => {
        const body = makeBody({ y: startY, tissueDensity: 1.03, bladderCapacity: 0.08 });
        body.inflation = 0.5;
        drive(body, tank, {}, 90);
        return body.y;
    };

    const fromAbove = settle(120);
    const fromBelow = settle(380);
    assert.ok(Math.abs(fromAbove - fromBelow) < 40,
        `should settle at the same depth from either side: ${fromAbove} vs ${fromBelow}`);
}

export function aUniformColumnIsTheDefault() {
    // No gradient unless a tank asks for one, so nothing holds a fish at a
    // depth for free and both the surface and the bed stay reachable.
    const tank = openTank();
    assert.strictEqual(tank.stratification, 0);
    assert.strictEqual(tank.densityAt(10), tank.densityAt(tank.height - 10));
}

export function aStratifiedColumnIsDenserWithDepth() {
    const tank = openTank({ stratification: 0.08 });
    assert.ok(tank.densityAt(tank.height * 0.9) > tank.densityAt(tank.height * 0.1));
    assert.ok(Math.abs(tank.densityAt(tank.height / 2) - tank.density) < 1e-9,
        'the middle of the column is the nominal density');
}

export function anIdleBladderHoldsItsTrim() {
    // No float or sink command must leave the bladder exactly where it was.
    const tank = openTank();
    const body = makeBody();
    body.inflation = 0.37;
    drive(body, tank, { [MOVE_FORWARD]: 0.5 }, 2);
    assert.strictEqual(body.inflation, 0.37);
}

export function denserWaterFloatsAFishBetter() {
    const inBrine = makeBody({ y: 150 });
    const inFresh = makeBody({ y: 150 });
    drive(inBrine, openTank({ density: 1.1 }), {}, 2);
    drive(inFresh, openTank({ density: 1 }), {}, 2);
    assert.ok(inBrine.y < inFresh.y, 'denser water should hold a fish higher');
}

export function strongerGravitySinksAFishFaster() {
    const heavy = makeBody({ y: 100 });
    const light = makeBody({ y: 100 });
    heavy.inflation = 0;
    light.inflation = 0;
    drive(heavy, openTank({ gravity: 260 }), {}, 1.5);
    drive(light, openTank({ gravity: 60 }), {}, 1.5);
    assert.ok(heavy.y > light.y, 'more gravity should mean a faster sink');
}

export function thrustDrivesTheFishAlongItsHeading() {
    const tank = openTank();

    const east = makeBody({ x: 300, heading: 0 });
    drive(east, tank, { [MOVE_FORWARD]: 1 }, 1);
    assert.ok(east.x > 300, 'heading 0 should swim right');

    const west = makeBody({ x: 300, heading: Math.PI });
    drive(west, tank, { [MOVE_FORWARD]: 1 }, 1);
    assert.ok(west.x < 300, 'heading PI should swim left');
}

export function dragCapsSpeed() {
    const tank = openTank();
    const body = makeBody({ x: 100, heading: 0 });

    drive(body, tank, { [MOVE_FORWARD]: 1 }, 15);
    const early = Math.hypot(body.vx, body.vy);
    drive(body, tank, { [MOVE_FORWARD]: 1 }, 15);
    const late = Math.hypot(body.vx, body.vy);

    assert.ok(Number.isFinite(late), 'speed must stay finite');
    assert.ok(Math.abs(late - early) < early * 0.05,
        `speed should have levelled off: ${early} then ${late}`);
}

export function streamlinedFishSwimFasterForTheSameThrust() {
    const tank = openTank();

    // Same mass, same thrust; one is a torpedo, the other a dinner plate.
    const sleek = makeBody({ heading: 0, length: 32, height: 10, forwardDrag: 0.5 / 3.2 });
    const disc = makeBody({ heading: 0, length: 20, height: 20, forwardDrag: 0.5 / 1.0 });

    drive(sleek, tank, { [MOVE_FORWARD]: 1 }, 4);
    drive(disc, tank, { [MOVE_FORWARD]: 1 }, 4);

    assert.ok(Math.abs(sleek.vx) > Math.abs(disc.vx),
        `sleek ${sleek.vx.toFixed(1)} should beat disc ${disc.vx.toFixed(1)}`);
}

export function broadsideDragKillsSidewaysDrift() {
    const tank = openTank();
    const body = makeBody({ heading: 0 });
    body.vx = 60; // along the body
    body.vy = 60; // straight across it

    drive(body, tank, {}, 0.5);

    assert.ok(Math.abs(body.vy) < Math.abs(body.vx),
        'sideways motion should bleed off faster than forward motion');
}

export function aCurrentCarriesADriftingFish() {
    const still = makeBody({ x: 300, y: 150 });
    const flowing = makeBody({ x: 300, y: 150 });
    drive(still, openTank(), {}, 2);
    drive(flowing, openTank({ current: { x: 40, y: 0 } }), {}, 2);
    assert.ok(flowing.x > still.x + 10, 'a current should push a drifting fish downstream');
}

export function turningTakesTheShortWayAround() {
    assert.ok(Math.abs(angleDelta(0.1, Math.PI * 2 - 0.1) + 0.2) < 1e-9);
    assert.ok(Math.abs(angleDelta(0, Math.PI / 2) - Math.PI / 2) < 1e-9);
}

export function headingStaysNormalized() {
    const tank = openTank();
    const body = makeBody({ heading: 0 });
    drive(body, tank, { tiltUp: 1, [MOVE_FORWARD]: 0.5 }, 5);
    assert.ok(body.heading >= 0 && body.heading < Math.PI * 2, `heading escaped: ${body.heading}`);
}

export function aSinkingFishLandsOnTheFloorInsteadOfThroughIt() {
    // Starting near the bed, because a horizontal fish presents its whole flank
    // to the water and genuinely does sink slowly. Dense enough to beat the
    // heavier water down there, since the column is stratified.
    const tank = openTank();
    const body = makeBody({ x: 300, y: tank.height - 80, tissueDensity: 1.2 });
    drive(body, tank, { [SINK]: 1 }, 30);

    assert.ok(!tank.isSolidAt(body.x, body.y), 'fish ended up inside the ground');
    assert.ok(body.y < tank.height, 'fish fell out of the tank');
    assert.ok(body.grounded, 'fish should be resting on the bottom');
}

export function theGlassHoldsTheFishIn() {
    const tank = openTank();
    const body = makeBody({ x: 40, heading: Math.PI });
    drive(body, tank, { [MOVE_FORWARD]: 1 }, 6);
    assert.ok(body.x > 0, 'fish swam out through the left wall');
    assert.ok(tank.contains(body.x, body.y), 'fish left the tank');
}

export function physicsAreDeterministic() {
    const actions = { [MOVE_FORWARD]: 0.7, tiltDown: 0.3 };
    const a = drive(makeBody(), openTank(), actions, 3);
    const b = drive(makeBody(), openTank(), actions, 3);
    assert.deepStrictEqual([a.x, a.y, a.vx, a.vy, a.heading], [b.x, b.y, b.vx, b.vy, b.heading]);
}

export function theBladderTakesTimeToFill() {
    const tank = openTank();
    const slow = makeBody({ bladderResponse: 0.3 });
    const fast = makeBody({ bladderResponse: 1.6 });
    slow.inflation = 0;
    fast.inflation = 0;

    drive(slow, tank, { [FLOAT_UP]: 1 }, 0.5);
    drive(fast, tank, { [FLOAT_UP]: 1 }, 0.5);

    assert.ok(fast.inflation > slow.inflation, 'a responsive bladder should fill sooner');
    assert.ok(slow.inflation < 1, 'inflation should not be instant');
}

export function commandsExpireEachTick() {
    // A body whose mind goes quiet must coast, not keep accelerating forever.
    const tank = openTank();
    const body = makeBody({ heading: 0 });
    applyActions(body, { [MOVE_FORWARD]: 1 }, DT);
    body.step(tank, DT);
    assert.strictEqual(body.thrustCommand, 0, 'thrust should not carry over');

    const before = Math.abs(body.vx);
    for (let i = 0; i < 60; i++) body.step(tank, DT);
    assert.ok(Math.abs(body.vx) < before, 'a coasting fish should slow down');
}

export function waterPropertiesAreConfigurablePerTank() {
    const tank = new Tank({ widthTiles: 40, heightTiles: 20, gravity: 500, density: 1.2, viscosity: 2 });
    assert.strictEqual(tank.gravity, 500);
    assert.strictEqual(tank.density, 1.2);
    assert.strictEqual(tank.viscosity, 2);
}
