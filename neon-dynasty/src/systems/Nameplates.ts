import * as THREE from 'three';
import type { Fighter } from '../entities/Fighter';
import { PK_COLORS } from '../game/data';

interface Plate {
  sprite: THREE.Sprite;
  texture: THREE.CanvasTexture;
  canvas: HTMLCanvasElement;
  lastKey: string;
}

/**
 * Bureau ledger nameplates: name colored by PK flag (black names render as
 * void-purple with a red burn outline so they stay readable on a dark scene),
 * plus HP bar and level.
 */
export class NameplateSystem {
  readonly group = new THREE.Group();
  private readonly plates = new Map<number, Plate>();

  register(fighter: Fighter): void {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 72;
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const material = new THREE.SpriteMaterial({
      map: texture,
      transparent: true,
      depthWrite: false,
    });
    const sprite = new THREE.Sprite(material);
    sprite.scale.set(2.9, 0.82, 1);
    sprite.center.set(0.5, 0);
    this.group.add(sprite);
    this.plates.set(fighter.id, { sprite, texture, canvas, lastKey: '' });
  }

  update(fighters: Fighter[]): void {
    for (const fighter of fighters) {
      const plate = this.plates.get(fighter.id);
      if (!plate) continue;
      plate.sprite.visible = fighter.alive;
      if (!fighter.alive) continue;

      plate.sprite.position.copy(fighter.position);
      // Per-fighter height jitter keeps plates of adjacent fighters legible.
      plate.sprite.position.y = fighter.position.y + 2.25 + (fighter.id % 3) * 0.24;

      const hpRatio = Math.max(0, fighter.hp / fighter.maxHp);
      const key = `${fighter.pkFlag}|${Math.round(hpRatio * 50)}|${fighter.level}|${fighter.protectTimer > 0 ? 1 : 0}`;
      if (key !== plate.lastKey) {
        plate.lastKey = key;
        this.draw(plate, fighter, hpRatio);
      }
    }
  }

  /** Hide every plate (zone swap); the next update() re-shows active ones. */
  hideEverything(): void {
    for (const plate of this.plates.values()) plate.sprite.visible = false;
  }

  remove(fighter: Fighter): void {
    const plate = this.plates.get(fighter.id);
    if (!plate) return;
    this.group.remove(plate.sprite);
    plate.texture.dispose();
    plate.sprite.material.dispose();
    this.plates.delete(fighter.id);
  }

  dispose(): void {
    for (const plate of this.plates.values()) {
      this.group.remove(plate.sprite);
      plate.texture.dispose();
      plate.sprite.material.dispose();
    }
    this.plates.clear();
  }

  private draw(plate: Plate, fighter: Fighter, hpRatio: number): void {
    const ctx = plate.canvas.getContext('2d');
    if (!ctx) return;
    const w = plate.canvas.width;
    ctx.clearRect(0, 0, w, plate.canvas.height);

    const flag = fighter.pkFlag;
    const label = `${fighter.name}  ·  ${fighter.level}`;
    ctx.font = 'bold 24px "Segoe UI", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    if (flag === 'black') {
      ctx.strokeStyle = '#ff2b2b';
      ctx.lineWidth = 5;
      ctx.strokeText(label, w / 2, 22);
      ctx.fillStyle = '#14001f';
    } else {
      ctx.strokeStyle = 'rgba(0,0,0,0.85)';
      ctx.lineWidth = 4;
      ctx.strokeText(label, w / 2, 22);
      ctx.fillStyle = PK_COLORS[flag];
    }
    ctx.fillText(label, w / 2, 22);

    // HP bar
    const barWidth = 150;
    const barX = (w - barWidth) / 2;
    const barY = 44;
    ctx.fillStyle = 'rgba(0,0,0,0.7)';
    ctx.fillRect(barX - 2, barY - 2, barWidth + 4, 12);
    const hpColor = hpRatio > 0.5 ? '#58ffc4' : hpRatio > 0.25 ? '#ffd24d' : '#ff5252';
    ctx.fillStyle = hpColor;
    ctx.fillRect(barX, barY, barWidth * hpRatio, 8);

    if (fighter.protectTimer > 0) {
      ctx.fillStyle = '#9df2ff';
      ctx.font = '18px system-ui, sans-serif';
      ctx.fillText('◈ protected', w / 2, 64);
    }

    plate.texture.needsUpdate = true;
  }
}
