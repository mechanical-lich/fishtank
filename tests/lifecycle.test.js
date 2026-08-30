import assert from 'node:assert';
import { World, FIXED_STEP } from '../src/sim/world.js';
import { Fish } from '../src/fish/fish.js';
import { MEAT } from '../src/sim/food.js';
import {
    causeOfDeath, readyToBreed, meatEnergy,
    MAX_AGE, BREEDING_CONDITION, BREEDING_AGE, BREEDING_COOLDOWN, BREEDING_COST,
} from '../src/sim/lifecycle.js';
import { uniformGenome } from './helpers.js';

const midFish = () => new Fish(uniformGenome(0.5));

const quietTank = (overrides = {}) => new World({
    seed: 'lifecycle', population: 0, minds: 'brain',
    tank: {
        widthTiles: 60, heightTiles: 34, tileSize: 16,
        terrain: { waterFraction: 0.9, roughness: 0, rockiness: 0, plantDensity: 0 },
    },
    ...overrides,
});

const runFor = (world, seconds) => {
    for (let i = 0; i < Math.round(seconds / FIXED_STEP); i++) world.stepOnce();
};

/** Put a fish in a state where it is willing and able to breed. */
function makeReady(swimmer, world) {
    swimmer.energy = swimmer.capacity;
    swimmer.age = BREEDING_AGE + 10;
    swimmer.lastBredAt = -Infinity;
    void world;
    return swimmer;
}

// --- dying ------------------------------------------------------------------

export function anEmptyFishIsDead() {
    const swimmer = { energy: 0, age: 10 };
    assert.strictEqual(causeOfDeath(swimmer), 'starved');
}

export function anOldFishIsDead() {
    const swimmer = { energy: 100, age: MAX_AGE + 1 };
    assert.strictEqual(causeOfDeath(swimmer), 'old age');
}

export function aFedYoungFishLives() {
    assert.strictEqual(causeOfDeath({ energy: 50, age: 10 }), null);
}

export function starvingRemovesAFishFromTheTank() {
    const world = quietTank({ breeding: false });
    const swimmer = world.spawn(midFish(), { x: 300, y: 200 });
    swimmer.energy = 0.001;

    runFor(world, 5);
    assert.ok(!world.swimmers.includes(swimmer), 'a starved fish should be gone');
    assert.strictEqual(world.deaths, 1);
}

export function aDeadFishLeavesMeatBehind() {
    const world = quietTank({ breeding: false });
    const swimmer = world.spawn(midFish(), { x: 300, y: 200 });
    const where = { x: swimmer.x, y: swimmer.y };
    swimmer.energy = 0.001;

    runFor(world, 5);
    const corpse = world.food.find((f) => f.kind === MEAT);
    assert.ok(corpse, 'a corpse should be left where it died');
    assert.ok(Math.abs(corpse.x - where.x) < 40, 'and roughly where it was');
    assert.ok(corpse.energy > 0, 'and be worth eating');
    assert.ok(corpse.isMeat && !corpse.isFood, 'meat is not a flake');
}

export function aBiggerFishLeavesMoreMeat() {
    assert.ok(meatEnergy({ volume: 400 }) > meatEnergy({ volume: 100 }));
}

export function meatFeedsTheLiving() {
    // A die-off should feed the survivors — that is what makes `it_is_meat`
    // and the corpse a dead fish leaves behind mean anything.
    const world = quietTank({ breeding: false });
    const eater = world.spawn(midFish(), { x: 300, y: 200 });
    eater.body.heading = 0;
    eater.energy = eater.capacity * 0.4;

    const victim = world.spawn(midFish(), { x: 300 + eater.body.physical.length * 0.5, y: 200 });
    victim.energy = 0.001;

    runFor(world, 20);
    assert.strictEqual(world.deaths, 1, 'the victim should have died');
    assert.ok(eater.meals > 0, 'and the survivor should have scavenged it');
}

