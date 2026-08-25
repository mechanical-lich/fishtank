// Rasterize a decoded body descriptor into a grid of palette indices.
//
// Pure data in, pure data out — no canvas, no DOM — so this runs and is tested
// under plain node. The grid is row-major: grid[y][x] is a palette index, and
// index 0 (TRANSPARENT) is empty space.

import {
    TRANSPARENT, OUTLINE, BODY, SHADE, BELLY, FIN, FIN_SHADE, STRIPE, EYE_WHITE, PUPIL,
} from './palette.js';
import { insideBody, bodyProfile, WEDGE, FAN, FORKED } from './phenotype.js';

/**
 * @param {object} d body descriptor from decodeBody()
 * @returns {{grid: number[][], width: number, height: number, area: number,
 *            aspectRatio: number, bounds: {x: number, y: number, w: number, h: number}}}
 */
export function generateBody(d) {
    const { width, height } = d.grid;
    const grid = Array.from({ length: height }, () => new Array(width).fill(TRANSPARENT));

    // Fins go down first so the body paints over the parts that tuck behind it.
    drawTail(grid, d);
    drawDorsal(grid, d);
    drawBodyFill(grid, d);
    drawStripes(grid, d);
    drawPectoral(grid, d);
    drawEye(grid, d);
    despeckle(grid);
    traceOutline(grid);

    return measure(grid, width, height);
}

const put = (grid, x, y, index) => {
    const px = Math.round(x);
    const py = Math.round(y);
    if (py < 0 || py >= grid.length || px < 0 || px >= grid[0].length) return;
    grid[py][px] = index;
};

/** Height of the fish's back above the spine at a given x, or 0 past the ends. */
function backHeightAt(x, body) {
    return bodyProfile(x, body)?.up ?? 0;
}

function drawBodyFill(grid, d) {
    const { body } = d;
    const shadeLine = body.cy - body.height * 0.26;
    const bellyLine = body.cy + body.height * 0.20;

    for (let py = 0; py < grid.length; py++) {
        for (let px = 0; px < grid[0].length; px++) {
            const x = px + 0.5;
            const y = py + 0.5;
            if (!insideBody(x, y, body)) continue;
            if (y < shadeLine) grid[py][px] = SHADE;
            else if (y > bellyLine) grid[py][px] = BELLY;
            else grid[py][px] = BODY;
        }
    }
}

function drawStripes(grid, d) {
    const { stripes, body, eye } = d;
    if (stripes.count < 1) return;

    // Markings start behind the head, so stripes never cut across the face.
    const first = Math.max(body.left + body.length * 0.3, eye.x + eye.radius + 1.5);
    const span = Math.max(2, body.right - 1.5 - first);

    for (let i = 0; i < stripes.count; i++) {
        const t = (i + 1) / (stripes.count + 1);
        const cx = first + span * t;
        const halfWidth = stripes.width / 2;

        for (let py = 0; py < grid.length; py++) {
            for (let px = 0; px < grid[0].length; px++) {
                const current = grid[py][px];
                // Stripes cross the flank but leave the pale belly band intact.
                if (current !== BODY && current !== SHADE) continue;
                if (Math.abs(px + 0.5 - cx) <= halfWidth) grid[py][px] = STRIPE;
            }
        }
    }
}

function drawTail(grid, d) {
    const { tail } = d;
    const endHalf = tail.height / 2;
    const startHalf = tail.startHalf ?? 1.1;

    for (let step = 0; step <= tail.size; step++) {
        const t = tail.size === 0 ? 1 : step / tail.size;
        const x = tail.x + step;

        let profile;
        if (tail.style === FAN) profile = Math.sqrt(t);
        else if (tail.style === FORKED) profile = Math.pow(t, 0.85);
        else profile = t; // WEDGE

        const half = startHalf + (endHalf - startHalf) * profile;
        // A forked tail is the same spread with a widening notch bitten out.
        // Prongs must stay thick enough to survive the outline pass with fill
        // left inside them, otherwise the fork renders as two bare wires. A
        // tail too small to hold two such prongs keeps a plain trailing edge.
        const forkable = tail.style === FORKED && endHalf >= 4.5;
        const notch = forkable
            ? Math.min(endHalf * 0.35 * Math.pow(t, 1.8), Math.max(0, half - 3))
            : 0;

        for (let dy = -Math.ceil(half); dy <= Math.ceil(half); dy++) {
            const offset = Math.abs(dy);
            if (offset > half) continue;
            if (notch > 0 && offset < notch) continue;
            put(grid, x, tail.y + dy, offset > half - 1.1 ? FIN_SHADE : FIN);
        }
    }
}

function drawDorsal(grid, d) {
    const { dorsal, body } = d;
    if (!dorsal.present) return;

    const startX = dorsal.x;
    const endX = Math.min(dorsal.x + dorsal.length, body.right - 1);

    for (let x = startX; x <= endX; x += 0.5) {
        const u = (x - startX) / Math.max(0.001, endX - startX);
        // A sail with a broad crest: a narrower exponent here leaves a 1px
        // spike at the peak, which the outline pass turns into a stray dot.
        const rise = Math.pow(Math.sin(Math.PI * Math.min(1, Math.max(0, u))), 0.45);
        const fin = dorsal.height * rise;
        if (fin < 0.5) continue;

        const backY = body.cy - backHeightAt(x, body);
        for (let y = backY; y >= backY - fin; y -= 0.5) {
            put(grid, x, y, y < backY - fin + 1 ? FIN_SHADE : FIN);
        }
    }
}

