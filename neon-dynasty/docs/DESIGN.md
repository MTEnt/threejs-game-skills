# NEON DYNASTY — Design Brief & Combat Specification

A full reimagining of the combat and skill style of *Conquer Online* (classic era) in a
modernized alternative setting, built in Three.js. Mechanics are preserved; art, names,
lore, and world are original.

## Game Design Brief

- **Player promise:** Fast, lethal, twitch-skill PvP where jumping is dodging and every
  fight resolves in seconds.
- **Target feeling:** Dangerous streets. Anyone can kill you; you can kill anyone. Power
  is earned in the open, in front of everyone.
- **Primary verb:** Fight (click-target auto-attack + skills). Secondary verb: **jump**
  (long-range dodge-leap, the core skill expression).
- **Objective:** Survive the free-fire district, take kills, take levels, take loot.
  Climb from white-name nobody to feared black-name.
- **Pressure:** Every other fighter in the district is a live combatant with the same
  toolkit. Death drops your loot.
- **Reward:** Kill XP → levels → visible stat growth; loot shards that upgrade damage/HP;
  Surge (XP-skill) windows that feel god-tier.
- **Fail/retry:** Death → 3s respawn at a spawn pad, small XP penalty, loot orb dropped
  where you fell. Instant re-entry into the fight.
- **Skill expression:** Jump timing (i-frame dodge), target switching, kite vs gap-close,
  Surge timing, skill cooldown management.
- **Non-goals (this slice):** True networked multiplayer (AI fighters simulate the PvP
  ecology), persistent accounts, economy/trading, quests.

## Core Loop Contract

**Verb** fight/jump → **Objective** kills & levels → **Pressure** open PK from AI
fighters with full class kits → **Reward** XP, loot shards, Surge windows, PK notoriety
(name color) → **Fail/retry** drop loot, 3s respawn, fight again.

## Conquer Classic → Neon Dynasty mechanic mapping

| Conquer Classic mechanic | Neon Dynasty equivalent | Status |
| --- | --- | --- |
| Click-to-move, fast run | Click-to-move with instant turn | Preserved |
| Long-distance click jump, breaks target lock, spammable | **Leap** (Space / right-click): ~8-unit arc jump toward cursor, 0.9s cooldown, i-frames + breaks enemy targeting mid-air | Preserved |
| Click-target auto-attack on interval | Same; per-class attack interval (1.0s melee / 1.25s ranged / 1.5s caster) | Preserved |
| Very fast TTK (2–5 hits geared) | HP pools ~700–1000 vs hits 90–320 | Preserved |
| FastBlade / ScentSword line splash | Ronin **Line Cutter**: damages all fighters along a 9-unit line | Preserved |
| Archer kiting + fastest move speed + Scatter | Vector: +18% move speed, **Scatter Volley** cone multishot | Preserved |
| Taoist lightning nuke + heal | Seraph **Thunderlash** chain lightning + **Mend Protocol** heal | Preserved |
| XP meter → XP skills (Hercules, Cyclone, Superman) | **Surge meter** fills in combat → class Surge skill (Kaiju Breaker slam / Bullet Garden atk-speed / Overload storm) | Preserved |
| Open PK, name flags white/blue/red/black | PK points with decay → nameplate color white → red → black; black names drop more loot, killing them clears more PK notoriety | Preserved |
| Item drop on death | Loot orb drop on death, pickable by anyone | Preserved |
| Gem/plus gear power chase | **Shards** (loot): +atk% / +HP stacks | Simplified |
| Ancient-China myth setting, Trojans/Taoists | 2207 neon megacity, syndicate adepts (see LORE.md) | Reimagined |

## Combat Specification (reference numbers)

All combat math lives in `src/game/data.ts`; these are the tuned baselines.

### Classes

| | RONIN (melee) | VECTOR (ranged) | SERAPH (caster) |
| --- | --- | --- | --- |
| Role | Gap-close berserker | Kiting sniper | Burst caster / sustain |
| HP (lvl 1) | 900 | 700 | 760 |
| Auto damage | 120 ± 15% | 95 ± 15% | 80 ± 15% |
| Attack interval | 1.0s | 1.25s | 1.5s |
| Attack range | 2.2 | 16 | 13 |
| Move speed | 7.2 | 8.5 | 7.2 |
| Skill 1 | Line Cutter: 150% dmg, 9u line pierce, 30 EN, 2.5s CD | Scatter Volley: up to 5 bolts × 70%, one per unique enemy in a 40° cone (never stacked on one target), 30 EN, 3s CD | Thunderlash: 240% dmg chains to 2 extra targets at 65%, 35 EN, 3s CD |
| Skill 2 | Rift Step: leap resets + next hit +80%, 25 EN, 6s CD | Pin Shot: 130% dmg + 1.2s slow-lock, 25 EN, 5s CD | Mend Protocol: heal 35% max HP, 40 EN, 8s CD |
| Surge skill (full meter) | **Kaiju Breaker**: leap-slam, 300% dmg AoE r=5 | **Bullet Garden**: 8s of 2.5× attack speed | **Overload**: storm, 5 strikes × 160% on nearby enemies over 4s |

