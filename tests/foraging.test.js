import assert from 'node:assert';
import { World, FIXED_STEP } from '../src/sim/world.js';
import { Fish } from '../src/fish/fish.js';
import { sense } from '../src/sim/senses.js';
import { Food, MEAT } from '../src/sim/food.js';
import { EAT } from '../src/sim/actions.js';
import { uniformGenome } from './helpers.js';

/**
 * A calm tank with a flat floor, so foraging is not confused by terrain.
 *
 * These exercise the hard-coded pilot, which is the competent forager. The
 * starter brain is deliberately much simpler; what it can do is covered in
 * brainpilot.test.js.
 */
function feedingTank(overrides = {}) {
    return new World({
        seed: 'feed',
        population: 0,
        minds: 'pilot',
        tank: {
            widthTiles: 60, heightTiles: 30, tileSize: 16,
            terrain: { waterFraction: 0.9, roughness: 0, rockiness: 0, plantDensity: 0 },
            ...overrides,
        },
    });
}

const midFish = () => new Fish(uniformGenome(0.5));

function runFor(world, seconds) {
    const steps = Math.round(seconds / FIXED_STEP);
    for (let i = 0; i < steps; i++) world.stepOnce();
}

/** Step until the food is gone, returning how long it took (or null). */
function timeToEat(world, seconds = 25) {
    const steps = Math.round(seconds / FIXED_STEP);
    for (let i = 0; i < steps; i++) {
        world.stepOnce();
        if (world.food.length === 0) return i * FIXED_STEP;
    }
    return null;
}

export function aFishSwimsToFoodInFrontOfItAndEatsIt() {
    const world = feedingTank();
    const swimmer = world.spawn(midFish(), { x: 300, y: 200 });
    swimmer.body.heading = 0; // facing right
    world.dropFood(420, 200);

    const took = timeToEat(world);
    assert.ok(took !== null, 'the fish never ate the food');
    assert.strictEqual(swimmer.meals, 1);
}

export function aFishTurnsAroundForFoodBehindIt() {
    const world = feedingTank();
    const swimmer = world.spawn(midFish(), { x: 400, y: 200 });
    swimmer.body.heading = 0; // facing right, food is to the left
    world.dropFood(290, 200);

    assert.ok(timeToEat(world) !== null, 'the fish never turned around for the food');
    assert.strictEqual(swimmer.meals, 1);
}

export function aFishClimbsForFoodAboveIt() {
    const world = feedingTank();
    const swimmer = world.spawn(midFish(), { x: 350, y: 300 });
    const food = world.dropFood(380, 170);
    food.settled = true; // pin it, so this tests climbing rather than waiting

    let ate = false;
    for (let i = 0; i < Math.round(25 / FIXED_STEP) && !ate; i++) {
        food.y = 170; // hold it up there
        world.stepOnce();
        ate = world.food.length === 0;
    }
    assert.ok(ate, 'the fish never climbed to the food');
}

export function aFishDivesForFoodBelowIt() {
    const world = feedingTank();
    const swimmer = world.spawn(midFish(), { x: 350, y: 120 });

    // Well below, but still inside what the fish can actually see.
    const range = swimmer.body.physical.length * 7;
    world.dropFood(370, 120 + range * 0.8);

    assert.ok(timeToEat(world) !== null, 'the fish never went down for the food');
    assert.ok(swimmer.y > 180, 'it should have ended up deeper than it started');
}

export function severalFishShareSeveralFlakes() {
    const world = feedingTank();
    for (let i = 0; i < 5; i++) world.spawn(Fish.random(world.rng), { x: 200 + i * 60, y: 200 });
    for (let i = 0; i < 5; i++) world.dropFood(240 + i * 60, 240);

    runFor(world, 40);
    assert.strictEqual(world.food.length, 0, 'some food was never eaten');
    const meals = world.swimmers.reduce((n, s) => n + s.meals, 0);
    assert.strictEqual(meals, 5, 'every flake should be accounted for');
}

export function foodOutOfSightIsIgnored() {
    const world = feedingTank();
    const swimmer = world.spawn(midFish(), { x: 120, y: 200 });
    const range = swimmer.body.physical.length * 7;
    const food = world.dropFood(120 + range * 2, 200);
    food.settled = true;

    const senses = sense(swimmer, world);
    assert.strictEqual(senses.nearestFood, null, 'it should not see that far');
    assert.strictEqual(senses.inputs['0_is_food'], undefined);
}