function drawPectoral(grid, d) {
    const { pectoral } = d;
    if (!pectoral.present) return;

    // A small teardrop laid over the flank, trailing backwards and down.
    // It is clipped to the body so a fin never floats off the silhouette.
    const steps = Math.ceil(pectoral.length * 2);
    for (let step = 0; step <= steps; step++) {
        const t = step / steps;
        const x = pectoral.x + t * pectoral.length;
        const half = pectoral.height * (1 - t * 0.75) * 0.9;
        for (let dy = -half; dy <= half; dy += 0.5) {
            const y = pectoral.y + dy + t * pectoral.height * 0.3;
            if (!insideBody(x, y, d.body)) continue;
            put(grid, x, y, FIN_SHADE);
        }
    }
}

function drawEye(grid, d) {
    const { eye } = d;
    const r = eye.radius;

    for (let py = Math.floor(eye.y - r - 1); py <= Math.ceil(eye.y + r + 1); py++) {
        for (let px = Math.floor(eye.x - r - 1); px <= Math.ceil(eye.x + r + 1); px++) {
            const dx = px + 0.5 - eye.x;
            const dy = py + 0.5 - eye.y;
            if (dx * dx + dy * dy <= r * r) put(grid, px, py, EYE_WHITE);
        }
    }

    // Pupil sits forward in the eye, which reads as the fish looking ahead.
    const pupilR = Math.max(0.6, r * 0.5);
    const pupilX = eye.x - r * 0.28;
    let painted = 0;
    let nearest = null;
    let nearestDistance = Infinity;

    for (let py = Math.floor(eye.y - r - 1); py <= Math.ceil(eye.y + r + 1); py++) {
        for (let px = Math.floor(eye.x - r - 1); px <= Math.ceil(eye.x + r + 1); px++) {
            if (grid[py]?.[px] !== EYE_WHITE) continue;
            const dx = px + 0.5 - pupilX;
            const dy = py + 0.5 - eye.y;
            const distance = dx * dx + dy * dy;
            if (distance <= pupilR * pupilR) {
                grid[py][px] = PUPIL;
                painted++;
            } else if (distance < nearestDistance) {
                nearestDistance = distance;
                nearest = [px, py];
            }
        }
    }

    // A minimum-radius eye can be small enough that the pupil circle falls
    // between pixel centres. A fish with no pupil looks blind, so claim the
    // closest pixel of sclera instead.
    if (painted === 0 && nearest) grid[nearest[1]][nearest[0]] = PUPIL;
}

/**
 * Drop pixels that barely hang off the silhouette. Curve tips and fin edges
 * land on single stray pixels, which the outline pass would otherwise promote
 * into dark specks floating beside the fish.
 */
function despeckle(grid) {
    const h = grid.length;
    const w = grid[0].length;

    // Repeat until stable: removing a pixel can strand the one that leant on it,
    // so a fixed pass count leaves short whiskers behind.
    for (let pass = 0; pass < w; pass++) {
        const snapshot = grid.map((row) => row.slice());
        const filled = (x, y) =>
            x >= 0 && y >= 0 && x < w && y < h && snapshot[y][x] !== TRANSPARENT;
        let removed = 0;

        for (let y = 0; y < h; y++) {
            for (let x = 0; x < w; x++) {
                if (snapshot[y][x] === TRANSPARENT) continue;
                const neighbours =
                    Number(filled(x - 1, y)) + Number(filled(x + 1, y)) +
                    Number(filled(x, y - 1)) + Number(filled(x, y + 1));
                if (neighbours <= 1) {
                    grid[y][x] = TRANSPARENT;
                    removed++;
                }
            }
        }
        if (removed === 0) break;
    }
}

/**
 * Darken every filled pixel that touches empty space. Doing this as a final
 * pass (rather than drawing borders per shape) is what gives the sprite the
 * single continuous outline the reference art has, including at fin joints.
 */
function traceOutline(grid) {
    const h = grid.length;
    const w = grid[0].length;
    const snapshot = grid.map((row) => row.slice());
    const isEmpty = (x, y) => x < 0 || y < 0 || x >= w || y >= h || snapshot[y][x] === TRANSPARENT;

    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            if (snapshot[y][x] === TRANSPARENT) continue;
            if (isEmpty(x - 1, y) || isEmpty(x + 1, y) || isEmpty(x, y - 1) || isEmpty(x, y + 1)) {
                grid[y][x] = OUTLINE;
            }
        }
    }
}

/** Filled-pixel statistics the simulation will want later (mass, drag, bounds). */
function measure(grid, width, height) {
    let area = 0;
    let minX = width;
    let minY = height;
    let maxX = -1;
    let maxY = -1;

    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            if (grid[y][x] === TRANSPARENT) continue;
            area++;
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
        }
    }

    const bounds = area === 0
        ? { x: 0, y: 0, w: 0, h: 0 }
        : { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };

    return {
        grid,
        width,
        height,
        area,
        aspectRatio: bounds.h === 0 ? 0 : bounds.w / bounds.h,
        bounds,
    };
}
