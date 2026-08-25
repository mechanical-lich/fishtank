# Fishtank

An artificial life simulation of a fish tank. Fish are described entirely by DNA;
their bodies are generated procedurally, drawn as pixel art directly to a canvas,
and swim around a tile-based tank under simple thrust-and-buoyancy physics.

No dependencies, no build step, no framework — plain ES modules. Built mobile
first, and it runs on phones and tablets as happily as on a desktop.

## Running

```bash
python3 -m http.server 8123
```

Then open <http://localhost:8123>. (Any static server works; ES modules just need
to be served over http rather than opened as `file://`.)

- `index.html` — the aquarium.
- `hatchery.html` — the Phase 1 body gallery: inspect genes, breed fish, paste DNA.

```bash
npm test
```

Runs the whole suite in plain node. There is also a terminal preview, handy for
iterating on body shapes without a browser:

```bash
node tools/ascii-preview.js 6 42
```

## Status

- **Phase 1 — fish bodies.** Done. Fish generate from DNA, breed, mutate, serialize.
- **Phase 2 — the tank.** Done. Tile terrain, water physics, and fish swimming
  around under a hard-coded wander controller.
- **Next — brains.** The wander controller is a placeholder shaped like the real
  thing (see below).

## How it fits together

```
src/core/     generic machinery, knows nothing about fish
  rng.js        seeded PRNG — all randomness flows through this
  noise.js      value noise / fbm, for terrain
  dna.js        Genome / Chromosome / gene machinery
  genes.js      chromosome schema registry
src/fish/
  body-schema.js       the "body" chromosome: what each gene means and its range
  physiology-schema.js the "physiology" chromosome: thrust, swim bladder, agility
  instinct-schema.js   the "instinct" chromosome: the stand-in for a brain
  phenotype.js         decode DNA into a body layout in grid pixels
  body-gen.js          rasterize that layout into a grid of palette indices
  palette.js           colour derivation and the sprite palette layout
  renderer.js          grid -> canvas sprite
  fish.js              a Fish: genome + body + physical traits + cached sprites
src/tank/
  terrain.js    tile grid, generation, and queries
  tank.js       tank size, water properties, terrain
  camera.js     pan / zoom / fit / cover, pure geometry
  render.js     draws water, terrain and fish
src/sim/
  body.js       thrust-based physics for one swimming fish
  wander.js     the hard-coded controller standing in for a brain
  world.js      tank + swimmers, stepped on a fixed timestep
src/demo/
  tank.js       the aquarium page
  hatchery.js   the body gallery page
```

Only `fish/renderer.js` and `tank/render.js` touch a canvas. Everything else is
plain data and runs under node, which is why terrain, physics, cameras and bodies
are all directly testable.

### DNA

A **genome** holds named **chromosomes**; a chromosome holds named **genes**; a
gene is an array of values normalized to `[0, 1]`. What those values *mean* comes
from a schema registered in `core/genes.js`. Nothing in `core/` knows what a fish
is — adding a chromosome is a new file, not a change to the machinery.

Gene values are quantized to 16 bits on every write, so DNA has finite precision
and a genome is bit-identical to itself after a serialize/deserialize round trip.

**Crossover** is uniform and per-gene: each gene is inherited whole from one
parent, which keeps co-adapted values (an RGB triple, a neuron's weights)
together. A schema can supply its own `crossover` to override this — brains will
want to.

**Mutation** perturbs each value with gaussian noise at a given rate and strength,
clamped to `[0, 1]`.

Deserialization reconciles stored DNA against the current schema: genes the schema
has since gained default to mid-range, and genes it no longer has are dropped. DNA
saved today still loads after later phases add genes.

### Bodies

Every fish is rasterized on a 36×26 grid, facing left, at whatever integer scale
it is drawn. The silhouette is a superellipse with two corrections that make it
read as a fish rather than a rounded rectangle: a **taper** narrowing the rear
into a caudal peduncle (which is what lets the tail attach without a seam), and a
**belly** that hangs lower than the back rises.

The grid stores palette *indices*, not colours, so a fish can be recoloured
without regenerating any geometry.

Two passes at the end do most of the aesthetic work:

- **despeckle** removes pixels barely hanging off the silhouette, repeated until
  stable, since removing one pixel can strand its neighbour.
- **outline** darkens every filled pixel that touches empty space. Doing this last
  — rather than bordering each shape as it is drawn — is what produces the single
  continuous outline the reference art has, including at fin joints.

### Swimming

There are no muscles or joints. A fish is a point mass with a heading, and the
motion comes from three forces arguing with each other:

- **Thrust** along the heading, scaled by the tail that makes it.
- **Weight against buoyancy.** Flesh is slightly denser than water, so a fish
  sinks unless its **swim bladder** is inflated. The bladder adds displacement
  without adding mass, which is exactly what the organ does in life. Capacity and
  tissue density are both genetic, so some fish hover effortlessly and others can
  never quite float and have to swim to hold their depth.
- **Drag**, split into the component along the body and the component across it.
  Broadside drag is much higher, which keeps fish tracking their heading instead
  of sliding around, and makes an elongated fish genuinely cheaper to push forward
  than a deep-bodied one. The sprite is the source of truth for both: its pixel
  count is the volume, its bounding box gives the areas presented to the water.

The tank's gravity, water density, viscosity and current are all configurable, and
the demo page changes them live.

Stepping is on a fixed 1/60s timestep with an accumulator, so the simulation
behaves identically at 60fps, 144fps, or while a slow tab catches up.

### Brains, or the lack of them

`sim/wander.js` is a hard-coded stand-in. It produces exactly the three controls a
real brain will produce — a heading to aim at, a throttle, and a bladder
inflation — so when brains land they replace that one class and nothing around it
changes. The `instinct` chromosome that feeds it is kept separate from the
`physiology` chromosome of organs for the same reason: instincts are what a brain
supersedes, organs are what it drives.

### The view

The tank opens **covered**: water to every edge, the tank scrolling off to the
sides — the side-on aquarium view. "Fit" zooms out to the whole tank at once.
Drag or swipe to pan, pinch or scroll to zoom, tap a fish to follow it.

`globalThis.fishtank` exposes the running world, camera and renderer for poking
at from the browser console.

### Viability

Any DNA in `[0,1]^n` must yield a fish worth looking at and a tank worth watching,
so the tests assert it across both extremes and a random spread:

- exactly one connected component (no detached tails), nothing clipped by the
  grid edge, an eye always present and inside the body, a complete outline, and
  fins that keep colour inside their outline
- fish stay inside the glass, never end up inside the ground, actually travel,
  spread out, mostly hold their preferred depth, and face both ways
- terrain always has continuous ground under every column and open water at the
  surface
