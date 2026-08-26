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
- `lab.html` — the fish lab: edit a fish's genes and watch its brain think.
- `hatchery.html` — the body gallery: inspect genes, breed fish, paste DNA.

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
- **Brains.** Done. The brain-lib engine ported to JS, a `brain` chromosome that
  crosses and mutates, and fish in the tank running on neural minds grown from
  their own DNA. The starter brain is deliberately minimal.
- **Next.** Digestion and energy, so eating has a cost and hunger is real; and
  selection, so the fish that forage well are the ones that breed.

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
  instinct-schema.js   the "instinct" chromosome: instincts for the hard-coded mind
  brain-schema.js      the "brain" chromosome and the minimal starter brain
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
src/brain/      the neural engine, a port of critters' brain-lib. Knows nothing
                about fish; speaks only neurons, lobes and chemicals.
  neuron.js     activation, thresholds, capacitors, persistence
  lobe.js       neurons + synapses + winner-takes-all + learning
  brain.js      lobes, cross-lobe synapses, brain-level chemistry
  synapse.js    weights, eligibility traces, bounds
  receptor.js   chemical uptake; modulator.js: dopamine and friends
  neuroemitter.js  neural activity back into chemicals
  serialize.js  brain-lib format_version 1 JSON
  genetics.js   crossover and mutation over brain genes
  view.js       drawing a brain on a canvas (the one DOM file here)
src/sim/
  body.js       thrust-based physics for one swimming fish
  actions.js    the action vocabulary from docs/fish_actions.md
  senses.js     the sense inputs from docs/fish_senses.md
  pilot.js      a hard-coded mind, kept as a competent reference
  brain-pilot.js  a mind that is an actual brain
  food.js       flakes that sink, drift and get eaten
  world.js      tank + swimmers + food, stepped on a fixed timestep
src/demo/
  tank.js       the aquarium page
  lab.js        the fish lab page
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

The water column is **stratified**: slightly thinner at the surface, denser at
the bed. That turns a swim bladder into a depth control rather than a knife
edge — a trim setting picks the depth where weight and lift balance, and either
side of it the water pushes the fish back toward it. Without the gradient,
neutral buoyancy is neutral *everywhere*, so a fish nudged by a tail-flick
drifts until it parks against the surface or the floor; measured, that was ten
of twelve fish pinned at an extreme and starving there. The gradient is sized so
the column stays navigable — about the density range a typical fish can cover
between an empty bladder and a full one — because any steeper and the middle of
the tank becomes a trap that no fish can leave.

The tank's gravity, water density, stratification, viscosity and current are all
configurable, and the demo page changes them live.

Stepping is on a fixed 1/60s timestep with an accumulator, so the simulation
behaves identically at 60fps, 144fps, or while a slow tab catches up.

### Sense, decide, act

Every fish runs the same loop each tick, and it is deliberately the same shape a
real brain will slot into:

