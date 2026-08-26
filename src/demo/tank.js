// The aquarium: build a world, run it, draw it, and let the user poke at it.

import { RNG } from '../core/rng.js';
import { World } from '../sim/world.js';
import { Camera } from '../tank/camera.js';
import { TankRenderer } from '../tank/render.js';
import { Fish } from '../fish/fish.js';
import { drawBrain, fitCanvas } from '../brain/view.js';

const $ = (id) => document.getElementById(id);

/** How far a pointer may travel and still count as a tap rather than a drag. */
const TAP_SLOP = 8;

const ui = {
    canvas: $('tank'),
    readout: $('readout'),
    pause: $('pause'),
    fit: $('fit'),
    rebuild: $('rebuild'),
    seed: $('seed'),
    population: $('population'),
    populationValue: $('populationValue'),
    tankW: $('tankW'),
    tankH: $('tankH'),
    settings: $('settings'),
    toggleSettings: $('toggleSettings'),
    gravity: $('gravity'),
    gravityValue: $('gravityValue'),
    density: $('density'),
    densityValue: $('densityValue'),
    current: $('current'),
    currentValue: $('currentValue'),
    brainPreview: $('brainPreview'),
    brainPreviewCanvas: $('brainPreviewCanvas'),
    brainPreviewLabel: $('brainPreviewLabel'),
    openInLab: $('openInLab'),
};

const renderer = new TankRenderer(ui.canvas);
const camera = new Camera();

const state = {
    world: null,
    running: true,
    followed: null,
    rng: new RNG(1),
    fps: 0,
    /** The preview fills the tank when expanded, for a readable look. */
    brainExpanded: false,
};

function buildWorld() {
    const seed = ui.seed.value.trim() || 'reef';
    state.world = new World({
        seed,
        population: Number(ui.population.value),
        tank: {
            widthTiles: clampInt(ui.tankW, 20, 400),
            heightTiles: clampInt(ui.tankH, 14, 120),
            tileSize: 16,
            gravity: Number(ui.gravity.value),
            density: Number(ui.density.value) / 100,
            current: { x: Number(ui.current.value), y: 0 },
        },
    });

    state.rng = new RNG(`${seed}:spawns`);
    state.followed = null;
    renderer.resize();
    // Open on the side-scrolling view: water to every edge, tank scrolling away
    // to the sides. "Fit" is there when you want to see the whole thing.
    camera.cover(state.world.tank, renderer.viewport);
}

function clampInt(input, lo, hi) {
    const value = Math.round(Number(input.value));
    const clamped = Math.min(hi, Math.max(lo, Number.isFinite(value) ? value : lo));
    input.value = clamped;
    return clamped;
}

/** Add or remove fish to match the slider, without rebuilding the tank. */
function setPopulation(target) {
    const { swimmers } = state.world;
    while (swimmers.length > target) state.world.remove(swimmers[swimmers.length - 1]);
    while (swimmers.length < target) {
        if (!state.world.spawn(Fish.random(state.rng))) break;
    }
    if (state.followed && !swimmers.includes(state.followed)) state.followed = null;
}

// --- the loop ---------------------------------------------------------------

let lastFrame = performance.now();

function frame(now) {
    const elapsed = Math.min((now - lastFrame) / 1000, 0.5);
    lastFrame = now;

    if (state.running) state.world.advance(elapsed);
    if (elapsed > 0) state.fps += (1 / elapsed - state.fps) * 0.1;

    if (state.followed) {
        camera.follow(state.followed.x, state.followed.y, 0.08,
            state.world.tank, renderer.viewport);
    }

    renderer.draw(state.world, camera, { followed: state.followed });
    updateReadout();
    updateBrainPreview();

    requestAnimationFrame(frame);
}

/**
 * Show the followed fish's brain, live.
 *
 * The same renderer the lab uses, without labels — at this size the neurons
 * read as a pattern of activity rather than something to inspect, which is
 * exactly what is wanted while watching a fish swim.
 */
function updateBrainPreview() {
    const brain = state.followed?.controller?.brain;

    if (!brain) {
        ui.brainPreview.hidden = true;
        return;
    }
    ui.brainPreview.hidden = false;

    const { ctx, width, height } = fitCanvas(ui.brainPreviewCanvas);
    drawBrain(ctx, brain, {
        width, height,
        labels: true,
        // Names point away from the middle, so the sensory column's labels do
        // not land on top of the decision lobe in a panel this narrow.
        labelPlacement: 'outward',
        minFont: state.brainExpanded ? 10 : 7,
        background: '#0a1826',
        minRadius: 2.5,
    });

    const decision = state.followed.controller.decision;
    ui.brainPreviewLabel.textContent = decision
        ? `${decision.neuron} ${decision.intensity.toFixed(2)}`
        : state.followed.fish.id;
}

