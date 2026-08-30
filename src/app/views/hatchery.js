// The hatchery: generate fish, inspect their genes, and breed them.
//
// Offspring can be released straight into the tank, so this is where new stock
// comes from rather than a gallery off to one side.

import { RNG } from '../../core/rng.js';
import { getSchema } from '../../core/genes.js';
import { Fish } from '../../fish/fish.js';

const BATCH = 24;

const TEMPLATE = `
<div class="panel active" style="display:block">
    <div class="row" style="margin-bottom:12px">
        <button id="regenerate" class="small">New batch</button>
        <button id="loadEvolved" class="small">Load evolved</button>
        <label class="gene"><span class="name">seed</span>
            <input type="text" id="seed" value="1" style="max-width:110px"></label>
        <label class="gene"><span class="name">scale</span>
            <input type="range" id="scale" min="2" max="8" value="4">
            <span class="val" id="scaleValue">4×</span></label>
    </div>
    <div class="gallery" id="gallery"></div>

    <h2>Breeding</h2>
    <div class="row" style="align-items:flex-start">
        <div class="slot"><div id="slotA" class="empty">A</div><div>parent A</div></div>
        <div class="slot"><div id="slotB" class="empty">B</div><div>parent B</div></div>
    </div>
    <div class="row" style="margin:10px 0">
        <button id="breed" class="small" disabled>Spawn 8</button>
        <label class="gene"><span class="name">mutation</span>
            <input type="range" id="mutation" min="0" max="40" value="8">
            <span class="val" id="mutationValue">0.08</span></label>
        <button id="clearParents" class="small">Clear</button>
        <button id="releaseAll" class="small" disabled>Release offspring</button>
    </div>
    <div class="gallery" id="offspring"></div>

    <h2>Inspector</h2>
    <div class="row" style="align-items:flex-start">
        <div id="inspectSprite" class="hint">Pick a fish to inspect its genes.</div>
        <div id="inspectGenes"></div>
    </div>
    <div class="row" style="margin-top:10px">
        <button id="releaseOne" class="small" disabled>Release this fish</button>
        <span class="hint" id="released"></span>
    </div>
</div>`;

class HatcheryView {
    id = 'hatchery';
    title = 'Hatchery';

    mount(host, sim) {
        host.innerHTML = TEMPLATE;
        this.sim = sim;
        this.el = (id) => host.querySelector(`#${id}`);

        this.scale = 4;
        this.fish = [];
        this.children = [];
        this.parents = [null, null];
        this.inspected = null;

        this.wire();
        this.makeBatch();
    }

    unmount() {}

    makeBatch() {
        const rng = new RNG(this.el('seed').value.trim() || '1');
        this.fish = Array.from({ length: BATCH }, () => Fish.random(rng));
        this.parents = [null, null];
        this.children = [];
        this.render();
    }

    cell(fish, onClick) {
        const div = document.createElement('div');
        div.className = 'cell';
        div.title = `${fish.id} — ${fish.area}px`;
        div.appendChild(spriteNode(fish, this.scale));

        if (fish === this.parents[0]) {
            div.classList.add('parent-a');
            div.insertAdjacentHTML('beforeend', '<span class="tag">A</span>');
        } else if (fish === this.parents[1]) {
            div.classList.add('parent-b');
            div.insertAdjacentHTML('beforeend', '<span class="tag">B</span>');
        }
        div.addEventListener('click', () => onClick(fish));
        return div;
    }

    selectParent(fish) {
        const [a, b] = this.parents;
        if (fish === a) this.parents[0] = null;
        else if (fish === b) this.parents[1] = null;
        else if (!a) this.parents[0] = fish;
        else if (!b) this.parents[1] = fish;
        else this.parents = [b, fish]; // the oldest selection drops off

        this.inspect(fish);
        this.render();
    }

    breed() {
        const [a, b] = this.parents;
        if (!a || !b) return;
        const rate = Number(this.el('mutation').value) / 100;
        const rng = new RNG(`${a.id}:${b.id}:${this.el('mutation').value}`);
        this.children = Array.from({ length: 8 }, () => Fish.breed(a, b, rng, rate, 0.15));
        this.render();
    }

