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

- **Fish bodies.** Done. Fish generate from DNA, breed, mutate, serialize.
- **The tank.** Done. Tile terrain, water physics, side-scrolling view.
- **Actions, senses and food.** Done. The action and sense vocabularies from
  `docs/fish_actions.md` and `docs/fish_senses.md`, tap-to-feed, and foraging.
- **Next — real brains.** See `docs/phase2-plan.md`. Everything a brain needs is
  in place: it consumes the sense inputs and emits the actions. **There is no
  neural network anywhere yet** — `sim/pilot.js` is hard-coded if/else logic
  wearing the same interface a brain will.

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
  actions.js    the action vocabulary from docs/fish_actions.md
  senses.js     the sense inputs from docs/fish_senses.md
  pilot.js      the hard-coded mind standing in for a brain
  food.js       flakes that sink, drift and get eaten
  world.js      tank + swimmers + food, stepped on a fixed timestep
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

### Sense, decide, act

Every fish runs the same loop each tick, and it is deliberately the same shape a
real brain will slot into:

```
senses.js  ->  pilot.js  ->  actions.js  ->  body.js
 what it       what it        what a fish     what the
 perceives     decides        can do          water does
```

**Actions** (`sim/actions.js`) are exactly the vocabulary in
`docs/fish_actions.md` — tilt up and down, move forward and backward, brake, flip
left/right/over, eat, bite, and float or sink for fish with a swim bladder. Each
carries an amount in `[0, 1]`, so a brain can emit them as neuron activations.

They are deliberately *incremental*: a fish asks to tilt, not to face a bearing,
and asks to float, not for a target inflation. Commands last exactly one tick, so
a mind that goes quiet leaves a fish coasting rather than frozen mid-command.
Tilting is clamped short of vertical and flipping mirrors the body about the
vertical (keeping the pitch), so no sequence of actions can leave a fish swimming
upside down. Flips have a short cooldown so a twitchy mind cannot vibrate.

**Senses** (`sim/senses.js`) produce the named inputs from `docs/fish_senses.md` —
`0_is_food`, `0_distance`, `blocked_front`, `bumped_below` and the rest — as a flat
map ready to feed an attention lobe.

**The pilot** (`sim/pilot.js`) is a hard-coded mind: a small priority ladder that
gets out of the rock, goes after any food it can see, and otherwise roams and holds
a comfortable depth. When the brain port lands it replaces this one class and
nothing on either side of it changes. The `instinct` chromosome that feeds it is
kept separate from the `physiology` chromosome of organs for the same reason:
instincts are what a brain supersedes, organs are what it drives.

### Food

Tap the water to scatter a pinch of flakes. They sink, drift with the current, and
settle on the bottom until something eats them. A fish that sees food turns to
face it, aims its nose, swims over, and eats when its mouth reaches it — all
through the same actions above, with no special-case movement code.

Eating and biting are resolved by the world rather than the body, because only the
world knows what is floating in front of a given mouth. Bites are recorded in
`world.bites` and nothing consumes them yet; they are there so a later health and
energy system has the event rather than having to infer it.

### The view

The tank opens **covered**: water to every edge, the tank scrolling off to the
sides — the side-on aquarium view. "Fit" zooms out to the whole tank at once.
Drag or swipe to pan, pinch or scroll to zoom, tap a fish to follow it, and tap
open water to drop food. Following a fish reports what it is doing, in the same
action names the pilot is emitting.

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