export function obituariesAreReportedForOneStep() {
    const world = quietTank({ breeding: false });
    const swimmer = world.spawn(midFish(), { x: 300, y: 200 });
    swimmer.energy = 0.001;

    let seen = null;
    for (let i = 0; i < 30 && !seen; i++) {
        world.stepOnce();
        if (world.obituaries.length) seen = world.obituaries[0];
    }
    assert.ok(seen, 'a death should be announced');
    assert.strictEqual(seen.cause, 'starved');

    world.stepOnce();
    assert.strictEqual(world.obituaries.length, 0, 'and only for the step it happened');
}

// --- breeding ---------------------------------------------------------------

export function onlyWellFedGrownFishBreed() {
    const now = 1000;
    const base = { condition: 1, age: BREEDING_AGE + 1, lastBredAt: -Infinity };
    assert.ok(readyToBreed(base, now));

    assert.ok(!readyToBreed({ ...base, condition: BREEDING_CONDITION - 0.1 }, now), 'too hungry');
    assert.ok(!readyToBreed({ ...base, age: BREEDING_AGE - 1 }, now), 'too young');
    assert.ok(!readyToBreed({ ...base, lastBredAt: now - 1 }, now), 'too soon after the last');
}

export function twoReadyFishNearbyProduceAChild() {
    const world = quietTank();
    const a = makeReady(world.spawn(midFish(), { x: 300, y: 200 }), world);
    const b = makeReady(world.spawn(midFish(), { x: 312, y: 200 }), world);

    world.stepOnce();
    assert.strictEqual(world.births, 1, 'they should have bred');
    assert.strictEqual(world.swimmers.length, 3);
    void a; void b;
}

export function fishTooFarApartDoNotBreed() {
    const world = quietTank();
    makeReady(world.spawn(midFish(), { x: 200, y: 200 }), world);
    makeReady(world.spawn(midFish(), { x: 700, y: 200 }), world);

    world.stepOnce();
    assert.strictEqual(world.births, 0, 'they have to actually meet');
}

export function breedingCostsBothParents() {
    const world = quietTank();
    const a = makeReady(world.spawn(midFish(), { x: 300, y: 200 }), world);
    const b = makeReady(world.spawn(midFish(), { x: 312, y: 200 }), world);
    const before = [a.energy, b.energy];

    world.stepOnce();
    assert.ok(a.energy < before[0], 'a parent should pay for its child');
    assert.ok(b.energy < before[1]);

    // The step also charges it for living, so the breeding cost is a floor.
    const paid = before[0] - a.energy;
    const expected = a.capacity * BREEDING_COST;
    assert.ok(paid >= expected, `should have paid at least the breeding cost, paid ${paid}`);
    assert.ok(paid < expected * 1.1, 'and not wildly more than it');
}

export function aChildHatchesOnWhatItsParentsPutIn() {
    const world = quietTank();
    makeReady(world.spawn(midFish(), { x: 300, y: 200 }), world);
    makeReady(world.spawn(midFish(), { x: 312, y: 200 }), world);

    world.stepOnce();
    const child = world.swimmers[2];
    assert.ok(child.energy > 0, 'it should not hatch empty');
    assert.ok(child.energy < child.capacity, 'nor with a full tank it did not earn');
}

export function aChildIsTheNextGeneration() {
    const world = quietTank();
    makeReady(world.spawn(midFish(), { x: 300, y: 200 }), world);
    makeReady(world.spawn(midFish(), { x: 312, y: 200 }), world);

    world.stepOnce();
    assert.strictEqual(world.swimmers[2].generation, 1);
    assert.strictEqual(world.generation, 1);
}

export function parentsWaitBeforeBreedingAgain() {
    const world = quietTank();
    const a = makeReady(world.spawn(midFish(), { x: 300, y: 200 }), world);
    const b = makeReady(world.spawn(midFish(), { x: 312, y: 200 }), world);

    world.stepOnce();
    assert.strictEqual(world.births, 1);

    // Refill them, but the cooldown should still hold.
    a.energy = a.capacity;
    b.energy = b.capacity;
    world.stepOnce();
    assert.strictEqual(world.births, 1, 'no spawning every tick just for being full');

    // They swim apart while the cooldown runs, so put them back together.
    runFor(world, BREEDING_COOLDOWN + 1);
    a.energy = a.capacity;
    b.energy = b.capacity;
    a.body.x = 300; a.body.y = 200;
    b.body.x = 312; b.body.y = 200;
    world.stepOnce();
    assert.ok(world.births > 1, 'but they should be able to breed again later');
}

