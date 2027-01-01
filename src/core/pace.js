import { G } from './ctx.js';
import { clamp } from './util.js';
import { Lite } from '../gfx/materials.js';

/**
 * How often to draw, how sharply, and when to stop altogether. Drawing as fast
 * as a screen allows only makes a machine hot: 60 pictures a second are plenty,
 * 30 do on a tablet, and none are needed while nobody is there.
 */
const SIXTY = 1000 / 60, THIRTY = 1000 / 30;

export class Pace {
  constructor() {
    this.k = 1; this.top = 1; this.fresh(); this.seen = 0; this.least = 1e9; this.turns = 0; this.rested = false; this.half = false; this.parked = false; this.awake = performance.now();
    const wake = () => { this.awake = performance.now(); if (this.parked) this.unpark(); }; for (const e of ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart', 'touchmove']) addEventListener(e, wake, { passive: true, capture: true }); addEventListener('focus', wake); document.addEventListener('visibilitychange', wake);
  }
  /** Forget everything measured so far: another picture quality, or back from a break. */
  fresh(full) { if (full) { this.k = this.top = 1; this.steady = false; } this.g = SIXTY; this.avg = SIXTY; this.hold = 3; this.slow = this.fast = this.tries = 0; this.last = this.prev = 0; }
  get quiet() { return performance.now() - this.awake; }
  /** Count a held button or stick as somebody being there. */
  touch() { const I = G.input; if (I.held.size || Math.abs(I.moveX) + Math.abs(I.moveY) + Math.abs(I.pad.rx) + Math.abs(I.pad.ry) > 0.05) this.awake = performance.now(); }

  /** The time one frame may take, in milliseconds. */
  gap() {
    const P = G.player, rest = !G.started || G.paused || (this.quiet > 25000 && !G.cutscene && !P.trip && !(P.veh && P.veh.speed > 1)); return this.half || this.steady || G.settings.saver || rest ? THIRTY : SIXTY;
  }
  /** Call on every turn of the screen. Returns the time since the last frame when the next one is due, otherwise 0. */
  due(t) {
    const raw = t - this.seen; this.seen = t; if (this.rested && raw > 1) { this.least = Math.min(this.least, raw); if (++this.turns > 20) { this.half = this.least > 26; this.least = 1e9; this.turns = 0; } } // a screen in low power mode turns 30 times a second at best
    const g = this.gap(); if (g !== this.g) { this.g = this.avg = g; this.slow = this.fast = 0; this.hold = Math.max(this.hold, 1); } if (t - this.last < g - 2.6) { this.rested = true; return 0; }
    this.last = t - this.last > g * 1.7 ? t : this.last + g; const ms = this.prev ? t - this.prev : g; this.prev = t; this.rested = false; return ms;
  }
  /** Watch the bare screen for a moment, before there is anything to draw. */
  async probe(n = 9) { let last = 0, least = 1e9; for (let i = 0; i < n; i++) { const t = await new Promise((ok) => { const s = setTimeout(() => ok(0), 90); requestAnimationFrame((q) => { clearTimeout(s); ok(q); }); }); if (last && t) least = Math.min(least, t - last); last = t; } this.half = least > 26 && least < 60; }

  /** Trade sharpness for speed, slowly and in small steps. True when the size of the picture has changed. */
  balance(ms) {
    const g = this.g; this.avg += (Math.min(ms, 90) - this.avg) * 0.05; this.hold -= ms / 1000; if (!G.settings.autoRes || this.hold > 0) return false; const a = this.avg; this.slow = a > g * (Lite.on ? 1.13 : 1.23) ? this.slow + ms : 0; this.fast = a < g * 1.045 ? this.fast + ms : 0;
    if (this.slow > 900 && Lite.on && g === SIXTY && this.k < 0.72) { this.steady = true; this.k = this.top = 1; this.slow = this.tries = 0; this.hold = 2; return true; } // an even 30 is smoother to look at than an uneven 45
    if (this.slow > 900 && this.k > 0.5) {
      this.slow = 0; if (!this.tries) { this.before = a; this.was = this.k; }
      if (this.tries > 1 && a > this.before * 0.95) { this.k = this.top = this.was; this.tries = 0; this.hold = 45; if (Math.abs(a - THIRTY) < 1.8) this.half = true; return true; } // fewer pixels have not helped, so pixels are not the trouble
      this.tries++; this.top = Math.max(0.5, this.k - 0.04); this.k = Math.max(0.5, this.k * clamp((g * 1.08) / a, 0.72, 0.94)); this.hold = 1.6; return true;
    }
    if (this.fast > 4000) this.tries = 0; if (this.fast > 14000 && this.k < this.top) { this.k = Math.min(this.top, this.k + 0.08); this.fast = 0; this.hold = 3; return true; } if (this.fast > 90000) { this.top = 1; this.fast = 0; } return false;
  }

  /** Nobody has touched anything for a while: stop the clock. The next touch starts it again. */
  park() { this.parked = true; this.onPark?.(true); this.watch = setInterval(() => { if (G.input.gamepad()?.buttons.some((b) => b.pressed)) { this.awake = performance.now(); this.unpark(); } }, 400); }
  unpark() { this.parked = false; clearInterval(this.watch); this.last = this.prev = 0; this.onPark?.(false); }
}
