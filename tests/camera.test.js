import assert from 'node:assert';
import { Camera, MIN_ZOOM, MAX_ZOOM } from '../src/tank/camera.js';
import { Tank } from '../src/tank/tank.js';

const viewport = { width: 800, height: 600 };
const tank = () => new Tank({ widthTiles: 60, heightTiles: 32, tileSize: 16, seed: 2 });

export function screenAndWorldRoundTrip() {
    const camera = new Camera({ x: 300, y: 200, zoom: 2.5 });
    for (const [wx, wy] of [[0, 0], [300, 200], [-50, 900], [1234.5, 67.25]]) {
        const screen = camera.worldToScreen(wx, wy, viewport);
        const back = camera.screenToWorld(screen.x, screen.y, viewport);
        assert.ok(Math.abs(back.x - wx) < 1e-9 && Math.abs(back.y - wy) < 1e-9);
    }
}

export function theCameraCentreLandsInTheMiddleOfTheScreen() {
    const camera = new Camera({ x: 300, y: 200, zoom: 3 });
    const screen = camera.worldToScreen(300, 200, viewport);
    assert.strictEqual(screen.x, viewport.width / 2);
    assert.strictEqual(screen.y, viewport.height / 2);
}

export function fitShowsTheWholeTank() {
    const t = tank();
    const camera = new Camera().fit(t, viewport);
    const bounds = camera.visibleBounds(viewport);

    assert.ok(bounds.left <= 0.5 && bounds.right >= t.width - 0.5, 'tank is cut off horizontally');
    assert.ok(bounds.top <= 0.5 && bounds.bottom >= t.height - 0.5, 'tank is cut off vertically');
    assert.strictEqual(camera.x, t.width / 2);
    assert.strictEqual(camera.y, t.height / 2);
}

export function fitHandlesTanksOfAnyShape() {
    const wide = new Tank({ widthTiles: 300, heightTiles: 20, tileSize: 16, seed: 2 });
    const tall = new Tank({ widthTiles: 20, heightTiles: 90, tileSize: 16, seed: 2 });

    for (const t of [wide, tall]) {
        const bounds = new Camera().fit(t, viewport).visibleBounds(viewport);
        assert.ok(bounds.right - bounds.left >= t.width - 1, 'tank does not fit horizontally');
        assert.ok(bounds.bottom - bounds.top >= t.height - 1, 'tank does not fit vertically');
    }
}

export function coverFillsTheViewWithWater() {
    const t = tank();
    for (const view of [{ width: 800, height: 600 }, { width: 420, height: 900 }]) {
        const camera = new Camera().cover(t, view);
        const bounds = camera.visibleBounds(view);

        // No empty margin on either axis: the tank reaches every edge.
        assert.ok(bounds.left >= -0.001 && bounds.right <= t.width + 0.001,
            'water should reach both side edges');
        assert.ok(bounds.top >= -0.001 && bounds.bottom <= t.height + 0.001,
            'water should reach top and bottom');
    }
}

export function coverZoomsInFurtherThanFit() {
    const t = tank();
    const view = { width: 420, height: 900 };
    const fitted = new Camera().fit(t, view);
    const covered = new Camera().cover(t, view);
    assert.ok(covered.zoom > fitted.zoom, 'covering a portrait screen should zoom in');
}

export function coverCanStartAtAGivenPointAlongTheTank() {
    const t = tank();
    const view = { width: 400, height: 800 };
    const camera = new Camera().cover(t, view, t.width * 0.8);
    assert.ok(camera.x > t.width * 0.5, 'should have scrolled toward the requested end');
}

export function zoomingKeepsThePointUnderTheCursorStill() {
    const camera = new Camera({ x: 400, y: 300, zoom: 1 });
    const cursor = { x: 620, y: 140 };
    const before = camera.screenToWorld(cursor.x, cursor.y, viewport);

    camera.zoomAt(2, cursor.x, cursor.y, viewport);
    const after = camera.screenToWorld(cursor.x, cursor.y, viewport);

    assert.ok(Math.abs(after.x - before.x) < 1e-9, 'the world slid under the cursor');
    assert.ok(Math.abs(after.y - before.y) < 1e-9);
    assert.strictEqual(camera.zoom, 2);
}

export function zoomStaysWithinLimits() {
    const camera = new Camera({ zoom: 1 });
    for (let i = 0; i < 40; i++) camera.zoomAt(2, 400, 300, viewport);
    assert.strictEqual(camera.zoom, MAX_ZOOM);

    for (let i = 0; i < 80; i++) camera.zoomAt(0.5, 400, 300, viewport);
    assert.strictEqual(camera.zoom, MIN_ZOOM);
}

export function clampingKeepsTheViewOnTheTank() {
    const t = tank();
    const camera = new Camera({ x: -5000, y: 5000, zoom: 2 });
    camera.clampToTank(t, viewport);

    const bounds = camera.visibleBounds(viewport);
    assert.ok(bounds.left >= -0.001, `view ran off the left: ${bounds.left}`);
    assert.ok(bounds.right <= t.width + 0.001, `view ran off the right: ${bounds.right}`);
    assert.ok(bounds.top >= -0.001, 'view ran off the top');
    assert.ok(bounds.bottom <= t.height + 0.001, 'view ran off the bottom');
}

export function aTankSmallerThanTheViewIsCentred() {
    const small = new Tank({ widthTiles: 10, heightTiles: 6, tileSize: 16, seed: 2 });
    const camera = new Camera({ x: 9999, y: 9999, zoom: 4 }).clampToTank(small, viewport);
    assert.strictEqual(camera.x, small.width / 2);
    assert.strictEqual(camera.y, small.height / 2);
}

export function panningMovesOppositeTheDrag() {
    const t = tank();
    const camera = new Camera({ x: 400, y: 250, zoom: 2 });
    camera.panByScreen(100, 0, t, viewport);
    assert.ok(camera.x < 400, 'dragging right should reveal what is to the left');
}

export function followEasesTowardTheTarget() {
    const t = tank();
    const camera = new Camera({ x: 100, y: 100, zoom: 2 });
    const target = { x: 500, y: 300 };

    for (let i = 0; i < 200; i++) camera.follow(target.x, target.y, 0.1, t, viewport);
    assert.ok(Math.abs(camera.x - target.x) < 1, `follow stalled at ${camera.x}`);
}
