// Draws the tank: water, terrain, and the fish swimming in it.
//
// The only file in the tank/sim stack that touches a canvas.

import { WATER, SAND, GRAVEL, ROCK, PLANT } from './terrain.js';
import { angleDelta } from '../sim/body.js';

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

/** Steep angles look bad on rotated pixel art, so fish only ever tilt a little. */
const MAX_TILT = 0.5;

const WATER_TOP = [43, 122, 156];
const WATER_BOTTOM = [5, 21, 40];

const TILE_COLORS = {
    [SAND]: [198, 168, 112],
    [GRAVEL]: [138, 118, 92],
    [ROCK]: [74, 78, 92],
};

/** Cheap per-tile jitter, so flat fills get some grain. */
function tileJitter(tx, ty) {
    let h = (Math.imul(tx, 374761393) ^ Math.imul(ty, 668265263)) >>> 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

const rgb = ([r, g, b]) => `rgb(${r | 0},${g | 0},${b | 0})`;
const shade = (color, amount) => color.map((c) => clamp(c + amount, 0, 255));

export class TankRenderer {
    /** @param {HTMLCanvasElement} canvas */
    constructor(canvas) {
        this.canvas = canvas;
        this.ctx = canvas.getContext('2d');
        this.viewport = { width: 0, height: 0 };
        this.resize();
    }

    /**
     * Match the canvas to its CSS size and the display's pixel density.
     * Density is capped: phones report 3x or more, and the extra pixels cost
     * real frame time here while buying nothing on art this chunky.
     */
    resize() {
        const dpr = Math.min(globalThis.devicePixelRatio || 1, 2);
        const width = this.canvas.clientWidth || this.canvas.width;
        const height = this.canvas.clientHeight || this.canvas.height;

        this.canvas.width = Math.round(width * dpr);
        this.canvas.height = Math.round(height * dpr);
        this.dpr = dpr;
        this.viewport = { width, height };
        return this.viewport;
    }

    /**
     * @param {import('../sim/world.js').World} world
     * @param {import('./camera.js').Camera} camera
     * @param {{followed?: object}} [options]
     */
    draw(world, camera, options = {}) {
        const { ctx, viewport } = this;
        const { tank } = world;

        ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
        ctx.imageSmoothingEnabled = false;

        this.#drawWater(tank, camera);
        this.#drawLightShafts(tank, camera, world.time);
        this.#drawTerrain(tank, camera);
        this.#drawFood(world, camera);

        for (const swimmer of world.swimmers) this.#drawSwimmer(swimmer, camera);

        if (options.followed) {
            this.#drawAttention(options.followed, camera);
            this.#drawFollowRing(options.followed, camera);
        }
        this.#drawGlass(tank, camera);

        ctx.setTransform(1, 0, 0, 1, 0, 0);
        void viewport;
    }

    #drawWater(tank, camera) {
        const { ctx, viewport } = this;

        // Fill everything first, so areas outside the tank are not left stale.
        ctx.fillStyle = rgb(shade(WATER_BOTTOM, -3));
        ctx.fillRect(0, 0, viewport.width, viewport.height);

        const top = camera.worldToScreen(0, 0, viewport);
        const bottom = camera.worldToScreen(0, tank.height, viewport);

        const gradient = ctx.createLinearGradient(0, top.y, 0, bottom.y);
        gradient.addColorStop(0, rgb(WATER_TOP));
        gradient.addColorStop(0.45, rgb([22, 74, 110]));
        gradient.addColorStop(1, rgb(WATER_BOTTOM));

        const left = camera.worldToScreen(0, 0, viewport).x;
        const right = camera.worldToScreen(tank.width, 0, viewport).x;

        ctx.fillStyle = gradient;
        ctx.fillRect(left, top.y, right - left, bottom.y - top.y);
    }

    /** Slow shafts of light from the surface. Cosmetic, but it sells the water. */
    #drawLightShafts(tank, camera, time) {
        const { ctx, viewport } = this;
        const top = camera.worldToScreen(0, 0, viewport);
        const depth = tank.height * 0.75;

        ctx.save();
        ctx.globalCompositeOperation = 'lighter';

        for (let i = 0; i < 5; i++) {
            const drift = Math.sin(time * 0.12 + i * 1.7) * tank.width * 0.03;
            const x = tank.width * (0.12 + i * 0.19) + drift;
            const width = tank.width * 0.035;
            const slant = tank.width * 0.06;

            const a = camera.worldToScreen(x - width, 0, viewport);
            const b = camera.worldToScreen(x + width, 0, viewport);
            const c = camera.worldToScreen(x + width + slant, depth, viewport);
            const d = camera.worldToScreen(x - width + slant, depth, viewport);

            const gradient = ctx.createLinearGradient(0, top.y, 0, c.y);
            gradient.addColorStop(0, 'rgba(150,220,255,0.055)');
            gradient.addColorStop(1, 'rgba(150,220,255,0)');

            ctx.fillStyle = gradient;
            ctx.beginPath();
            ctx.moveTo(a.x, a.y);
            ctx.lineTo(b.x, b.y);
            ctx.lineTo(c.x, c.y);
            ctx.lineTo(d.x, d.y);
            ctx.closePath();
            ctx.fill();
        }
        ctx.restore();
    }

    #drawTerrain(tank, camera) {
        const { ctx, viewport } = this;
        const bounds = camera.visibleBounds(viewport);
        const size = tank.tileSize;

        // Only walk the tiles that are actually on screen.
        const x0 = Math.max(0, Math.floor(bounds.left / size));
        const x1 = Math.min(tank.widthTiles - 1, Math.ceil(bounds.right / size));
        const y0 = Math.max(0, Math.floor(bounds.top / size));
        const y1 = Math.min(tank.heightTiles - 1, Math.ceil(bounds.bottom / size));

        // A whole tile plus a hairline, so neighbouring tiles never show a seam
        // from fractional zoom rounding.
        const step = size * camera.zoom + 1;

        for (let ty = y0; ty <= y1; ty++) {
            for (let tx = x0; tx <= x1; tx++) {
                const tile = tank.terrain.tileAt(tx, ty);
                if (tile === WATER) continue;

                const screen = camera.worldToScreen(tx * size, ty * size, viewport);

                if (tile === PLANT) {
                    this.#drawPlant(screen, size * camera.zoom, tx, ty);
                    continue;
                }

                const base = TILE_COLORS[tile];
                if (!base) continue;

                const grain = (tileJitter(tx, ty) - 0.5) * 22;
                // The topmost solid tile catches the light from above.
                const lit = !tank.terrain.isSolid(tx, ty - 1) ? 26 : 0;

                ctx.fillStyle = rgb(shade(base, grain + lit));
                ctx.fillRect(screen.x, screen.y, step, step);
            }
        }
    }

    #drawPlant(screen, size, tx, ty) {
        const { ctx } = this;
        if (size < 2) return;

        const sway = Math.sin(tx * 0.9 + ty * 0.4) * size * 0.18;
        const green = 70 + tileJitter(tx, ty) * 60;

        ctx.strokeStyle = `rgb(${green * 0.4 | 0},${green + 40 | 0},${green * 0.7 | 0})`;
        ctx.lineWidth = Math.max(1, size * 0.16);
        ctx.lineCap = 'round';

        for (const offset of [-0.25, 0.1, 0.35]) {
            ctx.beginPath();
            ctx.moveTo(screen.x + size * (0.5 + offset), screen.y + size);
            ctx.quadraticCurveTo(
                screen.x + size * (0.5 + offset) + sway, screen.y + size * 0.45,
                screen.x + size * (0.5 + offset) + sway * 1.6, screen.y,
            );
            ctx.stroke();
        }
    }

    /** Flakes, drawn as chunky pixels to match the fish. */
    #drawFood(world, camera) {
        const { ctx, viewport } = this;
        // At least a pixel across, so a flake stays visible zoomed right out.
        const pixel = Math.max(1, Math.round(camera.zoom));

        for (const food of world.food) {
            if (food.eaten) continue;
            // Rotting flakes fade out, so a tank full of stale food reads as
            // stale rather than just crowded.
            ctx.globalAlpha = 0.25 + food.freshness * 0.75;
            const screen = camera.worldToScreen(food.x, food.y, viewport);
            const size = Math.max(pixel, Math.round(food.size * camera.zoom));
            if (screen.x < -size || screen.x > viewport.width + size) continue;
            if (screen.y < -size || screen.y > viewport.height + size) continue;

            const x = Math.round(screen.x - size / 2);
            const y = Math.round(screen.y - size / 2);

            ctx.fillStyle = rgb(shade(food.color, -70));
            ctx.fillRect(x - pixel, y - pixel, size + pixel * 2, size + pixel * 2);
            ctx.fillStyle = rgb(food.color);
            ctx.fillRect(x, y, size, size);
        }
        ctx.globalAlpha = 1;
    }

    #drawSwimmer(swimmer, camera) {
        const { ctx, viewport } = this;
        const sprite = swimmer.fish.sprite(1);
        const screen = camera.worldToScreen(swimmer.x, swimmer.y, viewport);

        const width = sprite.width * camera.zoom;
        const height = sprite.height * camera.zoom;

        // Skip anything off screen entirely.
        if (screen.x + width < 0 || screen.x - width > viewport.width) return;
        if (screen.y + height < 0 || screen.y - height > viewport.height) return;

        const heading = swimmer.body.heading;

        ctx.save();
        // A starving fish washes out. Cheap, but it makes the state of the
        // whole tank readable at a glance without selecting anything.
        const condition = swimmer.condition ?? 1;
        if (condition < 0.5) ctx.globalAlpha = 0.45 + condition;
        ctx.translate(screen.x, screen.y);

        // Sprites are drawn nose-left. Swimming right mirrors rather than
        // rotating past vertical, which would leave the fish upside down.
        if (swimmer.facingRight) {
            ctx.scale(-1, 1);
            ctx.rotate(-clamp(angleDelta(0, heading), -MAX_TILT, MAX_TILT));
        } else {
            ctx.rotate(clamp(angleDelta(Math.PI, heading), -MAX_TILT, MAX_TILT));
        }

        ctx.drawImage(sprite, -width / 2, -height / 2, width, height);
        ctx.restore();
        ctx.globalAlpha = 1;
    }

    /**
     * What the followed fish is paying attention to.
     *
     * Thin rings mark everything in its attention slots — the handful of things
     * it is weighing up — and a brighter one marks the winner, the object every
     * `it_*` sense is about. Without this the whole attention lobe is invisible,
     * and a fish swimming past food looks like a bug rather than a fish that
     * was looking at something else.
     */
    #drawAttention(swimmer, camera) {
        const senses = swimmer.senses;
        if (!senses?.seen?.length) return;

        const { ctx, viewport } = this;
        const focusRef = senses.focus?.ref ?? null;

        ctx.save();
        for (const object of senses.seen) {
            const ref = object.ref;
            if (!ref || ref.eaten) continue;

            const screen = camera.worldToScreen(ref.x, ref.y, viewport);
            if (screen.x < -40 || screen.x > viewport.width + 40) continue;
            if (screen.y < -40 || screen.y > viewport.height + 40) continue;

            // Big enough to sit clear of whatever it is circling.
            const extent = object.isFish
                ? (ref.body?.physical?.length ?? 20) * 0.6
                : (ref.size ?? 3) + 4;
            const radius = Math.max(7, extent * camera.zoom);

            const focused = ref === focusRef;
            ctx.beginPath();
            ctx.arc(screen.x, screen.y, radius, 0, Math.PI * 2);
            ctx.setLineDash(focused ? [] : [3, 3]);
            ctx.lineWidth = focused ? 2 : 1;
            ctx.strokeStyle = focused ? 'rgba(246,173,85,0.95)' : 'rgba(220,234,245,0.4)';
            ctx.stroke();
        }
        ctx.setLineDash([]);

        // A line to whatever it settled on, so the choice is unmistakable.
        if (focusRef && !focusRef.eaten) {
            const from = camera.worldToScreen(swimmer.x, swimmer.y, viewport);
            const to = camera.worldToScreen(focusRef.x, focusRef.y, viewport);
            ctx.strokeStyle = 'rgba(246,173,85,0.35)';
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(from.x, from.y);
            ctx.lineTo(to.x, to.y);
            ctx.stroke();
        }
        ctx.restore();
    }

    #drawFollowRing(swimmer, camera) {
        const { ctx, viewport } = this;
        const screen = camera.worldToScreen(swimmer.x, swimmer.y, viewport);
        const radius = Math.max(12, swimmer.fish.pixels.bounds.w * camera.zoom * 0.7);

        ctx.save();
        ctx.strokeStyle = 'rgba(79,209,197,0.85)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(screen.x, screen.y, radius, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
    }

    #drawGlass(tank, camera) {
        const { ctx, viewport } = this;
        const topLeft = camera.worldToScreen(0, 0, viewport);
        const bottomRight = camera.worldToScreen(tank.width, tank.height, viewport);

        ctx.save();
        ctx.strokeStyle = 'rgba(140,200,225,0.35)';
        ctx.lineWidth = 2;
        ctx.strokeRect(topLeft.x, topLeft.y, bottomRight.x - topLeft.x, bottomRight.y - topLeft.y);
        ctx.restore();
    }

    /** The swimmer nearest a screen point, within a grab radius. */
    pickSwimmer(world, camera, screenX, screenY, radius = 28) {
        let best = null;
        let bestDistance = radius;

        for (const swimmer of world.swimmers) {
            const screen = camera.worldToScreen(swimmer.x, swimmer.y, this.viewport);
            const distance = Math.hypot(screen.x - screenX, screen.y - screenY);
            if (distance < bestDistance) {
                bestDistance = distance;
                best = swimmer;
            }
        }
        return best;
    }
}