```
senses.js  ->  a mind   ->  actions.js  ->  body.js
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

**Two minds are available.** `sim/pilot.js` is hard-coded if/else logic — a
competent forager, kept as a reference and used by tests that need reliable
behaviour. `sim/brain-pilot.js` runs an actual neural network, and is what fish
in the tank use by default (`new World({ minds: 'pilot' })` switches back).

### Brains

`src/brain/` is a port of the `brain` package from critters' brain-lib, in the
same file split, keeping the JSON format — the real `critter_brain.json` loads
and steps here, which the tests assert.

The port preserves a set of semantics that the Go comments record as hard-won,
and the tests pin each one: decay is exponential rather than a linear Euler step
(the linear form diverges outright above `rate*dt == 2`); every rate is per
second, so learning does not depend on frame rate; a lobe's decay rate is a
*default* for neurons that set none, not an extra decay stacked on top;
winner-takes-all resolves *before* eligibility traces, so a rejected neuron
accumulates nothing; a synapse counts as used when its source fires, not when
the product is non-zero, or a zero weight could never recover; receptors consume
from a shared pool in a deterministic order; and update orders are sorted
topological walks, because unordered iteration changes semantics inside a cycle,
not merely float rounding.

Neurons rectify at zero unless a negative `min` opts them into signed
activation. That is what lets them work as logic gates — an AND is two weight-1
inputs and a bias of -1 — and it is load-bearing, not incidental.

### Nature and nurture

The genome sets the baseline and bounds what learning may do to it:

- A synapse's DNA weight becomes both its runtime weight and its `initWeight`.
- The per-synapse `plastic` flag gates learning entirely, so a reflex can ship
  unlearnable. The starter brain's turn-around reflex is exactly that.
- `minWeight`/`maxWeight` bound how far reward can push a weight from baseline.
- Inactivity decay pulls unused weights back toward `initWeight` — never toward
  zero — so an unreinforced habit fades and innate behaviour reasserts itself.
- Inheritance is **not** Lamarckian: offspring are built from their parents'
  *genomes*, so a lifetime of learning dies with the individual.

### The starter brain

Five lobes, and deliberately little cleverness in them:

```
sensory  -> drive -> attention -> focus -> decision
what the    what     how interesting   what "it"   what to
eyes see    it wants each slot is       refers to   do about it
```

**Attention** carries five slots, one per object in sight. Each slot has a
salience neuron fed by how close the object is and what it is, and the **focus**
lobe is winner-takes-all over those — whichever slot wins becomes "it", and only
"it" gets spatial senses. That is why attention has to resolve before a fish can
steer at all.

**Drives** feed into attention through a soft AND gate per slot: `hungry_food_i`
is two unit inputs against a bias of -1, so it only speaks up when that slot
holds food *and* the fish is hungry. That is what lets a drive make one kind of
object more interesting rather than raising every slot equally, and it is the
shape mating and fleeing will reuse.

The **decision** lobe is winner-takes-all over actions, wired for exactly one
behaviour: notice food, aim at it, swim to it, eat it. Avoiding rock, holding a
depth, hunting, fleeing, hanging back when full — all absent on purpose. Two
chemical receptors take reward and punishment out of the pool and into the
modulators, which is what makes the brain able to learn at all.

Because only one action can win at a time, aiming and swimming take turns, and
the weights are set so each wins when it should: turning beats swimming while
off target, swimming beats turning once lined up, and eating beats swimming once
the food is at the mouth — otherwise a fish glides straight through its dinner.

Brains are a **structural** chromosome: the gene data *is* the brain
description, so it grows and shrinks as evolution adds and removes wiring rather
than living in fixed `[0,1]` arrays. `core/dna.js` supports that through a
schema that brings its own crossover, mutation and serialization strategies.
Crossover merges lobes by name and neurons by id, blending shared scalars and
coin-picking discrete traits; synapses are keyed by what they connect, so the
same connection found by both parents is recognised as the same connection.

Selecting a fish in the tank shows its brain live in the corner, drawn by the
same renderer with neuron names alongside. Tap the panel to expand it over the
tank for a bigger look, and tap again to shrink it. The **Lab** button hands
that exact fish to the lab (through session storage, since DNA is far too long
for a URL).

Names are laid out *outward* from the middle, so the sensory column's labels do
not land on the decision lobe. How much room they need is solved in pixels
rather than layout units, because the font has a readable floor and does not
shrink with the drawing — get that wrong and the names silently clip. When they
still will not fit, the view falls back to shortened names, and only then to
none.

### The fish lab

`lab.html` has two tabs onto one genome. **Appearance** is a live sprite preview
over a slider per gene, editing the raw DNA directly so the preview always shows
a fish that could actually exist. **Brain** draws the brain on a canvas — lobes
as boxes, neurons as circles lit by activation, synapses as lines whose
thickness is strength, colour is sign, and dashes mean the connection can learn.
Drive the senses by hand, step or run the brain, inject dopamine or serotonin,
and tap a neuron to see its inputs with each learned weight against its DNA
baseline, so drift is visible.

### Energy

Eating pays, living costs. A fish burns energy just existing — scaled by
volume^0.75, the metabolic scaling real animals show, so bulk is cheap to
maintain but expensive to accelerate — and burns more the harder it drives its
tail. Roughly six minutes of life idling, three swimming, and one flake is worth
about a quarter of a fish.

`hunger` is no longer a clock: it is how empty the fish is, so the drive that
feeds the attention lobe is one the fish's own behaviour changes. Nothing dies
yet — this is the first half of a selection loop, not the whole thing.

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
