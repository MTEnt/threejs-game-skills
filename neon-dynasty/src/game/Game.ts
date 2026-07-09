import * as THREE from 'three';
import { InputController } from '../core/InputController';
import { Loop } from '../core/Loop';
import {
  createPostPipeline,
  createRenderer,
  resizeRenderer,
  type PostPipeline,
} from '../core/Renderer';
import { Fighter, type FighterEvents } from '../entities/Fighter';
import { SpriteCharacterLibrary } from '../entities/SpriteCharacters';
import { LootOrb, type ShardType } from '../entities/LootOrb';
import { AudioSystem } from '../systems/AudioSystem';
import { BotController, type BotGameApi } from '../systems/BotAI';
import { CameraRig } from '../systems/CameraRig';
import { DebugTools, type DebugTuning } from '../systems/DebugTools';
import { Hud } from '../systems/Hud';
import { NameplateSystem } from '../systems/Nameplates';
import { VfxSystem } from '../systems/VFX';
import { buildZone, type BuiltZone } from '../world/ZoneBuilder';
import { MobController } from '../systems/MobAI';
import { createSeededRandom } from '../utils/random';
import { TweenManager, easeOutBack } from '../utils/tween';
import {
  BOT_NAMES,
  CLASSES,
  COMBAT,
  type ClassId,
  type SkillSlot,
  xpForLevel,
} from './data';
import {
  MOBS,
  STARTING_ZONE,
  WORLD,
  ZONES,
  clearSave,
  loadSave,
  writeSave,
  type CombatDef,
  type MobDef,
  type MobSpawnDef,
  type SaveData,
  type ZoneDef,
  type ZoneId,
} from './world';

type GameMode = 'title' | 'playing';

const NO_SKILL = {
  id: 'none',
  name: '—',
  energy: 0,
  cooldown: 9999,
  range: 0,
  description: '',
};

interface SpawnerState {
  def: MobSpawnDef;
  pending: Array<{ timer: number; fighter: Fighter }>;
}

interface ZoneRuntime {
  def: ZoneDef;
  env: BuiltZone;
  /** Zone-resident AI fighters (adepts + mobs); the player is tracked apart. */
  residents: Fighter[];
  bots: BotController[];
  mobs: MobController[];
  spawners: SpawnerState[];
}

export class Game {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(45, 1, 0.1, 260);
  private readonly post: PostPipeline;
  private readonly input: InputController;
  private readonly hud: Hud;
  private readonly cameraRig = new CameraRig(this.camera);
  private readonly tweens = new TweenManager();
  private readonly raycaster = new THREE.Raycaster();
  private readonly groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private readonly loop = new Loop(
    (delta, elapsed) => this.update(delta, elapsed),
    () => this.render(),
  );

  private readonly tuning: DebugTuning = {
    cameraLag: 0.14,
    exposure: 1.05,
    maxDpr: 2,
    bloomStrength: 0.75,
    damageScale: 1,
    botAggression: 1,
  };

  // Route ALL gameplay randomness through this.rng (never Math.random) so the
  // seed() test hook keeps screenshot baselines and bot playtests reproducible.
  private rng = createSeededRandom(7);
  private readonly rngRef = () => this.rng();

  private readonly zones = new Map<ZoneId, ZoneRuntime>();
  private activeZoneId: ZoneId = 'ember-district';
  private zoneCooldown = 0;
  private hemisphere!: THREE.HemisphereLight;
  private saveDirty = false;
  private saveFlush = 0;
  private readonly spriteLibrary = new SpriteCharacterLibrary();
  private readonly spriteLayer = new THREE.Group();
  private readonly vfx = new VfxSystem(this.rngRef);
  private readonly nameplates = new NameplateSystem();
  private readonly audio = new AudioSystem(this.rngRef);
  private readonly debugTools: DebugTools;

  private readonly fighters: Fighter[] = [];
  private readonly lootOrbs: LootOrb[] = [];
  private player: Fighter | null = null;
  private mode: GameMode = 'title';

  private readonly fighterEvents: FighterEvents = {
    requestAuto: (attacker, target) => this.resolveAuto(attacker, target),
    onLeapStart: (fighter) => this.onLeapStart(fighter),
    onLeapLand: (fighter) => this.onLeapLand(fighter),
  };

  private readonly targetRing: THREE.Mesh;
  private readonly scratch = new THREE.Vector3();
  private readonly scratch2 = new THREE.Vector3();
  private readonly pointerNdc = new THREE.Vector2();
  private readonly keyMove = new THREE.Vector2();
  private readonly titleCameraTarget = new THREE.Vector3();

  private frame = 0;
  private elapsed = 0;
  private timeScale = 1;
  private hitstopRemaining = 0;
  private pausedForScreenshot = false;
  private reducedMotion = false;
  private overlayTimers = new Map<number, { ticks: number; timer: number }>();
  private pendingSlam = new Set<number>();
  private readonly lastFlags = new Map<number, string>();
  private scoreboardRefresh = 0;

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.renderer = createRenderer(canvas);
    this.renderer.toneMappingExposure = this.tuning.exposure;
    this.post = createPostPipeline(this.renderer, this.scene, this.camera);

    // ?lowfx: cheap-GPU mode (software rasterizers, weak mobiles, CI). Drops
    // bloom and caps DPR so the simulation stays responsive.
    if (new URLSearchParams(window.location.search).has('lowfx')) {
      this.tuning.maxDpr = 1;
      this.tuning.bloomStrength = 0;
    }
    this.post.bloom.strength = this.tuning.bloomStrength;
    this.post.bloom.enabled = this.tuning.bloomStrength > 0;

    this.input = new InputController(canvas);
    this.hud = new Hud({
      onClassPick: (classId) => this.startRun(classId, null),
      onContinue: () => {
        const save = loadSave();
        if (save) this.startRun(save.classId as ClassId, save);
      },
      onSkill: (slot) => {
        if (this.player?.alive) this.useSkill(this.player, slot);
      },
      onLeap: () => this.playerLeapFallback(),
    });
    const existingSave = loadSave();
    if (existingSave) this.hud.enableContinue(existingSave);

    this.debugTools = new DebugTools(this.tuning, () => {
      this.renderer.toneMappingExposure = this.tuning.exposure;
      this.post.bloom.strength = this.tuning.bloomStrength;
      this.post.bloom.enabled = this.tuning.bloomStrength > 0;
      resizeRenderer(this.renderer, this.camera, this.tuning.maxDpr, this.post);
    });

    // Scene dressing
    this.scene.background = new THREE.Color('#0a0716');
    this.scene.fog = new THREE.Fog('#140b26', 42, 130);
    // The floor material carries its own darkening tint, so scene light can
    // run hot enough to actually light the characters.
    this.hemisphere = new THREE.HemisphereLight('#7d8cff', '#241535', 1.45);
    this.scene.add(this.hemisphere);
    const moon = new THREE.DirectionalLight('#a8c4ff', 1.6);
    moon.position.set(-18, 30, 14);
    moon.castShadow = true;
    moon.shadow.mapSize.set(2048, 2048);
    moon.shadow.camera.near = 4;
    moon.shadow.camera.far = 90;
    moon.shadow.camera.left = -36;
    moon.shadow.camera.right = 36;
    moon.shadow.camera.top = 36;
    moon.shadow.camera.bottom = -36;
    this.scene.add(moon);

    this.scene.add(this.vfx.group);
    this.scene.add(this.nameplates.group);

