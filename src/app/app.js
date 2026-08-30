// The app: one simulation, several views onto it.
//
// The world is built once here and stepped by a single loop, so moving between
// the tank and the lab is a change of view rather than a page load. That is the
// whole point — the tank keeps running while you inspect a fish, and the lab is
// looking at the live animal rather than a snapshot of one.

import { Simulation } from './simulation.js';
import { tankView } from './views/tank.js';
import { labView } from './views/lab.js';
import { hatcheryView } from './views/hatchery.js';

const views = new Map([
    [tankView.id, tankView],
    [labView.id, labView],
    [hatcheryView.id, hatcheryView],
]);

const host = document.getElementById('viewHost');
const nav = document.getElementById('appNav');
const status = document.getElementById('appStatus');

const simulation = new Simulation();
let active = null;

function show(id) {
    const view = views.get(id) ?? tankView;
    if (active?.view === view) return;

    active?.view.unmount?.();
    host.replaceChildren();

    const element = document.createElement('section');
    element.className = 'view';
    host.appendChild(element);

    view.mount(element, simulation);
    active = { view, element };

    for (const button of nav.querySelectorAll('button')) {
        button.classList.toggle('active', button.dataset.view === view.id);
    }
    if (window.location.hash.slice(1) !== view.id) {
        // Replace rather than push, so the back button leaves the app instead
        // of walking back through every tab the user looked at.
        window.history.replaceState(null, '', `#${view.id}`);
    }
}

// --- the loop ---------------------------------------------------------------
//
// One loop for the whole app. The simulation advances whichever view is up, so
// a tank left running while you read a brain is still a tank that ran.

let lastFrame = performance.now();

function frame(now) {
    const elapsed = Math.min((now - lastFrame) / 1000, 0.5);
    lastFrame = now;

    simulation.advance(elapsed);
    active?.view.frame?.(elapsed);
    updateStatus();

    requestAnimationFrame(frame);
}

function updateStatus() {
    const { world, running, fps } = simulation;
    const fed = world.swimmers.length
        ? Math.round(world.swimmers.filter((s) => s.condition > 0.25).length / world.swimmers.length * 100)
        : 0;
    status.textContent =
        `${world.swimmers.length} fish · gen ${world.generation} · ` +
        `${world.births}↑ ${world.deaths}↓ · ${world.food.length} food · fed ${fed}% · ` +
        `${fps.toFixed(0)}fps${running ? '' : ' · paused'}`;
}

nav.addEventListener('click', (e) => {
    const id = e.target.closest('button')?.dataset.view;
    if (id) show(id);
});

window.addEventListener('hashchange', () => show(window.location.hash.slice(1)));

/** Handy from the console, and how views find each other in a pinch. */
globalThis.fishtank = { simulation, show, views };

show(window.location.hash.slice(1) || tankView.id);
requestAnimationFrame(frame);
