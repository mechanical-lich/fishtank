import assert from 'node:assert';
import { World, FIXED_STEP } from '../src/sim/world.js';
import { Fish } from '../src/fish/fish.js';
import { RNG } from '../src/core/rng.js';

const makeWorld = (overrides = {}) => new World({
    seed: 'shoal',
    population: 14,
    tank: { widthTiles: 60, heightTiles: 32, tileSize: 16 },
    ...overrides,
});

const simulate = (world, seconds) => {
    const steps = Math.round(seconds / FIXED_STEP);
    for (let i = 0; i < steps; i++) world.stepOnce();
    return world;
};

export function aWorldStartsPopulatedInOpenWater() {
    const world = makeWorld();
    assert.strictEqual(world.swimmers.length, 14);
    for (const swimmer of world.swimmers) {
        assert.ok(!world.tank.isSolidAt(swimmer.x, swimmer.y), 'spawned inside rock');
        assert.ok(world.tank.contains(swimmer.x, swimmer.y), 'spawned outside the tank');
    }
}

export function fishStayInsideTheTank() {
    const world = simulate(makeWorld(), 90);
    for (const swimmer of world.swimmers) {
        assert.ok(world.tank.contains(swimmer.x, swimmer.y),
            `fish escaped to ${swimmer.x.toFixed(1)},${swimmer.y.toFixed(1)}`);
    }
}

export function fishNeverEndUpInsideTheGround() {
    const world = makeWorld();
    const steps = Math.round(90 / FIXED_STEP);
    for (let i = 0; i < steps; i++) {
        world.stepOnce();
        for (const swimmer of world.swimmers) {
            assert.ok(!world.tank.isSolidAt(swimmer.x, swimmer.y),
                `fish buried at step ${i}, ${swimmer.x.toFixed(1)},${swimmer.y.toFixed(1)}`);
        }
    }
}

export function fishActuallySwim() {
    const world = makeWorld();
    const start = world.swimmers.map((s) => ({ x: s.x, y: s.y }));
    simulate(world, 20);

    const moved = world.swimmers.filter((s, i) =>
        Math.hypot(s.x - start[i].x, s.y - start[i].y) > 20).length;
    assert.ok(moved >= world.swimmers.length * 0.8,
        `only ${moved}/${world.swimmers.length} fish went anywhere`);
}

export function fishDoNotAllPileIntoTheSameSpot() {
    const world = simulate(makeWorld(), 45);
    const xs = world.swimmers.map((s) => s.x);
    const ys = world.swimmers.map((s) => s.y);
    const spread = (values) => Math.max(...values) - Math.min(...values);

    assert.ok(spread(xs) > world.tank.width * 0.3, 'fish bunched up horizontally');
    assert.ok(spread(ys) > world.tank.height * 0.15, 'fish settled into one layer');
}

export function fishMostlyHoldTheirPreferredDepth() {
    // Depth-keeping is the hard-coded pilot's doing; the starter brain has no
    // wiring for it at all, which is the point of leaving it simple.
    const world = simulate(makeWorld({ minds: 'pilot' }), 60);
    let settled = 0;

    for (const swimmer of world.swimmers) {
        const wanted = swimmer.controller.homeDepth * world.tank.height;
        const floorY = world.tank.floorYAt(swimmer.x);
        // Fish that want to live below the ground here get no say in it.
        const reachable = Math.min(wanted, floorY - 32);
        if (Math.abs(swimmer.y - reachable) < world.tank.height * 0.25) settled++;
    }

    assert.ok(settled >= world.swimmers.length * 0.6,
        `only ${settled}/${world.swimmers.length} fish held their depth`);
}

export function fishSwimBothWays() {
    const world = simulate(makeWorld(), 30);
    const facings = new Set(world.swimmers.map((s) => s.facingRight));
    assert.strictEqual(facings.size, 2, 'every fish is pointing the same way');
}

export function theSameSeedGivesTheSameTank() {
    const a = simulate(makeWorld(), 12);
    const b = simulate(makeWorld(), 12);

    assert.deepStrictEqual(
        a.swimmers.map((s) => [s.x, s.y, s.body.heading]),
        b.swimmers.map((s) => [s.x, s.y, s.body.heading]),
    );
    assert.deepStrictEqual([...a.tank.terrain.tiles], [...b.tank.terrain.tiles]);
}

export function differentSeedsGiveDifferentTanks() {
    const a = makeWorld({ seed: 'one' });
    const b = makeWorld({ seed: 'two' });
    assert.notDeepStrictEqual([...a.tank.terrain.tiles], [...b.tank.terrain.tiles]);
    assert.notDeepStrictEqual(
        a.swimmers.map((s) => s.fish.id),
        b.swimmers.map((s) => s.fish.id),
    );
}

export function advanceRunsWholeStepsAndKeepsTheRemainder() {
    const world = makeWorld({ population: 2 });

    assert.strictEqual(world.advance(FIXED_STEP * 2.5), 2);
    assert.ok(Math.abs(world.accumulator - FIXED_STEP * 0.5) < 1e-9);
    assert.ok(Math.abs(world.time - FIXED_STEP * 2) < 1e-9);
}

export function advanceRefusesToSpiralOnALongStall() {
    const world = makeWorld({ population: 2 });
    const steps = world.advance(10); // a ten second freeze
    assert.ok(steps <= 5, `ran ${steps} steps to catch up on one stalled frame`);
}

export function fishCanBeAddedAndRemoved() {
    const world = makeWorld({ population: 0 });
    assert.strictEqual(world.swimmers.length, 0);

    const swimmer = world.spawn(Fish.random(new RNG(9)));
    assert.ok(swimmer, 'should have found room');
    assert.strictEqual(world.swimmers.length, 1);

    world.remove(swimmer);
    assert.strictEqual(world.swimmers.length, 0);
}

export function tankPhysicsAreConfigurablePerWorld() {
    const heavy = makeWorld({ tank: { gravity: 900, widthTiles: 60, heightTiles: 32 } });
    assert.strictEqual(heavy.tank.gravity, 900);

    const thick = makeWorld({ tank: { density: 1.4, widthTiles: 60, heightTiles: 32 } });
    assert.strictEqual(thick.tank.density, 1.4);
}
