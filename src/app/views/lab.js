// The fish lab: look at a fish's genes and watch its brain think.
//
// The population strip along the top is the live tank — every fish currently
// swimming, updating as they go. Picking one shows its real brain, stepping in
// time with the simulation, rather than a copy of it. That is what makes this a
// window onto the tank instead of a separate toy, and once fish start breeding
// it is also the generation browser.

import { RNG } from '../../core/rng.js';
import { getSchema } from '../../core/genes.js';
import { Fish } from '../../fish/fish.js';
import { ALL_INPUT_NEURONS, SENSORY, DRIVE, DECISION_LOBES, DRIVE_NEURONS, expressBrain }
    from '../../fish/brain-schema.js';
import { DOPAMINE, SEROTONIN } from '../../brain/modulator.js';
import { BRAIN_DT } from '../../sim/brain-pilot.js';
import { drawBrain, pickNeuron, fitCanvas, layoutBrain } from '../../brain/view.js';

const MIN_ZOOM = 0.4;
const MAX_ZOOM = 12;

const TEMPLATE = `
<div id="population"></div>
<div class="tabs">
    <button class="tab" id="tabAppearance" aria-selected="true">Appearance</button>
    <button class="tab" id="tabBrain" aria-selected="false">Brain</button>
</div>

<section class="panel active" id="appearancePanel">
    <div id="preview"></div>
    <div class="row" style="margin-bottom:10px">
        <button id="scratchFish" class="small">New scratch fish</button>
        <button id="copyToScratch" class="small">Copy to scratch</button>
        <button id="release" class="small">Release into tank</button>
        <span class="hint" id="source"></span>
    </div>
    <div class="row" style="margin-bottom:10px">
        <label class="gene" style="flex:1"><span class="name">scale</span>
            <input type="range" id="scale" min="2" max="10" value="6">
            <span class="val" id="scaleValue">6×</span></label>
    </div>
    <h2>Body genes</h2><div class="genes" id="bodyGenes"></div>
    <h2>Physiology</h2><div class="genes" id="physiologyGenes"></div>
    <h2>DNA</h2>
    <textarea id="dnaBox" spellcheck="false" style="height:70px"></textarea>
    <div class="row" style="margin-top:8px">
        <button id="loadDna" class="small">Load DNA</button>
        <span class="error" id="dnaError"></span>
    </div>
</section>

<section class="panel" id="brainPanel">
    <div id="brainStage"><canvas id="brainCanvas"></canvas><div id="inspect"></div></div>
    <div id="brainControls">
        <div class="row" style="margin:0">
            <button id="zoomOut" class="small">−</button>
            <span class="val" id="zoomValue" style="width:44px">1.0×</span>
            <button id="zoomIn" class="small">+</button>
            <button id="zoomFit" class="small">Fit</button>
            <button id="reward" class="small">+ Dopamine</button>
            <button id="punish" class="small">+ Serotonin</button>
        </div>
        <div class="hint" id="decisionReadout"></div>
        <div class="senses" id="senseControls"></div>
    </div>
</section>`;

class LabView {
    id = 'lab';
    title = 'Lab';

    mount(host, sim) {
        host.innerHTML = TEMPLATE;
        this.sim = sim;
        this.el = (id) => host.querySelector(`#${id}`);
        this.rng = new RNG('lab');

        this.scale = 6;
        this.view = { zoom: 1, panX: 0, panY: 0 };
        this.selected = null;
        this.senses = {};
        this.chemicals = {};

        /** Either a live swimmer from the tank, or a scratch fish of our own. */
        this.subject = null;

        this.canvas = this.el('brainCanvas');
        this.wire();
        this.renderPopulation();

        // Open on whatever the tank is already watching, if anything.
        this.showSwimmer(sim.followed ?? sim.world.swimmers[0] ?? null);
        if (!this.subject) this.showScratch(Fish.random(this.rng));

        this.unsubscribe = sim.onChange(() => this.renderPopulation());
        this.onResize = () => this.drawBrainView();
        window.addEventListener('resize', this.onResize);
    }

    unmount() {
        window.removeEventListener('resize', this.onResize);
        this.unsubscribe?.();
    }

