import assert from 'node:assert';
import { World, FIXED_STEP } from '../src/sim/world.js';
import { Fish } from '../src/fish/fish.js';
import { RNG } from '../src/core/rng.js';
import { describeMetabolism, energyCapacity, energyCost, startingEnergy, strikeCost } from '../src/sim/metabolism.js';
import { uniformGenome } from './helpers.js';

const midFish = () => new Fish(uniformGenome(0.5));

const quietTank = (overrides = {}) => new World({
    seed: 'metabolism', population: 0, minds: 'brain',
    tank: {
        widthTiles: 50, heightTiles: 28, tileSize: 16,
        terrain: { waterFraction: 0.9, roughness: 0, rockiness: 0, plantDensity: 0 },
    },
    ...overrides,
});

const runFor = (world, seconds) => {
    for (let i = 0; i < Math.round(seconds / FIXED_STEP); i++) world.stepOnce();
};

export function aBiggerFishStoresMore() {
    const small = { volume: 100, thrust: 500 };
    const big = { volume: 400, thrust: 500 };
    assert.ok(energyCapacity(big) > energyCapacity(small));
    assert.ok(startingEnergy(small) < energyCapacity(small), 'fish should start with room to eat');
    assert.ok(startingEnergy(small) > 0);
}

export function restingCostsLessThanSwimming() {
    const physical = { volume: 200, thrust: 700 };
    const resting = energyCost(physical, 0, 1);
    const cruising = energyCost(physical, 0.5, 1);
    const flatOut = energyCost(physical, 1, 1);

    assert.ok(resting > 0, 'merely existing should cost something');
    assert.ok(cruising > resting);
    assert.ok(flatOut > cruising);
}

export function backingUpCostsAsMuchAsSwimming() {
    // Effort is what the tail is doing, whichever way it pushes.
    const physical = { volume: 200, thrust: 700 };
    assert.strictEqual(energyCost(physical, -1, 1), energyCost(physical, 1, 1));
}

export function costScalesWithTime() {
    const physical = { volume: 200, thrust: 700 };
    const oneSecond = energyCost(physical, 0.5, 1);
    const half = energyCost(physical, 0.5, 0.5);
    assert.ok(Math.abs(oneSecond - half * 2) < 1e-9);
}

export function biggerFishAreCheaperToRunPerUnitOfBody() {
    // Metabolic scaling: cost rises with size, but not as fast as size does.
    const small = { volume: 100, thrust: 0 };
    const big = { volume: 800, thrust: 0 };
    const perUnit = (p) => energyCost(p, 0, 1) / p.volume;
    assert.ok(energyCost(big, 0, 1) > energyCost(small, 0, 1), 'a big fish costs more overall');
    assert.ok(perUnit(big) < perUnit(small), 'but less per unit of body');
}

export function lifeExpectancyIsOnAHumanScale() {
    // The numbers the tank is balanced around. They are set so a founding
    // population of poor foragers can just about hold its own; if they drift a
    // long way, either the tank wipes or nothing selects.
    const timings = describeMetabolism({ volume: 200, thrust: 700 });
    assert.ok(timings.restingSeconds > 600 && timings.restingSeconds < 2400,
        `resting life should be tens of minutes, got ${timings.restingSeconds}`);
    assert.ok(timings.swimmingSeconds > 300 && timings.swimmingSeconds < 1200,
        `swimming life should be minutes, got ${timings.swimmingSeconds}`);
    assert.ok(timings.swimmingSeconds < timings.restingSeconds,
        'swimming must cost more than resting, or effort is free');
}

export function hungerIsHowEmptyTheFishIs() {
    const world = quietTank();
    const swimmer = world.spawn(midFish(), { x: 300, y: 200 });

    swimmer.energy = swimmer.capacity;
    assert.strictEqual(swimmer.hunger, 0, 'a full fish is not hungry');
    assert.strictEqual(swimmer.condition, 1);

    swimmer.energy = 0;
    assert.strictEqual(swimmer.hunger, 1, 'an empty fish is as hungry as it gets');
    assert.strictEqual(swimmer.condition, 0);

    swimmer.energy = swimmer.capacity / 2;
    assert.ok(Math.abs(swimmer.hunger - 0.5) < 1e-9);
}

export function swimmingDrainsAFish() {
    const world = quietTank();
    const swimmer = world.spawn(midFish(), { x: 300, y: 200 });
    const before = swimmer.energy;

    runFor(world, 30);
    assert.ok(swimmer.energy < before, 'living should cost something');
    assert.ok(swimmer.burned > 0, 'and it should be recorded');
    assert.ok(Math.abs((before - swimmer.energy) - swimmer.burned) < 1e-6,
        'what it lost should be what it burned');
}

export function energyNeverGoesNegative() {
    const world = quietTank();
    const swimmer = world.spawn(midFish(), { x: 300, y: 200 });
    swimmer.energy = 0.01;

    runFor(world, 60);
    assert.strictEqual(swimmer.energy, 0, 'an empty fish is empty, not in debt');
    assert.strictEqual(swimmer.hunger, 1);
}

export function eatingRefillsAFish() {
    const world = quietTank();
    const swimmer = world.spawn(midFish(), { x: 300, y: 200 });
    swimmer.energy = swimmer.capacity * 0.2;
    const before = swimmer.energy;

    swimmer.feed(20);
    assert.ok(swimmer.energy > before, 'a meal should be worth something');
    assert.strictEqual(swimmer.meals, 1);
}

