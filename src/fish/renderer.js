// Turn a pixel grid into a canvas sprite.
//
// This is the only file in src/fish that touches the DOM; everything upstream
// is plain data, which is why the generator can be tested under node.

import { TRANSPARENT, toCss } from './palette.js';

/**
 * Draw a grid into an offscreen canvas at an integer scale.
 *
 * @param {number[][]} grid palette indices
 * @param {Array<number[]|null>} palette
 * @param {number} scale integer pixels per grid cell
 * @param {{trim?: {x: number, y: number, w: number, h: number}}} [options]
 * @returns {HTMLCanvasElement}
 */
export function renderToSprite(grid, palette, scale = 1, options = {}) {
    const step = Math.max(1, Math.round(scale));
    const trim = options.trim ?? { x: 0, y: 0, w: grid[0].length, h: grid.length };

    const canvas = document.createElement('canvas');
    canvas.width = trim.w * step;
    canvas.height = trim.h * step;

    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = false;

    for (let y = 0; y < trim.h; y++) {
        const row = grid[y + trim.y];
        if (!row) continue;
        for (let x = 0; x < trim.w; x++) {
            const index = row[x + trim.x];
            if (index === undefined || index === TRANSPARENT) continue;
            const color = palette[index];
            if (!color) continue;
            ctx.fillStyle = toCss(color);
            ctx.fillRect(x * step, y * step, step, step);
        }
    }

    return canvas;
}

/**
 * Blit a sprite with its centre at (x, y), optionally mirrored.
 * Coordinates are rounded to whole pixels so the art never lands on a half
 * pixel and turns soft.
 */
export function drawSprite(ctx, sprite, x, y, { flip = false, scale = 1 } = {}) {
    const w = sprite.width * scale;
    const h = sprite.height * scale;
    const left = Math.round(x - w / 2);
    const top = Math.round(y - h / 2);

    const smoothing = ctx.imageSmoothingEnabled;
    ctx.imageSmoothingEnabled = false;

    if (flip) {
        ctx.save();
        ctx.translate(left + w, top);
        ctx.scale(-1, 1);
        ctx.drawImage(sprite, 0, 0, w, h);
        ctx.restore();
    } else {
        ctx.drawImage(sprite, left, top, w, h);
    }

    ctx.imageSmoothingEnabled = smoothing;
}
