export interface InputHandlers {
  aim(x: number, y: number): void;
  leave(): void;
  fire(): void;
  rotate(): void;
  yaw(dir: number): void;
  nudge(dx: number, dy: number): void;
  /** Move the pointer by a share of the window, for gamepad sticks. */
  glide(dx: number, dy: number): void;
  pause(): void;
  restart(): void;
  mute(): void;
}

/** A finger hides what it points at, so on touch screens the aim point floats above it. */
const TOUCH_LIFT = 58;
/** A touch shorter than this is a tap, and means the spot under the finger itself. */
const TAP = 300;
/** After that the aim point rises, for this long. */
const RISE = 110;
/** Held arrow keys: delay before repeating, then time between steps, in seconds. */
const REPEAT = [0.22, 0.045] as const;

/** Mouse, keyboard and touch, turned into game intentions. */
export class Input {
  enabled = false;
  touch = matchMedia('(pointer: coarse)').matches;
  private finger: number | null = null;
  private drag: { id: number; x: number } | null = null;

  private touched = { at: 0, x: 0, y: 0, moved: false };
  private held = new Map<string, number>();
  private pad: boolean[] = [];

  constructor(canvas: HTMLCanvasElement, private on: InputHandlers) {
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
        this.touched = { at: e.timeStamp, x: e.clientX, y: e.clientY, moved: false };
        canvas.setPointerCapture(e.pointerId);
        on.aim(e.clientX, e.clientY);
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
        if (e.pointerId !== this.finger) return;
        const t = this.touched;
        if (Math.hypot(e.clientX - t.x, e.clientY - t.y) > 12) t.moved = true;
        t.x = t.moved ? e.clientX : t.x;
        t.y = t.moved ? e.clientY : t.y;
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
      // Time of the touch itself, not of this call: on a slow frame a quick tap must stay a tap.
      // Let go before the aim point has risen, and it means the finger's own spot.
      const age = e.timeStamp - this.touched.at;
      if (age < (this.touched.moved ? TAP : TAP + RISE)) this.on.aim(this.touched.x, this.touched.y);
      else this.follow();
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
      if (e.code === 'KeyR' && !e.repeat) return on.restart();
      if (!this.enabled) return;
      if (e.code.startsWith('Arrow')) {
        e.preventDefault();
        if (e.repeat) return;
        this.held.set(e.code, REPEAT[0]);
        this.arrow(e.code, e.shiftKey ? 4 : 1);
        return;
      }
      switch (e.code) {
        case 'Space':
        case 'KeyX':
          if (!e.repeat) on.rotate();
          break;
        case 'Enter':
        case 'KeyF':
          if (!e.repeat) on.fire();
          break;
        case 'KeyA':
        case 'KeyQ':
          on.yaw(-0.4);
          break;
        case 'KeyD':
        case 'KeyE':
          on.yaw(0.4);
          break;
        default:
          return;
      }
      e.preventDefault();
    });
    window.addEventListener('keyup', (e) => this.held.delete(e.code));
    window.addEventListener('blur', () => this.held.clear());
  }

  private arrow(code: string, step: number): void {
    const [dx, dy] = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[code] as [number, number];
    this.on.nudge(dx * step, dy * step);
  }

  /** Once a touch is clearly not a tap, the aim point rises clear of the finger. */
  private follow(): void {
    const { at, x, y, moved } = this.touched;
    const age = performance.now() - at - (moved ? 0 : TAP);
    this.on.aim(x, y - TOUCH_LIFT * Math.max(0, Math.min(1, age / RISE)));
  }

  /** Call once per frame: held keys, a held finger and the gamepad have no events of their own. */
  poll(dt: number): void {
    if (this.enabled) {
      if (this.finger !== null) this.follow();
      for (const [code, left] of this.held) {
        let t = left - dt;
        while (t <= 0) {
          this.arrow(code, 1);
          t += REPEAT[1];
        }
        this.held.set(code, t);
      }
    } else this.held.clear();
    const g = navigator.getGamepads?.().find((p) => p?.connected && p.mapping === 'standard');
    if (!g) return;
    const was = this.pad;
    this.pad = g.buttons.map((b) => b.pressed);
    const hit = (i: number) => !!this.pad[i] && !was[i];
    if (hit(9)) this.on.pause();
    const menu = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];
    if (!this.enabled) {
      // Menus already understand the keyboard, so the pad speaks that language there.
      menu.forEach((code, i) => hit(12 + i) && window.dispatchEvent(new KeyboardEvent('keydown', { code })));
      if (hit(0)) (document.activeElement as HTMLElement | null)?.click();
      if (hit(1)) this.on.pause();
      return;
    }
    const [x = 0, y = 0] = g.axes;
    const push = Math.hypot(x, y);
    if (push > 0.18) this.on.glide(x * push * dt, y * push * dt);
    menu.forEach((code, i) => hit(12 + i) && this.arrow(code, 1));
    if (hit(0)) this.on.fire();
    if (hit(1) || hit(2) || hit(3)) this.on.rotate();
    if (hit(4)) this.on.yaw(-0.5);
    if (hit(5)) this.on.yaw(0.5);
  }
}