    this.targetRing = new THREE.Mesh(
      new THREE.RingGeometry(0.8, 0.95, 32),
      new THREE.MeshBasicMaterial({
        color: '#ff5252',
        transparent: true,
        opacity: 0.9,
        side: THREE.DoubleSide,
      }),
    );
    this.targetRing.rotation.x = -Math.PI / 2;
    this.targetRing.position.y = 0.05;
    this.targetRing.visible = false;
    this.scene.add(this.targetRing);

    this.scene.add(this.spriteLayer);
    // Title attract mode plays out in the free-fire district.
    this.switchZone('ember-district', null);

    // Baked 2.5D sprite bodies stream in and upgrade fighters in place —
    // cheap enough to run everywhere, including ?lowfx CI.
    void this.spriteLibrary.load().then(() => this.upgradeFighterVisuals());

    this.hud.showTitle();
    this.cameraRig.snapTo(this.titleCameraTarget.set(0, 0, 4));
    resizeRenderer(this.renderer, this.camera, this.tuning.maxDpr, this.post);
    this.installTestHooks();
    this.publishDiagnostics();
  }

  start(): void {
    this.loop.start();
  }

  dispose(): void {
    this.loop.stop();
    this.input.dispose();
    this.hud.dispose();
    this.audio.dispose();
    this.debugTools.dispose();
    for (const runtime of this.zones.values()) {
      for (const fighter of runtime.residents) fighter.dispose();
      runtime.env.dispose();
    }
    this.player?.dispose();
    for (const orb of this.lootOrbs) orb.dispose();
    this.vfx.dispose();
    this.nameplates.dispose();
    this.post.dispose();
    this.renderer.dispose();
    window.__THREE_GAME_DIAGNOSTICS__ = undefined;
    window.__THREE_GAME_TEST_HOOKS__ = undefined;
  }

  // ------------------------------------------------------------------ loop

  private update(delta: number, elapsed: number): void {
    this.frame += 1;
    if (this.pausedForScreenshot) {
      this.publishDiagnostics();
      return;
    }
    this.elapsed += delta;
    resizeRenderer(this.renderer, this.camera, this.tuning.maxDpr, this.post);

    // Hitstop: gameplay crawls, feedback (camera/tweens/vfx) stays live.
    if (this.hitstopRemaining > 0) {
      this.hitstopRemaining -= delta;
      if (this.hitstopRemaining <= 0) this.timeScale = 1;
    }
    const gameplayDelta = delta * this.timeScale;
    const animElapsed = this.reducedMotion ? 0 : elapsed;
    const animDelta = this.reducedMotion ? 0 : gameplayDelta;

    if (this.mode === 'playing' && this.player?.alive) {
      this.handlePlayerInput();
    }

    // Simulation
    const runtime = this.zone;
    const botApi = this.botApi;
    for (const bot of runtime.bots) bot.update(gameplayDelta, botApi);
    for (const mob of runtime.mobs) mob.update(gameplayDelta, { fighters: this.fighters, rng: this.rngRef });
    this.tickSpawners(runtime, gameplayDelta);
    for (const fighter of this.fighters) {
      if (fighter.alive) {
        fighter.update(gameplayDelta, this.fighterEvents, runtime.env.obstacles);
        fighter.pkPoints = Math.max(0, fighter.pkPoints - COMBAT.pkDecayPerSec * gameplayDelta);
      } else if (fighter.respawnTimer > 0) {
        fighter.respawnTimer -= gameplayDelta;
        if (fighter === this.player) {
          this.hud.updateDeathCountdown(Math.max(0, fighter.respawnTimer));
        }
        if (fighter.respawnTimer <= 0) this.respawnFighter(fighter);
      }
    }
    this.separateFighters();
    this.updateOverloads(gameplayDelta);
    this.updateLoot(animDelta, animElapsed, gameplayDelta);

    // Ambient dressing
    runtime.env.lanterns.forEach((lantern, index) => {
      lantern.position.y = 4.4 + Math.sin(animElapsed * 0.8 + index * 1.7) * 0.35;
      lantern.rotation.y += animDelta * 0.4;
    });
    for (const ring of runtime.env.portalRings) ring.rotation.z += animDelta * 1.2;

    // Portal travel.
    this.zoneCooldown = Math.max(0, this.zoneCooldown - gameplayDelta);
    if (this.mode === 'playing' && this.player?.alive && !this.player.airborne && this.zoneCooldown <= 0) {
      for (const portal of runtime.def.portals) {
        const dist = Math.hypot(this.player.position.x - portal.x, this.player.position.z - portal.z);
        if (dist < 3.2) {
          this.travel(portal.toZone, portal.toX, portal.toZ);
          break;
        }
      }
    }

    // Camera
    if (this.mode === 'playing' && this.player) {
      this.cameraRig.update(delta, this.player.position, this.tuning.cameraLag);
    } else {
      const t = animElapsed * 0.11;
      this.titleCameraTarget.set(Math.sin(t) * 7, 0, Math.cos(t * 0.8) * 5);
      this.cameraRig.update(delta, this.titleCameraTarget, 0.9);
    }

    // Target ring follows the player's live target.
    const target = this.player?.target ?? null;
    this.targetRing.visible = Boolean(target?.alive) && this.mode === 'playing';
    if (target?.alive) {
      this.targetRing.position.set(target.position.x, 0.05, target.position.z);
    }

    // Sprite bodies track their fighters after the camera settles, so the
    // screen-aligned quads pick up shake roll too.
    for (const fighter of this.fighters) {
      const rig = fighter.spriteRig;
      if (!rig) continue;
      rig.root.position.copy(fighter.position);
      rig.update(
        gameplayDelta,
        {
          facing: fighter.group.rotation.y,
          moving: fighter.isMoving,
          speedRatio: THREE.MathUtils.clamp(fighter.moveSpeed / 8.5, 0, 1),
          airborne: fighter.airborne,
          dead: !fighter.alive,
        },
        this.camera.quaternion,
      );
    }

    this.vfx.update(delta);
    this.tweens.update(delta);
    this.nameplates.update(this.fighters);

    if (this.mode === 'playing' && this.player) {
      this.hud.updatePlayer(this.player);
      this.hud.updateTarget(target);
      this.hud.updateLedger(this.player);
      this.hud.updateMinimap(this.fighters, this.lootOrbs, this.player, WORLD.halfSize, this.zoneDef.portals);

      // TAB scoreboard (held), refreshed at 4Hz while open.
      const scoreboardOpen = this.input.isScoreboardHeld();
      this.hud.setScoreboardVisible(scoreboardOpen);
      this.scoreboardRefresh -= delta;
      if (scoreboardOpen && this.scoreboardRefresh <= 0) {
        this.scoreboardRefresh = 0.25;
        this.hud.renderScoreboard(this.fighters);
      }

      // Bureau bounty postings: any name burning to black is district news.
      for (const fighter of this.fighters) {
        if (fighter.kind !== 'adept') continue;
        const flag = fighter.pkFlag;
        const previous = this.lastFlags.get(fighter.id);
        if (flag !== previous) {
          this.lastFlags.set(fighter.id, flag);
          if (flag === 'black' && fighter.alive) {
            this.hud.showBounty(`⚠ BOUNTY POSTED — ${fighter.name.toUpperCase()} ⚠`);
            this.audio.surge();
          }
        }
      }

      // The grind persists: flush the save every couple of seconds.
      this.saveFlush -= delta;
      if (this.saveDirty && this.saveFlush <= 0) {
        this.saveFlush = 2.5;
        this.saveDirty = false;
        this.writePlayerSave();
      }
    }

    this.publishDiagnostics();
  }

  private render(): void {
    this.post.composer.render();
  }

  // ------------------------------------------------------------- run setup

  private get zone(): ZoneRuntime {
    const runtime = this.zones.get(this.activeZoneId);
    if (!runtime) throw new Error(`zone not built: ${this.activeZoneId}`);
    return runtime;
  }

  private get zoneDef(): ZoneDef {
    return this.zone.def;
  }

  private ensureZone(id: ZoneId): ZoneRuntime {
    const existing = this.zones.get(id);
    if (existing) return existing;
    const def = ZONES[id];
    const env = buildZone(def, this.rngRef);
    const runtime: ZoneRuntime = { def, env, residents: [], bots: [], mobs: [], spawners: [] };
    this.zones.set(id, runtime);

    // Roaming adept AI (the PK ecology).
    for (let i = 0; i < def.adepts; i += 1) {
      const spec = BOT_NAMES[i % BOT_NAMES.length];
      const bot = new Fighter(spec.name, CLASSES[spec.classId]);
      bot.level = 1 + Math.floor(this.rng() * 3);
      if (this.rng() > 0.5) bot.shardsAtk = 1;
      else bot.shardsHp = 1;
      const angle = (i / Math.max(def.adepts, 1)) * Math.PI * 2;
      const radius = def.halfSize * (0.2 + this.rng() * 0.4);
      bot.respawn(this.scratch.set(Math.cos(angle) * radius, 0, Math.sin(angle) * radius));
      bot.protectTimer = 0;
      this.scene.add(bot.group);
      this.nameplates.register(bot);
      runtime.residents.push(bot);
      runtime.bots.push(new BotController(bot, i));
    }

    // Field monsters, Conquer-style clusters.
    for (const spawnDef of def.mobSpawns) {
      const spawner: SpawnerState = { def: spawnDef, pending: [] };
      runtime.spawners.push(spawner);
      for (let i = 0; i < spawnDef.count; i += 1) {
        this.createMob(MOBS[spawnDef.type], spawnDef, runtime, spawner, i);
      }
    }
    return runtime;
  }

  private createMob(
    mobDef: MobDef,
    spawnDef: MobSpawnDef,
    runtime: ZoneRuntime,
    spawner: SpawnerState,
    seed: number,
  ): void {
    const combat: CombatDef = {
      id: mobDef.spriteKey,
      name: mobDef.name,
      baseHp: mobDef.hp / (1 + COMBAT.hpPerLevel * (mobDef.level - 1)),
      baseDamage: mobDef.damage / (1 + COMBAT.dmgPerLevel * (mobDef.level - 1)),
      attackInterval: mobDef.attackInterval,
      attackRange: mobDef.attackRange,
      moveSpeed: mobDef.moveSpeed,
      critChance: 0.05,
      accent: mobDef.accent,
      accentSecondary: mobDef.accent,
      skill1: NO_SKILL,
      skill2: NO_SKILL,
      surge: NO_SKILL,
    };
    const mob = new Fighter(mobDef.name, combat, 'mob');
    mob.level = mobDef.level;
    mob.hp = mob.maxHp;
    mob.mobMeta = { xpValue: mobDef.xpValue, shardChance: mobDef.shardChance };
    const angle = this.rng() * Math.PI * 2;
    const radius = this.rng() * spawnDef.radius;
    mob.respawn(
      this.scratch.set(spawnDef.cx + Math.cos(angle) * radius, 0, spawnDef.cz + Math.sin(angle) * radius),
    );
    mob.protectTimer = 0;
    mob.onMobDeath = () => {
      spawner.pending.push({ timer: spawnDef.respawnSeconds, fighter: mob });
    };
    this.scene.add(mob.group);
    this.nameplates.register(mob);
    runtime.residents.push(mob);
    runtime.mobs.push(
      new MobController(mob, mobDef, { x: spawnDef.cx, z: spawnDef.cz, radius: spawnDef.radius }, seed),
    );
  }

  private tickSpawners(runtime: ZoneRuntime, delta: number): void {
    for (const spawner of runtime.spawners) {
      for (let i = spawner.pending.length - 1; i >= 0; i -= 1) {
        const entry = spawner.pending[i];
        entry.timer -= delta;
        if (entry.timer > 0) continue;
        spawner.pending.splice(i, 1);
        const angle = this.rng() * Math.PI * 2;
        const radius = this.rng() * spawner.def.radius;
        entry.fighter.respawn(
          this.scratch.set(
            spawner.def.cx + Math.cos(angle) * radius,
            0,
            spawner.def.cz + Math.sin(angle) * radius,
          ),
        );
        entry.fighter.protectTimer = 0;
        entry.fighter.spriteRig?.revive();
      }
    }
  }

  /** Swap the live zone: environment, atmosphere, population, world bounds. */
  private switchZone(id: ZoneId, playerAt: { x: number; z: number } | null): void {
    const previous = this.zones.get(this.activeZoneId);
    if (previous && this.zones.size > 0 && previous.def.id !== id) {
      this.scene.remove(previous.env.group);
      for (const fighter of previous.residents) {
        fighter.group.visible = false;
        if (fighter.spriteRig) fighter.spriteRig.root.visible = false;
      }
    }
    // Loot never travels between zones.
    for (const orb of this.lootOrbs) {
      this.scene.remove(orb.group);
      orb.dispose();
    }
    this.lootOrbs.length = 0;

    const runtime = this.ensureZone(id);
    this.activeZoneId = id;
    WORLD.halfSize = runtime.def.halfSize;
    if (!runtime.env.group.parent) this.scene.add(runtime.env.group);
    for (const fighter of runtime.residents) {
      fighter.group.visible = fighter.alive;
      if (fighter.spriteRig) fighter.spriteRig.root.visible = fighter.alive;
    }
    this.nameplates.hideEverything();

    // Zone atmosphere.
    (this.scene.fog as THREE.Fog).color.set(runtime.def.fog);
    this.hemisphere.color.set(runtime.def.hemisphere[0]);
    this.hemisphere.groundColor.set(runtime.def.hemisphere[1]);
    this.hemisphere.intensity = runtime.def.hemisphere[2];

    // Rebuild the active fighter list.
    this.fighters.length = 0;
    this.fighters.push(...runtime.residents);
    if (this.player) {
      this.fighters.push(this.player);
      if (playerAt) {
        this.player.position.set(playerAt.x, 0, playerAt.z);
        this.player.destination = null;
        this.player.setTarget(null, false);
        this.cameraRig.snapTo(this.player.position);
      }
    }
    this.zoneCooldown = 1.4;
    this.upgradeFighterVisuals();
  }

  private travel(toZone: ZoneId, toX: number, toZ: number): void {
    this.audio.leap();
    this.vfx.groundRing(this.player!.position, '#58ffc4', 3, 0.6);
    this.switchZone(toZone, { x: toX, z: toZ });
    const def = ZONES[toZone];
    this.hud.showBounty(`✦ ${def.name.toUpperCase()} · ${def.subtitle} ✦`);
    this.markSaveDirty();
  }

  private markSaveDirty(): void {
    this.saveDirty = true;
  }

  private writePlayerSave(): void {
    const player = this.player;
    if (!player) return;
    const data: SaveData = {
      classId: player.def.id,
      level: player.level,
      xp: player.xp,
      shardsAtk: player.shardsAtk,
      shardsHp: player.shardsHp,
      zone: this.activeZoneId,
      kills: player.kills,
      deaths: player.deaths,
    };
    writeSave(data);
  }

  /** Attach baked sprite bodies to any fighter still on primitives. */
  private upgradeFighterVisuals(): void {
    if (!this.spriteLibrary.ready) return;
    for (const fighter of this.fighters) {
      if (fighter.spriteRig) continue;
      const mobDef =
        fighter.kind === 'mob'
          ? Object.values(MOBS).find((m) => m.spriteKey === fighter.def.id)
          : undefined;
      const rig = mobDef
        ? this.spriteLibrary.createRig(mobDef.spriteKey, mobDef.spriteScale)
        : this.spriteLibrary.createRig(fighter.def.id);
      if (rig) {
        fighter.attachSpriteRig(rig);
        this.spriteLayer.add(rig.root);
        rig.root.visible = fighter.alive;
      }
    }
  }

  private startRun(classId: ClassId, save: SaveData | null): void {
    void this.audio.unlock();
    this.audio.uiClick();
    if (this.player) {
      // Replace an existing run (e.g. test hook re-entry).
      if (this.player.spriteRig) this.spriteLayer.remove(this.player.spriteRig.root);
      this.nameplates.remove(this.player);
      this.scene.remove(this.player.group);
      const index = this.fighters.indexOf(this.player);
      if (index >= 0) this.fighters.splice(index, 1);
      this.player.dispose();
      this.player = null;
    }
    const player = new Fighter('YOU', CLASSES[classId]);
    player.isPlayer = true;
    if (save) {
      player.level = Math.max(1, save.level);
      player.xp = Math.max(0, save.xp);
      player.shardsAtk = Math.max(0, save.shardsAtk);
      player.shardsHp = Math.max(0, save.shardsHp);
      player.kills = Math.max(0, save.kills ?? 0);
      player.deaths = Math.max(0, save.deaths ?? 0);
      player.hp = player.maxHp;
    } else {
      clearSave();
    }
    this.scene.add(player.group);
    this.nameplates.register(player);
    this.player = player;

    const zoneId: ZoneId = save?.zone ?? STARTING_ZONE;
    const spawn = ZONES[zoneId].playerSpawn;
    player.respawn(this.scratch.set(spawn.x, 0, spawn.z));
    this.switchZone(zoneId, spawn);

    this.mode = 'playing';
    this.hud.startPlay(classId);
    this.hud.hideDeath();
    this.hud.showBounty(`✦ ${ZONES[zoneId].name.toUpperCase()} · ${ZONES[zoneId].subtitle} ✦`);
    this.vfx.groundRing(player.position, '#35e0ff', 3, 0.6);
    this.audio.levelUp();
    this.markSaveDirty();
  }

  // ----------------------------------------------------------------- input

  private handlePlayerInput(): void {
    const player = this.player;
    if (!player) return;

    for (const click of this.input.consumeClicks()) {
      if (click.button === 'right') {
        const point = this.groundPointAt(click.ndc);
        if (point) player.tryLeap(point, this.fighterEvents);
        continue;
      }
      const clicked = this.fighterAt(click.ndc);
      if (clicked && clicked !== player) {
        player.setTarget(clicked, true);
        this.audio.uiClick();
      } else {
        const point = this.groundPointAt(click.ndc);
        if (point) {
          player.moveTo(point);
          this.vfx.groundRing(point, '#35e0ff', 1.2, 0.35);
        }
      }
    }

    // Held button = keep running at the cursor, Conquer-style.
    if (this.input.isLeftHeld() && !player.attackIntent) {
      const point = this.groundPointAt(this.input.pointerNdc(this.pointerNdc));
      if (point) player.moveTo(point);
    }

    // WASD fallback (also drives the automated playtest).
    this.input.readKeyMovement(this.keyMove);
    if (this.keyMove.lengthSq() > 0.01) {
      this.scratch
        .set(this.keyMove.x, 0, this.keyMove.y)
        .multiplyScalar(2.2)
        .add(player.position);
      player.moveTo(this.scratch);
    }

    for (const action of this.input.consumeActions()) {
      if (action === 'leap') {
        const point = this.input.hasPointer()
          ? this.groundPointAt(this.input.pointerNdc(this.pointerNdc))
          : null;
        if (point) player.tryLeap(point, this.fighterEvents);
        else this.playerLeapFallback();
      } else {
        this.useSkill(player, action as SkillSlot);
      }
    }
  }

  /** Leap without a pointer (mobile button): away from pressure or forward. */
  private playerLeapFallback(): void {
    const player = this.player;
    if (!player?.alive) return;
    const threat = this.fighters.find(
      (fighter) =>
        fighter !== player && fighter.alive && fighter.target === player && fighter.attackIntent,
    );
    if (threat) {
      this.scratch.copy(player.position).sub(threat.position).setY(0);
      if (this.scratch.lengthSq() < 0.01) this.scratch.set(0, 0, 1);
      this.scratch.normalize().multiplyScalar(8).add(player.position);
    } else {
      this.scratch
        .set(Math.sin(player.group.rotation.y), 0, Math.cos(player.group.rotation.y))
        .multiplyScalar(8)
        .add(player.position);
    }
    player.tryLeap(this.scratch, this.fighterEvents);
  }

  private groundPointAt(ndc: THREE.Vector2): THREE.Vector3 | null {
    this.raycaster.setFromCamera(ndc, this.camera);
    const point = new THREE.Vector3();
    if (!this.raycaster.ray.intersectPlane(this.groundPlane, point)) return null;
    const margin = WORLD.halfSize - 0.8;
    point.x = THREE.MathUtils.clamp(point.x, -margin, margin);
    point.z = THREE.MathUtils.clamp(point.z, -margin, margin);
    point.y = 0;
    return point;
  }

  private fighterAt(ndc: THREE.Vector2): Fighter | null {
    this.raycaster.setFromCamera(ndc, this.camera);
    const proxies = this.fighters.filter((f) => f.alive).map((f) => f.hitProxy);
    const hits = this.raycaster.intersectObjects(proxies, false);
    if (hits.length === 0) return null;
    const id = hits[0].object.userData.fighterId as number;
    return this.fighters.find((f) => f.id === id) ?? null;
  }

  // ---------------------------------------------------------------- combat

  private resolveAuto(attacker: Fighter, target: Fighter): void {
    const damage = attacker.autoDamage;
    attacker.markCombat();
    attacker.protectTimer = 0; // spawn protection is a shield, not a weapon
    if (attacker.kind === 'mob') {
      if (attacker.def.attackRange > 4) {
        this.audio.zap();
        this.vfx.tracer(attacker.position, target.position, attacker.def.accent, () => {
          this.applyDamage(attacker, target, damage, { surgeGain: 0 });
        });
      } else {
        this.vfx.slashArc(attacker.position, attacker.group.rotation.y, attacker.def.accent, 1.6);
        this.audio.swing();
        this.applyDamage(attacker, target, damage, { surgeGain: 0 });
      }
      return;
    }
    const classId = attacker.def.id;
    if (classId === 'ronin') {
      this.vfx.slashArc(attacker.position, attacker.group.rotation.y, attacker.def.accent);
      this.audio.swing();
      this.applyDamage(attacker, target, damage, { surgeGain: COMBAT.surgePerAutoHit });
    } else if (classId === 'vector') {
      this.audio.shot();
      this.vfx.tracer(attacker.position, target.position, attacker.def.accent, () => {
        this.applyDamage(attacker, target, damage, { surgeGain: COMBAT.surgePerAutoHit });
      });
    } else {
      this.audio.zap();
      this.vfx.lightning(attacker.position, target.position, attacker.def.accent);
      this.applyDamage(attacker, target, damage, { surgeGain: COMBAT.surgePerAutoHit });
    }
  }

  private applyDamage(
    source: Fighter,
    victim: Fighter,
    baseAmount: number,
    options: { surgeGain?: number; heavy?: boolean } = {},
  ): void {
    if (!victim.alive || !source.alive) return;
    // The Concord keeps the peace: no damage of any kind in safe zones.
    if (this.zoneDef.safe) return;
    // Leap i-frames: the Conquer dodge. Protected spawns are untouchable too.
    if (victim.airborne || victim.protectTimer > 0) {
      this.vfx.flash(victim.position.clone().setY(1.6), '#9df2ff', 0.8);
      return;
    }

    let amount = baseAmount * this.tuning.damageScale;
    amount *= 1 + (this.rng() - 0.5) * 2 * COMBAT.damageVariance;
    const crit = this.rng() < source.def.critChance;
    if (crit) amount *= COMBAT.critMultiplier;
    if (source.nextHitBonus > 0) {
      amount *= 1 + source.nextHitBonus;
      source.nextHitBonus = 0;
    }
    if (victim.pkFlag === 'black') amount *= COMBAT.blackNameDamageTaken;
    amount = Math.max(1, Math.round(amount));

    victim.hp -= amount;
    victim.markCombat();
    victim.damageContributors.set(
      source.id,
      (victim.damageContributors.get(source.id) ?? 0) + amount,
    );
    source.gainSurge(options.surgeGain ?? COMBAT.surgePerSkillHit);
    victim.gainSurge(COMBAT.surgePerHitTaken);
    // Every temper retaliates when struck.
    if (victim.kind === 'mob' && (!victim.target || !victim.target.alive)) {
      victim.setTarget(source, true);
    }

    const heavy = options.heavy || crit;
    this.vfx.sparks(victim.position, source.def.accent, heavy ? 18 : 10, heavy ? 8 : 5.5);
    this.vfx.damageNumber(victim.position, String(amount), crit ? '#ffb638' : '#ffffff', crit);
    this.audio.impact(heavy);
    this.squash(victim, 0.86);

    if (victim.isPlayer) {
      this.hud.pulseDamage();
      this.cameraRig.addTrauma(heavy ? 0.45 : 0.3);
    } else if (source.isPlayer) {
      this.cameraRig.addTrauma(heavy ? 0.3 : 0.12);
      if (heavy) this.hitstop(70);
    }

    if (victim.hp <= 0) {
      this.kill(source, victim);
    }
  }

  private kill(killer: Fighter, victim: Fighter): void {
    victim.alive = false;
    victim.hp = 0;
    victim.group.visible = false;
    victim.spriteRig?.playDeath();
    this.overlayTimers.delete(victim.id);
    this.pendingSlam.delete(victim.id);

    const victimIsMob = victim.kind === 'mob';
    if (victimIsMob) {
      // Field kill: spawner handles the comeback, loot rolls the drop table.
      victim.onMobDeath?.();
      if (victim.mobMeta && this.rng() < victim.mobMeta.shardChance) {
        const type: ShardType = this.rng() > 0.5 ? 'atk' : 'hp';
        const offset = this.scratch2
          .set((this.rng() - 0.5) * 2, 0, (this.rng() - 0.5) * 2)
          .add(victim.position);
        const orb = new LootOrb(type, offset, this.rng() * Math.PI * 2);
        this.lootOrbs.push(orb);
        this.scene.add(orb.group);
      }
    } else {
      victim.respawnTimer = COMBAT.respawnSeconds;
      // Closed shard economy: you can only spill what you actually carry
      // (black names spill up to 3). No shards minted from thin air.
      const maxDrops = victim.pkFlag === 'black' ? 3 : 1;
      const owned = victim.shardsAtk + victim.shardsHp;
      const drops = Math.min(maxDrops, owned);
      for (let i = 0; i < drops; i += 1) {
        let type: ShardType;
        if (victim.shardsAtk > 0 && (victim.shardsHp === 0 || this.rng() > 0.5)) {
          type = 'atk';
          victim.shardsAtk -= 1;
        } else {
          type = 'hp';
          victim.shardsHp -= 1;
        }
        const offset = this.scratch2
          .set((this.rng() - 0.5) * 2.5, 0, (this.rng() - 0.5) * 2.5)
          .add(victim.position);
        const orb = new LootOrb(type, offset, this.rng() * Math.PI * 2);
        this.lootOrbs.push(orb);
        this.scene.add(orb.group);
      }

      // Death stings: lose a chunk of progress toward the next level.
      victim.xp = Math.floor(victim.xp * (1 - COMBAT.xpDeathPenalty));
      if (victim.isPlayer) this.markSaveDirty();

      // Ledger consequences — adept blood only; mobs are not on the ledger.
      if (killer.kind === 'adept') {
        if (victim.pkFlag === 'black') {
          killer.pkPoints = Math.max(0, killer.pkPoints - COMBAT.blackNameClear);
        } else {
          killer.pkPoints += COMBAT.pkPerKill;
        }
      }
    }
    killer.kills += 1;
    victim.deaths += 1;

    // Assist XP: the kill reward is shared by damage contribution, so the
    // last hit no longer steals the whole fight (bots were farming players).
    const killXp = victimIsMob
      ? victim.mobMeta?.xpValue ?? 10
      : COMBAT.xpKillBase * victim.level * (victim.level > killer.level ? 1.5 : 1);
    let totalDamage = 0;
    for (const dealt of victim.damageContributors.values()) totalDamage += dealt;
    if (totalDamage <= 0) {
      this.gainXp(killer, killXp);
    } else {
      // Killer floor of 30% keeps last hits meaningful; the remainder is
      // split among assisters so total XP always sums to exactly 100%.
      const killerDealt = victim.damageContributors.get(killer.id) ?? 0;
      const killerShare = Math.max(killerDealt / totalDamage, 0.3);
      const othersDealt = totalDamage - killerDealt;
      for (const [contributorId, dealt] of victim.damageContributors) {
        const contributor = this.fighters.find((f) => f.id === contributorId);
        if (!contributor || !contributor.alive) continue;
        const share =
          contributor === killer
            ? killerShare
            : othersDealt > 0
              ? (1 - killerShare) * (dealt / othersDealt)
              : 0;
        if (share > 0) this.gainXp(contributor, killXp * share);
      }
    }
    victim.damageContributors.clear();

    // Anyone hunting the victim loses their mark.
    for (const fighter of this.fighters) {
      if (fighter.target === victim) fighter.setTarget(null, false);
    }

    this.vfx.sparks(victim.position, '#ff5252', 26, 9);
    this.vfx.groundRing(victim.position, '#ff5252', 4.5, 0.6);
    this.vfx.flash(victim.position.clone().setY(1.2), '#ffffff', 2.6);
    this.audio.death();

    const feedText = `${killer.name} ✕ ${victim.name}`;
    if (killer.isPlayer || victim.isPlayer || (!victimIsMob && killer.kind === 'adept')) {
      this.hud.addKillFeed(feedText, killer.isPlayer || victim.isPlayer);
    }
    if (!victimIsMob && (victim.pkFlag === 'black' || this.lastFlags.get(victim.id) === 'black')) {
      this.hud.showBounty(`BOUNTY CLAIMED — ${killer.name.toUpperCase()} ✕ ${victim.name.toUpperCase()}`);
      this.audio.levelUp();
    }

    if (victim.isPlayer) {
      this.cameraRig.addTrauma(0.7);
      this.hitstop(90);
      this.hud.showDeath();
      this.hud.updateDeathCountdown(COMBAT.respawnSeconds);
    } else if (killer.isPlayer) {
      this.cameraRig.addTrauma(0.35);
      this.hitstop(60);
    }
  }

  private gainXp(fighter: Fighter, amount: number): void {
    fighter.xp += Math.round(amount);
    let need = xpForLevel(fighter.level);
    while (fighter.xp >= need) {
      fighter.xp -= need;
      fighter.level += 1;
      fighter.hp = fighter.maxHp;
      need = xpForLevel(fighter.level);
      this.vfx.groundRing(fighter.position, '#ffb638', 3.4, 0.7);
      this.vfx.flash(fighter.position.clone().setY(1.6), '#ffb638', 2);
      if (fighter.isPlayer) {
        this.hud.flashLevelUp(fighter.level);
        this.audio.levelUp();
      }
    }
    if (fighter.isPlayer) this.markSaveDirty();
  }

  private respawnFighter(fighter: Fighter): void {
    if (fighter.isPlayer) {
      // Conquer rules: the dead wake up in town, under the Concord's lanterns.
      const town = ZONES['meridian-gate'];
      fighter.respawn(this.scratch.set(town.playerSpawn.x, 0, town.playerSpawn.z));
      fighter.spriteRig?.revive();
      this.hud.hideDeath();
      if (this.activeZoneId !== 'meridian-gate') {
        this.switchZone('meridian-gate', town.playerSpawn);
        this.hud.showBounty('✦ MERIDIAN GATE · THE BUREAU RECOVERED YOUR BODY ✦');
      } else {
        this.cameraRig.snapTo(fighter.position);
      }
      this.vfx.groundRing(fighter.position, '#35e0ff', 2.6, 0.55);
      this.markSaveDirty();
      return;
    }
    const pad = this.pickSpawnPad(fighter);
    // Rubber-band: AI adepts respawn no more than one level above the player,
    // so the lobby can't snowball out of reach while you're learning. Clamp
    // banked XP too, or residual progress re-levels them right past the clamp.
    if (!fighter.isPlayer && this.player) {
      fighter.level = Math.min(fighter.level, this.player.level + 1);
      fighter.xp = Math.min(fighter.xp, Math.max(0, xpForLevel(fighter.level) - 1));
      // Keep the loot loop alive: a respawning adept re-arms with one shard.
      if (fighter.shardsAtk + fighter.shardsHp === 0) {
        if (this.rng() > 0.5) fighter.shardsAtk = 1;
        else fighter.shardsHp = 1;
      }
    }
    fighter.respawn(this.scratch.set(pad.x, 0, pad.z));
    fighter.spriteRig?.revive();
    this.vfx.groundRing(fighter.position, '#35e0ff', 2.6, 0.55);
    if (fighter.isPlayer) {
      this.hud.hideDeath();
      this.cameraRig.snapTo(fighter.position);
    }
  }

  /** Players get the pad farthest from live enemies; bots avoid the player. */
  private pickSpawnPad(fighter: Fighter): { x: number; z: number } {
    const pads: ReadonlyArray<{ x: number; z: number }> = this.zoneDef.spawnPads;
    if (fighter.isPlayer) {
      let best = pads[0];
      let bestDist = -1;
      for (const pad of pads) {
        let nearest = Infinity;
        for (const other of this.fighters) {
          if (other === fighter || !other.alive) continue;
          const d = Math.hypot(other.position.x - pad.x, other.position.z - pad.z);
          nearest = Math.min(nearest, d);
        }
        if (nearest > bestDist) {
          bestDist = nearest;
          best = pad;
        }
      }
      return best;
    }
    const player = this.player;
    const safe = player?.alive
      ? pads.filter((pad) => Math.hypot(player.position.x - pad.x, player.position.z - pad.z) > 12)
      : pads;
    const pool = safe.length > 0 ? safe : pads;
    return pool[Math.floor(this.rng() * pool.length)];
  }

  // ---------------------------------------------------------------- skills

  useSkill(fighter: Fighter, slot: SkillSlot): boolean {
    const def = fighter.def;
    const skill = def[slot];
    if (!fighter.alive || fighter.airborne) return false;
    if (slot === 'surge' && fighter.surge < 100) return false;
    if ((fighter.cooldowns[skill.id] ?? 0) > 0) return false;

    const target = fighter.target;
    const needsTarget =
      skill.id === 'pin-shot' || skill.id === 'thunderlash' || skill.id === 'scatter-volley';
    if (needsTarget && (!target || !target.alive || fighter.distanceTo(target) > skill.range)) {
      return false;
    }
    if (!fighter.spendEnergy(skill.energy)) return false;
    fighter.cooldowns[skill.id] = skill.cooldown;
    fighter.markCombat();
    if (skill.id !== 'mend-protocol') {
      fighter.protectTimer = 0;
      fighter.spriteRig?.playAttack(0.9);
    }

    switch (skill.id) {
      case 'line-cutter': {
        const facing = target ? fighter.angleTo(target.position) : fighter.group.rotation.y;
        fighter.group.rotation.y = facing;
        this.vfx.lineWave(fighter.position, facing, skill.range, def.accent);
        this.audio.swing();
        this.audio.zap();
        const dirX = Math.sin(facing);
        const dirZ = Math.cos(facing);
        for (const other of this.fighters) {
          if (other === fighter || !other.alive) continue;
          const dx = other.position.x - fighter.position.x;
          const dz = other.position.z - fighter.position.z;
          const along = dx * dirX + dz * dirZ;
          if (along < 0 || along > skill.range) continue;
          const perp = Math.abs(dx * dirZ - dz * dirX);
          if (perp > 1.4) continue;
          this.applyDamage(fighter, other, fighter.autoDamage * 1.5, { heavy: true });
        }
        break;
      }
      case 'rift-step': {
        fighter.leapCooldown = 0;
        fighter.nextHitBonus = 0.8;
        this.vfx.flash(fighter.position.clone().setY(1.2), def.accent, 1.8);
        this.audio.leap();
        break;
      }
      case 'scatter-volley': {
        if (!target) break;
        const facing = fighter.angleTo(target.position);
        const coneCos = Math.cos((40 * Math.PI) / 180 / 2);
        // Unique targets only: the volley saturates a corridor, it is NOT a
        // stackable single-target nuke (5x70% on one victim was a bug).
        const candidates = this.fighters
          .filter((other) => {
            if (other === fighter || !other.alive) return false;
            const dist = fighter.distanceTo(other);
            if (dist > skill.range) return false;
            const angle = fighter.angleTo(other.position);
            return Math.cos(angle - facing) > coneCos || other === target;
          })
          .sort((a, b) => fighter.distanceTo(a) - fighter.distanceTo(b))
          .slice(0, 5);
        this.audio.shot();
        this.audio.shot();
        for (const victim of candidates) {
          this.vfx.tracer(fighter.position, victim.position, def.accent, () => {
            this.applyDamage(fighter, victim, fighter.autoDamage * 0.7, {});
          });
        }
        // Spare bolts streak past the primary target: pure show, no damage.
        for (let i = candidates.length; i < 5; i += 1) {
          const spread = (i - 2) * 0.16;
          const miss = this.scratch2
            .set(Math.sin(facing + spread), 0, Math.cos(facing + spread))
            .multiplyScalar(skill.range)
            .add(fighter.position)
            .clone();
          this.vfx.tracer(fighter.position, miss, def.accent);
        }
        break;
      }
      case 'pin-shot': {
        if (!target) break; // unreachable: needsTarget validated pre-spend
        this.audio.shot();
        this.vfx.tracer(fighter.position, target.position, '#ffffff', () => {
          this.applyDamage(fighter, target, fighter.autoDamage * 1.3, { heavy: true });
          target.slowFactor = 0.4;
          target.slowTimer = 1.2;
          this.vfx.groundRing(target.position, def.accent, 1.6, 0.4);
        });
        break;
      }
      case 'thunderlash': {
        if (!target) break; // unreachable: needsTarget validated pre-spend
        this.audio.zap();
        this.vfx.lightning(fighter.position, target.position, def.accent);
        this.applyDamage(fighter, target, fighter.autoDamage * 2.4, { heavy: true });
        const chained = this.fighters
          .filter(
            (other) =>
              other !== fighter &&
              other !== target &&
              other.alive &&
              this.scratch.copy(other.position).sub(target.position).setY(0).length() < 6,
          )
          .sort(
            (a, b) =>
              a.position.distanceToSquared(target.position) -
              b.position.distanceToSquared(target.position),
          )
          .slice(0, 2);
        for (const other of chained) {
          this.vfx.lightning(target.position, other.position, def.accent);
          this.applyDamage(fighter, other, fighter.autoDamage * 0.65, {});
        }
        break;
      }
      case 'mend-protocol': {
        fighter.hp = Math.min(fighter.maxHp, fighter.hp + fighter.maxHp * 0.35);
        this.vfx.groundRing(fighter.position, '#58ffc4', 2.6, 0.6);
        this.vfx.flash(fighter.position.clone().setY(1.5), '#58ffc4', 2);
        this.audio.heal();
        break;
      }
      case 'kaiju-breaker': {
        const destination = target && target.alive ? target.position : this.forwardPoint(fighter);
        fighter.surge = 0;
        fighter.leapCooldown = 0;
        this.audio.surge();
        // tryLeap fails at point-blank (<1u); slam in place instead of
        // stranding pendingSlam on a later ordinary leap.
        if (fighter.tryLeap(destination, this.fighterEvents)) {
          this.pendingSlam.add(fighter.id);
        } else {
          this.slamAt(fighter);
        }
        break;
      }
      case 'bullet-garden': {
        fighter.surge = 0;
        fighter.hasteFactor = 2.5;
        fighter.hasteTimer = 8;
        this.vfx.surgeAura(fighter.group, def.accent, 8);
        this.audio.surge();
        break;
      }
      case 'overload': {
        fighter.surge = 0;
        this.overlayTimers.set(fighter.id, { ticks: 5, timer: 0.2 });
        this.vfx.surgeAura(fighter.group, def.accent, 4);
        this.audio.surge();
        break;
      }
      default:
        break;
    }
    return true;
  }

  private forwardPoint(fighter: Fighter): THREE.Vector3 {
    return this.scratch2
      .set(Math.sin(fighter.group.rotation.y), 0, Math.cos(fighter.group.rotation.y))
      .multiplyScalar(6)
      .add(fighter.position)
      .clone();
  }

  /** Grounded fighters shove apart so bodies (and nameplates) never merge. */
  private separateFighters(): void {
    const minDist = 1.0;
    for (let i = 0; i < this.fighters.length; i += 1) {
      const a = this.fighters[i];
      if (!a.alive || a.airborne) continue;
      for (let j = i + 1; j < this.fighters.length; j += 1) {
        const b = this.fighters[j];
        if (!b.alive || b.airborne) continue;
        const dx = b.position.x - a.position.x;
        const dz = b.position.z - a.position.z;
        const distSq = dx * dx + dz * dz;
        if (distSq >= minDist * minDist) continue;
        const dist = Math.sqrt(distSq);
        // Perfectly stacked pairs get a deterministic de-stack direction.
        const nx = dist > 0.001 ? dx / dist : Math.sin(a.id * 2.4);
        const nz = dist > 0.001 ? dz / dist : Math.cos(a.id * 2.4);
        const push = (minDist - dist) / 2;
        a.position.x -= nx * push;
        a.position.z -= nz * push;
        b.position.x += nx * push;
        b.position.z += nz * push;
        this.resolveStatics(a);
        this.resolveStatics(b);
      }
    }
  }

  /** Re-apply arena bounds + obstacle colliders after any external shove. */
  private resolveStatics(fighter: Fighter): void {
    const margin = WORLD.halfSize - 0.8;
    fighter.position.x = THREE.MathUtils.clamp(fighter.position.x, -margin, margin);
    fighter.position.z = THREE.MathUtils.clamp(fighter.position.z, -margin, margin);
    for (const obstacle of this.zone.env.obstacles) {
      const dx = fighter.position.x - obstacle.x;
      const dz = fighter.position.z - obstacle.z;
      const rr = obstacle.r + 0.55;
      const distSq = dx * dx + dz * dz;
      if (distSq < rr * rr && distSq > 0.0001) {
        const d = Math.sqrt(distSq);
        fighter.position.x = obstacle.x + (dx / d) * rr;
        fighter.position.z = obstacle.z + (dz / d) * rr;
      }
    }
  }

  /** Overload storms: timed strikes on nearby enemies. */
  private updateOverloads(delta: number): void {
    for (const [id, state] of this.overlayTimers) {
      const caster = this.fighters.find((f) => f.id === id);
      if (!caster || !caster.alive) {
        this.overlayTimers.delete(id);
        continue;
      }
      state.timer -= delta;
      if (state.timer > 0) continue;
      state.timer = 0.8;
      state.ticks -= 1;
      const nearby = this.fighters.filter(
        (other) => other !== caster && other.alive && caster.distanceTo(other) < 12,
      );
      if (nearby.length > 0) {
        const victim = nearby[Math.floor(this.rng() * nearby.length)];
        const sky = victim.position.clone().setY(9);
        this.vfx.lightning(sky, victim.position, caster.def.accent);
        this.applyDamage(caster, victim, caster.autoDamage * 1.6, { heavy: true });
      }
      if (state.ticks <= 0) this.overlayTimers.delete(id);
    }
  }

  // ------------------------------------------------------------- leap glue

  private onLeapStart(fighter: Fighter): void {
    this.audio.leap();
    this.vfx.groundRing(fighter.position, fighter.def.accentSecondary, 1.6, 0.35);
    this.squash(fighter, 1.16);
    // Breaking target locks is THE Conquer dodge: attackers must re-acquire.
    for (const other of this.fighters) {
      if (other !== fighter && other.target === fighter && other.attackIntent) {
        other.reacquireTimer = COMBAT.reacquireDelay;
      }
    }
    if (fighter.isPlayer) this.cameraRig.addTrauma(0.08);
  }

  private onLeapLand(fighter: Fighter): void {
    this.audio.land();
    this.vfx.groundRing(fighter.position, fighter.def.accentSecondary, 1.8, 0.3);
    this.squash(fighter, 0.88);
    if (fighter.isPlayer) this.cameraRig.addTrauma(0.15);

    if (this.pendingSlam.delete(fighter.id)) {
      this.slamAt(fighter);
    }
  }

  /** Kaiju Breaker impact: 300% AoE around the fighter's current position. */
  private slamAt(fighter: Fighter): void {
    this.vfx.groundRing(fighter.position, fighter.def.accent, 6, 0.7);
    this.vfx.sparks(fighter.position, fighter.def.accent, 30, 10);
    this.audio.impact(true);
    this.hitstop(90);
    this.cameraRig.addTrauma(0.6);
    for (const other of this.fighters) {
      if (other === fighter || !other.alive) continue;
      if (fighter.distanceTo(other) <= 5) {
        this.applyDamage(fighter, other, fighter.autoDamage * 3, { heavy: true });
      }
    }
  }

  // ------------------------------------------------------------------ loot

  private updateLoot(animDelta: number, animElapsed: number, gameplayDelta: number): void {
    for (let i = this.lootOrbs.length - 1; i >= 0; i -= 1) {
      const orb = this.lootOrbs[i];
      orb.update(animDelta, animElapsed, gameplayDelta);
      if (!orb.active) {
        this.lootOrbs.splice(i, 1);
        this.scene.remove(orb.group);
        orb.dispose();
        continue;
      }
      for (const fighter of this.fighters) {
        if (!fighter.alive) continue;
        // Bots stop hoarding at the cap; snowball fuel stays on the ground.
        if (
          !fighter.isPlayer &&
          fighter.shardsAtk + fighter.shardsHp >= COMBAT.botShardCap
        ) {
          continue;
        }
        this.scratch.copy(orb.group.position).sub(fighter.position).setY(0);
        if (this.scratch.lengthSq() <= COMBAT.lootPickupRadius * COMBAT.lootPickupRadius) {
          orb.collect();
          if (orb.shardType === 'atk') fighter.shardsAtk += 1;
          else {
            fighter.shardsHp += 1;
            fighter.hp = Math.min(fighter.maxHp, fighter.hp + 40);
          }
          this.vfx.flash(fighter.position.clone().setY(1.4), orb.shardType === 'atk' ? '#ff3d9e' : '#58ffc4', 1.4);
          if (fighter.isPlayer) {
            this.audio.pickup();
            this.markSaveDirty();
          }
          break;
        }
      }
    }
  }

  // ------------------------------------------------------------------ feel

  private hitstop(durationMs: number, scale = 0.05): void {
    this.hitstopRemaining = Math.max(this.hitstopRemaining, durationMs / 1000);
    this.timeScale = scale;
  }

  private squash(fighter: Fighter, squashY: number): void {
    const body = fighter.rig.body;
    const startXZ = 1 / Math.sqrt(squashY);
    this.tweens.tween(
      0.18,
      (t) => {
        const y = squashY + (1 - squashY) * t;
        const xz = startXZ + (1 - startXZ) * t;
        body.scale.set(xz, y, xz);
      },
      easeOutBack,
    );
  }

  // ------------------------------------------------------------- test glue

  private get botApi(): BotGameApi {
    return {
      fighters: this.fighters,
      lootOrbs: this.lootOrbs,
      rng: this.rngRef,
      useSkill: (fighter, slot) => this.useSkill(fighter, slot),
      leap: (fighter, toward) => fighter.tryLeap(toward, this.fighterEvents),
      aggression: this.tuning.botAggression,
    };
  }

  private installTestHooks(): void {
    // Deterministic hooks consumed by tests/visual.spec.ts and bot playtests.
    window.__THREE_GAME_TEST_HOOKS__ = {
      seed: (value: number) => {
        this.rng = createSeededRandom(value);
      },
      setState: (name: string) => {
        if (name === 'title') {
          this.mode = 'title';
          this.hud.showTitle();
        } else if (name === 'active-play' || name === 'complete') {
          this.enterDeterministicPlay(name === 'complete');
        } else {
          console.warn(`Unknown test state: ${name}`);
        }
      },
      setPausedForScreenshot: (paused: boolean) => {
        this.pausedForScreenshot = paused;
      },
      setReducedMotion: (enabled: boolean) => {
        this.reducedMotion = enabled;
      },
      hideDebugUi: (hidden: boolean) => {
        this.debugTools.setHidden(hidden);
      },
      botAggression: (value: number) => {
        this.tuning.botAggression = THREE.MathUtils.clamp(value, 0, 1);
      },
    };
  }

  /** Deterministic staging for screenshot baselines and bot playtests. */
  private enterDeterministicPlay(surgeReady: boolean): void {
    if (!this.player) {
      this.startRun('ronin', null);
    } else {
      this.mode = 'playing';
      this.hud.startPlay(this.player.def.id as ClassId);
    }
    if (this.activeZoneId !== 'ember-district') {
      this.switchZone('ember-district', ZONES['ember-district'].playerSpawn);
    }
    const player = this.player;
    if (!player) return;
    player.respawn(this.scratch.set(0, 0, 6));
    player.spriteRig?.revive();
    player.protectTimer = 0;
    player.level = 5;
    player.hp = player.maxHp;
    player.surge = surgeReady ? 100 : 45;
    this.hud.hideDeath();

    const aliveBots = this.fighters.filter((fighter) => !fighter.isPlayer && fighter.kind === 'adept');
    aliveBots.forEach((bot, index) => {
      const angle = (index / aliveBots.length) * Math.PI * 2;
      bot.respawn(this.scratch.set(Math.cos(angle) * 13, 0, Math.sin(angle) * 13));
      bot.spriteRig?.revive();
      bot.protectTimer = 0;
      bot.setTarget(null, false);
      bot.destination = null;
    });
    for (let i = this.lootOrbs.length - 1; i >= 0; i -= 1) {
      const orb = this.lootOrbs[i];
      this.scene.remove(orb.group);
      orb.dispose();
    }
    this.lootOrbs.length = 0;
    this.cameraRig.snapTo(player.position);
  }

  private publishDiagnostics(): void {
    const info = this.renderer.info;
    const player = this.player;
    window.__THREE_GAME_DIAGNOSTICS__ = {
      frame: this.frame,
      elapsed: this.elapsed,
      score: player?.kills ?? 0,
      targetScore: 10,
      complete: false,
      player: {
        position: {
          x: player?.position.x ?? 0,
          y: player?.position.y ?? 0,
          z: player?.position.z ?? 0,
        },
        speed: player?.alive ? player.moveSpeed : 0,
      },
      kills: player?.kills ?? 0,
      deaths: player?.deaths ?? 0,
      level: player?.level ?? 0,
      pkPoints: Math.round(player?.pkPoints ?? 0),
      botCount: this.fighters.filter((fighter) => !fighter.isPlayer && fighter.alive).length,
      mode: this.mode,
      zone: this.activeZoneId,
      renderer: {
        calls: info.render.calls,
        triangles: info.render.triangles,
        geometries: info.memory.geometries,
        textures: info.memory.textures,
      },
      canvas: {
        clientWidth: this.canvas.clientWidth,
        clientHeight: this.canvas.clientHeight,
        width: this.canvas.width,
        height: this.canvas.height,
        dpr: Math.min(window.devicePixelRatio || 1, this.tuning.maxDpr),
      },
    };
  }
}