export function aChildInheritsFromBothParents() {
    const world = quietTank();
    const a = makeReady(world.spawn(midFish(), { x: 300, y: 200 }), world);
    const b = makeReady(world.spawn(new Fish(uniformGenome(0.9)), { x: 312, y: 200 }), world);

    world.stepOnce();
    const child = world.swimmers[2];
    assert.notStrictEqual(child.fish.id, a.fish.id);
    assert.notStrictEqual(child.fish.id, b.fish.id);
    assert.ok(child.fish.genome.chromosome('brain').data, 'and should have a brain of its own');
}

export function aTankHasRoomForOnlySoManyFish() {
    const world = quietTank({ maxPopulation: 4 });
    for (let i = 0; i < 4; i++) {
        makeReady(world.spawn(midFish(), { x: 300 + i * 8, y: 200 }), world);
    }
    runFor(world, 3);
    assert.ok(world.swimmers.length <= 4, `population ran past its cap: ${world.swimmers.length}`);
}

export function breedingCanBeTurnedOff() {
    const world = quietTank({ breeding: false });
    makeReady(world.spawn(midFish(), { x: 300, y: 200 }), world);
    makeReady(world.spawn(midFish(), { x: 312, y: 200 }), world);

    runFor(world, 3);
    assert.strictEqual(world.births, 0);
}

export function ageAdvancesWithTime() {
    const world = quietTank({ breeding: false });
    const swimmer = world.spawn(midFish(), { x: 300, y: 200 });
    swimmer.energy = swimmer.capacity;

    runFor(world, 10);
    assert.ok(Math.abs(swimmer.age - 10) < 0.2, `age should track time, got ${swimmer.age}`);
}

export function theWholeLoopIsDeterministic() {
    const build = () => {
        const world = new World({
            seed: 'determinism', population: 12, minds: 'brain',
            tank: { widthTiles: 50, heightTiles: 28, tileSize: 16 },
        });
        for (let i = 0; i < Math.round(120 / FIXED_STEP); i++) {
            if (i % 300 === 0) for (let k = 0; k < 6; k++) world.dropFood(80 + k * 110, 120);
            world.stepOnce();
        }
        return [world.births, world.deaths, world.generation, world.swimmers.length];
    };
    assert.deepStrictEqual(build(), build());
}

export function inheritanceCanBeBrokenForAControlArm() {
    // The control any evolution claim needs: everything else identical, only
    // the resemblance between parent and child removed.
    const build = (inheritance) => {
        const world = quietTank({ inheritance });
        const a = makeReady(world.spawn(midFish(), { x: 300, y: 200 }), world);
        const b = makeReady(world.spawn(midFish(), { x: 312, y: 200 }), world);
        world.stepOnce();
        return { world, parents: [a.fish.id, b.fish.id], child: world.swimmers[2] };
    };

    const inherited = build(true);
    assert.strictEqual(inherited.world.births, 1);
    const inheritedGenes = inherited.child.fish.genome.chromosome('body').raw('bodyLength')[0];

    const random = build(false);
    assert.strictEqual(random.world.births, 1, 'a control still breeds');
    assert.strictEqual(random.child.generation, 1, 'and still counts generations');

    // Both parents were identical mid-range fish, so an inherited child is too.
    assert.ok(Math.abs(inheritedGenes - 0.5) < 0.2, 'an inherited child resembles its parents');
    const randomGenes = random.child.fish.genome.chromosome('body').raw('bodyLength')[0];
    assert.notStrictEqual(randomGenes, inheritedGenes);
}
