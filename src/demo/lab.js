// The fish lab: edit a fish's genes and watch its brain think.
//
// Two views on the same genome — what the fish looks like, and what it does —
// so a change to DNA can be seen in both at once.

import { RNG } from '../core/rng.js';
import { getSchema } from '../core/genes.js';
import { Fish } from '../fish/fish.js';
import { SENSORY, DECISION, SENSE_NEURONS, expressBrain } from '../fish/brain-schema.js';
import { DOPAMINE, SEROTONIN } from '../brain/modulator.js';
import { BRAIN_DT } from '../sim/brain-pilot.js';
import { drawBrain, pickNeuron, fitCanvas } from '../brain/view.js';

const $ = (id) => document.getElementById(id);

const state = {
    fish: null,
    brain: null,
    rng: new RNG('lab'),
    scale: 6,
    senses: {},
    running: false,
    selected: null,
    /** Zoom and pan for the brain view; 1 and 0,0 is the fitted view. */
    view: { zoom: 1, panX: 0, panY: 0 },
    decision: { neuron: 'idle', intensity: 0 },
};

// --- fish -------------------------------------------------------------------

function loadFish(fish) {
    state.fish = fish;
    state.brain = expressBrain(fish.genome);
    state.selected = null;
    $('fishId').textContent = fish.id;
    $('dnaBox').value = fish.dna;
    $('dnaError').textContent = '';
    renderPreview();
    renderGeneEditors();
    renderSenseControls();
    drawBrainView();
}

function renderPreview() {
    const sprite = state.fish.sprite(state.scale);
    const copy = document.createElement('canvas');
    copy.width = sprite.width;
    copy.height = sprite.height;
    const ctx = copy.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(sprite, 0, 0);
    $('preview').replaceChildren(copy);
}

/**
 * One slider per gene value, editing the raw [0,1] DNA directly. Editing the
 * genome rather than the decoded body is what keeps the preview honest: it is
 * showing a fish that could actually exist.
 */
function renderGeneEditors() {
    for (const [chromosome, host] of [['body', $('bodyGenes')], ['physiology', $('physiologyGenes')]]) {
        const schema = getSchema(chromosome);
        const c = state.fish.genome.chromosome(chromosome);
        const rows = [];

        for (const gene of Object.keys(schema.genes)) {
            const raw = c.raw(gene);
            raw.forEach((value, index) => {
                const row = document.createElement('label');
                row.className = 'gene';
                row.title = schema.genes[gene].desc ?? gene;

                const name = document.createElement('span');
                name.className = 'name';
                name.textContent = raw.length > 1 ? `${gene}[${index}]` : gene;

                const slider = document.createElement('input');
                slider.type = 'range';
                slider.min = 0; slider.max = 1000;
                slider.value = Math.round(value * 1000);

                const readout = document.createElement('span');
                readout.className = 'val';
                readout.textContent = formatGene(c, gene, index);

                slider.addEventListener('input', () => {
                    c.genes[gene][index] = Number(slider.value) / 1000;
                    state.fish.grow();
                    readout.textContent = formatGene(c, gene, index);
                    $('dnaBox').value = state.fish.dna;
                    $('fishId').textContent = state.fish.id;
                    renderPreview();
                });

                row.append(name, slider, readout);
                rows.push(row);
            });
        }
        host.replaceChildren(...rows);
    }
}

function formatGene(chromosome, gene, index) {
    const value = chromosome.value(gene, index);
    return Number.isInteger(value) ? String(value) : value.toFixed(2);
}

// --- brain view -------------------------------------------------------------

const canvas = $('brainCanvas');

const MIN_ZOOM = 0.4;
const MAX_ZOOM = 12;

function viewOptions() {
    return {
        labels: true,
        selected: state.selected,
        zoom: state.view.zoom,
        panX: state.view.panX,
        panY: state.view.panY,
    };
}

function drawBrainView() {
    if (!state.brain) return;
    const { ctx: c, width, height } = fitCanvas(canvas);
    drawBrain(c, state.brain, { width, height, ...viewOptions() });
    updateZoomReadout();
}

function updateZoomReadout() {
    const el = $('zoomValue');
    if (el) el.textContent = `${state.view.zoom.toFixed(1)}×`;
}