    inspect(fish) {
        this.inspected = fish;
        this.el('inspectSprite').replaceChildren(spriteNode(fish, Math.max(6, this.scale + 2)));
        this.el('releaseOne').disabled = false;

        const schema = getSchema('body');
        const chromosome = fish.genome.chromosome('body');
        const rows = Object.keys(schema.genes).map((gene) => {
            const values = chromosome.values(gene)
                .map((v) => (Number.isInteger(v) ? v : v.toFixed(2))).join(', ');
            return `<tr><td class="gene">${gene}</td><td class="val">${values}</td></tr>`;
        });
        const derived = [
            ['tail', fish.body.tail.style],
            ['area', `${fish.area} px`],
            ['aspect', fish.aspectRatio.toFixed(2)],
        ].map(([k, v]) => `<tr><td class="gene">${k}</td><td class="val">${v}</td></tr>`);

        this.el('inspectGenes').innerHTML =
            `<table>${rows.join('')}<tr><td colspan="2">&nbsp;</td></tr>${derived.join('')}</table>`;
    }

    renderSlot(el, fish, letter) {
        if (!fish) {
            el.className = 'empty';
            el.replaceChildren(document.createTextNode(letter));
            return;
        }
        el.className = '';
        el.replaceChildren(spriteNode(fish, this.scale));
    }

    render() {
        this.el('gallery').replaceChildren(
            ...this.fish.map((f) => this.cell(f, (x) => this.selectParent(x))));
        this.el('offspring').replaceChildren(
            ...this.children.map((f) => this.cell(f, (x) => this.inspect(x))));
        this.renderSlot(this.el('slotA'), this.parents[0], 'A');
        this.renderSlot(this.el('slotB'), this.parents[1], 'B');
        this.el('breed').disabled = !(this.parents[0] && this.parents[1]);
        this.el('releaseAll').disabled = this.children.length === 0;
    }

    release(fish, label) {
        const swimmer = this.sim.release(Fish.fromDNA(fish.dna));
        this.el('released').textContent = swimmer
            ? `${label} released — ${this.sim.world.swimmers.length} fish in the tank`
            : 'no room in the tank right now';
        return swimmer;
    }

    /**
     * Pull in fish bred headless by tools/evolve.js.
     *
     * That runner is the same tank without the real-time cap, so a hundred
     * generations take a coffee break instead of an afternoon. This is how its
     * results come back to something you can watch.
     */
    async loadEvolved() {
        try {
            const response = await fetch('data/evolved.json', { cache: 'no-store' });
            if (!response.ok) throw new Error(`no evolved fish yet (${response.status})`);
            const data = await response.json();

            this.fish = data.fish.map((entry) => Fish.fromDNA(entry.dna));
            this.parents = [null, null];
            this.children = [];
            this.render();
            this.el('released').textContent =
                `loaded ${this.fish.length} fish, generations ` +
                `${Math.min(...data.fish.map((f) => f.generation))}` +
                `-${Math.max(...data.fish.map((f) => f.generation))}`;
        } catch (err) {
            this.el('released').textContent =
                `${err.message} — run: node tools/evolve.js --out data/evolved.json`;
        }
    }

    wire() {
        this.el('regenerate').addEventListener('click', () => this.makeBatch());
        this.el('loadEvolved').addEventListener('click', () => this.loadEvolved());
        this.el('seed').addEventListener('change', () => this.makeBatch());
        this.el('breed').addEventListener('click', () => this.breed());
        this.el('clearParents').addEventListener('click', () => {
            this.parents = [null, null];
            this.children = [];
            this.render();
        });

        this.el('scale').addEventListener('input', (e) => {
            this.scale = Number(e.target.value);
            this.el('scaleValue').textContent = `${this.scale}×`;
            this.render();
        });
        this.el('mutation').addEventListener('input', (e) => {
            this.el('mutationValue').textContent = (Number(e.target.value) / 100).toFixed(2);
        });

        this.el('releaseOne').addEventListener('click', () => {
            if (this.inspected) this.release(this.inspected, 'fish');
        });
        this.el('releaseAll').addEventListener('click', () => {
            let count = 0;
            for (const child of this.children) if (this.release(child, 'offspring')) count++;
            this.el('released').textContent =
                `${count} offspring released — ${this.sim.world.swimmers.length} fish in the tank`;
        });
    }
}

/** A detached copy of a cached sprite; a DOM node can only live in one place. */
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

export const hatcheryView = new HatcheryView();
