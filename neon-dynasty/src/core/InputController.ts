import * as THREE from 'three';

export interface PointerClick {
  ndc: THREE.Vector2;
  button: 'left' | 'right';
}

/**
 * Conquer-style input: pointer clicks on the canvas (move / target / leap),
 * number-key skills, Space leap, and WASD as an accessibility/testing
 * fallback for click-to-move.
 */
export class InputController {
  private readonly keys = new Set<string>();
  private readonly clicks: PointerClick[] = [];
  private readonly actionQueue: string[] = [];
  private readonly pointer = new THREE.Vector2();
  private pointerInside = false;
  private leftDown = false;

  private readonly onKeyDown = (event: KeyboardEvent) => {
    if (event.code === 'Tab') event.preventDefault(); // scoreboard hold, no focus cycling
    if (event.repeat) return;
    this.keys.add(event.code);
    if (event.code === 'Digit1') this.actionQueue.push('skill1');
    if (event.code === 'Digit2') this.actionQueue.push('skill2');
    if (event.code === 'KeyF') this.actionQueue.push('surge');
    if (event.code === 'Space') {
      event.preventDefault();
      this.actionQueue.push('leap');
    }
  };

  private readonly onKeyUp = (event: KeyboardEvent) => {
    this.keys.delete(event.code);
  };

  private readonly onPointerDown = (event: PointerEvent) => {
    this.updatePointer(event.clientX, event.clientY);
    if (event.button === 2) {
      this.clicks.push({ ndc: this.pointer.clone(), button: 'right' });
    } else if (event.button === 0) {
      this.leftDown = true;
      this.clicks.push({ ndc: this.pointer.clone(), button: 'left' });
    }
  };

  private readonly onPointerMove = (event: PointerEvent) => {
    this.updatePointer(event.clientX, event.clientY);
    this.pointerInside = true;
  };

  private readonly onPointerUp = (event: PointerEvent) => {
    if (event.button === 0) this.leftDown = false;
  };

  private readonly onContextMenu = (event: Event) => {
    event.preventDefault();
  };

  constructor(private readonly canvas: HTMLCanvasElement) {
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    canvas.addEventListener('pointerdown', this.onPointerDown);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);
    canvas.addEventListener('contextmenu', this.onContextMenu);
  }

  /** Queue an action from HUD buttons (mobile skill/leap taps). */
  pushAction(action: 'skill1' | 'skill2' | 'surge' | 'leap'): void {
    this.actionQueue.push(action);
  }

  consumeClicks(): PointerClick[] {
    return this.clicks.splice(0, this.clicks.length);
  }

  consumeActions(): string[] {
    return this.actionQueue.splice(0, this.actionQueue.length);
  }

  isLeftHeld(): boolean {
    return this.leftDown;
  }

  isScoreboardHeld(): boolean {
    return this.keys.has('Tab');
  }

  hasPointer(): boolean {
    return this.pointerInside;
  }

  pointerNdc(target: THREE.Vector2): THREE.Vector2 {
    return target.copy(this.pointer);
  }

  /** WASD fallback vector (x: -1..1, y: -1..1 where -y is "up"/north). */
  readKeyMovement(target: THREE.Vector2): THREE.Vector2 {
    target.set(0, 0);
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) target.x -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) target.x += 1;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) target.y -= 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) target.y += 1;
    if (target.lengthSq() > 1) target.normalize();
    return target;
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    this.canvas.removeEventListener('pointerdown', this.onPointerDown);
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);
    this.canvas.removeEventListener('contextmenu', this.onContextMenu);
  }

  private updatePointer(clientX: number, clientY: number): void {
    const rect = this.canvas.getBoundingClientRect();
    this.pointer.set(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    );
  }
}
