// The aquarium view: draw the world, and let the user poke at it.
//
// It owns no simulation state of its own — the world, what is followed and
// whether it is running all live on the shared Simulation, which is what lets
// this view come and go without the tank noticing.

import { Camera } from '../../tank/camera.js';
import { TankRenderer } from '../../tank/render.js';
import { drawBrain, fitCanvas } from '../../brain/view.js';
import { readyToBreed } from '../../sim/lifecycle.js';

/** How far a pointer may travel and still count as a tap rather than a drag. */
const TAP_SLOP = 8;

const TEMPLATE = `
<div id="stage">
    <canvas id="tankCanvas"></canvas>
    <div id="readout"></div>
    <div id="brainPreview" hidden>
        <canvas id="brainPreviewCanvas"></canvas>
        <div class="foot">
            <span id="brainPreviewLabel"></span>
            <button id="openInLab" class="tiny">Lab</button>
        </div>
    </div>
</div>

<div id="settings">
    <div class="field"><span class="name">fish</span>
        <input type="range" id="population" min="0" max="80"><span class="value" id="populationValue"></span></div>
    <div class="field"><span class="name">gravity</span>
        <input type="range" id="gravity" min="0" max="900"><span class="value" id="gravityValue"></span></div>
    <div class="field"><span class="name">density</span>
        <input type="range" id="density" min="60" max="160"><span class="value" id="densityValue"></span></div>
    <div class="field"><span class="name">current</span>
        <input type="range" id="current" min="-60" max="60"><span class="value" id="currentValue"></span></div>
    <div class="field"><span class="name">seed</span>
        <input type="text" id="seed" spellcheck="false"></div>
    <div class="field"><span class="name">tank</span>
        <div class="pair">
            <input type="number" id="tankW" min="20" max="400" inputmode="numeric">
            <input type="number" id="tankH" min="14" max="120" inputmode="numeric">
        </div></div>
</div>

<div id="bar">
    <button id="pause">Pause</button>
    <button id="fit">Fit</button>
    <button id="rebuild">New tank</button>
    <button id="toggleSettings" aria-pressed="false" style="margin-left:auto">Settings</button>
</div>`;

class TankView {
    id = 'tank';
    title = 'Tank';

    mount(host, sim) {
        host.innerHTML = TEMPLATE;
        this.sim = sim;
        this.el = (id) => host.querySelector(`#${id}`);

        this.canvas = this.el('tankCanvas');
        this.renderer = new TankRenderer(this.canvas);
        this.camera = new Camera();
        this.brainExpanded = false;

        this.#fillSettings();
        this.#wire();

        this.renderer.resize();
        // Open on the side-scrolling view: water to every edge, tank scrolling
        // away to the sides. "Fit" is there to see the whole thing.
        this.camera.cover(sim.world.tank, this.renderer.viewport);

        this.unsubscribe = sim.onChange(() => {
            this.#fillSettings();
            this.camera.clampToTank(sim.world.tank, this.renderer.viewport);
        });
        this.onResize = () => {
            this.renderer.resize();
            this.camera.clampToTank(sim.world.tank, this.renderer.viewport);
        };
        window.addEventListener('resize', this.onResize);
    }

    unmount() {
        window.removeEventListener('resize', this.onResize);
        this.unsubscribe?.();
    }

    frame() {
        const sim = this.sim;
        if (sim.followed) {
            this.camera.follow(sim.followed.x, sim.followed.y, 0.08,
                sim.world.tank, this.renderer.viewport);
        }
        this.renderer.draw(sim.world, this.camera, { followed: sim.followed });
        this.#updateReadout();
        this.#updateBrainPreview();
    }

    // --- settings -----------------------------------------------------------

    #fillSettings() {
        const s = this.sim.settings;
        const set = (id, value) => { const el = this.el(id); if (el) el.value = value; };
        set('population', s.population);
        set('gravity', s.gravity);
        set('density', Math.round(s.density * 100));
        set('current', s.current);
        set('seed', s.seed);
        set('tankW', s.widthTiles);
        set('tankH', s.heightTiles);

