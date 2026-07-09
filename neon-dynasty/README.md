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
**1 2** skills · **F** surge (when the meter is full) · **hold TAB** district
scoreboard. On touch devices, tap to move/target and use the on-screen skill
buttons. The minimap tracks every adept, PK-colored; bounty banners announce
black-name postings and claims.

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

## The 2.5D art pipeline

Characters are true pre-rendered 2.5D sprites — the same technique the classic
isometric MMOs used, rebuilt with an AI front-end:

1. Concept art per class (AI-generated, one shared art bible)
2. Image→3D conversion into textured GLBs on a shared 24-bone rig, one GLB per
   animation clip (idle stance, run, class attack, death) from a motion library
3. `baker.html` + `scripts/bake-sprites.mjs` render every clip from 8 yaw
   directions into per-state sprite sheets (`public/sprites/` + manifest)
4. At runtime, fighters are camera-aligned quads sampling the sheets: direction
   row picked straight from world facing (the camera never yaws), run cycle
   scaled by move speed, one-shot attack swings, procedural death collapse,
   blob shadows — unlit, baked lighting, an order of magnitude cheaper than
   skinned meshes, so the full look ships everywhere including `?lowfx` CI

The district ground is a single 2K painted plate; market stalls and the
Lantern Bureau witness-drones are painted cutout billboards; tower facades and
the wrap-around Jade Meridian skyline (broken Array ring included) are
AI-generated plates in `public/textures/`. Rebake sprites any time with
`node scripts/bake-sprites.mjs` (dev server running). Procedural rigs remain
the automatic fallback if sheets fail to load. All SFX are synthesized
WebAudio.