/** A little text gauge, so condition reads at a glance. */
function bar(fraction, width = 10) {
    const filled = Math.round(Math.min(1, Math.max(0, fraction)) * width);
    return `[${'#'.repeat(filled)}${'.'.repeat(width - filled)}]`;
}

/** The actions a fish is currently taking, strongest first. */
function describeActions(actions) {
    return Object.entries(actions ?? {})
        .filter(([, amount]) => amount > 0.01)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 3)
        .map(([name]) => name)
        .join(' ');
}

/** Share of the tank that is not running on empty. */
function wellFed(world) {
    if (world.swimmers.length === 0) return 0;
    const ok = world.swimmers.filter((s) => s.condition > 0.25).length;
    return Math.round((ok / world.swimmers.length) * 100);
}

function updateReadout() {
    const { world } = state;
    const lines = [
        `${world.swimmers.length} fish   ${world.food.length} food   ${state.fps.toFixed(0)} fps` +
        `   fed ${wellFed(world)}%`,
        `tank ${world.tank.widthTiles}×${world.tank.heightTiles} tiles   ${camera.zoom.toFixed(2)}×`,
    ];

    if (state.followed) {
        const { fish, body, controller, meals, condition, energy, capacity } = state.followed;
        lines.push(
            `following ${fish.id}`,
            `  energy ${bar(condition)} ${energy.toFixed(0)}/${capacity.toFixed(0)}`,
            `  speed ${body.speed.toFixed(1)}  bladder ${(body.inflation * 100).toFixed(0)}%`,
            `  ${controller.target ? 'chasing food' : 'roaming'}   meals ${meals}`,
            `  doing: ${describeActions(state.followed.actions) || 'coasting'}`,
        );
    }
    ui.readout.textContent = lines.join('\n');
}

// --- input ------------------------------------------------------------------
//
// One pointer pans, two pinch to zoom, and a tap that did not travel picks a
// fish to follow. Pointer events cover mouse, touch and pen with one path.

/** @type {Map<number, {x: number, y: number}>} */
const pointers = new Map();
let travelled = 0;
let pinch = null;

const localPoint = (e) => {
    const rect = ui.canvas.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
};

const pinchState = () => {
    const [a, b] = [...pointers.values()];
    return {
        distance: Math.hypot(a.x - b.x, a.y - b.y),
        midX: (a.x + b.x) / 2,
        midY: (a.y + b.y) / 2,
    };
};

ui.canvas.addEventListener('pointerdown', (e) => {
    // Track the pointer before capturing it. Capture is an optimisation for
    // fingers that slide off the canvas mid-drag, and it can throw; letting
    // that abort the handler would leave the gesture dead instead.
    pointers.set(e.pointerId, localPoint(e));

    if (pointers.size === 1) travelled = 0;
    if (pointers.size === 2) pinch = pinchState();

    try {
        ui.canvas.setPointerCapture(e.pointerId);
    } catch {
        // No active pointer to capture; panning still works without it.
    }
});

ui.canvas.addEventListener('pointermove', (e) => {
    if (!pointers.has(e.pointerId)) return;

    const previous = pointers.get(e.pointerId);
    const current = localPoint(e);
    pointers.set(e.pointerId, current);

    if (pointers.size === 1) {
        const dx = current.x - previous.x;
        const dy = current.y - previous.y;
        travelled += Math.abs(dx) + Math.abs(dy);

        // Panning by hand means you no longer want to be dragged after a fish.
        if (travelled > TAP_SLOP) state.followed = null;
        camera.panByScreen(dx, dy, state.world.tank, renderer.viewport);
        return;
    }

    if (pointers.size === 2 && pinch) {
        const next = pinchState();
        travelled += TAP_SLOP + 1; // a pinch is never a tap

        if (pinch.distance > 0) {
            camera.zoomAt(next.distance / pinch.distance, next.midX, next.midY,
                renderer.viewport, state.world.tank);
        }
        // Dragging both fingers together also pans, which is what people expect.
        camera.panByScreen(next.midX - pinch.midX, next.midY - pinch.midY,
            state.world.tank, renderer.viewport);
        pinch = next;
    }
});

function endPointer(e) {
    const wasTap = pointers.size === 1 && travelled <= TAP_SLOP;
    const point = pointers.get(e.pointerId);

    pointers.delete(e.pointerId);
    pinch = pointers.size === 2 ? pinchState() : null;

    if (!wasTap || !point) return;

    // Fingers are blunt: give touch a much larger grab radius than a mouse.
    const radius = e.pointerType === 'mouse' ? 28 : 48;
    const picked = renderer.pickSwimmer(state.world, camera, point.x, point.y, radius);

    // Tapping a fish follows it; tapping open water feeds them.
    if (picked) {
        state.followed = picked === state.followed ? null : picked;
        return;
    }
    dropFoodAt(point.x, point.y);
}

