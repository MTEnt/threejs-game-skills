import type { Fighter } from '../entities/Fighter';
import type { LootOrb } from '../entities/LootOrb';
import type { ClassId, SkillSlot } from '../game/data';
import { CLASSES, COMBAT, PK_COLORS, xpForLevel } from '../game/data';

export interface HudCallbacks {
  onClassPick(classId: ClassId): void;
  onContinue(): void;
  onSkill(slot: SkillSlot): void;
  onLeap(): void;
}

/** DOM HUD: title/class select, combat frames, skill bar, ledger, death. */
export class Hud {
  private readonly titleScreen = this.getElement('#title-screen');
  private readonly lorePanel = this.getElement('#lore-panel');
  private readonly hudRoot = this.getElement('#hud');
  private readonly deathScreen = this.getElement('#death-screen');
  private readonly deathCountdown = this.getElement('#death-countdown');
  private readonly playerName = this.getElement('#player-name');
  private readonly playerHp = this.getElement('#player-hp');
  private readonly playerHpText = this.getElement('#player-hp-text');
  private readonly playerEn = this.getElement('#player-en');
  private readonly playerXp = this.getElement('#player-xp');
  private readonly targetFrame = this.getElement('#target-frame');
  private readonly targetName = this.getElement('#target-name');
  private readonly targetHp = this.getElement('#target-hp');
  private readonly ledgerFlag = this.getElement('#ledger-flag');
  private readonly ledgerScore = this.getElement('#ledger-score');
  private readonly killFeed = this.getElement('#kill-feed');
  private readonly surgeFill = this.getElement('#surge-fill');
  private readonly surgeButton = this.getElement('#btn-surge');
  private readonly levelupFlash = this.getElement('#levelup-flash');
  private readonly cooldownFills: Record<string, HTMLElement> = {
    leap: this.getElement('#cd-leap'),
    skill1: this.getElement('#cd-skill1'),
    skill2: this.getElement('#cd-skill2'),
  };
  private readonly minimap = this.getElement('#minimap') as HTMLCanvasElement;
  private readonly scoreboard = this.getElement('#scoreboard');
  private readonly scoreboardBody = this.getElement('#scoreboard-body');
  private readonly bountyBanner = this.getElement('#bounty-banner');
  private bountyTimeout: number | null = null;

  private readonly listeners: Array<() => void> = [];

  constructor(callbacks: HudCallbacks) {
    for (const card of document.querySelectorAll<HTMLElement>('.class-card')) {
      const handler = () => {
        const classId = card.dataset.class as ClassId;
        callbacks.onClassPick(classId);
      };
      card.addEventListener('click', handler);
      this.listeners.push(() => card.removeEventListener('click', handler));
    }

    this.bindButton('#continue-card', () => callbacks.onContinue());
    this.bindButton('#lore-toggle', () => {
      this.lorePanel.hidden = false;
    });
    this.bindButton('#lore-close', () => {
      this.lorePanel.hidden = true;
    });
    this.bindButton('#btn-leap', () => callbacks.onLeap());
    this.bindButton('#btn-skill1', () => callbacks.onSkill('skill1'));
    this.bindButton('#btn-skill2', () => callbacks.onSkill('skill2'));
    this.bindButton('#btn-surge', () => callbacks.onSkill('surge'));
  }

  /** Reveal the CONTINUE card when a saved adept exists. */
  enableContinue(save: { classId: string; level: number; zone: string }): void {
    const card = this.getElement('#continue-card');
    card.hidden = false;
    this.getElement('#continue-detail').textContent =
      `${save.classId.toUpperCase()} · LV ${save.level} · ${save.zone.replace(/-/g, ' ').toUpperCase()}`;
  }

  showTitle(): void {
    this.titleScreen.hidden = false;
    this.hudRoot.hidden = true;
    this.deathScreen.hidden = true;
  }

  startPlay(classId: ClassId): void {
    this.titleScreen.hidden = true;
    this.lorePanel.hidden = true;
    this.hudRoot.hidden = false;
    const def = CLASSES[classId];
    this.getElement('#name-skill1').textContent = def.skill1.name;
    this.getElement('#name-skill2').textContent = def.skill2.name;
    this.getElement('#name-surge').textContent = def.surge.name;
    this.killFeed.replaceChildren();
  }

