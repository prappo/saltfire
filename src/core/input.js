import { clamp } from './util.js';
import { G } from './ctx.js';

/**
 * Keyboard, mouse, gamepad and touch folded into named actions.
 * Ctrl is never bound: Ctrl+W would close the tab in the middle of a chase.
 */
const KEYS = {
  KeyW: 'up', KeyS: 'down', KeyA: 'left', KeyD: 'right', ArrowUp: 'lookUp', ArrowDown: 'lookDown', ArrowLeft: 'lookLeft', ArrowRight: 'lookRight',
  Space: 'jump', ShiftLeft: 'sprint', ShiftRight: 'sprint', KeyC: 'crouch', KeyF: 'enter', KeyE: 'use', KeyR: 'reload', Tab: 'wheel', KeyQ: 'radio', KeyV: 'camera', KeyH: 'lights', KeyG: 'grab',
  KeyM: 'map', KeyP: 'pause', Escape: 'pause', Enter: 'confirm', NumpadEnter: 'confirm', KeyX: 'melee', KeyZ: 'zoomRadar', KeyT: 'skip', KeyB: 'behind', F2: 'photo',
  Digit1: 'w1', Digit2: 'w2', Digit3: 'w3', Digit4: 'w4', Digit5: 'w5', Digit6: 'w6', Digit7: 'w7', Digit8: 'w8',
};
/** Behind the wheel the triggers are pedals, so the bumpers take over shooting. */
const PAD_CAR = { 0: 'jump', 1: 'use', 2: 'jump', 3: 'enter', 4: 'aim', 5: 'fire', 8: 'camera', 9: 'pause', 10: 'use', 11: 'behind', 12: 'map', 13: 'lights', 14: 'radio', 15: 'grab' };
const PAD_FLY = { ...PAD_CAR, 0: 'sprint' };
const PAD = { 0: 'sprint', 1: 'reload', 2: 'jump', 3: 'enter', 4: 'wheel', 5: 'use', 8: 'camera', 9: 'pause', 10: 'crouch', 11: 'behind', 12: 'map', 13: 'lights', 14: 'radio', 15: 'grab' };

export class Input {
  constructor(el) {
    this.el = el; this.held = new Set(); this.hit = new Set(); this.up = new Set(); this.dx = 0; this.dy = 0; this.scroll = 0; this.locked = false; this.usingPad = false; this.usingTouch = false; this.pad = { lx: 0, ly: 0, rx: 0, ry: 0, lt: 0, rt: 0 }; this.touch = { mx: 0, my: 0, lx: 0, ly: 0 }; this.padWas = {}; this.enabled = false; this.lastLook = 0; this.drag = null;
    const press = (a) => { if (!a) return; if (!this.held.has(a)) this.hit.add(a); this.held.add(a); this.any = true; }, release = (a) => { if (this.held.delete(a)) this.up.add(a); };
    this.press = press; this.release = release;
    addEventListener('keydown', (e) => {
      if (e.target instanceof HTMLInputElement || e.metaKey || e.ctrlKey || e.altKey) return; const a = KEYS[e.code]; if (!a) return;
      if (e.code === 'Tab' || e.code === 'Space' || e.code.startsWith('Arrow') || e.code === 'F2') e.preventDefault(); this.usingPad = false; this.usingTouch = false; if (!e.repeat) press(a);
    });
    addEventListener('keyup', (e) => { const a = KEYS[e.code]; if (a) release(a); });
    addEventListener('blur', () => this.clear());
    this.tapped = -1e9; const tap = () => { this.tapped = performance.now(); }, fake = (e) => e.sourceCapabilities?.firesTouchEvents || performance.now() - this.tapped < 900; for (const e of ['touchstart', 'touchend', 'touchcancel']) addEventListener(e, tap, { passive: true, capture: true }); // a finger is followed by make-believe mouse events
    el.addEventListener('mousedown', (e) => { if (!this.enabled || fake(e)) return; if (!this.locked) { this.lock(); this.drag = [e.clientX, e.clientY]; if (this.canLock !== false) return; } press(e.button === 0 ? 'fire' : e.button === 2 ? 'aim' : 'behind'); });
    addEventListener('mouseup', (e) => { this.drag = null; release(e.button === 0 ? 'fire' : e.button === 2 ? 'aim' : 'behind'); });
    addEventListener('mousemove', (e) => { if (fake(e)) return; this.ex = (e.clientX / innerWidth) * 2 - 1; this.ey = (e.clientY / innerHeight) * 2 - 1; if (!this.enabled || this.usingTouch) return; if (this.locked || this.canLock === false) { const mx = clamp(e.movementX || 0, -260, 260), my = clamp(e.movementY || 0, -260, 260); this.dx += mx; this.dy += my; if (mx || my) this.usingPad = false; } });
    el.addEventListener('wheel', (e) => { if (this.enabled) { e.preventDefault(); this.scroll += Math.sign(e.deltaY); } }, { passive: false }); el.addEventListener('contextmenu', (e) => e.preventDefault());
    document.addEventListener('pointerlockchange', () => { const was = this.locked; this.locked = document.pointerLockElement === el; if (this.locked) this.lockFails = 0; if (was && !this.locked && this.enabled && !this.keepUnlocked) { this.clear(); this.onUnlock?.(); } });
    document.addEventListener('pointerlockerror', () => { this.canLock = false; });
    addEventListener('gamepadconnected', () => { this.usingPad = true; });
  }
  /** Pointer lock can be refused (sandboxed frames, browsers without it); free-mouse look then takes over. */
  lock() { if (this.locked || this.usingTouch) return; try { const p = this.el.requestPointerLock?.(); if (!p && !this.el.requestPointerLock) this.canLock = false; p?.catch?.((e) => { if ((e?.name !== 'AbortError' && e?.name !== 'SecurityError' && e?.name !== 'NotAllowedError') || /sandbox|permission/i.test(e?.message || '')) this.canLock = false; else if (e.name !== 'AbortError') { this.lockFails = (this.lockFails || 0) + 1; if (this.lockFails > 2) this.canLock = false; } }); } catch { this.canLock = false; } }
  unlock() { this.keepUnlocked = true; if (document.pointerLockElement) document.exitPointerLock(); setTimeout(() => { this.keepUnlocked = false; }, 200); }
  clear() { this.held.clear(); this.hit.clear(); this.dx = this.dy = 0; }