    frame() {
        // The strip is live, so it has to keep up with a moving tank.
        this.refreshPopulationMeters();
        if (this.brainVisible()) {
            if (this.isScratch) this.stepScratchBrain();
            this.drawBrainView();
            this.renderDecision();
        }
    }

    brainVisible() { return this.el('brainPanel').classList.contains('active'); }

    // --- what we are looking at ---------------------------------------------

    get isScratch() { return !!this.subject && !this.subject.swimmer; }

    /** Inspect a live fish: read-only, and its brain is the one actually running. */
    showSwimmer(swimmer) {
        if (!swimmer) return;
        this.subject = { fish: swimmer.fish, swimmer, brain: swimmer.controller.brain ?? null };
        this.sim.follow(swimmer);
        this.afterSubjectChange();
    }

    /** A fish of our own to edit. Editing a live one would wipe what it learned. */
    showScratch(fish) {
        this.subject = { fish, swimmer: null, brain: expressBrain(fish.genome) };
        this.afterSubjectChange();
    }

    afterSubjectChange() {
        this.selected = null;
        this.chemicals = {};
        this.el('dnaBox').value = this.subject.fish.dna;
        this.el('dnaError').textContent = '';
        this.el('source').textContent = this.isScratch
            ? 'scratch fish — editable'
            : `live in the tank — ${this.subject.fish.id}` +
              ` (gen ${this.subject.swimmer.generation})`;
        this.el('release').disabled = !this.isScratch;
        this.el('copyToScratch').disabled = this.isScratch;

        this.renderPreview();
        this.renderGeneEditors();
        this.renderSenseControls();
        this.renderPopulation();
        this.drawBrainView();
    }

    get brain() {
        // A live fish's brain is whatever its controller is running right now.
        return this.subject?.swimmer?.controller?.brain ?? this.subject?.brain ?? null;
    }

    // --- the live population strip ------------------------------------------

    renderPopulation() {
        const strip = this.el('population');
        if (!strip) return;

        const cells = this.sim.world.swimmers.map((swimmer) => {
            const cell = document.createElement('div');
            cell.className = 'specimen';
            cell.title = `${swimmer.fish.id} — gen ${swimmer.generation}, ` +
                `${(swimmer.condition * 100).toFixed(0)}% fed, ${Math.round(swimmer.age)}s old`;
            if (swimmer === this.subject?.swimmer) cell.classList.add('selected');
            cell.appendChild(spriteNode(swimmer.fish, 2));

            const meter = document.createElement('div');
            meter.className = 'meter';
            const fill = document.createElement('i');
            fill.style.width = `${Math.round(swimmer.condition * 100)}%`;
            meter.appendChild(fill);
            cell.appendChild(meter);

            cell.addEventListener('click', () => this.showSwimmer(swimmer));
            cell._swimmer = swimmer;
            return cell;
        });

        if (this.isScratch && this.subject) {
            const cell = document.createElement('div');
            cell.className = 'specimen scratch selected';
            cell.title = 'scratch fish';
            cell.appendChild(spriteNode(this.subject.fish, 2));
            cells.unshift(cell);
        }
        strip.replaceChildren(...cells);
    }

    /** Cheap per-frame update: just the condition bars, not the sprites. */
    refreshPopulationMeters() {
        for (const cell of this.el('population').children) {
            const swimmer = cell._swimmer;
            if (!swimmer) continue;
            const fill = cell.querySelector('.meter i');
            if (fill) fill.style.width = `${Math.round(swimmer.condition * 100)}%`;
        }
    }

    // --- appearance ---------------------------------------------------------

    renderPreview() {
        this.el('preview').replaceChildren(spriteNode(this.subject.fish, this.scale));
    }