  updatePlayer(player: Fighter): void {
    this.playerName.textContent = `${player.name} · LV ${player.level}`;
    const hpRatio = Math.max(0, player.hp / player.maxHp);
    this.playerHp.style.transform = `scaleX(${hpRatio})`;
    this.playerHpText.textContent = `${Math.max(0, Math.ceil(player.hp))} / ${player.maxHp}`;
    this.playerEn.style.transform = `scaleX(${player.energy / COMBAT.energyMax})`;
    const xpNeed = xpForLevel(player.level);
    this.playerXp.style.transform = `scaleX(${Math.min(1, player.xp / xpNeed)})`;

    // Skill bar state
    const surgeReady = player.surge >= 100;
    this.surgeFill.style.height = `${player.surge}%`;
    this.surgeButton.classList.toggle('surge-ready', surgeReady);
    this.updateCooldown('leap', player.leapCooldown, COMBAT.leapCooldown);
    this.updateCooldown(
      'skill1',
      player.cooldowns[player.def.skill1.id] ?? 0,
      player.def.skill1.cooldown,
    );
    this.updateCooldown(
      'skill2',
      player.cooldowns[player.def.skill2.id] ?? 0,
      player.def.skill2.cooldown,
    );
    this.getElement('#btn-skill1').classList.toggle(
      'unaffordable',
      player.energy < player.def.skill1.energy,
    );
    this.getElement('#btn-skill2').classList.toggle(
      'unaffordable',
      player.energy < player.def.skill2.energy,
    );
  }

  updateTarget(target: Fighter | null): void {
    if (!target || !target.alive) {
      this.targetFrame.hidden = true;
      return;
    }
    this.targetFrame.hidden = false;
    this.targetName.textContent = `${target.name} · LV ${target.level}`;
    this.targetName.style.color = PK_COLORS[target.pkFlag];
    this.targetHp.style.transform = `scaleX(${Math.max(0, target.hp / target.maxHp)})`;
  }

  updateLedger(player: Fighter): void {
    const flag = player.pkFlag;
    this.ledgerFlag.textContent = `LEDGER · ${flag.toUpperCase()} (${Math.round(player.pkPoints)})`;
    this.ledgerFlag.style.color = flag === 'black' ? '#c026ff' : PK_COLORS[flag];
    this.ledgerScore.textContent = `☠ ${player.kills} · ✝ ${player.deaths}`;
  }

  addKillFeed(text: string, involvesPlayer: boolean): void {
    const item = document.createElement('li');
    item.textContent = text;
    if (involvesPlayer) item.classList.add('feed-you');
    this.killFeed.prepend(item);
    while (this.killFeed.children.length > 5) {
      this.killFeed.lastElementChild?.remove();
    }
  }

  flashLevelUp(level: number): void {
    this.levelupFlash.textContent = `LEVEL ${level}`;
    this.levelupFlash.hidden = false;
    this.levelupFlash.animate(
      [
        { opacity: 0, transform: 'translateX(-50%) scale(0.7)' },
        { opacity: 1, transform: 'translateX(-50%) scale(1.08)', offset: 0.25 },
        { opacity: 1, transform: 'translateX(-50%) scale(1)', offset: 0.7 },
        { opacity: 0, transform: 'translateX(-50%) scale(1)' },
      ],
      { duration: 1600, easing: 'ease-out' },
    ).onfinish = () => {
      this.levelupFlash.hidden = true;
    };
  }

  showDeath(): void {
    this.deathScreen.hidden = false;
  }

  updateDeathCountdown(seconds: number): void {
    this.deathCountdown.textContent = Math.ceil(seconds).toString();
  }

  hideDeath(): void {
    this.deathScreen.hidden = true;
  }