/** Zoom about a point on the canvas, so what is under the cursor stays put. */
function zoomAt(factor, px, py) {
    const before = state.view.zoom;
    const next = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, before * factor));
    if (next === before) return;

    // The transform is `centre + (fitted - centre) * zoom + pan`, so holding a
    // screen point fixed means correcting the pan by how much that point moved.
    const cx = canvas.clientWidth / 2;
    const cy = canvas.clientHeight / 2;
    const ratio = next / before;
    state.view.panX = px - cx - (px - cx - state.view.panX) * ratio;
    state.view.panY = py - cy - (py - cy - state.view.panY) * ratio;
    state.view.zoom = next;
    drawBrainView();
}

function resetView() {
    state.view = { zoom: 1, panX: 0, panY: 0 };
    drawBrainView();
}

const pointers = new Map();
let travelled = 0;
let pinchGap = 0;

const localPoint = (e) => {
    const rect = canvas.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
};

canvas.addEventListener('pointerdown', (e) => {
    pointers.set(e.pointerId, localPoint(e));
    if (pointers.size === 1) travelled = 0;
    if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        pinchGap = Math.hypot(a.x - b.x, a.y - b.y);
    }
    try { canvas.setPointerCapture(e.pointerId); } catch { /* capture is optional */ }
});

canvas.addEventListener('pointermove', (e) => {
    if (!pointers.has(e.pointerId)) return;
    const previous = pointers.get(e.pointerId);
    const current = localPoint(e);
    pointers.set(e.pointerId, current);

    if (pointers.size === 1) {
        const dx = current.x - previous.x;
        const dy = current.y - previous.y;
        travelled += Math.abs(dx) + Math.abs(dy);
        state.view.panX += dx;
        state.view.panY += dy;
        drawBrainView();
        return;
    }

    if (pointers.size === 2 && pinchGap > 0) {
        const [a, b] = [...pointers.values()];
        const gap = Math.hypot(a.x - b.x, a.y - b.y);
        travelled += 99; // a pinch is never a tap
        zoomAt(gap / pinchGap, (a.x + b.x) / 2, (a.y + b.y) / 2);
        pinchGap = gap;
    }
});

function endPointer(e) {
    const point = pointers.get(e.pointerId);
    const wasTap = pointers.size === 1 && travelled <= 8;
    pointers.delete(e.pointerId);
    if (pointers.size < 2) pinchGap = 0;
    if (!wasTap || !point) return;

    state.selected = pickNeuron(
        state.brain, canvas.clientWidth, canvas.clientHeight, point.x, point.y, viewOptions(),
    );
    renderInspect();
    drawBrainView();
}

canvas.addEventListener('pointerup', endPointer);
canvas.addEventListener('pointercancel', (e) => { pointers.delete(e.pointerId); pinchGap = 0; });

canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    const point = localPoint(e);
    zoomAt(Math.exp(-e.deltaY * 0.0015), point.x, point.y);
}, { passive: false });

function renderInspect() {
    if (!state.selected) { $('inspect').textContent = ''; return; }
    const { lobeName, id, neuron } = state.selected;

    const incoming = [];
    for (const lobe of Object.values(state.brain.lobes)) {
        for (const s of Object.values(lobe.synapses)) if (s.to === id && s.toLobe === lobeName) incoming.push(s);
    }
    for (const s of Object.values(state.brain.synapses)) if (s.to === id && s.toLobe === lobeName) incoming.push(s);

    const lines = [
        `${lobeName}.${id}`,
        `  activation ${neuron.activationVal.toFixed(3)}`,
        `  bias ${neuron.bias.toFixed(2)}  threshold ${neuron.threshold.toFixed(2)}`,
        `  inputs ${incoming.length}`,
    ];
    for (const s of incoming.slice(0, 6)) {
        // Show the learned weight against the DNA baseline, so drift is visible.
        const drift = s.weight - s.initWeight;
        lines.push(`   ${s.from} ${s.weight.toFixed(2)}` +
            `${s.plastic ? ` (dna ${s.initWeight.toFixed(2)}, ${drift >= 0 ? '+' : ''}${drift.toFixed(3)})` : ' fixed'}`);
    }
    $('inspect').textContent = lines.join('\n');
}

// --- senses -----------------------------------------------------------------

function renderSenseControls() {
    const rows = SENSE_NEURONS.map((name) => {
        const row = document.createElement('label');
        row.className = 'gene';

        const label = document.createElement('span');
        label.className = 'name';
        label.textContent = name;

        const slider = document.createElement('input');
        slider.type = 'range';
        slider.min = 0; slider.max = 100;
        slider.value = Math.round((state.senses[name] ?? 0) * 100);

        const readout = document.createElement('span');
        readout.className = 'val';
        readout.textContent = (state.senses[name] ?? 0).toFixed(2);

        slider.addEventListener('input', () => {
            state.senses[name] = Number(slider.value) / 100;
            readout.textContent = state.senses[name].toFixed(2);
        });

        row.append(label, slider, readout);
        return row;
    });
    $('senseControls').replaceChildren(...rows);
}