  /** A page in a frame may be refused gamepads, and the browser then throws on every call. */
  gamepad() { if (this.noPad) return null; try { return [...(navigator.getGamepads?.() || [])].find(Boolean) || null; } catch { this.noPad = true; return null; } }
  poll() {
    // without pointer lock the cursor runs out of screen, so the edges keep turning
    if (this.canLock === false && this.enabled && !this.usingTouch && !this.usingPad && !G.menu) { const k = (v = 0) => Math.sign(v) * Math.max(0, Math.abs(v) - 0.82) * 46; /* no mouse seen yet counts as the middle */ this.dx += k(this.ex); this.dy += k(this.ey) * 0.4; }
    const p = this.gamepad(); if (!p) return; const dz = (v) => (Math.abs(v) < 0.16 ? 0 : (v - Math.sign(v) * 0.16) / 0.84), g = this.pad;
    g.lx = dz(p.axes[0] || 0); g.ly = dz(p.axes[1] || 0); g.rx = dz(p.axes[2] || 0); g.ry = dz(p.axes[3] || 0); g.lt = p.buttons[6]?.value || 0; g.rt = p.buttons[7]?.value || 0; if (Math.abs(g.lx) + Math.abs(g.ly) + Math.abs(g.rx) + g.lt + g.rt > 0.3) { this.usingPad = true; this.usingTouch = false; }
    const car = this.driving && !G.menu, map = car ? (G.player?.veh?.flies ? PAD_FLY : PAD_CAR) : PAD; p.buttons.forEach((b, i) => { const on = i === 6 || i === 7 ? b.value > 0.4 : b.pressed, was = this.padWas[i]; if (on && !was) { const a = i === 6 ? (car ? null : 'aim') : i === 7 ? (car ? null : 'fire') : map[i]; this.padWas[i] = a || '-'; if (a) this.press(a); if (i === 0) this.press('confirm'); this.usingPad = true; this.usingTouch = false; } else if (!on && was) { if (was !== '-') this.release(was); if (i === 0) this.release('confirm'); this.padWas[i] = null; } });
  }
  down(a) { return this.held.has(a); }
  pressed(a) { return this.hit.has(a); }
  released(a) { return this.up.has(a); }
  /** Consume a press so nothing else reacts to it this frame. */
  take(a) { return this.hit.delete(a); }
  /** Behind a wheel or under a wing the arrow keys steer; on foot they look around. */
  get arrows() { return (this.driving || this.sail) && !G.menu; }
  get moveX() { const k = this.arrows; return clamp((this.down('right') || (k && this.down('lookRight')) ? 1 : 0) - (this.down('left') || (k && this.down('lookLeft')) ? 1 : 0) + this.pad.lx + this.touch.mx, -1, 1); }
  get moveY() { const k = this.arrows; return clamp((this.down('up') || (k && this.down('lookUp')) ? 1 : 0) - (this.down('down') || (k && this.down('lookDown')) ? 1 : 0) - this.pad.ly - this.touch.my, -1, 1); }
  /** Camera movement in radians for this frame. */
  look(dt) {
    const s = 0.0023 * G.settings.sens, k = 2.6 * dt * G.settings.sens, on = this.arrows ? 0 : 1, ax = (this.down('lookRight') ? on : 0) - (this.down('lookLeft') ? on : 0), ay = (this.down('lookDown') ? on : 0) - (this.down('lookUp') ? on : 0), cv = (v) => v * Math.abs(v);
    const x = this.dx * s + cv(this.pad.rx) * k * 1.3 + ax * k * 0.8 + this.touch.lx, y = this.dy * s + cv(this.pad.ry) * k + ay * k * 0.55 + this.touch.ly; this.touch.lx = this.touch.ly = 0; this.lastLook = Math.abs(x) + Math.abs(y) > 0.0008 ? 0 : this.lastLook + dt; return { x, y: G.settings.invertY ? -y : y };
  }
  endFrame() { this.hit.clear(); this.up.clear(); this.dx = this.dy = 0; this.scroll = 0; this.any = false; }
}
