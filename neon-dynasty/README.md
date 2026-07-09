# NEON DYNASTY

A full reimagining of *Conquer Online (classic)* combat — the jump-dodging, the
one-more-hit-and-you're-dead pacing, the XP-skill power spikes, the open-PK name
colors — transplanted into an original neon-megacity setting, built entirely in
Three.js. Created with the `threejs-game-director` skill pipeline in this repository.

![Combat](docs/screenshots/combat-desktop.png)

## The pitch

Year 407 after the Shattering. The orbital Meridian Array that once powered the world
lies broken across the sky, and the old martial sects now run the megacity built on its
wreckage as street syndicates. In the **Ember District** — the oldest free-fire zone —
syndicate adepts settle everything in public, under the floating witness-drones of the
Lantern Bureau, which burns every killer's name into the ledger: white, to red, to
black. Full lore: [docs/LORE.md](docs/LORE.md). Design & combat spec (with the exact
Conquer → Neon Dynasty mechanic mapping): [docs/DESIGN.md](docs/DESIGN.md).

## What survived from Conquer classic

- **Click-to-move + click-to-attack** with per-class auto-attack intervals
- **The Leap** (Space / right-click): long ballistic jump with i-frames that breaks
  attacker target locks — dodging is jumping, exactly like CO PvP
- **Brutal TTK**: fights resolve in seconds; splash melee (Line Cutter ≈ FastBlade)
- **XP skills**: the Surge meter fills in combat and unleashes Kaiju Breaker /
  Bullet Garden / Overload (≈ Hercules / Rapid Fire / storm nukes)
- **Open PK with consequences**: PK points, white/red/black name flags, bounty
  pressure on black names, loot drops on death
- **Three classic archetypes**: RONIN (Trojan-style melee), VECTOR (Archer kiter),
  SERAPH (Taoist nuker/healer)
- **Level + shard (gem) progression** feeding visible power growth

The nine AI adepts fight *each other* as well as you — the open-PK server ecology,
bots kiting, gap-closing, leap-dodging, healing, looting, and hunting black names.

## Run it

```bash
npm install
npm run dev        # http://127.0.0.1:5188
```

Controls: **click** move / target+attack · **Space / right-click** leap ·
**1 2** skills · **F** surge (when the meter is full). On touch devices, tap to
move/target and use the on-screen skill buttons.

Debug tuning panel: append `?debug`. Weak GPU / CI mode (no bloom, DPR 1): `?lowfx`.

## Verify

```bash
npm run build          # typecheck + production build
npm test               # Playwright: smoke, combat systems, deterministic states
npm run inspect:canvas # canvas pixel/render diagnostics
node scripts/capture-screens.mjs  # full-FX evidence screenshots (needs dev server)
```

Deterministic test hooks (`window.__THREE_GAME_TEST_HOOKS__`) and per-frame
diagnostics (`window.__THREE_GAME_DIAGNOSTICS__`) ship in the build; all gameplay
randomness flows through a seeded RNG.

## Asset note

Characters are AI-generated: concept art per class converted to textured GLB
meshes with a shared 24-bone humanoid rig and skeletal animation (a run cycle
plus a class attack clip — blade spin / archery shot / spell cast), streamed in
at runtime and cloned per fighter. The floor, tower facades, and the panoramic
Jade Meridian skyline (broken Array ring included) are AI-generated plates in
`public/textures/`. Procedural rigs remain as an automatic fallback when the
GLBs can't load — and in `?lowfx` mode, which CI uses so software-GL test runs
stay fast and deterministic. All SFX are synthesized WebAudio.