export function foodInSightIsReportedToTheSenses() {
    const world = feedingTank();
    const swimmer = world.spawn(midFish(), { x: 300, y: 200 });
    world.dropFood(340, 200);

    const senses = sense(swimmer, world);
    assert.ok(senses.nearestFood, 'the fish should see the food');
    assert.strictEqual(senses.inputs['0_is_food'], 1);
    assert.strictEqual(senses.inputs['0_is_fish'], 0);
    assert.ok(senses.inputs['0_distance'] > 0 && senses.inputs['0_distance'] <= 1);
}

export function theNearestFoodIsTheOneChosen() {
    const world = feedingTank();
    const swimmer = world.spawn(midFish(), { x: 300, y: 200 });
    const near = world.dropFood(330, 200);
    world.dropFood(300, 260);

    const senses = sense(swimmer, world);
    assert.strictEqual(senses.nearestFood.ref, near);
}

export function sensesSeeOtherFishAndTerrain() {
    const world = feedingTank();
    const swimmer = world.spawn(midFish(), { x: 300, y: 200 });
    world.spawn(midFish(), { x: 340, y: 200 });

    const senses = sense(swimmer, world);
    assert.strictEqual(senses.inputs['0_is_fish'], 1);
    for (const key of ['blocked_front', 'blocked_back', 'blocked_above', 'blocked_below']) {
        assert.ok(key in senses.inputs, `${key} should be reported`);
    }
    for (const key of ['bumped_front', 'bumped_back', 'bumped_above', 'bumped_below']) {
        assert.ok(key in senses.inputs, `${key} should be reported`);
    }
}

export function theGroundShowsUpAsBlockedBelow() {
    const world = feedingTank();
    const floorY = world.tank.floorYAt(400);
    const swimmer = world.spawn(midFish(), { x: 400, y: floorY - 20 });

    const senses = sense(swimmer, world);
    assert.ok(senses.blocked.below > 0.5, `the bed is right there: ${senses.blocked.below}`);
    assert.strictEqual(senses.blocked.above, 0, 'open water above');
}

export function eatingOnlyWorksAtTheMouth() {
    const world = feedingTank();
    const swimmer = world.spawn(midFish(), { x: 300, y: 200 });
    swimmer.body.heading = 0;

    // Force an eat action with the food far away.
    world.dropFood(600, 200);
    swimmer.controller = { decide: () => ({ [EAT]: 1 }) };
    world.stepOnce();

    assert.strictEqual(world.food.length, 1, 'eating at nothing should consume nothing');
    assert.strictEqual(swimmer.meals, 0);
}

export function oneFlakeFeedsOneFishOnly() {
    const world = feedingTank();
    const a = world.spawn(midFish(), { x: 300, y: 200 });
    const b = world.spawn(midFish(), { x: 306, y: 200 });
    world.dropFood(303, 200);

    runFor(world, 12);
    assert.strictEqual(a.meals + b.meals, 1, 'a single flake fed more than one fish');
}

export function foodSinksAndSettlesOnTheBed() {
    const world = feedingTank();
    const food = world.dropFood(400, 60);
    const startY = food.y;

    runFor(world, 3);
    assert.ok(food.y > startY, 'food should sink');

    // Flakes drift down slowly on purpose, so this takes a while.
    runFor(world, 220);
    assert.ok(food.settled, 'food should come to rest on the bottom');
    assert.ok(!world.tank.isSolidAt(food.x, food.y), 'food sank into the ground');
    assert.ok(food.y < world.tank.height, 'food fell out of the tank');
}

export function foodDriftsWithTheCurrent() {
    const still = feedingTank();
    const flowing = feedingTank({ current: { x: 30, y: 0 } });
    const a = still.dropFood(300, 80);
    const b = flowing.dropFood(300, 80);

    runFor(still, 2);
    runFor(flowing, 2);
    assert.ok(b.x > a.x + 10, 'a current should carry food downstream');
}

