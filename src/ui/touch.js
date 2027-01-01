import { G } from '../core/ctx.js';
import { el } from './hud.js';
import { icon } from './icons.js';

/** Keep getting a finger's moves after it slides off the button. Not worth losing the press over when a browser says no. */
const hold = (e, id) => { try { e.setPointerCapture(id); } catch { /* the finger has already gone */ } };

/** On-screen controls for phones and tablets. They appear with the first touch. */
export class Touch {
  constructor(root) {
    this.root = el('div', 'pads', '', root); const I = G.input, R = this.root; R.addEventListener('touchstart', (e) => { if (e.cancelable) e.preventDefault(); }, { passive: false }); this.look = el('div', '', '', R); this.look.style.cssText = 'inset:0;left:34%'; this.stick = el('div', 'stick', '<i></i>', R); this.nub = this.stick.firstChild; this.btns = {}; let id = null, ox = 0, oy = 0;
    const st = (e) => { const r = this.stick.getBoundingClientRect(), k = r.width / 2; if (!k) return; let x = (e.clientX - r.left - k) / k, y = (e.clientY - r.top - k) / k; const L = Math.hypot(x, y); if (L > 1) { x /= L; y /= L; } this.nub.style.transform = `translate(${x * k * 0.6}px, ${y * k * 0.6}px)`; I.touch.mx = Math.abs(x) < 0.14 ? 0 : x; I.touch.my = Math.abs(y) < 0.14 ? 0 : y; const run = L > 0.93 && y < -0.35 && !G.player.veh; if (run) I.press('sprint'); else if (!G.player.veh) I.release('sprint'); }, off = (e) => { if (e.pointerId !== this.sid) return; this.sid = null; I.touch.mx = I.touch.my = 0; I.release('sprint'); this.nub.style.transform = ''; };
    this.stick.addEventListener('pointerdown', (e) => { this.sid = e.pointerId; hold(this.stick, e.pointerId); st(e); }); this.stick.addEventListener('pointermove', (e) => { if (e.pointerId === this.sid) st(e); }); this.stick.addEventListener('pointerup', off); this.stick.addEventListener('pointercancel', off);
    const L = this.look; L.addEventListener('pointerdown', (e) => { const k = this.ask(e); if (k) { I.usingTouch = true; I.press(k); const up = () => { I.release(k); L.removeEventListener('pointerup', up); L.removeEventListener('pointercancel', up); }; L.addEventListener('pointerup', up); L.addEventListener('pointercancel', up); hold(L, e.pointerId); return; } id = e.pointerId; ox = e.clientX; oy = e.clientY; hold(L, id); }); L.addEventListener('pointermove', (e) => { if (e.pointerId !== id) return; const k = 0.0052 * G.settings.sens; I.touch.lx += (e.clientX - ox) * k; I.touch.ly += (e.clientY - oy) * k; ox = e.clientX; oy = e.clientY; }); const lo = (e) => { if (e.pointerId === id) id = null; }; L.addEventListener('pointerup', lo); L.addEventListener('pointercancel', lo);
    const b = (n, label, css, act, o = {}) => { const e = el('button', 'b' + (o.big ? ' big' : ''), label, R); e.style.cssText = css; e.addEventListener('pointerdown', (ev) => { ev.preventDefault(); hold(e, ev.pointerId); e.classList.add('dn'); I.usingTouch = true; if (o.tap) o.tap(); else I.press(act()); navigator.vibrate?.(8); }); const up = () => { e.classList.remove('dn'); if (!o.tap) for (const a of o.all || [act()]) I.release(a); }; e.addEventListener('pointerup', up); e.addEventListener('pointercancel', up); this.btns[n] = e; }, car = () => !!G.player.veh, heli = () => !!G.player.veh?.flies;
    const armed = () => { const g = G.player.gun; return g.hold && !g.melee && !g.thrown; };
    b('fire', 'Fire', 'right:2.4rem;bottom:11.4rem', () => (heli() ? 'jump' : car() ? 'up' : 'fire'), { big: true, all: ['up', 'fire', 'jump'] }); b('aim', 'Aim', 'right:10rem;bottom:9.2rem', () => (heli() ? 'sprint' : car() ? 'down' : 'aim'), { all: ['down', 'aim', 'sprint'] }); b('jump', 'Jump', 'right:3rem;bottom:5.4rem', () => 'jump'); b('enter', 'Get in', 'right:9.4rem;bottom:3.4rem', () => 'enter'); b('use', 'Use', 'right:15.4rem;bottom:5.6rem', () => 'use'); b('gun', 'Weapon', 'right:10.4rem;bottom:15.2rem', null, { tap: () => (car() ? I.press('camera') : G.player.cycle(1)) }); b('radio', 'Radio', 'right:3.6rem;bottom:19rem', () => (car() ? 'radio' : armed() ? 'reload' : 'crouch'), { all: ['radio', 'reload', 'crouch'] }); b('lamp', 'Lights', 'right:16rem;bottom:12.2rem', () => 'lights'); b('menu', icon('Menu'), 'right:1.6rem;top:1.2rem;width:3.9rem;height:3.4rem;border-radius:1.2rem', () => 'pause'); b('map', '', 'left:1.4rem;top:1.2rem;width:10.8rem;height:10.8rem;opacity:0', () => 'map');
    /** Which buttons there are, and what they say, depends on what he is doing. */
    this.names = () => {
      const P = G.player, v = P.veh, s = v?.spec; if (P.trip) { const [jump, enter] = P.trip.touch || []; return { jump, enter }; } if (P.state === 'glide') return { jump: 'Let go' }; if (!v) return { fire: P.gun.melee ? 'Hit' : P.gun.thrown ? 'Throw' : 'Fire', aim: armed() ? 'Aim' : '', jump: 'Jump', enter: 'Get in', use: 'Use', gun: 'Weapon', radio: armed() ? 'Reload' : 'Creep' };
      const all = { enter: 'Get out', use: s.jingle ? 'Tune' : 'Horn', gun: 'Camera', radio: 'Radio' }; if (v.flies) return { ...all, fire: 'Climb', aim: 'Sink', use: '', lamp: v.kind === 'plane' ? 'Smoke' : '' }; const wet = v.kind === 'boat' || v.kind === 'hover'; return { ...all, fire: 'Gas', aim: 'Brake', jump: wet ? '' : 'Drift', lamp: wet ? '' : s.siren ? 'Siren' : 'Lights' };
    };
    addEventListener('touchstart', () => { this.set(true); if (G.cutscene && !G.menu) { I.press('skip'); setTimeout(() => I.release('skip'), 60); } }, { passive: true }); addEventListener('keydown', () => this.set(false));
  }
  set(on) { if (on === this.on) return; this.on = on; G.input.usingTouch = on; document.body.classList.toggle('touch', on); if (!on) { G.input.touch.mx = G.input.touch.my = 0; } }
  update() {
    const show = this.on && !G.menu && !G.cutscene && G.started; if (show !== this.vis) { this.vis = show; this.root.classList.toggle('on', !!show); } if (!show) return;
    const L = this.names(); for (const k in this.btns) { if (k === 'menu' || k === 'map') continue; const e = this.btns[k], s = L[k] || '', w = s === 'Weapon' ? s + G.player.weapon : s; if (e.word === w) continue; e.word = w; e.style.display = s ? '' : 'none'; if (s) { e.innerHTML = icon(s, G.player.weapon) || s; e.dataset.w = s; } }
  }
  /** Tapping a prompt does what it says, so nobody has to hunt for the right button. */
  ask(e) {
    const A = G.ui.ask; if (!A.classList.contains('on')) return null; const r = A.getBoundingClientRect(); if (e.clientX < r.left - 20 || e.clientX > r.right + 20 || e.clientY < r.top - 18 || e.clientY > r.bottom + 18) return null;
    let k = null; for (const q of A.querySelectorAll('kbd[data-k]')) if (!k || q.getBoundingClientRect().left - 12 <= e.clientX) k = q.dataset.k; return k;
  }
}