/** Scatter a small pinch of flakes, so feeding does not need pixel accuracy. */
function dropFoodAt(screenX, screenY) {
    const where = camera.screenToWorld(screenX, screenY, renderer.viewport);
    const { tank } = state.world;
    if (!tank.contains(where.x, where.y) || tank.isSolidAt(where.x, where.y)) return;

    const flakes = 3;
    for (let i = 0; i < flakes; i++) {
        const x = where.x + (state.rng.next() - 0.5) * 14;
        const y = where.y + (state.rng.next() - 0.5) * 10;
        if (tank.isSolidAt(x, y) || !tank.contains(x, y)) continue;
        state.world.dropFood(x, y, { size: 2 + Math.round(state.rng.next()) });
    }
}

ui.canvas.addEventListener('pointerup', endPointer);
ui.canvas.addEventListener('pointercancel', (e) => {
    pointers.delete(e.pointerId);
    pinch = null;
});

ui.canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    const point = localPoint(e);
    camera.zoomAt(Math.exp(-e.deltaY * 0.0015), point.x, point.y,
        renderer.viewport, state.world.tank);
}, { passive: false });

// Rotating a tablet, or mobile browser chrome sliding away, both resize us.
const handleResize = () => {
    renderer.resize();
    // Laying out the settings sheet can resize the canvas before the first
    // world exists, so this has to cope with there being nothing to clamp to.
    if (state.world) camera.clampToTank(state.world.tank, renderer.viewport);
};
window.addEventListener('resize', handleResize);
window.addEventListener('orientationchange', () => setTimeout(handleResize, 150));
globalThis.visualViewport?.addEventListener('resize', handleResize);

// --- controls ---------------------------------------------------------------

ui.pause.addEventListener('click', () => {
    state.running = !state.running;
    ui.pause.textContent = state.running ? 'Pause' : 'Play';
    ui.pause.setAttribute('aria-pressed', String(!state.running));
});

function setSettingsOpen(open) {
    ui.settings.classList.toggle('open', open);
    ui.toggleSettings.setAttribute('aria-pressed', String(open));
    // The sheet eats vertical space, so the canvas has to be re-measured.
    handleResize();
}

ui.toggleSettings.addEventListener('click', () => {
    setSettingsOpen(!ui.settings.classList.contains('open'));
});

ui.fit.addEventListener('click', () => {
    state.followed = null;
    camera.fit(state.world.tank, renderer.viewport);
});

ui.rebuild.addEventListener('click', buildWorld);
ui.seed.addEventListener('change', buildWorld);
ui.tankW.addEventListener('change', buildWorld);
ui.tankH.addEventListener('change', buildWorld);

ui.population.addEventListener('input', () => {
    ui.populationValue.textContent = ui.population.value;
    setPopulation(Number(ui.population.value));
});

// Water properties are live: the tank object is what physics reads each step.
ui.gravity.addEventListener('input', () => {
    state.world.tank.gravity = Number(ui.gravity.value);
    ui.gravityValue.textContent = ui.gravity.value;
});

ui.density.addEventListener('input', () => {
    state.world.tank.density = Number(ui.density.value) / 100;
    ui.densityValue.textContent = state.world.tank.density.toFixed(2);
});

ui.current.addEventListener('input', () => {
    state.world.tank.current.x = Number(ui.current.value);
    ui.currentValue.textContent = ui.current.value;
});

/**
 * Pick a starting tank that suits the screen. A phone-sized viewport showing a
 * tank built for a desktop is mostly empty blue, so scale the world down with
 * the screen rather than making people zoom out on arrival.
 */
function applyScreenDefaults() {
    const width = window.innerWidth;

    if (width < 700) {
        ui.tankW.value = 44;
        ui.tankH.value = 30;
        ui.population.value = 12;
    } else if (width < 1100) {
        ui.tankW.value = 64;
        ui.tankH.value = 36;
        ui.population.value = 18;
    }

    ui.populationValue.textContent = ui.population.value;
    // Roomy screens can afford to show the settings straight away.
    setSettingsOpen(width >= 1100);
}

// A handle on the running tank, for poking at it from the browser console.
ui.brainPreviewCanvas.addEventListener('click', () => {
    state.brainExpanded = !state.brainExpanded;
    ui.brainPreview.classList.toggle('expanded', state.brainExpanded);
});

ui.openInLab.addEventListener('click', () => {
    if (!state.followed) return;
    // DNA is far too long for a URL, so hand it over through session storage.
    try {
        sessionStorage.setItem('fishtank.lab.dna', state.followed.fish.dna);
    } catch {
        // Private browsing and the like; the lab will just open a random fish.
    }
    window.location.href = 'lab.html';
});

globalThis.fishtank = { state, camera, renderer };

applyScreenDefaults();
buildWorld();
requestAnimationFrame(frame);