### Global rules

- **Leap:** 8u max range toward cursor, 0.45s airtime, i-frames while airborne, breaks
  incoming target locks (attackers must re-acquire), 0.9s cooldown. No damage on landing.
- **Surge meter:** +6% per auto hit dealt, +9% per skill hit, +5% per hit taken; decays
  1%/s out of combat. Full meter enables Surge skill (F).
- **Energy (EN):** 100 max, regen 8/s (12/s out of combat).
- **Damage variance:** ±15%, seeded RNG. Crit 10% chance × 1.6 (Vector 15%).
- **Level curve:** XP to level n = 80 × n^1.35; a kill grants 45 × victim level XP (+50%
  if victim is higher level), **shared by damage contribution** across everyone who hurt
  the victim (last-hitter floor: 30%). Per level: +6% HP, +5% damage, full heal.
- **Shards:** dropped loot; each stack = +4% damage or +5% max HP. Closed economy: the
  dead drop only shards they carry (black names spill up to 3); AI adepts spawn with one
  and cap their stacks at 8; unclaimed orbs despawn after 20s.
- **PK flags:** kill = +30 PK pts (killing a black name = +0 and clears 40 of yours).
  Decay 1 pt / 2s. White < 30 ≤ Red < 100 ≤ Black. Black names take +10% damage from
  everyone (everyone hunts them) and drop 3 loot orbs on death.
- **Death:** 3s respawn — players get the pad farthest from live enemies, AI never spawns
  within 12u of the player. Lose carried shard(s) as loot orbs and 25% of progress toward
  the next level. Spawn protection breaks the moment you attack.
- **TTK target:** even-level duel resolves in 4–9 seconds of contact. Leap usage should
  be able to roughly double survival time — that's the skill ceiling.

## Level / Encounter Plan (Ember District arena)

- **Space:** 72×72u night district block (tuned down from the original 96×96 sketch for
  10-fighter density) ringed by the Concord boundary wall: central plaza (open kill zone), four corner
  spawn pads (brief spawn protection), perimeter of neon towers (cover sightlines),
  scattered holo-signs and market stalls as soft cover / landmarks, and flux-crack glow
  lines converging on the plaza as high-traffic lanes.
- **Start:** player picks class on title screen, spawns on a pad with 2s protection.
- **First decision (≤5s):** two AI fighters brawl visibly near the plaza — join, flank,
  or farm the loner on the east lane.
- **First threat:** any fighter that takes damage from you locks on; red names roam
  toward the plaza.
- **First reward:** first kill within ~30s of aggression → level 2 + loot orb + kill feed
  entry.
- **Escalation:** fighter respawns keep density constant; as player's PK color darkens,
  bots prioritize hunting them; black-name status = everyone's boss fight.
- **Recovery beats:** spawn pads and district edges are low-traffic; Seraph can self-heal;
  out-of-combat EN/Surge behavior favors brief disengage via Leap chains.
- **Readability:** nameplate colors = threat state; wind-up flashes on Surge skills;
  projectiles are bright tracers; ground telegraphs for slams; PK-colored minimap,
  hold-TAB Bureau scoreboard, and district-wide bounty banners for black names.
- **Tuning knobs:** all in `data.ts` + lil-gui (`?debug`): bot count, damage scalar, TTK
  scalar, leap cooldown, surge gain rates.

### AI fairness rules

AI adepts play by the same combat math as the player, with three exceptions that all
favor the player: they only open fire from ~12.5u (roughly on-screen range), they respawn
level-clamped to player level +1, and they cap shard stacks at 8. They only cast Surge
skills with a live target in payoff range.

## Verification hooks

Deterministic seeded RNG throughout; test hooks (`__THREE_GAME_TEST_HOOKS__`): `seed`,
`setState('title'|'active-play'|'complete')`, `setPausedForScreenshot`, `setReducedMotion`,
`hideDebugUi`, plus `botAggression(0..1)` for stable screenshots. Diagnostics published on
`__THREE_GAME_DIAGNOSTICS__` every frame (adds `kills`, `deaths`, `level`, `pkPoints`,
`botCount`).
