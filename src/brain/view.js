// Drawing a brain onto a canvas.
//
// The one file in src/brain/ that touches the DOM. It is still generic — it
// knows about lobes, neurons and synapses, not about fish — so both the lab's
// full-size editor and the tank's small live preview render through it.

/** Blue when quiet, teal when active, amber when driven hard; violet when negative. */
export function activationColor(value) {
    const v = Math.max(0, Math.min(1, Math.abs(value)));
    if (value < 0) return `rgb(${90 + v * 100 | 0}, 70, ${120 + v * 60 | 0})`;
    return `rgb(${30 + v * 216 | 0}, ${60 + v * 149 | 0}, ${90 + v * 40 | 0})`;
}

/** Content bounds of a brain in its own layout coordinates. */
function contentBounds(brain) {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;

    const include = (x, y) => {
        minX = Math.min(minX, x); maxX = Math.max(maxX, x);
        minY = Math.min(minY, y); maxY = Math.max(maxY, y);
    };

    for (const lobe of Object.values(brain.lobes)) {
        include(lobe.x ?? 0, lobe.y ?? 0);
        include((lobe.x ?? 0) + (lobe.width ?? 0), (lobe.y ?? 0) + (lobe.height ?? 0));
        for (const n of Object.values(lobe.neurons)) include(n.x ?? 0, n.y ?? 0);
    }
    if (!Number.isFinite(minX)) return null;
    return { minX, minY, maxX, maxY };
}

/** Roughly how wide the longest neuron name renders, in pixels. */
function widestLabel(brain, font, maxChars = Infinity) {
    let longest = 0;
    for (const lobe of Object.values(brain.lobes)) {
        for (const id of Object.keys(lobe.neurons)) {
            longest = Math.max(longest, Math.min(id.length, maxChars));
        }
    }
    // Monospace glyphs are about 0.6em wide.
    return longest * font * 0.6;
}

/** Shorten a neuron name to fit, keeping the tail that distinguishes it. */
export function shortenLabel(id, maxChars) {
    if (!Number.isFinite(maxChars) || id.length <= maxChars) return id;
    // The informative part is at the end: `it_is_in_front_of_me`, `blocked_front`.
    return '…' + id.slice(-(maxChars - 1));
}

/**
 * Work out the scale, offsets, neuron radius and font for a brain in a canvas.
 *
 * The room labels need is solved in *pixels*, not layout units, because the
 * font has a floor: shrinking the drawing does not shrink the text below
 * `minFont`, so room reserved in layout units silently runs out and the names
 * get clipped. Font size and scale depend on each other, so this settles them
 * with a couple of passes rather than one.
 */
export function layoutBrain(brain, width, height, {
    labels = true, minFont = 8, minRadius = 3, labelPlacement = 'right',
    // Zoom and pan sit on top of the fit, so the fitted view is always what
    // zoom 1 means and "reset" needs no stored state.
    zoom = 1, panX = 0, panY = 0,
} = {}) {
    const bounds = contentBounds(brain);
    if (!bounds) return { scale: 1, offsetX: 0, offsetY: 0, centreX: 0, radius: minRadius, font: minFont };

    const contentW = Math.max(1, bounds.maxX - bounds.minX);
    const contentH = Math.max(1, bounds.maxY - bounds.minY);
    const padding = 16;

    /** Solve scale and font together for a given label budget. */
    const solve = (maxChars) => {
        let font = minFont;
        let scale = 1;
        let room = padding;

        for (let pass = 0; pass < 3; pass++) {
            const radius = Math.max(minRadius, 11 * scale);
            room = Number.isFinite(maxChars) || maxChars === Infinity
                ? widestLabel(brain, font, maxChars) + radius + 8
                : padding;
            const usableW = Math.max(20, width - (labelPlacement === 'outward' ? room * 2 : room));
            scale = Math.min(usableW / contentW, Math.max(10, height - padding) / contentH);
            font = Math.max(minFont, Math.round(9 * scale));
        }
        return { font, scale, room };
    };

    // Names have a minimum readable size, so on a narrow panel full ones can
    // want more room than the drawing itself. Rather than shrink the brain to a
    // smear, fall back to shortened names, and only then to none at all.
    let maxChars = Infinity;
    let solved = null;
    let showLabels = labels;

    if (labels) {
        // Judged against how big the brain would be with no labels at all, so
        // the rule holds whichever axis is the tight one — a tall narrow panel
        // is limited by its width, and a height-based test misreads that.
        const bare = solve(null).scale;
        for (const budget of [Infinity, 12, 8]) {
            const attempt = solve(budget);
            if (attempt.scale >= bare * 0.5) {
                maxChars = budget;
                solved = attempt;
                break;
            }
        }
        if (!solved) showLabels = false;
    }
    if (!solved) solved = solve(null);

    const { font, scale, room } = solved;

    const drawnW = contentW * scale;
    const leftRoom = (labelPlacement === 'outward' && showLabels) ? room : 0;
    const usableW = width - ((labelPlacement === 'outward' && showLabels) ? room * 2 : room);

    const fittedX = leftRoom + (usableW - drawnW) / 2 - bounds.minX * scale;
    const fittedY = (height - contentH * scale) / 2 - bounds.minY * scale;

    // Zoom about the centre of the canvas, then pan.
    const zoomed = scale * zoom;
    const radius = Math.max(minRadius, 11 * zoomed);

    return {
        scale: zoomed,
        font: Math.max(minFont, Math.round(font * zoom)),
        offsetX: width / 2 + (fittedX - width / 2) * zoom + panX,
        offsetY: height / 2 + (fittedY - height / 2) * zoom + panY,
        centreX: (bounds.minX + bounds.maxX) / 2,
        radius,
        /** False when labels were dropped because there was no room for them. */
        labels: showLabels,
        /** Labels are cut to this many characters to fit. */
        maxChars,
    };
}

