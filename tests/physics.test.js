import assert from 'node:assert';
import { SwimBody, angleDelta } from '../src/sim/body.js';
import { Tank } from '../src/tank/tank.js';

/** A tank with a flat floor near the bottom and nothing else in the way. */
const openTank = (overrides = {}) => new Tank({
    widthTiles: 60,
    heightTiles: 30,
    tileSize: 16,
    seed: 5,
    terrain: { waterFraction: 0.95, roughness: 0, rockiness: 0, plantDensity: 0 },
    ...overrides,
});

/** A body built from explicit numbers, so each test isolates one variable. */
function makeBody({
    x = 200, y = 100, heading = 0,
    volume = 200, length = 30, height = 14,
    tissueDensity = 1.02, bladderCapacity = 0.08, bladderResponse = 5,
    turnAgility = 1, thrust = 900, forwardDrag = 0.25, lateralDrag = 2.4,
} = {}) {
    return new SwimBody({
        x, y, heading,
        physical: {
            volume,
            mass: volume * tissueDensity,
            length, height,
            frontalArea: height,
            lateralArea: length,
            forwardDrag, lateralDrag,
            thrust,
        },
        physiology: { bladderCapacity, bladderResponse, turnAgility, tissueDensity, thrustPower: 1 },
    });
}

const DT = 1 / 60;
const drift = { targetHeading: 0, throttle: 0, inflation: 0.5 };

function run(body, tank, control, seconds) {
    const steps = Math.round(seconds / DT);
    for (let i = 0; i < steps; i++) body.step(tank, control, DT);
    return body;
}

export function anEmptyBladderSinks() {
    const tank = openTank();
    const body = makeBody({ y: 100 });
    const startY = body.y;
    run(body, tank, { ...drift, inflation: 0 }, 2);
    assert.ok(body.y > startY + 5, `should have sunk, moved ${body.y - startY}`);
    assert.ok(body.vy > 0, 'should still be sinking');
}

export function afullBladderLiftsAFishThatHasTheCapacity() {
    const tank = openTank();
    // Displacement at full inflation (1.13) beats its density (1.02), so it rises.
    const body = makeBody({ y: 200, tissueDensity: 1.02, bladderCapacity: 0.13 });
    const startY = body.y;
    run(body, tank, { ...drift, inflation: 1 }, 2);
    assert.ok(body.y < startY - 5, `should have risen, moved ${body.y - startY}`);
}

export function aFishTooDenseForItsBladderCannotFloat() {
    const tank = openTank();
    // Full inflation only reaches 1.02 displacement against 1.06 density.
    const body = makeBody({ y: 150, tissueDensity: 1.06, bladderCapacity: 0.02 });
    const startY = body.y;
    run(body, tank, { ...drift, inflation: 1 }, 2);
    assert.ok(body.y > startY, 'a dense fish with a small bladder must still sink');
}

export function thereIsAnInflationThatHovers() {
    const tank = openTank();
    const tissueDensity = 1.04;
    const bladderCapacity = 0.08;
    // Displacement must equal density: 1 + inflation * capacity === tissueDensity.
    const neutral = (tissueDensity - 1) / bladderCapacity;

    const body = makeBody({ y: 150, tissueDensity, bladderCapacity });
    body.inflation = neutral;
    run(body, tank, { ...drift, inflation: neutral }, 3);

    assert.ok(Math.abs(body.y - 150) < 1, `should have hovered, drifted ${body.y - 150}`);
    assert.ok(Math.abs(body.vy) < 0.5, `should be at rest vertically, vy=${body.vy}`);
}

export function denserWaterFloatsAFishBetter() {
    const inBrine = makeBody({ y: 150 });
    const inFresh = makeBody({ y: 150 });
    run(inBrine, openTank({ density: 1.1 }), { ...drift, inflation: 0.5 }, 2);
    run(inFresh, openTank({ density: 1 }), { ...drift, inflation: 0.5 }, 2);
    assert.ok(inBrine.y < inFresh.y, 'denser water should hold a fish higher');
}

export function strongerGravitySinksAFishFaster() {
    const heavy = makeBody({ y: 100 });
    const light = makeBody({ y: 100 });
    run(heavy, openTank({ gravity: 260 }), { ...drift, inflation: 0 }, 1.5);
    run(light, openTank({ gravity: 60 }), { ...drift, inflation: 0 }, 1.5);
    assert.ok(heavy.y > light.y, 'more gravity should mean a faster sink');
}

export function thrustDrivesTheFishAlongItsHeading() {
    const tank = openTank();

    const east = makeBody({ x: 300, heading: 0 });
    run(east, tank, { targetHeading: 0, throttle: 1, inflation: 0.5 }, 1);
    assert.ok(east.x > 300, 'heading 0 should swim right');

    const west = makeBody({ x: 300, heading: Math.PI });
    run(west, tank, { targetHeading: Math.PI, throttle: 1, inflation: 0.5 }, 1);
    assert.ok(west.x < 300, 'heading PI should swim left');
}

