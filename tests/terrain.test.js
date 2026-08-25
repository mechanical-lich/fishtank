import assert from 'node:assert';
import { Terrain, WATER, SAND, GRAVEL, ROCK, PLANT, isSolidTile } from '../src/tank/terrain.js';
import { Tank } from '../src/tank/tank.js';
import { RNG } from '../src/core/rng.js';

const make = (overrides = {}) =>
    new Terrain({ widthTiles: 60, heightTiles: 32, seed: 7, ...overrides });

export function generationIsDeterministic() {
    assert.deepStrictEqual([...make().tiles], [...make().tiles]);
    assert.notDeepStrictEqual([...make().tiles], [...make({ seed: 8 }).tiles]);
}

export function theSurfaceIsOpenWater() {
    const terrain = make();
    for (let tx = 0; tx < terrain.widthTiles; tx++) {
        assert.strictEqual(terrain.tileAt(tx, 0), WATER, `column ${tx} is blocked at the surface`);
        assert.ok(terrain.floorAt(tx) > 1, 'the floor should never reach the surface');
    }
}

export function thereIsGroundUnderEveryColumn() {
    const terrain = make();
    for (let tx = 0; tx < terrain.widthTiles; tx++) {
        const floorY = terrain.floorAt(tx);
        assert.ok(terrain.isSolid(tx, floorY), `column ${tx} has no ground at its floor line`);
        assert.ok(terrain.isSolid(tx, terrain.heightTiles - 1), `column ${tx} has no bed`);
    }
}

export function groundIsContinuousDownward() {
    // Once the ground starts it must not stop, or fish fall into sealed pockets.
    const terrain = make();
    for (let tx = 0; tx < terrain.widthTiles; tx++) {
        for (let ty = terrain.floorAt(tx); ty < terrain.heightTiles; ty++) {
            assert.ok(terrain.isSolid(tx, ty), `hole at ${tx},${ty}`);
        }
    }
}

export function outOfBoundsReadsAsSolid() {
    const terrain = make();
    assert.ok(terrain.isSolid(-1, 5));
    assert.ok(terrain.isSolid(5, -1));
    assert.ok(terrain.isSolid(terrain.widthTiles, 5));
    assert.ok(terrain.isSolid(5, terrain.heightTiles));
}

export function plantsGrowInWaterAndDoNotBlock() {
    const terrain = make();
    assert.ok(!isSolidTile(PLANT), 'plants must be swimmable');

    let plants = 0;
    for (let tx = 0; tx < terrain.widthTiles; tx++) {
        for (let ty = 0; ty < terrain.heightTiles; ty++) {
            if (terrain.tileAt(tx, ty) !== PLANT) continue;
            plants++;
            assert.ok(ty < terrain.floorAt(tx), `plant at ${tx},${ty} is buried`);
        }
    }
    assert.ok(plants > 0, 'the tank should have some planting');
}

export function terrainOptionsChangeTheLandscape() {
    const flat = make({ terrain: { roughness: 0, rockiness: 0, plantDensity: 0 } });
    const rough = make({ terrain: { roughness: 0.3 } });

    const heights = new Set([...flat.floor]);
    assert.strictEqual(heights.size, 1, 'zero roughness should give a level floor');

    const spread = Math.max(...rough.floor) - Math.min(...rough.floor);
    assert.ok(spread > 2, `rough terrain should vary, got a spread of ${spread}`);

    for (const tile of flat.tiles) assert.notStrictEqual(tile, PLANT, 'density 0 grew plants');
}

export function tileTypesLayerByDepth() {
    const terrain = make();
    const tx = 10;
    const floorY = terrain.floorAt(tx);
    assert.strictEqual(terrain.tileAt(tx, floorY), SAND, 'the bed should be sand on top');
    assert.strictEqual(terrain.tileAt(tx, floorY + 3), GRAVEL);
    assert.strictEqual(terrain.tileAt(tx, floorY + 6), ROCK);
}

export function tankConvertsBetweenWorldAndTiles() {
    const tank = new Tank({ widthTiles: 40, heightTiles: 20, tileSize: 16, seed: 3 });
    assert.strictEqual(tank.width, 640);
    assert.strictEqual(tank.height, 320);
    assert.strictEqual(tank.tileX(0), 0);
    assert.strictEqual(tank.tileX(15.9), 0);
    assert.strictEqual(tank.tileX(16), 1);
    assert.strictEqual(tank.tileY(33), 2);
    assert.ok(tank.contains(1, 1));
    assert.ok(!tank.contains(-1, 1));
    assert.ok(!tank.contains(1, tank.height));
}

export function tankSizeIsConfigurable() {
    const small = new Tank({ widthTiles: 20, heightTiles: 12, tileSize: 8, seed: 3 });
    const big = new Tank({ widthTiles: 200, heightTiles: 60, tileSize: 16, seed: 3 });
    assert.strictEqual(small.width, 160);
    assert.strictEqual(big.width, 3200);
    assert.strictEqual(big.terrain.floor.length, 200);
}

export function openWaterIsActuallyOpen() {
    const tank = new Tank({ seed: 11 });
    const rng = new RNG(4);
    for (let i = 0; i < 100; i++) {
        const spot = tank.findOpenWater(rng, 24);
        assert.ok(spot, 'the tank should have room somewhere');
        assert.ok(!tank.isSolidAt(spot.x, spot.y), 'spawned inside rock');
        assert.ok(tank.contains(spot.x, spot.y), 'spawned outside the glass');
    }
}