export function meatIsRecognisedSeparatelyFromFlakes() {
    const world = feedingTank();
    const swimmer = world.spawn(midFish(), { x: 300, y: 200 });
    world.food.push(new Food({ x: 340, y: 200, kind: MEAT }));

    const senses = sense(swimmer, world);
    assert.strictEqual(senses.inputs['0_is_meat'], 1);
    assert.strictEqual(senses.inputs['0_is_food'], 0);
    assert.ok(senses.nearestFood, 'meat is still something to go after');
}

export function foragingFishStayOutOfTheGround() {
    const world = new World({
        seed: 'rocky', population: 8, minds: 'pilot',
        tank: { widthTiles: 60, heightTiles: 32, tileSize: 16 },
    });
    for (let i = 0; i < 10; i++) {
        world.dropFood(100 + i * 80, world.tank.height * 0.75);
    }

    const steps = Math.round(60 / FIXED_STEP);
    for (let i = 0; i < steps; i++) {
        world.stepOnce();
        for (const swimmer of world.swimmers) {
            assert.ok(!world.tank.isSolidAt(swimmer.x, swimmer.y),
                `fish buried while foraging at step ${i}`);
            assert.ok(world.tank.contains(swimmer.x, swimmer.y), 'fish left the tank');
        }
    }
}

export function droppedFoodEventuallyGetsEaten() {
    const world = new World({
        seed: 'hungry', population: 10, minds: 'pilot',
        tank: { widthTiles: 50, heightTiles: 28, tileSize: 16 },
    });
    for (let i = 0; i < 6; i++) world.dropFood(120 + i * 100, 150);

    runFor(world, 90);
    assert.strictEqual(world.food.length, 0,
        `${world.food.length} flakes were still uneaten after 90 seconds`);
}

// --- food decay -------------------------------------------------------------

export function foodRotsAwayEventually() {
    const world = feedingTank();
    const food = world.dropFood(400, 120);
    assert.ok(!food.spoiled, 'a fresh flake is not spoiled');
    assert.strictEqual(food.freshness, 1);

    runFor(world, food.lifespan + 5);
    assert.strictEqual(world.food.length, 0, 'the world should clear rotted food away');
}

export function foodLastsLongEnoughToReachTheBottomAndSit() {
    // Bottom feeding has to be a real option, so a flake must survive the sink
    // and then linger.
    const world = feedingTank();
    const food = world.dropFood(400, world.tank.height * 0.28);

    let settledAt = null;
    for (let i = 0; i < Math.round(food.lifespan / FIXED_STEP); i++) {
        world.stepOnce();
        if (food.settled && settledAt === null) settledAt = food.age;
        if (world.food.length === 0) break;
    }

    assert.ok(settledAt !== null, 'it should reach the bottom before rotting');
    assert.ok(food.lifespan - settledAt > 30,
        `it should sit on the bed a while, only got ${(food.lifespan - settledAt).toFixed(0)}s`);
}

export function aRottingFlakeFadesFirst() {
    const world = feedingTank();
    const food = world.dropFood(400, 120);

    food.age = food.lifespan * 0.5;
    assert.strictEqual(food.freshness, 1, 'still good halfway through');

    food.age = food.lifespan * 0.9;
    assert.ok(food.freshness > 0 && food.freshness < 1, 'visibly going over near the end');

    food.age = food.lifespan;
    assert.strictEqual(food.freshness, 0);
}

export function spoiledFoodCannotBeSeenOrEaten() {
    const world = feedingTank();
    const swimmer = world.spawn(midFish(), { x: 300, y: 200 });
    const food = world.dropFood(330, 200);

    assert.ok(sense(swimmer, world).nearestFood, 'fresh food is visible');
    food.age = food.lifespan;
    assert.strictEqual(sense(swimmer, world).nearestFood, null, 'rotted food is not');
}

export function uneatenFoodDoesNotPileUpForever() {
    // The whole point: a tank fed steadily should reach a ceiling rather than
    // accumulating every flake it was ever given.
    const world = feedingTank();
    for (let round = 0; round < 40; round++) {
        for (let k = 0; k < 5; k++) world.dropFood(120 + k * 130, 120);
        runFor(world, 10);
    }
    assert.ok(world.food.length < 120,
        `food should reach a steady state, found ${world.food.length} flakes`);
}