        this.el('populationValue').textContent = s.population;
        this.el('gravityValue').textContent = s.gravity;
        this.el('densityValue').textContent = s.density.toFixed(2);
        this.el('currentValue').textContent = s.current;
    }

    #wire() {
        const sim = this.sim;

        this.el('pause').addEventListener('click', (e) => {
            const running = sim.toggleRunning();
            e.target.textContent = running ? 'Pause' : 'Play';
            e.target.setAttribute('aria-pressed', String(!running));
        });

        this.el('fit').addEventListener('click', () => {
            sim.follow(null);
            this.camera.fit(sim.world.tank, this.renderer.viewport);
        });

        this.el('rebuild').addEventListener('click', () => {
            this.#readTankSettings();
            sim.build();
            this.camera.cover(sim.world.tank, this.renderer.viewport);
        });

        const settings = this.el('settings');
        this.el('toggleSettings').addEventListener('click', (e) => {
            const open = !settings.classList.contains('open');
            settings.classList.toggle('open', open);
            e.target.setAttribute('aria-pressed', String(open));
            this.onResize();
        });

        this.el('population').addEventListener('input', (e) => {
            this.el('populationValue').textContent = e.target.value;
            sim.setPopulation(Number(e.target.value));
        });
        this.el('gravity').addEventListener('input', (e) => {
            sim.setWater({ gravity: Number(e.target.value) });
            this.el('gravityValue').textContent = e.target.value;
        });
        this.el('density').addEventListener('input', (e) => {
            sim.setWater({ density: Number(e.target.value) / 100 });
            this.el('densityValue').textContent = (Number(e.target.value) / 100).toFixed(2);
        });
        this.el('current').addEventListener('input', (e) => {
            sim.setWater({ current: Number(e.target.value) });
            this.el('currentValue').textContent = e.target.value;
        });

        for (const id of ['seed', 'tankW', 'tankH']) {
            this.el(id).addEventListener('change', () => {
                this.#readTankSettings();
                sim.build();
                this.camera.cover(sim.world.tank, this.renderer.viewport);
            });
        }

        this.el('openInLab').addEventListener('click', () => {
            globalThis.fishtank?.show('lab');
        });

        this.#wirePointer();
    }

    #readTankSettings() {
        const s = this.sim.settings;
        const clampInt = (id, lo, hi) => {
            const el = this.el(id);
            const value = Math.round(Number(el.value));
            const clamped = Math.min(hi, Math.max(lo, Number.isFinite(value) ? value : lo));
            el.value = clamped;
            return clamped;
        };
        s.seed = this.el('seed').value.trim() || 'reef';
        s.widthTiles = clampInt('tankW', 20, 400);
        s.heightTiles = clampInt('tankH', 14, 120);
    }

    // --- input --------------------------------------------------------------
    //
    // One pointer pans, two pinch to zoom, and a tap that did not travel either
    // follows a fish or drops food. Pointer events cover mouse, touch and pen.

    #wirePointer() {
        const sim = this.sim;
        const canvas = this.canvas;
        const pointers = new Map();
        let travelled = 0;
        let pinch = null;

        const local = (e) => {
            const rect = canvas.getBoundingClientRect();
            return { x: e.clientX - rect.left, y: e.clientY - rect.top };
        };
        const pinchState = () => {
            const [a, b] = [...pointers.values()];
            return {
                distance: Math.hypot(a.x - b.x, a.y - b.y),
                midX: (a.x + b.x) / 2, midY: (a.y + b.y) / 2,
            };
        };

        canvas.addEventListener('pointerdown', (e) => {
            // Track before capturing: capture can throw, and letting that abort
            // the handler would leave the gesture dead.
            pointers.set(e.pointerId, local(e));
            if (pointers.size === 1) travelled = 0;
            if (pointers.size === 2) pinch = pinchState();
            try { canvas.setPointerCapture(e.pointerId); } catch { /* optional */ }
        });

        canvas.addEventListener('pointermove', (e) => {
            if (!pointers.has(e.pointerId)) return;
            const previous = pointers.get(e.pointerId);
            const current = local(e);
            pointers.set(e.pointerId, current);

            if (pointers.size === 1) {
                const dx = current.x - previous.x;
                const dy = current.y - previous.y;
                travelled += Math.abs(dx) + Math.abs(dy);
                if (travelled > TAP_SLOP) sim.follow(null);
                this.camera.panByScreen(dx, dy, sim.world.tank, this.renderer.viewport);
                return;
            }
            if (pointers.size === 2 && pinch) {
                const next = pinchState();
                travelled += TAP_SLOP + 1; // a pinch is never a tap
                if (pinch.distance > 0) {
                    this.camera.zoomAt(next.distance / pinch.distance, next.midX, next.midY,
                        this.renderer.viewport, sim.world.tank);
                }
                this.camera.panByScreen(next.midX - pinch.midX, next.midY - pinch.midY,
                    sim.world.tank, this.renderer.viewport);
                pinch = next;
            }
        });

        const end = (e) => {
            const wasTap = pointers.size === 1 && travelled <= TAP_SLOP;
            const point = pointers.get(e.pointerId);
            pointers.delete(e.pointerId);
            pinch = pointers.size === 2 ? pinchState() : null;
            if (!wasTap || !point) return;

            // Fingers are blunt: touch gets a much larger grab radius.
            const radius = e.pointerType === 'mouse' ? 28 : 48;
            const picked = this.renderer.pickSwimmer(sim.world, this.camera, point.x, point.y, radius);

            if (picked) {
                sim.follow(picked === sim.followed ? null : picked);
                return;
            }
            const where = this.camera.screenToWorld(point.x, point.y, this.renderer.viewport);
            sim.scatterFood(where.x, where.y);
        };

        canvas.addEventListener('pointerup', end);
        canvas.addEventListener('pointercancel', (e) => { pointers.delete(e.pointerId); pinch = null; });

        canvas.addEventListener('wheel', (e) => {
            e.preventDefault();
            const point = local(e);
            this.camera.zoomAt(Math.exp(-e.deltaY * 0.0015), point.x, point.y,
                this.renderer.viewport, sim.world.tank);
        }, { passive: false });

        this.el('brainPreviewCanvas').addEventListener('click', () => {
            this.brainExpanded = !this.brainExpanded;
            this.el('brainPreview').classList.toggle('expanded', this.brainExpanded);
        });
    }

    // --- readouts -----------------------------------------------------------

    #updateReadout() {
        const sim = this.sim;
        const lines = [`tank ${sim.world.tank.widthTiles}×${sim.world.tank.heightTiles} tiles   ` +
            `${this.camera.zoom.toFixed(2)}×`];

        const followed = sim.followed;
        if (followed) {
            lines.push(
                `following ${followed.fish.id}   gen ${followed.generation}` +
                `   age ${Math.round(followed.age)}s`,
                `  energy ${bar(followed.condition)} ${followed.energy.toFixed(0)}/${followed.capacity.toFixed(0)}`,
                `  speed ${followed.body.speed.toFixed(1)}  bladder ${(followed.body.inflation * 100).toFixed(0)}%`,
                `  considering ${followed.senses?.seen?.length ?? 0}   on ${describeFocus(followed)}`,
                `  meals ${followed.meals}   children ${followed.children}` +
                `${readyToBreed(followed, sim.world.time) ? '   ready to breed' : ''}`,
                `  doing ${describeActions(followed.actions) || 'coasting'}`,
            );
        }
        this.el('readout').textContent = lines.join('\n');
    }

    #updateBrainPreview() {
        const brain = this.sim.followed?.controller?.brain;
        const panel = this.el('brainPreview');
        if (!brain) { panel.hidden = true; return; }
        panel.hidden = false;

        const { ctx, width, height } = fitCanvas(this.el('brainPreviewCanvas'));
        drawBrain(ctx, brain, {
            width, height, labels: true,
            // Names point away from the middle, so the sensory column's labels
            // do not land on the decision lobe in a panel this narrow.
            labelPlacement: 'outward',
            minFont: this.brainExpanded ? 10 : 7,
            background: '#0a1826', minRadius: 2.5,
        });

        const decision = this.sim.followed.controller.decision;
        this.el('brainPreviewLabel').textContent = decision
            ? `${decision.neuron} ${decision.intensity.toFixed(2)}`
            : this.sim.followed.fish.id;
    }
}

export const tankView = new TankView();

/** A little text gauge, so condition reads at a glance. */
function bar(fraction, width = 10) {
    const filled = Math.round(Math.min(1, Math.max(0, fraction)) * width);
    return `[${'#'.repeat(filled)}${'.'.repeat(width - filled)}]`;
}

/** What the fish has settled its attention on. */
function describeFocus(swimmer) {
    const focus = swimmer.senses?.focus;
    if (!focus) return 'nothing';
    const what = focus.isFish ? 'a fish' : focus.isMeat ? 'meat' : 'food';
    return `${what} (${focus.distance.toFixed(0)} away)`;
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