    /**
     * A slider per gene value, editing the raw [0,1] DNA directly, so the
     * preview always shows a fish that could actually exist. Only offered for a
     * scratch fish: rewriting a live fish's genes would re-grow its body and
     * re-express its brain, throwing away everything it had learned.
     */
    renderGeneEditors() {
        for (const [chromosome, hostId] of [['body', 'bodyGenes'], ['physiology', 'physiologyGenes']]) {
            const schema = getSchema(chromosome);
            const c = this.subject.fish.genome.chromosome(chromosome);
            const rows = [];

            for (const gene of Object.keys(schema.genes)) {
                c.raw(gene).forEach((value, index) => {
                    const row = document.createElement('label');
                    row.className = 'gene';
                    row.title = schema.genes[gene].desc ?? gene;

                    const name = document.createElement('span');
                    name.className = 'name';
                    name.textContent = c.raw(gene).length > 1 ? `${gene}[${index}]` : gene;

                    const slider = document.createElement('input');
                    slider.type = 'range';
                    slider.min = 0; slider.max = 1000;
                    slider.value = Math.round(value * 1000);
                    slider.disabled = !this.isScratch;

                    const readout = document.createElement('span');
                    readout.className = 'val';
                    readout.textContent = formatGene(c, gene, index);

                    slider.addEventListener('input', () => {
                        c.genes[gene][index] = Number(slider.value) / 1000;
                        this.subject.fish.grow();
                        this.subject.brain = expressBrain(this.subject.fish.genome);
                        readout.textContent = formatGene(c, gene, index);
                        this.el('dnaBox').value = this.subject.fish.dna;
                        this.renderPreview();
                    });

                    row.append(name, slider, readout);
                    rows.push(row);
                });
            }
            this.el(hostId).replaceChildren(...rows);
        }
    }

    // --- brain --------------------------------------------------------------

    viewOptions() {
        return {
            labels: true, selected: this.selected,
            zoom: this.view.zoom, panX: this.view.panX, panY: this.view.panY,
        };
    }

    drawBrainView() {
        const brain = this.brain;
        if (!brain || !this.canvas.clientWidth) return;
        const { ctx, width, height } = fitCanvas(this.canvas);
        drawBrain(ctx, brain, { width, height, ...this.viewOptions() });
        this.el('zoomValue').textContent = `${this.view.zoom.toFixed(1)}×`;
        this.renderInspect();
    }