  /** Conquer-style district minimap: PK-colored blips over the block. */
  updateMinimap(
    fighters: Fighter[],
    orbs: LootOrb[],
    player: Fighter,
    halfSize: number,
    portals: ReadonlyArray<{ x: number; z: number }> = [],
  ): void {
    const ctx = this.minimap.getContext('2d');
    if (!ctx) return;
    const size = this.minimap.width;
    const toMap = (v: number) => ((v + halfSize) / (halfSize * 2)) * size;
    ctx.clearRect(0, 0, size, size);
    // Plaza ring + bounds
    ctx.strokeStyle = 'rgba(88,255,196,0.35)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(size / 2, size / 2, (10 / (halfSize * 2)) * size, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(53,224,255,0.4)';
    ctx.strokeRect(1, 1, size - 2, size - 2);
    // Loot
    ctx.fillStyle = 'rgba(88,255,196,0.8)';
    for (const orb of orbs) {
      if (!orb.active) continue;
      ctx.fillRect(toMap(orb.group.position.x) - 1, toMap(orb.group.position.z) - 1, 2, 2);
    }
    // Portals
    ctx.fillStyle = '#58ffc4';
    for (const portal of portals) {
      ctx.fillRect(toMap(portal.x) - 3, toMap(portal.z) - 3, 6, 6);
    }
    // Fighters: adepts by PK flag, mobs as ember dots
    for (const fighter of fighters) {
      if (!fighter.alive || fighter === player) continue;
      if (fighter.kind === 'mob') {
        ctx.fillStyle = 'rgba(255,140,80,0.85)';
        ctx.fillRect(toMap(fighter.position.x) - 1.5, toMap(fighter.position.z) - 1.5, 3, 3);
        continue;
      }
      ctx.fillStyle = fighter.pkFlag === 'black' ? '#c026ff' : PK_COLORS[fighter.pkFlag];
      ctx.beginPath();
      ctx.arc(toMap(fighter.position.x), toMap(fighter.position.z), 2.6, 0, Math.PI * 2);
      ctx.fill();
    }
    // Player: amber diamond
    const px = toMap(player.position.x);
    const pz = toMap(player.position.z);
    ctx.fillStyle = '#ffb638';
    ctx.beginPath();
    ctx.moveTo(px, pz - 4.5);
    ctx.lineTo(px + 4.5, pz);
    ctx.lineTo(px, pz + 4.5);
    ctx.lineTo(px - 4.5, pz);
    ctx.closePath();
    ctx.fill();
  }

  setScoreboardVisible(visible: boolean): void {
    this.scoreboard.hidden = !visible;
  }

  renderScoreboard(fighters: Fighter[]): void {
    const rows = [...fighters].sort((a, b) => b.kills - a.kills || a.deaths - b.deaths);
    this.scoreboardBody.replaceChildren(
      ...rows.map((fighter) => {
        const tr = document.createElement('tr');
        if (fighter.isPlayer) tr.classList.add('you');
        const flag = fighter.pkFlag;
        tr.innerHTML =
          `<td>${fighter.name}</td><td>${fighter.def.name}</td>` +
          `<td>${fighter.level}</td><td>${fighter.kills}</td><td>${fighter.deaths}</td>` +
          `<td style="color:${flag === 'black' ? '#c026ff' : PK_COLORS[flag]}">${flag.toUpperCase()}</td>`;
        return tr;
      }),
    );
  }

  showBounty(text: string): void {
    this.bountyBanner.textContent = text;
    this.bountyBanner.hidden = false;
    this.bountyBanner.animate(
      [
        { opacity: 0, transform: 'translateX(-50%) translateY(-8px)' },
        { opacity: 1, transform: 'translateX(-50%) translateY(0)' },
      ],
      { duration: 240, easing: 'ease-out' },
    );
    if (this.bountyTimeout !== null) window.clearTimeout(this.bountyTimeout);
    this.bountyTimeout = window.setTimeout(() => {
      this.bountyBanner.hidden = true;
    }, 3200);
  }

  pulseDamage(): void {
    this.playerHp.animate(
      [{ filter: 'brightness(2.4)' }, { filter: 'brightness(1)' }],
      { duration: 180, easing: 'ease-out' },
    );
  }

  dispose(): void {
    for (const remove of this.listeners) remove();
  }

  private updateCooldown(key: string, remaining: number, total: number): void {
    const ratio = total > 0 ? Math.min(1, remaining / total) : 0;
    this.cooldownFills[key].style.height = `${ratio * 100}%`;
  }

  private bindButton(selector: string, handler: () => void): void {
    const element = this.getElement(selector);
    const wrapped = (event: Event) => {
      event.preventDefault();
      handler();
    };
    element.addEventListener('click', wrapped);
    this.listeners.push(() => element.removeEventListener('click', wrapped));
  }

  private getElement(selector: string): HTMLElement {
    const element = document.querySelector<HTMLElement>(selector);
    if (!element) throw new Error(`Missing HUD element: ${selector}`);
    return element;
  }
}
