// Phase 1 demo: generate fish from DNA, inspect their genes, breed them.

import { RNG } from '../core/rng.js';
import { getSchema } from '../core/genes.js';
import { Fish } from '../fish/fish.js';

const $ = (id) => document.getElementById(id);

const ui = {
    gallery: $('gallery'),
    offspring: $('offspring'),
    seed: $('seed'),
    scale: $('scale'),
    scaleValue: $('scaleValue'),
    mutation: $('mutation'),
    mutationValue: $('mutationValue'),
    slotA: $('slotA'),
    slotB: $('slotB'),
    breed: $('breed'),
    inspectSprite: $('inspectSprite'),
    inspectGenes: $('inspectGenes'),
    dnaBox: $('dnaBox'),
    dnaError: $('dnaError'),
};

const state = {
    fish: [],
    children: [],
    parents: [null, null],
    scale: 4,
};

const BATCH = 24;

function makeBatch() {
    const rng = new RNG(ui.seed.value.trim() || '1');
    state.fish = Array.from({ length: BATCH }, () => Fish.random(rng));
    state.parents = [null, null];
    state.children = [];
    render();
}

/**
 * A detached copy of a fish's cached sprite. The cache holds one canvas per
 * scale, and a DOM node can only live in one place, so the same fish shown in
 * the gallery and in a parent slot needs a copy rather than the original.
 */
function spriteNode(fish, scale) {
    const source = fish.sprite(scale);
    const copy = document.createElement('canvas');
    copy.width = source.width;
    copy.height = source.height;
    const ctx = copy.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(source, 0, 0);
    return copy;
}

/** One clickable sprite cell. */
function cell(fish, { onClick } = {}) {
    const div = document.createElement('div');
    div.className = 'cell';
    div.title = `${fish.id} — ${fish.area}px, aspect ${fish.aspectRatio.toFixed(2)}`;
    div.appendChild(spriteNode(fish, state.scale));

    if (fish === state.parents[0]) {
        div.classList.add('parent-a');
        div.insertAdjacentHTML('beforeend', '<span class="tag">A</span>');
    } else if (fish === state.parents[1]) {
        div.classList.add('parent-b');
        div.insertAdjacentHTML('beforeend', '<span class="tag">B</span>');
    }

    div.addEventListener('click', () => (onClick ?? selectParent)(fish));
    return div;
}

function selectParent(fish) {
    const [a, b] = state.parents;
    if (fish === a) state.parents[0] = null;
    else if (fish === b) state.parents[1] = null;
    else if (!a) state.parents[0] = fish;
    else if (!b) state.parents[1] = fish;
    else state.parents = [b, fish]; // oldest selection drops off

    inspect(fish);
    render();
}

function breed() {
    const [a, b] = state.parents;
    if (!a || !b) return;
    const rng = new RNG(`${a.id}:${b.id}:${ui.mutation.value}`);
    const rate = Number(ui.mutation.value) / 100;
    state.children = Array.from({ length: 8 }, () => Fish.breed(a, b, rng, rate, 0.15));
    render();
}

function inspect(fish) {
    ui.inspectSprite.replaceChildren(spriteNode(fish, Math.max(6, state.scale + 2)));

    const schema = getSchema('body');
    const chromosome = fish.genome.chromosome('body');
    const rows = Object.keys(schema.genes).map((gene) => {
        const values = chromosome.values(gene)
            .map((v) => (Number.isInteger(v) ? v : v.toFixed(2)))
            .join(', ');
        return `<tr><td class="gene">${gene}</td><td class="val">${values}</td></tr>`;
    });

    const derived = [
        ['tail', fish.body.tail.style],
        ['stripes', fish.body.stripes.count],
        ['area', `${fish.area} px`],
        ['aspect', fish.aspectRatio.toFixed(2)],
    ].map(([k, v]) => `<tr><td class="gene">${k}</td><td class="val">${v}</td></tr>`);

    ui.inspectGenes.innerHTML =
        `<table>${rows.join('')}<tr><td colspan="2">&nbsp;</td></tr>${derived.join('')}</table>`;
    ui.dnaBox.value = fish.dna;
    ui.dnaError.textContent = '';
}

function growFromDNA() {
    try {
        const fish = Fish.fromDNA(ui.dnaBox.value.trim());
        state.fish.unshift(fish);
        state.fish.length = BATCH;
        render();
        inspect(fish);
    } catch (err) {
        ui.dnaError.textContent = `Could not read that DNA: ${err.message}`;
    }
}

function renderSlot(el, fish, letter) {
    if (!fish) {
        el.className = 'empty';
        el.replaceChildren(document.createTextNode(letter));
        return;
    }
    el.className = '';
    el.replaceChildren(spriteNode(fish, state.scale));
}

function render() {
    ui.gallery.replaceChildren(...state.fish.map((f) => cell(f)));
    ui.offspring.replaceChildren(...state.children.map((f) => cell(f, { onClick: inspect })));
    renderSlot(ui.slotA, state.parents[0], 'A');
    renderSlot(ui.slotB, state.parents[1], 'B');
    ui.breed.disabled = !(state.parents[0] && state.parents[1]);
}

$('regenerate').addEventListener('click', makeBatch);
ui.seed.addEventListener('change', makeBatch);
ui.breed.addEventListener('click', breed);
$('clearParents').addEventListener('click', () => {
    state.parents = [null, null];
    state.children = [];
    render();
});

ui.scale.addEventListener('input', () => {
    state.scale = Number(ui.scale.value);
    ui.scaleValue.textContent = `${state.scale}×`;
    render();
});

ui.mutation.addEventListener('input', () => {
    ui.mutationValue.textContent = (Number(ui.mutation.value) / 100).toFixed(2);
});

ui.dnaBox.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        growFromDNA();
    }
});

makeBatch();