function stepBrain() {
    // Senses are re-written every tick, because a neuron consumes its external
    // input the moment it computes.
    for (const [name, value] of Object.entries(state.senses)) {
        state.brain.setInput(SENSORY, name, value);
    }
    state.brain.applyChemistry(state.chemicals ?? {}, BRAIN_DT);
    state.chemicals = {};
    state.brain.step(BRAIN_DT);

    const lobe = state.brain.getLobe(DECISION);
    let winner = { id: 'idle', value: 0 };
    for (const [id, n] of Object.entries(lobe.neurons)) {
        if (n.activationVal > winner.value) winner = { id, value: n.activationVal };
    }
    state.decision = { neuron: winner.id, intensity: Math.min(1, winner.value) };

    const dopamine = state.brain.modulators[DOPAMINE]?.level ?? 0;
    const serotonin = state.brain.modulators[SEROTONIN]?.level ?? 0;
    $('decisionReadout').textContent =
        `decision: ${state.decision.neuron} @ ${state.decision.intensity.toFixed(2)}` +
        `   dopamine ${dopamine.toFixed(3)}   serotonin ${serotonin.toFixed(3)}   tick ${state.brain.tick}`;

    renderInspect();
    drawBrainView();
}

function loop() {
    if (state.running) stepBrain();
    requestAnimationFrame(loop);
}

// --- wiring -----------------------------------------------------------------

function showTab(which) {
    const appearance = which === 'appearance';
    $('appearancePanel').classList.toggle('active', appearance);
    $('brainPanel').classList.toggle('active', !appearance);
    $('tabAppearance').setAttribute('aria-selected', String(appearance));
    $('tabBrain').setAttribute('aria-selected', String(!appearance));
    if (!appearance) drawBrainView();
}

$('tabAppearance').addEventListener('click', () => showTab('appearance'));
$('tabBrain').addEventListener('click', () => showTab('brain'));

$('randomFish').addEventListener('click', () => loadFish(Fish.random(state.rng)));
$('mutateFish').addEventListener('click', () => {
    state.fish.genome.mutate(state.rng, 0.3, 0.2);
    loadFish(new Fish(state.fish.genome));
});

$('scale').addEventListener('input', () => {
    state.scale = Number($('scale').value);
    $('scaleValue').textContent = `${state.scale}×`;
    renderPreview();
});

$('loadDna').addEventListener('click', () => {
    try {
        loadFish(Fish.fromDNA($('dnaBox').value.trim()));
    } catch (err) {
        $('dnaError').textContent = `Could not read that DNA: ${err.message}`;
    }
});

$('brainStep').addEventListener('click', stepBrain);
$('brainRun').addEventListener('click', () => {
    state.running = !state.running;
    $('brainRun').textContent = state.running ? 'Pause' : 'Run';
    $('brainRun').setAttribute('aria-pressed', String(state.running));
});
$('zoomIn').addEventListener('click', () => zoomAt(1.5, canvas.clientWidth / 2, canvas.clientHeight / 2));
$('zoomOut').addEventListener('click', () => zoomAt(1 / 1.5, canvas.clientWidth / 2, canvas.clientHeight / 2));
$('zoomFit').addEventListener('click', resetView);

$('brainReset').addEventListener('click', () => {
    state.brain = expressBrain(state.fish.genome);
    state.chemicals = {};
    drawBrainView();
});

$('reward').addEventListener('click', () => {
    state.chemicals = { ...(state.chemicals ?? {}), [DOPAMINE]: (state.chemicals?.[DOPAMINE] ?? 0) + 1 };
});
$('punish').addEventListener('click', () => {
    state.chemicals = { ...(state.chemicals ?? {}), [SEROTONIN]: (state.chemicals?.[SEROTONIN] ?? 0) + 1 };
});

window.addEventListener('resize', drawBrain);

globalThis.fishlab = state;

state.chemicals = {};
loadFish(handedOverFish() ?? Fish.random(state.rng));

/** A fish sent over from the tank, if there is one waiting. */
function handedOverFish() {
    try {
        const dna = sessionStorage.getItem('fishtank.lab.dna');
        if (!dna) return null;
        sessionStorage.removeItem('fishtank.lab.dna');
        return Fish.fromDNA(dna);
    } catch {
        return null;
    }
}
requestAnimationFrame(loop);
