export interface InputHandlers {
  aim(x: number, y: number): void;
  leave(): void;
  fire(): void;
  rotate(): void;
  yaw(dir: number): void;
  nudge(dx: number, dy: number): void;
  pause(): void;
  restart(): void;
  mute(): void;
}

/** A finger hides what it points at, so on touch screens the aim point floats above it. */
const TOUCH_LIFT = 58;

/** Mouse, keyboard and touch, turned into game intentions. */
export class Input {
  enabled = false;
  touch = matchMedia('(pointer: coarse)').matches;
  private finger: number | null = null;
  private drag: { id: number; x: number } | null = null;

  constructor(canvas: HTMLCanvasElement, on: InputHandlers) {
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    canvas.addEventListener('pointerdown', (e) => {
      this.touch = e.pointerType === 'touch';
      if (!this.enabled) return;
      if (this.touch) {
        if (this.finger !== null) {
          on.rotate();
          return;
        }
        this.finger = e.pointerId;
        canvas.setPointerCapture(e.pointerId);
        on.aim(e.clientX, e.clientY - TOUCH_LIFT);
        return;
      }
      if (e.button === 0) {
        on.aim(e.clientX, e.clientY);
        on.fire();
      } else if (e.button === 2) on.rotate();
      else if (e.button === 1) {
        e.preventDefault();
        this.drag = { id: e.pointerId, x: e.clientX };
        canvas.setPointerCapture(e.pointerId);
      }
    });
    canvas.addEventListener('pointermove', (e) => {
      if (e.pointerType === 'touch') {
        if (e.pointerId === this.finger) on.aim(e.clientX, e.clientY - TOUCH_LIFT);
        return;
      }
      if (this.drag && this.drag.id === e.pointerId) {
        on.yaw((e.clientX - this.drag.x) * 0.012);
        this.drag.x = e.clientX;
        return;
      }
      on.aim(e.clientX, e.clientY);
    });
    const up = (e: PointerEvent) => {
      if (this.drag?.id === e.pointerId) this.drag = null;
      if (e.pointerId !== this.finger) return;
      this.finger = null;
      if (this.enabled && e.type === 'pointerup') on.fire();
      on.leave();
    };
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);
    canvas.addEventListener('pointerleave', (e) => {
      if (e.pointerType !== 'touch') on.leave();
    });
    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      if (this.enabled) on.yaw(Math.sign(e.deltaY || e.deltaX) * 0.26);
    }, { passive: false });
    window.addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.code === 'KeyM' && !e.repeat) return on.mute();
      if ((e.code === 'Escape' || e.code === 'KeyP') && !e.repeat) return on.pause();
      if (!this.enabled) return;
      const step = e.shiftKey ? 4 : 1;
      switch (e.code) {
        case 'Space':
        case 'KeyX':
          if (!e.repeat) on.rotate();
          break;
        case 'Enter':
        case 'KeyF':
          if (!e.repeat) on.fire();
          break;
        case 'ArrowLeft':
          on.nudge(-step, 0);
          break;
        case 'ArrowRight':
          on.nudge(step, 0);
          break;
        case 'ArrowUp':
          on.nudge(0, step);
          break;
        case 'ArrowDown':
          on.nudge(0, -step);
          break;
        case 'KeyA':
        case 'KeyQ':
          on.yaw(-0.4);
          break;
        case 'KeyD':
        case 'KeyE':
          on.yaw(0.4);
          break;
        case 'KeyR':
          if (!e.repeat) on.restart();
          break;
        default:
          return;
      }
      e.preventDefault();
    });
  }
}