export function aFishCannotStoreMoreThanItHolds() {
    const world = quietTank();
    const swimmer = world.spawn(midFish(), { x: 300, y: 200 });

    swimmer.feed(99999);
    assert.strictEqual(swimmer.energy, swimmer.capacity, 'a full fish cannot be topped up');
}

export function aFlakeIsWorthACrossingOfTheTank() {
    // A flake should buy a meaningful stretch of life, or food is not worth
    // swimming for; and not so much that one mouthful settles the day.
    const world = quietTank();
    const swimmer = world.spawn(midFish(), { x: 300, y: 200 });
    const flake = world.dropFood(320, 200);

    const share = flake.energy / swimmer.capacity;
    assert.ok(share > 0.1 && share < 0.5,
        `one flake is ${(share * 100).toFixed(0)}% of a fish, which is off the useful range`);
}

export function eatingInTheTankActuallyFeeds() {
    const world = quietTank();
    const swimmer = world.spawn(midFish(), { x: 300, y: 200 });
    swimmer.body.heading = 0;
    swimmer.energy = swimmer.capacity * 0.3;
    const before = swimmer.energy;

    world.dropFood(300 + swimmer.body.physical.length * 0.5, 200);
    for (let i = 0; i < Math.round(6 / FIXED_STEP) && world.food.length; i++) world.stepOnce();

    assert.strictEqual(world.food.length, 0, 'the fish should have eaten it');
    assert.ok(swimmer.energy > before, 'and be better off for it');
}

export function anUnfedTankRunsDown() {
    const world = new World({
        seed: 'famine', population: 8, minds: 'brain', breeding: false,
        tank: { widthTiles: 50, heightTiles: 28, tileSize: 16 },
    });
    const totalEnergy = (w) => w.swimmers.reduce((a, s) => a + s.energy, 0);
    const before = totalEnergy(world);

    runFor(world, 900);

    // Individual fish can come out *ahead* by scavenging the dead, so the
    // honest measure is the tank as a whole rather than any one survivor.
    assert.ok(world.deaths > 0, 'a famine should kill somebody');
    assert.ok(world.swimmers.length < 8, 'and the population should shrink');
    assert.ok(totalEnergy(world) < before, 'with less life in the tank than it started with');
}

export function fishDifferInHowWellTheyFeedThemselves() {
    // The whole point: behaviour has to produce a spread, or there is nothing
    // for selection to act on later.
    const world = new World({
        seed: 'spread', population: 10, minds: 'brain',
        tank: {
            widthTiles: 50, heightTiles: 28, tileSize: 16,
            terrain: { waterFraction: 0.9, roughness: 0, rockiness: 0, plantDensity: 0 },
        },
    });

    for (let i = 0; i < Math.round(180 / FIXED_STEP); i++) {
        if (i % 480 === 0) for (let k = 0; k < 6; k++) world.dropFood(90 + k * 110, 120);
        world.stepOnce();
    }

    const meals = world.swimmers.map((s) => s.meals);
    assert.ok(Math.max(...meals) > 0, 'somebody should have found something');
    assert.ok(Math.max(...meals) > Math.min(...meals),
        'fish should not all forage equally well');
}

export function metabolismIsDeterministic() {
    const build = () => {
        const world = quietTank();
        world.spawn(new Fish(uniformGenome(0.5)), { x: 300, y: 200 });
        runFor(world, 20);
        return world.swimmers[0].energy;
    };
    assert.strictEqual(build(), build());
    void RNG;
}

export function anOpenMouthCostsEnergy() {
    const fish = new Fish(uniformGenome(0.5));
    const shut = energyCost(fish.physical, 0, 1);
    const open = energyCost(fish.physical, 0, 1, { eating: 1 });
    const lunging = energyCost(fish.physical, 0, 1, { biting: 1 });

    assert.ok(open > shut, 'holding a mouth open should cost something');
    assert.ok(lunging > open, 'biting should cost more than gulping');
    // Half-open costs half: the cost tracks the action's intensity, so a
    // tentative nibble is not charged as a full snap.
    const half = energyCost(fish.physical, 0, 1, { eating: 0.5 });
    assert.ok(Math.abs((half - shut) - (open - shut) / 2) < 1e-12,
        'mouth cost should be linear in how far it opens');
}

/**
 * The constant is a dial; this ratio is the thing that must not break. If a
 * strike ever costs a meaningful slice of the meal it wins, evolution stops
 * selecting for fish that eat and starts selecting for fish that do not.
 */
export function strikingAtFoodIsOverwhelminglyWorthIt() {
    for (const seed of [1, 2, 3, 4, 5]) {
        const fish = Fish.random(new RNG(seed));
        const flake = 3 * 9; // a default flake: size 3, ENERGY_PER_SIZE 9
        assert.ok(flake / strikeCost(fish.physical) > 50,
            `a strike should pay back many times over, got ${flake / strikeCost(fish.physical)}`);
    }
}

export function gapingIsPunishedButStrikingIsNot() {
    const fish = new Fish(uniformGenome(0.5));
    const { restingSeconds, gapingSeconds } = describeMetabolism(fish.physical);
    // Cheap enough to snap freely, expensive enough that a fish cannot simply
    // swim around permanently vacuuming.
    assert.ok(gapingSeconds < restingSeconds / 3,
        'a permanently open mouth should shorten life sharply');
    assert.ok(gapingSeconds > 60,
        'but not so sharply that a fish dies before it can ever use its mouth');
}