export function dragCapsSpeed() {
    const tank = openTank();
    const body = makeBody({ x: 100, heading: 0 });
    const control = { targetHeading: 0, throttle: 1, inflation: 0.5 };

    run(body, tank, control, 15);
    const early = Math.hypot(body.vx, body.vy);
    run(body, tank, control, 15);
    const late = Math.hypot(body.vx, body.vy);

    assert.ok(Number.isFinite(late), 'speed must stay finite');
    assert.ok(Math.abs(late - early) < early * 0.05,
        `speed should have levelled off: ${early} then ${late}`);
}

export function streamlinedFishSwimFasterForTheSameThrust() {
    const tank = openTank();
    const control = { targetHeading: 0, throttle: 1, inflation: 0.5 };

    // Same mass, same thrust; one is a torpedo, the other a dinner plate.
    const sleek = makeBody({ heading: 0, length: 32, height: 10, forwardDrag: 0.5 / 3.2 });
    const disc = makeBody({ heading: 0, length: 20, height: 20, forwardDrag: 0.5 / 1.0 });

    run(sleek, tank, control, 4);
    run(disc, tank, control, 4);

    assert.ok(Math.abs(sleek.vx) > Math.abs(disc.vx),
        `sleek ${sleek.vx.toFixed(1)} should beat disc ${disc.vx.toFixed(1)}`);
}

export function broadsideDragKillsSidewaysDrift() {
    const tank = openTank();
    const body = makeBody({ heading: 0 });
    body.vx = 60; // along the body
    body.vy = 60; // straight across it

    run(body, tank, { ...drift, throttle: 0 }, 0.5);

    assert.ok(Math.abs(body.vy) < Math.abs(body.vx),
        'sideways motion should bleed off faster than forward motion');
}

export function aCurrentCarriesADriftingFish() {
    const still = makeBody({ x: 300, y: 150 });
    const flowing = makeBody({ x: 300, y: 150 });
    run(still, openTank(), { ...drift, throttle: 0 }, 2);
    run(flowing, openTank({ current: { x: 40, y: 0 } }), { ...drift, throttle: 0 }, 2);
    assert.ok(flowing.x > still.x + 10, 'a current should push a drifting fish downstream');
}

export function turningConvergesOnTheTargetHeading() {
    const tank = openTank();
    const body = makeBody({ heading: 0 });
    const target = Math.PI * 0.75;
    run(body, tank, { targetHeading: target, throttle: 0.2, inflation: 0.5 }, 4);
    assert.ok(Math.abs(angleDelta(body.heading, target)) < 0.05,
        `heading ${body.heading} never reached ${target}`);
}

export function turningTakesTheShortWayAround() {
    assert.ok(Math.abs(angleDelta(0.1, Math.PI * 2 - 0.1) + 0.2) < 1e-9);
    assert.ok(Math.abs(angleDelta(0, Math.PI / 2) - Math.PI / 2) < 1e-9);
}

export function headingStaysNormalized() {
    const tank = openTank();
    const body = makeBody({ heading: 0 });
    run(body, tank, { targetHeading: -3, throttle: 0.5, inflation: 0.5 }, 5);
    assert.ok(body.heading >= 0 && body.heading < Math.PI * 2, `heading escaped: ${body.heading}`);
}

export function aSinkingFishLandsOnTheFloorInsteadOfThroughIt() {
    // Starting near the bed, because a horizontal fish presents its whole flank
    // to the water and genuinely does sink slowly.
    const tank = openTank();
    const body = makeBody({ x: 300, y: tank.height - 80 });
    run(body, tank, { ...drift, inflation: 0 }, 30);

    assert.ok(!tank.isSolidAt(body.x, body.y), 'fish ended up inside the ground');
    assert.ok(body.y < tank.height, 'fish fell out of the tank');
    assert.ok(body.grounded, 'fish should be resting on the bottom');
}

export function theGlassHoldsTheFishIn() {
    const tank = openTank();
    const body = makeBody({ x: 40, heading: Math.PI });
    run(body, tank, { targetHeading: Math.PI, throttle: 1, inflation: 0.5 }, 6);
    assert.ok(body.x > 0, 'fish swam out through the left wall');
    assert.ok(tank.contains(body.x, body.y), 'fish left the tank');
}

export function physicsAreDeterministic() {
    const control = { targetHeading: 1, throttle: 0.7, inflation: 0.3 };
    const a = run(makeBody(), openTank(), control, 3);
    const b = run(makeBody(), openTank(), control, 3);
    assert.deepStrictEqual([a.x, a.y, a.vx, a.vy, a.heading], [b.x, b.y, b.vx, b.vy, b.heading]);
}

export function theBladderTakesTimeToFill() {
    const tank = openTank();
    const slow = makeBody({ bladderResponse: 0.3 });
    const fast = makeBody({ bladderResponse: 1.6 });
    slow.inflation = 0;
    fast.inflation = 0;

    run(slow, tank, { ...drift, inflation: 1 }, 0.5);
    run(fast, tank, { ...drift, inflation: 1 }, 0.5);

    assert.ok(fast.inflation > slow.inflation, 'a responsive bladder should fill sooner');
    assert.ok(slow.inflation < 1, 'inflation should not be instant');
}