    /** Zoom about a point, so what is under the cursor stays put. */
    zoomAt(factor, px, py) {
        const before = this.view.zoom;
        const next = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, before * factor));
        if (next === before) return;
        const cx = this.canvas.clientWidth / 2;
        const cy = this.canvas.clientHeight / 2;
        const ratio = next / before;
        this.view.panX = px - cx - (px - cx - this.view.panX) * ratio;
        this.view.panY = py - cy - (py - cy - this.view.panY) * ratio;
        this.view.zoom = next;
        this.drawBrainView();
    }

    /** A scratch fish has no world, so the lab drives its senses by hand. */
    stepScratchBrain() {
        const brain = this.brain;
        if (!brain) return;
        for (const [name, value] of Object.entries(this.senses)) {
            brain.setInput(DRIVE_NEURONS.includes(name) ? DRIVE : SENSORY, name, value);
        }
        brain.applyChemistry(this.chemicals, BRAIN_DT);
        this.chemicals = {};
        brain.step(BRAIN_DT);
    }

    renderSenseControls() {
        const live = !this.isScratch;
        const rows = ALL_INPUT_NEURONS.map((name) => {
            const row = document.createElement('label');
            row.className = 'gene';

            const label = document.createElement('span');
            label.className = 'name';
            label.textContent = name;

            const slider = document.createElement('input');
            slider.type = 'range';
            slider.min = 0; slider.max = 100;
            slider.value = Math.round((this.senses[name] ?? 0) * 100);
            slider.disabled = live; // a live fish's senses come from the tank

            const readout = document.createElement('span');
            readout.className = 'val';
            readout.textContent = (this.senses[name] ?? 0).toFixed(2);

            slider.addEventListener('input', () => {
                this.senses[name] = Number(slider.value) / 100;
                readout.textContent = this.senses[name].toFixed(2);
            });

            row.append(label, slider, readout);
            row._name = name;
            row._readout = readout;
            row._slider = slider;
            return row;
        });
        this.el('senseControls').replaceChildren(...rows);
    }

    renderDecision() {
        const brain = this.brain;
        if (!brain) return;

        // A live fish's senses are whatever the tank just gave it.
        if (!this.isScratch) {
            const inputs = this.subject.swimmer.senses?.inputs ?? {};
            for (const row of this.el('senseControls').children) {
                const value = inputs[row._name] ?? 0;
                row._slider.value = Math.round(value * 100);
                row._readout.textContent = value.toFixed(2);
            }
        }

        // One winner per actuator, because a fish drives several at once.
        const doing = [];
        for (const lobeName of DECISION_LOBES) {
            const lobe = brain.getLobe(lobeName);
            let winner = null;
            for (const [id, n] of Object.entries(lobe?.neurons ?? {})) {
                if (n.activationVal > 0 && n.activationVal > (winner?.value ?? 0)) {
                    winner = { id, value: n.activationVal };
                }
            }
            if (winner && winner.id !== 'idle') {
                doing.push(`${winner.id} @ ${Math.min(1, winner.value).toFixed(2)}`);
            }
        }

        const dopamine = brain.modulators[DOPAMINE]?.level ?? 0;
        const serotonin = brain.modulators[SEROTONIN]?.level ?? 0;
        this.el('decisionReadout').textContent =
            `doing: ${doing.length ? doing.join(' + ') : 'idle'}   ` +
            `dopamine ${dopamine.toFixed(3)}   serotonin ${serotonin.toFixed(3)}   tick ${brain.tick}`;
    }

    renderInspect() {
        const brain = this.brain;
        if (!this.selected || !brain) { this.el('inspect').textContent = ''; return; }
        const { lobeName, id, neuron } = this.selected;

        const incoming = [];
        for (const lobe of Object.values(brain.lobes)) {
            for (const s of Object.values(lobe.synapses)) {
                if (s.to === id && s.toLobe === lobeName) incoming.push(s);
            }
        }
        for (const s of Object.values(brain.synapses)) {
            if (s.to === id && s.toLobe === lobeName) incoming.push(s);
        }

        const lines = [
            `${lobeName}.${id}`,
            `  activation ${neuron.activationVal.toFixed(3)}`,
            `  bias ${neuron.bias.toFixed(2)}  threshold ${neuron.threshold.toFixed(2)}`,
            `  inputs ${incoming.length}`,
        ];
        for (const s of incoming.slice(0, 6)) {
            // Learned weight against the DNA baseline, so drift is visible.
            const drift = s.weight - s.initWeight;
            lines.push(`   ${s.from} ${s.weight.toFixed(2)}` +
                `${s.plastic ? ` (dna ${s.initWeight.toFixed(2)}, ${drift >= 0 ? '+' : ''}${drift.toFixed(3)})` : ' fixed'}`);
        }
        this.el('inspect').textContent = lines.join('\n');
    }

    // --- wiring -------------------------------------------------------------

    wire() {
        const showTab = (which) => {
            const appearance = which === 'appearance';
            this.el('appearancePanel').classList.toggle('active', appearance);
            this.el('brainPanel').classList.toggle('active', !appearance);
            this.el('tabAppearance').setAttribute('aria-selected', String(appearance));
            this.el('tabBrain').setAttribute('aria-selected', String(!appearance));
            if (!appearance) this.drawBrainView();
        };
        this.el('tabAppearance').addEventListener('click', () => showTab('appearance'));
        this.el('tabBrain').addEventListener('click', () => showTab('brain'));

        this.el('scratchFish').addEventListener('click', () => this.showScratch(Fish.random(this.rng)));
        this.el('copyToScratch').addEventListener('click', () => {
            // A copy, so editing cannot disturb the fish still swimming.
            this.showScratch(Fish.fromDNA(this.subject.fish.dna));
        });
        this.el('release').addEventListener('click', () => {
            const swimmer = this.sim.release(Fish.fromDNA(this.subject.fish.dna));
            if (swimmer) this.showSwimmer(swimmer);
        });

        this.el('scale').addEventListener('input', (e) => {
            this.scale = Number(e.target.value);
            this.el('scaleValue').textContent = `${this.scale}×`;
            this.renderPreview();
        });

        this.el('loadDna').addEventListener('click', () => {
            try {
                this.showScratch(Fish.fromDNA(this.el('dnaBox').value.trim()));
            } catch (err) {
                this.el('dnaError').textContent = `Could not read that DNA: ${err.message}`;
            }
        });

        this.el('zoomIn').addEventListener('click', () =>
            this.zoomAt(1.5, this.canvas.clientWidth / 2, this.canvas.clientHeight / 2));
        this.el('zoomOut').addEventListener('click', () =>
            this.zoomAt(1 / 1.5, this.canvas.clientWidth / 2, this.canvas.clientHeight / 2));
        this.el('zoomFit').addEventListener('click', () => {
            this.view = { zoom: 1, panX: 0, panY: 0 };
            this.drawBrainView();
        });

        this.el('reward').addEventListener('click', () => this.inject(DOPAMINE));
        this.el('punish').addEventListener('click', () => this.inject(SEROTONIN));

        this.wireBrainPointer();
    }

    /** Reward reaches a live fish through its own controller. */
    inject(chemical) {
        const controller = this.subject?.swimmer?.controller;
        if (controller?.emit) controller.emit(chemical, 1);
        else this.chemicals[chemical] = (this.chemicals[chemical] ?? 0) + 1;
    }

    wireBrainPointer() {
        const canvas = this.canvas;
        const pointers = new Map();
        let travelled = 0;
        let pinchGap = 0;

        const local = (e) => {
            const rect = canvas.getBoundingClientRect();
            return { x: e.clientX - rect.left, y: e.clientY - rect.top };
        };

        canvas.addEventListener('pointerdown', (e) => {
            pointers.set(e.pointerId, local(e));
            if (pointers.size === 1) travelled = 0;
            if (pointers.size === 2) {
                const [a, b] = [...pointers.values()];
                pinchGap = Math.hypot(a.x - b.x, a.y - b.y);
            }
            try { canvas.setPointerCapture(e.pointerId); } catch { /* optional */ }
        });

        canvas.addEventListener('pointermove', (e) => {
            if (!pointers.has(e.pointerId)) return;
            const previous = pointers.get(e.pointerId);
            const current = local(e);
            pointers.set(e.pointerId, current);

            if (pointers.size === 1) {
                travelled += Math.abs(current.x - previous.x) + Math.abs(current.y - previous.y);
                this.view.panX += current.x - previous.x;
                this.view.panY += current.y - previous.y;
                this.drawBrainView();
                return;
            }
            if (pointers.size === 2 && pinchGap > 0) {
                const [a, b] = [...pointers.values()];
                const gap = Math.hypot(a.x - b.x, a.y - b.y);
                travelled += 99;
                this.zoomAt(gap / pinchGap, (a.x + b.x) / 2, (a.y + b.y) / 2);
                pinchGap = gap;
            }
        });

        const end = (e) => {
            const point = pointers.get(e.pointerId);
            const wasTap = pointers.size === 1 && travelled <= 8;
            pointers.delete(e.pointerId);
            if (pointers.size < 2) pinchGap = 0;
            if (!wasTap || !point || !this.brain) return;

            this.selected = pickNeuron(this.brain, canvas.clientWidth, canvas.clientHeight,
                point.x, point.y, this.viewOptions());
            this.drawBrainView();
        };
        canvas.addEventListener('pointerup', end);
        canvas.addEventListener('pointercancel', (e) => { pointers.delete(e.pointerId); pinchGap = 0; });

        canvas.addEventListener('wheel', (e) => {
            e.preventDefault();
            const point = local(e);
            this.zoomAt(Math.exp(-e.deltaY * 0.0015), point.x, point.y);
        }, { passive: false });

        void layoutBrain;
    }
}

/**
 * A detached copy of a fish's cached sprite. The cache holds one canvas per
 * scale, and a DOM node lives in one place, so showing the same fish twice
 * needs a copy rather than the original.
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

function formatGene(chromosome, gene, index) {
    const value = chromosome.value(gene, index);
    return Number.isInteger(value) ? String(value) : value.toFixed(2);
}

export const labView = new LabView();