export const neuronPoint = (neuron, t) => ({
    x: (neuron.x ?? 0) * t.scale + t.offsetX,
    y: (neuron.y ?? 0) * t.scale + t.offsetY,
});

/**
 * @param {CanvasRenderingContext2D} ctx
 * @param {import('./brain.js').Brain} brain
 * @param {{width: number, height: number, labels?: boolean, selected?: object|null,
 *          background?: string, minRadius?: number}} options
 */
export function drawBrain(ctx, brain, options) {
    const {
        width, height, labels = true, selected = null,
        background = '#0b1c2c', minRadius = 3, minFont = 8,
        zoom = 1, panX = 0, panY = 0,
        // 'right' puts every label to the right of its neuron; 'outward' sends
        // it away from the middle, which keeps one column's labels from landing
        // on top of the next column's lobe.
        labelPlacement = 'right',
    } = options;

    const t = layoutBrain(brain, width, height,
        { labels, minFont, minRadius, labelPlacement, zoom, panX, panY });

    if (background) {
        ctx.fillStyle = background;
        ctx.fillRect(0, 0, width, height);
    }

    drawLobes(ctx, brain, t, t.labels);
    drawSynapses(ctx, brain, t);
    drawNeurons(ctx, brain, t, t.labels, selected, labelPlacement);

    return t;
}

function drawLobes(ctx, brain, t, labels) {
    for (const name of Object.keys(brain.lobes).sort()) {
        const lobe = brain.lobes[name];
        const x = (lobe.x ?? 0) * t.scale + t.offsetX;
        const y = (lobe.y ?? 0) * t.scale + t.offsetY;
        const w = (lobe.width ?? 160) * t.scale;
        const h = (lobe.height ?? 160) * t.scale;

        ctx.fillStyle = 'rgba(18,48,74,0.55)';
        ctx.strokeStyle = '#1d4a6b';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.roundRect(x, y, w, h, 8);
        ctx.fill();
        ctx.stroke();

        if (labels) {
            ctx.fillStyle = '#7fa3bd';
            ctx.font = `${t.font}px ui-monospace, monospace`;
            ctx.textAlign = 'left';
            ctx.fillText(`${name}${lobe.winnerTakesAll ? ' (wta)' : ''}`, x + 5, y - 3);
        }
    }
}

/** Thickness is strength, colour is sign, dashes mean the connection can learn. */
function drawSynapses(ctx, brain, t) {
    const all = [];
    for (const lobe of Object.values(brain.lobes)) all.push(...Object.values(lobe.synapses));
    all.push(...Object.values(brain.synapses));

    for (const s of all) {
        const from = brain.lobes[s.fromLobe]?.neurons[s.from];
        const to = brain.lobes[s.toLobe]?.neurons[s.to];
        if (!from || !to) continue;

        const a = neuronPoint(from, t);
        const b = neuronPoint(to, t);
        const magnitude = Math.min(1, Math.abs(s.weight) / 2);

        ctx.lineWidth = 0.6 + magnitude * 3;
        ctx.strokeStyle = s.weight >= 0
            ? `rgba(79,209,197,${0.25 + magnitude * 0.55})`
            : `rgba(246,140,130,${0.25 + magnitude * 0.55})`;
        ctx.setLineDash(s.plastic ? [4, 3] : []);

        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
    }
    ctx.setLineDash([]);
}

function drawNeurons(ctx, brain, t, labels, selected, placement) {
    const { radius, font } = t;

    for (const lobe of Object.values(brain.lobes)) {
        for (const id of Object.keys(lobe.neurons).sort()) {
            const neuron = lobe.neurons[id];
            const p = neuronPoint(neuron, t);

            ctx.beginPath();
            ctx.arc(p.x, p.y, radius, 0, Math.PI * 2);
            ctx.fillStyle = activationColor(neuron.activationVal);
            ctx.fill();

            const isSelected = selected && selected.neuron === neuron;
            ctx.strokeStyle = isSelected ? '#4fd1c5' : 'rgba(220,234,245,0.35)';
            ctx.lineWidth = isSelected ? 2 : 1;
            ctx.stroke();

            if (!labels) continue;

            // Point the label away from the middle when asked, so the left
            // column's names do not land on the right column's lobe.
            const toLeft = placement === 'outward' && (neuron.x ?? 0) < t.centreX;
            ctx.font = `${font}px ui-monospace, monospace`;
            ctx.textAlign = toLeft ? 'right' : 'left';
            // Active neurons read brighter, so the eye finds them first.
            const lit = Math.min(1, Math.abs(neuron.activationVal));
            ctx.fillStyle = `rgba(220,234,245,${0.5 + lit * 0.5})`;
            ctx.fillText(shortenLabel(id, t.maxChars), p.x + (toLeft ? -radius - 4 : radius + 4), p.y + font * 0.35);
        }
    }
    ctx.textAlign = 'left';
}

/** The neuron under a canvas point, or null. */
export function pickNeuron(brain, width, height, px, py, options = {}) {
    const t = layoutBrain(brain, width, height, options);
    const radius = t.radius + 6;

    let hit = null;
    for (const [lobeName, lobe] of Object.entries(brain.lobes)) {
        for (const [id, neuron] of Object.entries(lobe.neurons)) {
            const p = neuronPoint(neuron, t);
            if (Math.hypot(p.x - px, p.y - py) <= radius) hit = { lobeName, id, neuron };
        }
    }
    return hit;
}

/** Match a canvas to its CSS size and the display's density, capped for phones. */
export function fitCanvas(canvas) {
    const dpr = Math.min(globalThis.devicePixelRatio || 1, 2);
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);

    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { ctx, width, height };
}
