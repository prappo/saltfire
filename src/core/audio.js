import { G, bus } from './ctx.js';
import { clamp, damp, lerp, pick, rand, smooth } from './util.js';
import { U } from '../gfx/materials.js';
import { heightAt, isTown, roadDist } from '../world/terrain.js';
import { VOLCANO } from '../world/layout.js';
import { Bank } from './bank.js';

/**
 * The sound of the island. Engines, weather, water, animals and things that
 * break are recordings from the real world (src/assets/sounds, who made them is
 * in CREDITS.md). Menus, magic and the toy weapons are made with oscillators.
 * A loop only runs while it can be heard, and everything stops with the game.
 */

/** An engine is a few recordings made at different speeds. `tune` above 1 makes it sound bigger, below 1 smaller; `name*0.6` does it for one recording. `far` is all that is left of it down the road. */
const MOTORS = {
  small: { idle: 950, red: 6600, vol: 0.85, tune: 0.92, L: ['vwb1', 'hon1', 'hon3', 'hon7'], far: 'hon1' },
  four: { idle: 850, red: 6400, vol: 0.9, tune: 1.06, L: ['vwb1', 'hon1', 'hon3', 'hon7'], far: 'hon1' },
  six: { idle: 850, red: 7600, vol: 0.95, tune: 1, L: ['hon0', 'hon1', 'hon2', 'hon3', 'hon7'], far: 'hon2' },
  eight: { idle: 720, red: 6000, vol: 1.1, tune: 1, L: ['mas0', 'mas1', 'mas2'], far: 'mas1' },
  twelve: { idle: 1000, red: 8600, vol: 1, tune: 1, L: ['mas0', 'mas1', 'mas2', 'fer2'], far: 'mas2' },
  diesel: { idle: 640, red: 3000, vol: 1, tune: 1, L: ['die0', 'die1', 'die2'], far: 'die1' },
  bike: { idle: 1300, red: 11500, vol: 0.9, tune: 1.3, L: ['pol0', 'pol1', 'hon3', 'pul1'], far: 'pol1' },
  prop: { idle: 700, red: 2550, vol: 1.1, tune: 1, L: ['vwb1*0.64', 'pro1'], far: 'pro1' },
  jet: { idle: 1500, red: 4400, vol: 0.9, tune: 2.6, L: ['jet1'], far: 'jet1' },
  fan: { idle: 900, red: 3000, vol: 0.9, tune: 0.9, L: ['vwb1*0.8', 'pro1'], far: 'pro1' },
  ski: { idle: 1500, red: 7400, vol: 0.8, tune: 0.75, L: ['pol1', 'pul1'], far: 'pul1' },
  boat: { idle: 700, red: 4600, vol: 1.05, tune: 1.1, L: ['mas0', 'boa1', 'mas2'], far: 'boa1' },
};
/** What the game asks for: [recordings to choose from, volume, how much the pitch wanders, echo, how far it carries]. */
const SHOTS = {
  door: [['door1', 'door2'], 0.8, 0.05], glass: [['glass1', 'glass2', 'glass3'], 0.75, 0.08, 0.15], splash: [['splash1', 'splash2', 'splash3'], 0.9, 0.12, 0, 11], dive: [['dive'], 0.9, 0.06, 0, 11], thud: [['bump1', 'bump2'], 0.8, 0.14], clang: [['clang1', 'clang2', 'clang3'], 0.8, 0.1, 0.25],
  hook: [['clang3'], 0.8, 0.06, 0.1], land: [['land'], 0.8, 0.08], thunder: [['thunder1', 'thunder2', 'thunder3'], 1.5, 0.1], steam: [['steam'], 0.7, 0.1, 0, 12], gull: [['gull1', 'gull2', 'gull3', 'gull4', 'gull5'], 0.5, 0.07, 0.1, 14], boing: [['boing'], 0.9, 0.05], quack: [['duck1', 'duck2'], 0.8, 0.06, 0.1],
  bark: [['bark1', 'bark2', 'bark3'], 0.9, 0.05, 0.12], meow: [['meow1', 'meow2', 'meow3'], 0.7, 0.05], purr: [['purr'], 0.9, 0.04], rocket: [['rocket1', 'rocket2'], 0.6, 0.1, 0, 30], bang: [['bang1', 'bang2', 'bang3'], 1, 0.12, 0, 10], swing: [['swish'], 0.6, 0.12], ship: [['ship'], 1, 0.02, 0.2, 60], rooster: [['rooster'], 0.7, 0.05, 0.2, 14],
};
const TOYS = {
  pistol: { v: 0.55, lp: 5200, d: 0.12, sub: 150, tail: 0.35 }, smg: { v: 0.42, lp: 6400, d: 0.08, sub: 175, tail: 0.22 }, shotgun: { v: 0.8, lp: 3000, d: 0.24, sub: 85, tail: 0.6 }, rifle: { v: 0.6, lp: 7200, d: 0.11, sub: 125, tail: 0.5 }, launcher: { v: 0.7, lp: 1300, d: 0.4, sub: 70, tail: 0.5 },
};
/** Places with a sound of their own: [recording, x, y, z, how far it carries, volume, when]. */
const SPOTS = [
  ['kids', -18, 5, 96, 26, 0.5, 'day'], ['kids', -194, 4, 588, 26, 0.45, 'day'], ['kids', 138, 12, 602, 24, 0.35, 'day'], ['market', -180, 5, 330, 26, 0.5, 'day'], ['market', -60, 5, 590, 34, 0.3, 'day'], ['stream', -1, 5, 180, 9, 0.6, ''], ['boil', -486, 4, -322, 13, 0.8, ''], ['vent', 366, 22, -352, 34, 0.5, ''], ['boil', -440, 2, -692, 12, 0.45, ''],
  ['frogs', -575, 2, -372, 60, 0.4, 'night'], ['frogs', -352, 14, -230, 60, 0.3, 'night'], ['shore', -924, 3, 236, 50, 0.6, ''], ['shore', -866, 2, 302, 40, 0.5, ''], ['shore', -43, 0, 712, 40, 0.4, ''],
];
/** How loud the groups are against each other. */
const MIX = { sfx: 1.28, amb: 1.05, vox: 2.2 };
const GEARS = [0.2, 0.36, 0.54, 0.76, 1.02];
const APPLE = typeof navigator !== 'undefined' && navigator.maxTouchPoints > 1 && /iPhone|iPad|iPod|Macintosh/.test(navigator.userAgent);
const set = (p, v, t, k) => p.setTargetAtTime(v, t, k);

/** A recording that goes on and on. The nodes exist only while there is something to hear. */
class Loop {
  constructor(a, name, out, o = {}) { this.a = a; this.name = name; this.out = out; this.o = o; this.n = null; this.vol = 0; }
  /** Volume, speed, tone (a frequency) and left-right position. Small changes are left out: each costs work. */
  set(v, r = 1, f = 0, pan = 0) {
    v = v > 0.0015 ? v : 0; this.vol = v; const x = this.a.ctx, t = x.currentTime; if (!this.n && (!v || !this.make(r, f, pan))) return; const n = this.n;
    if (Math.abs(v - n.v) > n.v * 0.02 || !v !== !n.v) { set(n.g.gain, v, t, this.o.k || 0.07); n.v = v; } if (!v) { n.rest ||= t; if (t - n.rest > 1.2) this.end(); return; } n.rest = 0;
    if (Math.abs(r - n.r) > 0.006) { for (const s of n.s) set(s.playbackRate, r, t, 0.05); n.r = r; } if (n.f && f && Math.abs(f - n.fv) > n.fv * 0.03) { set(n.f.frequency, f, t, 0.06); n.fv = f; } if (n.p && Math.abs(pan - n.pan) > 0.03) { set(n.p.pan, pan, t, 0.08); n.pan = pan; }
  }
  make(r, f, pan) {
    const o = this.o, x = this.a.ctx, c = this.a.bank.get(this.name); if (!c?.loop) return false; const g = x.createGain(); g.gain.value = 0; let head = g, fl = null, p = null; if (o.type) { fl = x.createBiquadFilter(); fl.type = o.type; fl.frequency.value = f || o.f || 1000; fl.Q.value = o.q ?? 0.7; fl.connect(g); head = fl; }
    if (o.pan) { p = x.createStereoPanner(); p.pan.value = pan; g.connect(p); p.connect(this.out); } else g.connect(this.out); const len = c.loop[1] - c.loop[0], s = [];
    for (const side of o.wide ? [-0.75, 0.75] : [0]) { const b = x.createBufferSource(); b.buffer = c.buf; b.loop = true; b.loopStart = c.loop[0]; b.loopEnd = c.loop[1]; b.playbackRate.value = r; if (side) { const q = x.createStereoPanner(); q.pan.value = side; b.connect(q); q.connect(head); } else b.connect(head); b.start(0, c.loop[0] + (o.zero ? 0 : ((side > 0 ? 0.5 : 0) + Math.random() * 0.4) * len)); s.push(b); }
    this.n = { g, f: fl, p, s, v: 0, r, fv: f || o.f || 1000, pan, rest: 0 }; return true;
  }
  end() { const n = this.n; if (!n) return; this.n = null; for (const s of n.s) { try { s.stop(); s.disconnect(); } catch { /* gone already */ } } (n.p || n.g).disconnect(); }
  /** Another recording in the same place. */
  swap(name) { if (name !== this.name) { this.end(); this.name = name; } }
}

/** One engine: the two recordings nearest to its speed, blended and bent until they fit. */
class Motor {
  constructor(a, kind, near) {
    const x = a.ctx, M = (this.M = MOTORS[kind] || MOTORS.four); this.a = a; this.near = near; this.f = x.createBiquadFilter(); this.f.type = 'lowpass'; this.f.frequency.value = 2000; this.g = x.createGain(); this.g.gain.value = 0; this.p = x.createStereoPanner(); this.f.connect(this.g); this.g.connect(this.p); this.p.connect(a.sfx);
    const have = (near ? M.L : [M.far]).map((q) => { const [n, k] = q.split('*'); return [n, a.bank.get(n), +k || 1]; }).filter((q) => q[1]); this.L = have.map(([n, c, k]) => ({ l: new Loop(a, n, this.f, { k: 0.04 }), rpm: (c.rpm || 1700) * M.tune * k })).sort((p, q) => p.rpm - q.rpm); this.early = !a.bank.done && have.length < (near ? M.L.length : 1); this.last = {};
  }
  set(rpm, vol, cut, pan, t) {
    const L = this.L, q = Math.log(rpm), n = L.length; let i = 0; while (i < n - 1 && rpm > L[i + 1].rpm) i++; const j = Math.min(i + 1, n - 1), a = L[i], b = L[j], k = n > 1 && a !== b ? smooth(0.12, 0.88, (q - Math.log(a.rpm)) / (Math.log(b.rpm) - Math.log(a.rpm))) : 0;
    L.forEach((e, m) => e.l.set(m === i ? Math.cos((k * Math.PI) / 2) : m === j ? Math.sin((k * Math.PI) / 2) : 0, rpm / e.rpm)); const o = this.last, near = (p, v, w) => Math.abs((o[p] ?? 1e9) - v) > w && ((o[p] = v), true);
    if (near('v', vol, vol * 0.02 + 0.0005)) set(this.g.gain, vol, t, 0.05); if (near('c', cut, cut * 0.03)) set(this.f.frequency, cut, t, 0.05); if (near('p', pan, 0.03)) set(this.p.pan, pan, t, 0.08);
  }
  end() { set(this.g.gain, 0, this.a.ctx.currentTime, 0.08); setTimeout(() => { for (const e of this.L) e.l.end(); this.p.disconnect(); }, 500); }
}

export class Audio {
  constructor() {
    this.ctx = null; this.live = 0; this.eng = new Map(); this.duckT = 0; this.gull = 3; this.horn = 60; this.crow = 8; this.cd = {}; this.tt = 0; this.last = 0;
    bus.on('crash', (e) => this.crash(e)); bus.on('explosion', (e) => this.boom(e)); bus.on('scrape', (e) => this.scrape(e)); bus.on('hitmark', (e) => this.ui(e.head ? 'head' : 'hit')); bus.on('splash', (e) => this.at(e.k > 0.75 ? 'dive' : 'splash', e, 0.4 + e.k * 0.5)); bus.on('propBreak', (e) => { const m = e.it?.mass || 20; this.at(m > 60 ? 'clang' : 'thud', e.it, clamp(0.3 + m / 160)); }); bus.on('heat', (e) => this.ctx && this.ui(e.level > e.was ? 'heat' : 'clear'));
    bus.on('entered', (v) => { this.crank = { v, t: v.kind === 'bike' ? 0.45 : 0.8 }; });
  }

  /** Must be called from a tap, click or key; browsers keep quiet until then. Safe to call every time. */
  start(ctx) {
    this.last = performance.now(); if (this.ctx) { if (this.ctx.state !== 'running' && !this.parked) this.wake(); return; } this.offline = !!ctx; // a test may bring its own context and render into a file
    const C = window.AudioContext || window.webkitAudioContext; if (!ctx && !C) return; try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch { /* only Safari has it */ } try { this.ctx = ctx || new C({ latencyHint: 'interactive' }); } catch { return; } const x = this.ctx; if (!ctx) { this.unmute(); this.wake(); }
    const g = (v, to) => { const n = x.createGain(); n.gain.value = v; if (to) n.connect(to); return n; };
    const comp = x.createDynamicsCompressor(); comp.threshold.value = -13; comp.knee.value = 12; comp.ratio.value = 6; comp.attack.value = 0.003; comp.release.value = 0.18; const trim = g(0.92, x.destination); comp.connect(trim);
    this.master = g(0, comp); this.lp = x.createBiquadFilter(); this.lp.type = 'lowpass'; this.lp.frequency.value = 20000; this.lp.connect(this.master); this.sfx = g(MIX.sfx, this.lp); this.amb = g(MIX.amb, this.lp); this.vox = g(MIX.vox, this.master); this.mus = g(0.6, this.master); this.uiBus = g(0.7, this.master);
    this.white = this.noise(2.2, 0); this.brown = this.noise(3.1, 1); this.pink = this.noise(2.7, 2);
    const ir = x.createBuffer(2, x.sampleRate * 1.5, x.sampleRate); for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); let l = 0; for (let i = 0; i < d.length; i++) { const t = i / x.sampleRate, k = Math.exp(-t * 3.7) * (t < 0.012 ? t / 0.012 : 1); l += (Math.random() * 2 - 1 - l) * lerp(0.7, 0.14, clamp(t)); d[i] = l * k; } for (const [t, a] of [[0.061, 0.5], [0.113, 0.4], [0.19, 0.3], [0.27, 0.2]]) { const i = Math.floor((t + c * 0.007) * x.sampleRate); for (let j = 0; j < 90; j++) d[i + j] += (Math.random() * 2 - 1) * a * (1 - j / 90); } }
    // one echo for the world and one that all of the music shares: an echo is the dearest thing to compute here
    const verb = (v, to) => { const n = x.createConvolver(); n.buffer = ir; n.connect(g(v, to)); return g(1, n); }; this.send = verb(0.55, this.lp); this.hall = verb(0.7, this.mus);
    this.bank = new Bank(x); const L = (n, o, out = this.amb) => new Loop(this, n, out, o);
    this.L = { skid: L('skid', { type: 'lowpass', f: 5000 }, this.sfx), slide: L('scrub', { type: 'lowpass', f: 2600 }, this.sfx), road: L('cabin', { type: 'lowpass', f: 400 }, this.sfx), wind: L('wind', { type: 'lowpass', f: 900, wide: 1 }, this.sfx), rain: L('rain', { wide: 1, k: 0.6 }), roof: L('rainin', { wide: 1, k: 0.4 }), city: L('city', { type: 'lowpass', f: 1500, wide: 1, k: 0.6 }), sea: L('sea', { wide: 1, k: 0.5 }), birds: L('birds', { wide: 1, k: 0.8 }), bugs: L('bugs', { wide: 1, k: 0.8 }), lava: L('growl', { wide: 1, k: 0.4 }), quake: L('quake', { k: 0.3 }), fire: L('fire', {}, this.sfx), burner: L('burner', { k: 0.05 }, this.sfx), wash: L('wash', { type: 'lowpass', f: 1500, wide: 1 }, this.sfx), rotor: L('rotor', { type: 'lowpass', f: 3000, pan: 1 }, this.sfx), under: L('under', { wide: 1, k: 0.3 }, this.uiBus) };
    this.sirens = [0, 1].map(() => L('siren', { type: 'lowpass', f: 2400, pan: 1 }, this.sfx)); this.horns = [0, 1, 2].map(() => L('horn', { pan: 1, k: 0.012, zero: 1 }, this.sfx)); this.spots = new Map(); for (const q of SPOTS) if (!this.spots.has(q[0])) this.spots.set(q[0], L(q[0], { pan: 1, k: 0.4 })); this.volume();
  }
  /** iPads silence web sound with the ring switch, unless something counts as media. New ones can be told so, older ones need a silent tune. */
  unmute() { if (!APPLE || navigator.audioSession) return; try { const n = 800, b = new Uint8Array(44 + n), d = new DataView(b.buffer), w = (o, s) => [...s].forEach((c, i) => { b[o + i] = c.charCodeAt(0); }); w(0, 'RIFF'); d.setUint32(4, 36 + n, true); w(8, 'WAVEfmt '); d.setUint32(16, 16, true); d.setUint16(20, 1, true); d.setUint16(22, 1, true); d.setUint32(24, 8000, true); d.setUint32(28, 8000, true); d.setUint16(32, 1, true); d.setUint16(34, 8, true); w(36, 'data'); d.setUint32(40, n, true); b.fill(128, 44); const e = (this.tune = document.createElement('audio')); e.loop = true; e.setAttribute('playsinline', ''); e.src = URL.createObjectURL(new Blob([b], { type: 'audio/wav' })); e.play()?.catch?.(() => {}); } catch { /* then the switch decides */ } }
  wake() { try { this.ctx.resume?.()?.catch?.(() => {}); this.tune?.play?.()?.catch?.(() => {}); } catch { /* closed */ } }
  volume() { if (!this.ctx) return; const s = G.settings; set(this.master.gain, this.muted ? 0 : s.volume * s.volume * 1.15, this.ctx.currentTime, 0.05); }
  /** Silence the world while the pause screen is up; menu clicks still come through. A moment later the machine stops altogether. */
  quiet(on) { this.hush = on; if (!this.ctx) return; if (!on) { this.wake(); this.mv = -1; } const t = this.ctx.currentTime; for (const k in MIX) set(this[k].gain, on ? 0 : MIX[k], t, 0.08); if (on) set(this.mus.gain, 0, t, 0.12); this.last = performance.now(); }
  /** Another window is in front, or nobody is there. */
  sleep(on) { this.parked = on; const x = this.ctx; if (!x) return; if (!on) { this.last = performance.now(); this.wake(); return; } try { x.suspend()?.catch?.(() => {}); this.tune?.pause?.(); } catch { /* closed */ } }
  noise(sec, kind) {
    const x = this.ctx, b = x.createBuffer(1, Math.floor(x.sampleRate * sec), x.sampleRate), d = b.getChannelData(0); let l = 0, p0 = 0, p1 = 0, p2 = 0; for (let i = 0; i < d.length; i++) { const w = Math.random() * 2 - 1; if (kind === 0) d[i] = w; else if (kind === 1) { l = (l + 0.02 * w) / 1.02; d[i] = l * 3.4; } else { p0 = 0.99765 * p0 + w * 0.099046; p1 = 0.963 * p1 + w * 0.2965164; p2 = 0.57 * p2 + w * 1.0526913; d[i] = (p0 + p1 + p2 + w * 0.1848) * 0.16; } }
    const f = Math.floor(x.sampleRate * 0.05); for (let i = 0; i < f; i++) { const k = i / f; d[i] = d[i] * k + d[d.length - f + i] * (1 - k); } return b;
  }

  /* ---------------------------------------------------------------- building blocks */

  /** Left or right of the listener, -1 to 1. */
  pan(dx, dz, d) { const y = G.cam?.yaw || 0; return clamp((dx * -Math.cos(y) + dz * Math.sin(y)) / (d + 4), -1, 1) * 0.8; }
  /** A volume, distance filter and pan for a sound in the world; null when it is out of earshot. */
  place(pos, vol = 1, ref = 10, out = this.sfx) {
    const x = this.ctx; if (!x || this.live > 46 || (x.state !== 'running' && !this.offline)) return null; let g = vol, pan = 0, lp = 20000; if (pos) { const c = G.camera.position, dx = (pos.x ?? pos[0]) - c.x, dy = (pos.y ?? c.y) - c.y, dz = (pos.z ?? pos[2]) - c.z, d = Math.hypot(dx, dy, dz); g *= 1 / (1 + Math.pow(d / ref, 1.7)); if (g < 0.004) return null; pan = this.pan(dx, dz, d); lp = 900 + 17000 * Math.exp(-d / 85); }
    const n = x.createGain(); n.gain.value = g; let last = n; if (lp < 15000) { const f = x.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = lp; last.connect(f); last = f; } if (Math.abs(pan) > 0.04) { const p = x.createStereoPanner(); p.pan.value = pan; last.connect(p); last = p; } last.connect(out); n.g = g; return n;
  }
  hold(src, t0, dur) { this.live++; src.onended = () => { this.live--; try { src.disconnect(); } catch { /* already gone */ } }; src.start(t0); src.stop(t0 + dur + 0.02); }
  echo(g, n, k) { const q = this.ctx.createGain(); q.gain.value = k * (n.g ?? 1); g.connect(q); q.connect(this.send); }
  /** Play a recording once. v volume, r speed, t delay, from and dur a part of it, a fade in, send echo. False when it is not there. */
  clip(name, n, o = {}) {
    const c = this.bank?.get(name); if (!c || !n) return false; const x = this.ctx, t = x.currentTime + (o.t || 0), s = x.createBufferSource(), g = x.createGain(), v = o.v ?? 1, r = o.r || 1, from = c.from + (o.from || 0), left = Math.max(0.02, c.len - (o.from || 0)), dur = Math.min(o.dur ?? 1e9, left); s.buffer = c.buf; s.playbackRate.value = r;
    if (o.a) { g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + o.a); } else g.gain.setValueAtTime(v, t); if (dur < left) { const e = t + dur / r, z = Math.min(o.z ?? 0.05, (dur / r) * 0.5); g.gain.setValueAtTime(v, e - z); g.gain.linearRampToValueAtTime(0, e); }
    s.connect(g); g.connect(n); if (o.send) this.echo(g, n, o.send); this.live++; s.onended = () => { this.live--; try { s.disconnect(); g.disconnect(); } catch { /* already gone */ } }; s.start(t, from, dur + 0.01); return s;
  }
  /** Filtered noise with a fast attack and exponential fall. */
  burst(o, t = 0, buf = this.white) {
    const x = this.ctx, n = o.to; if (!n) return; t += x.currentTime; const s = x.createBufferSource(), f = x.createBiquadFilter(), g = x.createGain(); s.buffer = buf; s.loop = true; s.loopStart = Math.random(); s.playbackRate.value = o.rate || 1; f.type = o.type || 'lowpass'; f.Q.value = o.q ?? 0.7; f.frequency.setValueAtTime(o.f, t); if (o.f1) f.frequency.exponentialRampToValueAtTime(Math.max(30, o.f1), t + o.d); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(o.v, t + (o.a || 0.002)); g.gain.exponentialRampToValueAtTime(0.0001, t + (o.a || 0.002) + o.d); s.connect(f); f.connect(g); g.connect(n); if (o.send) this.echo(g, n, o.send); this.hold(s, t, o.d + (o.a || 0.002));
  }
  tone(o, t = 0) {
    const x = this.ctx, n = o.to; if (!n) return; t += x.currentTime; const s = x.createOscillator(), g = x.createGain(); s.type = o.type || 'sine'; s.frequency.setValueAtTime(o.f, t); if (o.f1) s.frequency.exponentialRampToValueAtTime(Math.max(20, o.f1), t + (o.fd || o.d)); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(o.v, t + (o.a || 0.003)); g.gain.exponentialRampToValueAtTime(0.0001, t + (o.a || 0.003) + o.d); s.connect(g); g.connect(n); if (o.send) this.echo(g, n, o.send); this.hold(s, t, o.d + (o.a || 0.003));
  }
  /** Limit how often a noisy event may sound. */
  ok(k, gap) { const t = G.time; if (t < (this.cd[k] || 0)) return false; this.cd[k] = t + gap; return true; }

  /* ---------------------------------------------------------------- one-shots */

  at(name, pos, vol = 1, arg) {
    if (!this.ctx) return; const q = SHOTS[name], to = this.place(pos, vol, q?.[4] || 8); if (!to) return; const b = (o, t, buf) => this.burst({ to, ...o }, t, buf), n = (o, t) => this.tone({ to, ...o }, t), r = rand;
    if (q) { const k = 1 + rand(-1, 1) * q[2], w = name === 'boing' ? (arg || 1) * k : name === 'meow' && arg ? clamp(arg / 620, 0.75, 1.4) * k : k; if (this.clip(name === 'bark' && arg ? 'bark1' : pick(q[0]), to, { v: q[1], r: w, send: q[3] })) return; }
    switch (name) {
      case 'ignite': { const big = arg === 'diesel' || arg === 'boat' || arg === 'prop'; if (arg !== 'jet' && this.clip(big ? 'start2' : 'start1', to, { v: 0.9, r: arg === 'bike' ? 1.25 : arg === 'small' ? 1.08 : rand(0.97, 1.03) })) return; for (let i = 0; i < 5; i++) b({ f: 520 + i * 30, type: 'bandpass', q: 2, d: 0.06, v: 0.5 }, i * 0.075); b({ f: 260, d: 0.35, v: 0.8 }, 0.38, this.brown); break; }
      case 'jump': b({ f: 900, f1: 300, d: 0.1, v: 0.35 }); break; case 'grab': if (this.clip('grass1', to, { v: 0.5, r: 0.8 })) return; b({ f: 700, d: 0.07, v: 0.5 }); break; case 'land': case 'thud': n({ f: 120, f1: 47, d: 0.13, v: 0.85 }); b({ f: 600, f1: 200, d: 0.1, v: 0.65 }); break;
      case 'reload': { const T = arg || 1.4; b({ f: 2600, type: 'bandpass', q: 3, d: 0.04, v: 0.7 }, 0.1); b({ f: 1500, type: 'bandpass', q: 2, d: 0.06, v: 0.8 }, T * 0.48); b({ f: 3200, type: 'bandpass', q: 4, d: 0.03, v: 0.8 }, T * 0.82); b({ f: 2000, type: 'bandpass', q: 3, d: 0.05, v: 0.8 }, T * 0.9); break; }
      case 'dry': b({ f: 3000, type: 'bandpass', q: 5, d: 0.025, v: 0.8 }); break; case 'swing': b({ f: 500, f1: 1500, type: 'bandpass', q: 1.2, d: 0.16, a: 0.06, v: 0.6 }); break;
      case 'punch': if (this.clip('bump1', to, { v: 0.7, r: rand(1.2, 1.5) })) return; n({ f: 165, f1: 55, d: 0.11, v: 1 }); b({ f: 1300, f1: 300, d: 0.07, v: 1 }); break; case 'ting': n({ f: r(2300, 3900), f1: r(1500, 2300), d: 0.13, v: 0.22, type: 'triangle' }); b({ f: 5200, type: 'highpass', d: 0.03, v: 0.4 }); break;
      case 'whoosh': b({ f: 300, f1: 1700, type: 'bandpass', q: 0.8, d: 0.6, a: 0.25, v: 0.9 }, 0, this.pink); break; case 'steam': b({ f: 3600, type: 'highpass', d: 1.6, a: 0.12, v: 0.4 }); break; case 'splash': case 'dive': b({ f: 2400, f1: 420, d: 0.6, a: 0.012, v: 1 }, 0, this.pink); break;
      case 'boing': { const k = arg || 1; n({ f: 150 * k, f1: 400 * k, d: 0.24, v: 0.55, type: 'triangle' }); n({ f: 76 * k, f1: 190 * k, d: 0.3, v: 0.5 }); break; }
      case 'hum': { const f = 130.8 * 2 ** ((arg || 0) / 12); n({ f, d: 1.7, a: 0.16, v: 0.42, type: 'triangle', send: 0.7 }); n({ f: f * 1.006, d: 1.5, a: 0.2, v: 0.07, type: 'sawtooth', send: 0.5 }); n({ f: f * 2, d: 1.2, a: 0.2, v: 0.12, send: 0.6 }); n({ f: f / 2, d: 1.8, a: 0.14, v: 0.4 }); b({ f: f * 4, type: 'bandpass', q: 9, d: 1.2, a: 0.2, v: 0.12 }, 0, this.pink); break; }
      case 'click2': n({ f: 1500, f1: 900, d: 0.05, v: 0.3, type: 'triangle' }); break;
      default: b({ f: 1000, d: 0.05, v: 0.4 });
    }
  }
  ui(name) {
    if (!this.ctx) return; this.last = performance.now(); if (this.ctx.state !== 'running' && !this.parked) this.wake(); const to = this.uiBus, n = (o, t) => this.tone({ to, ...o }, t), b = (o, t, bf) => this.burst({ to, ...o }, t, bf), c = (k, v, o) => this.clip(k, to, { v, ...o }), seq = (L, d, o) => L.forEach((f, i) => n({ f, d: o?.d ?? 0.22, v: o?.v ?? 0.16, type: o?.type || 'triangle', send: 0.4 }, i * d)), snap = () => c('shutter', 0.6) || (b({ f: 3800, type: 'bandpass', q: 1.5, d: 0.03, v: 0.6 }), b({ f: 2400, type: 'bandpass', q: 1.5, d: 0.05, v: 0.5 }, 0.07));
    switch (name) {
      case 'hover': n({ f: 880, d: 0.03, v: 0.05, type: 'triangle' }); break; case 'click': b({ f: 2400, type: 'bandpass', q: 3, d: 0.025, v: 0.35 }); break; case 'select': seq([587, 880], 0.055, { d: 0.12, v: 0.13 }); break; case 'back': seq([660, 440], 0.055, { d: 0.12, v: 0.11 }); break; case 'equip': b({ f: 1700, type: 'bandpass', q: 3, d: 0.04, v: 0.4 }); b({ f: 2900, type: 'bandpass', q: 4, d: 0.03, v: 0.3 }, 0.06); break;
      case 'cash': c('coins', 0.55, { r: rand(0.95, 1.08) }); seq([1318, 1760], 0.06, { d: 0.18, v: 0.07 }); break; case 'pickup': seq([523, 784, 1046], 0.05, { d: 0.14, v: 0.12 }); break; case 'float': seq([523, 659, 784, 1046, 1318], 0.075, { d: 0.6, v: 0.11, type: 'sine' }); break;
      case 'hit': b({ f: 3400, type: 'bandpass', q: 2, d: 0.03, v: 0.35 }); break; case 'head': b({ f: 3400, type: 'bandpass', q: 2, d: 0.03, v: 0.4 }); n({ f: 1760, d: 0.09, v: 0.12, type: 'triangle' }); break; case 'tick': n({ f: 1100, d: 0.04, v: 0.12, type: 'square' }); break; case 'check': seq([784, 1175], 0.07, { d: 0.25, v: 0.15 }); break; case 'count': n({ f: 440, d: 0.16, v: 0.2, type: 'square' }); break; case 'go': n({ f: 880, d: 0.45, v: 0.2, type: 'square' }); break;
      case 'pass': { const t = [[261.6, 0], [329.6, 0], [392, 0], [523.3, 0.16], [659.3, 0.16], [784, 0.32], [1046.5, 0.48]]; for (const [f, d] of t) { n({ f, d: 1.5, a: 0.01, v: 0.1, type: 'sawtooth', send: 0.6 }, d); n({ f: f / 2, d: 1.2, v: 0.08, type: 'triangle' }, d); } n({ f: 65, f1: 50, d: 0.5, v: 0.5 }, 0.48); c('cheer', 0.45, { t: 0.35, a: 0.3 }); break; }
      case 'fail': for (const [f, d] of [[220, 0], [207.6, 0.22], [155.6, 0.5]]) { n({ f, d: 1.1, a: 0.02, v: 0.14, type: 'sawtooth', send: 0.6 }, d); n({ f: f / 2, d: 1.2, v: 0.12, type: 'triangle' }, d); } break;
      case 'heat': for (let i = 0; i < 2; i++) { n({ f: 392, d: 0.16, v: 0.1, type: 'sawtooth', send: 0.4 }, i * 0.2); n({ f: 415, d: 0.16, v: 0.1, type: 'sawtooth', send: 0.4 }, i * 0.2 + 0.1); } n({ f: 55, d: 0.8, v: 0.35, type: 'sawtooth' }); break; case 'clear': seq([392, 523, 659], 0.09, { d: 0.35, v: 0.1 }); break;
      case 'wiped': n({ f: 92, f1: 30, d: 2.4, a: 0.01, v: 0.6 }); b({ f: 700, f1: 60, d: 2.2, v: 0.5, send: 0.6 }, 0, this.brown); n({ f: 311, f1: 146, d: 2, v: 0.09, type: 'sawtooth', send: 0.7 }); break; case 'title': for (const [f, d] of [[110, 0], [164.8, 0.02], [220, 0.05], [329.6, 0.08], [493.9, 0.12]]) n({ f, d: 3.4, a: 0.04, v: 0.09, type: 'sawtooth', send: 0.8 }, d); n({ f: 41, d: 2.6, v: 0.5 }); break; case 'shutter': snap(); break;
      case 'discover': snap(); for (const [i, f] of [587, 880, 1175, 1480, 1760].entries()) { n({ f, d: 0.9, v: 0.1, type: 'triangle', send: 0.6 }, 0.16 + i * 0.085); n({ f: f / 2, d: 0.7, v: 0.05 }, 0.16 + i * 0.085); } n({ f: 293, d: 1.6, a: 0.03, v: 0.09, type: 'sawtooth', send: 0.6 }, 0.5); n({ f: 440, d: 1.6, a: 0.03, v: 0.07, type: 'sawtooth', send: 0.6 }, 0.5); break;
      case 'treasure': c('chest', 0.8); c('coins', 0.6, { t: 0.35 }); for (const [i, f] of [523, 659, 784, 1046, 1318, 1568, 2093].entries()) n({ f, d: 0.7, v: 0.09, type: 'triangle', send: 0.6 }, 0.12 + i * 0.07); break;
      case 'lift': if (c('lift', 0.8)) { n({ f: 988, d: 0.9, v: 0.1, send: 0.5 }, 1); break; } n({ f: 988, d: 0.9, v: 0.14, type: 'sine', send: 0.5 }); n({ f: 784, d: 1.1, v: 0.12, type: 'sine', send: 0.5 }, 0.22); n({ f: 58, f1: 84, d: 1.5, a: 0.3, v: 0.22, type: 'triangle' }, 0.1); break;
      case 'pop': if (!c('pop', 0.8)) n({ f: 320, f1: 980, d: 0.13, v: 0.24, type: 'sine' }); break; case 'whoosh': b({ f: 300, f1: 1700, type: 'bandpass', q: 0.8, d: 0.6, a: 0.25, v: 0.6 }, 0, this.pink); break;
      default: n({ f: 700, d: 0.05, v: 0.1 });
    }
  }
  /** The weapons are toys and sound like it. */
  shot(id, pos, mine) {
    const c = TOYS[id]; if (!this.ctx || !c) return; const to = this.place(pos, mine ? 0.9 : 1, mine ? 30 : 22); if (!to) return; const k = rand(0.94, 1.06), v = c.v;
    this.burst({ to, f: c.lp * k, f1: 380, d: c.d, a: 0.0008, v: v * 1.5, send: c.tail }); this.burst({ to, f: 1900 * k, type: 'bandpass', q: 0.9, d: c.d * 0.6, a: 0.0006, v: v * 1.2 }); this.tone({ to, f: c.sub * 1.7 * k, f1: c.sub * 0.45, d: c.d * 1.2, a: 0.001, v: v * 1.5 }); if (id === 'shotgun' && mine) { this.burst({ to, f: 1300, type: 'bandpass', q: 3, d: 0.05, v: 0.35 }, 0.32); this.burst({ to, f: 1900, type: 'bandpass', q: 3, d: 0.05, v: 0.35 }, 0.46); }
  }
  boom(e) {
    if (!this.ctx) return; const k = clamp(0.6 + (e.power ?? 1) * 0.5, 0.6, 1.6), to = this.place(e, 1.5 * k, 42); if (!to) return; this.duckT = 0.8; this.tone({ to, f: 96, f1: 24, d: 1.1, v: 1.3 });
    if (this.clip(pick(['boom1', 'boom2']), to, { v: 1.1, r: rand(0.85, 1.05) / Math.sqrt(k), send: 0.5 })) { this.clip(pick(['glass1', 'glass2']), to, { v: 0.25, t: 0.25, r: 0.9 }); return; }
    this.burst({ to, f: 2600, f1: 70, d: 1.5, a: 0.002, v: 1.5, send: 0.9 }); this.burst({ to, f: 420, f1: 45, d: 2.4, a: 0.01, v: 2, send: 0.4 }, 0, this.brown);
  }
  crash(e) {
    if (!this.ctx || !this.ok('crash' + (e.v?.id ?? ''), 0.11)) return; const k = clamp((e.dv - 1.5) / 17), to = this.place(e, 0.35 + k * 0.95, 15); if (!to) return; this.tone({ to, f: 120, f1: 42, d: 0.16 + 0.12 * k, v: 0.7 });
    if (this.clip(k > 0.4 ? pick(['crash1', 'crash2', 'crash3']) : pick(['bump1', 'bump2', 'bump3']), to, { v: 0.9, r: rand(0.88, 1.12), send: k * 0.3 })) { if (k > 0.55) this.clip(pick(SHOTS.glass[0]), to, { v: 0.5 * k, t: 0.05, r: rand(0.9, 1.1) }); return; }
    this.burst({ to, f: 700 + 2600 * k, f1: 180, d: 0.16 + 0.4 * k, v: 1.1, send: k * 0.4 }); for (const f of [233, 371, 590, 911, 1433]) this.tone({ to, f: f * rand(0.9, 1.12), d: rand(0.08, 0.2 + 0.4 * k), v: 0.13 * k + 0.02, type: 'triangle' });
  }
  scrape(e) { if (!this.ctx || !this.ok('scrape', 0.085)) return; const to = this.place(e, clamp(e.v / 22) * 0.6, 9); if (to && !this.clip('scrape', to, { v: 0.8, from: rand(0, 2.2), dur: 0.2, a: 0.04, z: 0.08, r: rand(0.9, 1.2) })) this.burst({ to, f: rand(1700, 3300), type: 'bandpass', q: 2.4, d: 0.12, a: 0.02, v: 0.8 }); }
  /** A footstep: stone in town and on roads, wood over water, crunching sand and gravel on the shore, grass everywhere else. */
  step(pos, sp, wet) {
    const own = pos === G.player?.pos; if (!this.ctx || !this.ok('step' + (own ? 'P' : ''), 0.12)) return; const to = this.place(pos, 0.2 + sp * 0.035, 5); if (!to) return; const h = heightAt(pos.x, pos.z), y = pos.y ?? h, kind = y > h + 1.2 && h < 2.5 ? 'wood' : isTown(pos.x, pos.z) || roadDist(pos.x, pos.z) < 0.9 || y > h + 1.2 ? 'stone' : h < 4.2 ? 'sand' : 'grass', i = (this.foot = ((this.foot || 0) + 1 + ((Math.random() * 2) | 0)) % 4) + 1;
    const [n, v, r] = { wood: ['wood' + i, 0.8, 1], stone: ['stone' + i, 0.75, 1], sand: ['sand' + i, 0.65, 0.9], grass: ['grass' + i, 0.65, 1] }[kind]; if (!this.clip(n, to, { v: v * rand(0.8, 1.1), r: r * rand(0.94, 1.08) })) { this.burst({ to, f: kind === 'stone' ? 1200 : 560, f1: 220, d: kind === 'stone' ? 0.055 : 0.09, v: 0.7 }); this.tone({ to, f: 95, f1: 55, d: 0.05, v: 0.5 }); } if (wet) this.burst({ to, f: 2600, type: 'highpass', d: 0.09, v: 0.3 });
  }

  /* ---------------------------------------------------------------- speech */

  /** Wordless murmur with the rhythm and tune of the line. Returns its length in seconds. */
  voice(text, pos, pitch = 150, vol = 0.6, max = 4.5, via) {
    const syl = []; for (const w of text.split(/\s+/)) { const n = Math.max(1, (w.match(/[aeiouy]+/gi) || []).length); for (let i = 0; i < n; i++) syl.push({ end: i === n - 1, stop: i === n - 1 && /[.,!?;:]$/.test(w) ? w.slice(-1) : '', c: w[0] }); } let T = 0; const x = this.ctx; for (const s of syl) { s.t = T; s.d = rand(0.085, 0.135); T += s.d + (s.end ? 0.018 : 0) + (s.stop ? (s.stop === ',' ? 0.12 : 0.24) : 0); if (T > max) break; } if (!x) return T;
    const to = via || this.place(pos, vol, 7, this.vox); if (!to) return T; const t0 = x.currentTime + 0.02, o = x.createOscillator(), o2 = x.createOscillator(), e = x.createGain(), mix = x.createGain(); o.type = 'sawtooth'; o2.type = 'triangle'; e.gain.value = 0; mix.gain.value = 1; o.connect(e); o2.connect(e); const F = [[1, 7, 0.9], [2, 9, 0.62], [3, 10, 0.24]].map(([, q, g]) => { const f = x.createBiquadFilter(), k = x.createGain(); f.type = 'bandpass'; f.Q.value = q; k.gain.value = g; e.connect(f); f.connect(k); k.connect(to); return f; });
    const V = [[720, 1240, 2500], [540, 1850, 2550], [330, 2250, 3000], [480, 880, 2450], [350, 900, 2300], [620, 1500, 2500]], fk = lerp(0.92, 1.16, smooth(100, 220, pitch)); let k = 0; const base = pitch * rand(0.97, 1.03); for (const s of syl) { if (s.t === undefined || s.t > max) break; const t = t0 + s.t, v = pick(V), up = s.stop === '?' ? 1.25 : s.stop === '!' ? 1.16 : s.stop ? 0.84 : 1, f = base * (1.06 - 0.12 * Math.min(1, s.t / 2.5)) * (1 + 0.09 * Math.sin(k * 1.9)) * rand(0.96, 1.05); for (const q of [o, o2]) { q.frequency.setTargetAtTime(f, t, 0.02); q.frequency.setTargetAtTime(f * up, t + s.d * 0.55, 0.03); } F.forEach((n, i) => n.frequency.setTargetAtTime(v[i] * fk, t, 0.018)); e.gain.setTargetAtTime(k % 3 ? 0.62 : 0.85, t, 0.012); e.gain.setTargetAtTime(0.0, t + s.d * 0.72, 0.016); if ('stfkcpSTFKCPhH'.includes(s.c) && Math.random() < 0.6) this.burst({ to, f: rand(2600, 5600), type: 'bandpass', q: 1.2, d: 0.035, v: 0.16 }, s.t); k++; }
    this.hold(o, t0, T + 0.1); this.hold(o2, t0, T + 0.1); this.duckT = Math.max(this.duckT, T); return T;
  }
  /** Air going past, for slides and zip lines. */
  rush(pos, k) { if (!this.ctx || !this.ok('rush', 0.17)) return; const to = this.place(pos, 0.5, 8); if (to) this.burst({ to, f: 400 + 1000 * k, type: 'bandpass', q: 0.6, d: 0.34, a: 0.12, v: 0.1 + 0.45 * k }, 0, this.pink); }
  /** The tune an ice cream van plays: eight bars, music box. */
  jingle(v) {
    if (!this.ctx || G.time < (this.jT || 0)) return; const N = [[0, 1], [4, 1], [7, 1], [12, 1.5], [11, 0.5], [9, 1], [7, 2], [5, 1], [9, 1], [12, 1], [11, 1], [9, 0.5], [7, 0.5], [4, 2], [2, 1], [5, 1], [9, 1], [7, 1.5], [5, 0.5], [4, 1], [0, 1], [4, 1], [2, 1], [7, 1], [12, 3]], B = 0.2; let t = 0.02; const to = this.place(v.p, 0.8, 22); if (!to) return; for (const [n, d] of N) { const f = 659.3 * 2 ** (n / 12); this.tone({ to, f, d: 0.5, v: 0.24, type: 'triangle' }, t); this.tone({ to, f: f * 2.01, d: 0.22, v: 0.09 }, t); this.tone({ to, f: f * 5.4, d: 0.05, v: 0.05 }, t); t += d * B; } this.jT = G.time + t + 0.3;
  }
  /** A voice on the police band. */
  dispatch(text) { const x = this.ctx; if (!x) return; const g = x.createGain(), f = x.createBiquadFilter(), h = x.createBiquadFilter(); g.gain.value = 0.5; f.type = 'bandpass'; f.frequency.value = 1500; f.Q.value = 0.9; h.type = 'highpass'; h.frequency.value = 500; g.connect(f); f.connect(h); h.connect(this.vox); this.burst({ to: g, f: 2600, type: 'bandpass', q: 0.6, d: 0.12, v: 0.7 }); const T = this.voice(text, null, 168, 1, 4, g); this.burst({ to: g, f: 2600, type: 'bandpass', q: 0.6, d: 0.16, v: 0.7 }, T + 0.06); this.burst({ to: g, f: 1400, type: 'bandpass', q: 0.7, d: T + 0.1, a: 0.1, v: 0.05 }); setTimeout(() => h.disconnect(), (T + 1) * 1000); }
  /** The other end of a telephone call. */
  phone(text, pitch, max = 7) { const x = this.ctx; if (!x) return this.voice(text, null, pitch, 0, max); const g = x.createGain(), f = x.createBiquadFilter(), h = x.createBiquadFilter(); g.gain.value = 0.62; f.type = 'lowpass'; f.frequency.value = 2900; f.Q.value = 1.1; h.type = 'highpass'; h.frequency.value = 460; g.connect(f); f.connect(h); h.connect(this.vox); const T = this.voice(text, null, pitch, 1, max, g); setTimeout(() => h.disconnect(), (T + 1) * 1000); return T; }

  /* ---------------------------------------------------------------- engines */

  /** Turn road speed into revs the way an automatic gearbox would. */
  gearbox(v, dt) {
    const s = v.spec, sp = Math.abs(v.fwd), th = Math.abs(v.throttle), n = GEARS.length; if (v.kind !== 'car' && v.kind !== 'bike') { v.rpm = damp(v.rpm, 0.12 + th * 0.5 + clamp(sp / s.top) * 0.38, v.kind === 'plane' ? 1.8 : 3, dt); return; } let g = clamp(v.gear | 0, 1, n); const k = sp / s.top; v.shiftT = (v.shiftT || 0) - dt; if (v.shiftT <= 0) { if (g < n && k > GEARS[g - 1] * lerp(0.7, 0.96, th)) { g++; v.shiftT = 0.35; v.shiftA = 0.16; } else if (g > 1 && k < GEARS[g - 2] * lerp(0.42, 0.66, th)) { g--; v.shiftT = 0.3; } } v.gear = g; const lo = g > 1 ? GEARS[g - 2] * 0.36 : 0; let r = clamp((k - lo) / (GEARS[g - 1] - lo)) * 0.92 + 0.06; if (g === 1 && sp < 5) r = Math.max(r, 0.12 + th * 0.34); if ((v.slip > 0.45 && th > 0.4) || (v.onGround === 0 && th > 0.2)) r = Math.min(1, r + 0.28); if (v.hand && th > 0.3 && sp < 3) r = 0.75; v.shiftA = Math.max(0, (v.shiftA || 0) - dt); if (v.shiftA > 0) r *= 0.86; v.rpm = damp(v.rpm, r, r > v.rpm ? 9 : 6, dt);
  }
  engines(dt) {
    const t = this.ctx.currentTime, c = G.camera.position, mine = G.player.veh, near = []; for (const v of G.fleet.list) { if (!v.engineOn || v.dead || v.asleep || v.kind === 'heli' || v.kind === 'balloon') continue; const d = v === mine ? 0 : Math.hypot(v.p.x - c.x, v.p.z - c.z); if (d < 55) near.push([d, v]); } near.sort((a, b) => a[0] - b[0]); near.length = Math.min(near.length, 5); const want = new Set(near.map((n) => n[1]));
    for (const [v, e] of this.eng) if (!want.has(v) || e.near !== (v === mine) || (e.early && this.bank.done)) { e.end(); this.eng.delete(v); } // an engine that started before its recordings were unpacked gets the rest now
    const K = this.crank; if (K && (K.t -= dt) <= -1) this.crank = null;
    for (const [d, v] of near) {
      this.gearbox(v, dt); const own = v === mine; let e = this.eng.get(v); if (!e) { e = new Motor(this, v.spec.engine, own); if (!e.L.length) { e.end(); continue; } this.eng.set(v, e); } const M = e.M, th = clamp(Math.abs(v.throttle)); let up = v.rpm, vol = M.vol * (own ? 0.27 + th * 0.22 + v.rpm * 0.1 : (0.16 + th * 0.15) / (1 + Math.pow(d / 9, 1.8))) * (v.shiftA > 0 ? 0.6 : 1);
      if (K?.v === v) { vol *= smooth(0.05, -0.35, K.t); up = Math.max(up, 0.26 * smooth(-1, -0.15, K.t)); } const inside = own && G.cam.vmode === 2 ? 0.55 : 1; e.set(lerp(M.idle, M.red, up), vol, (900 + 2600 * v.rpm + th * (2600 + 7000 * v.rpm)) * inside, own ? 0 : this.pan(v.p.x - c.x, v.p.z - c.z, d), t);
    }
  }

  /* ---------------------------------------------------------------- everything that goes on and on */

  update(dt) {
    const x = this.ctx; if (!x) return; if (G.paused) { if (x.state === 'running' && this.hush && performance.now() - this.last > 1600) x.suspend()?.catch?.(() => {}); return; } if (x.state !== 'running' && !this.offline) return;
    this.duckT = Math.max(0, this.duckT - dt); if (G.settings.music !== this.mv || this.duckT > 0 !== this.dk) { this.mv = G.settings.music; this.dk = this.duckT > 0; set(this.mus.gain, this.mv * 0.95 * (this.dk ? 0.5 : 1), x.currentTime, 0.12); }
    this.tt += dt; if (this.tt < 0.03) return; dt = Math.min(this.tt, 0.1); this.tt = 0; // thirty times a second is plenty for all that follows
    const P = G.player, v = P.veh, c = G.camera.position, L = this.L, sky = G.world.sky, t = x.currentTime; this.engines(dt); const sp = v ? v.speed : 0, wet = U.uWet.value, wheels = v && v.onGround && !v.asleep && !v.flies, afloat = v && (v.kind === 'boat' || v.kind === 'hover');
    const slip = wheels ? clamp(v.slip) * smooth(1.5, 7, sp) : 0, off = v && v.surf.kind !== 'road'; L.skid.set(off || afloat ? 0 : slip * 0.36 * (1 - wet * 0.7), 1 + sp * 0.004 + 0.02 * Math.sin(G.time * 9), 5200 + sp * 90); L.slide.set(wheels && !afloat ? slip * (off ? 0.55 : 0.12 + wet * 0.2) + (off ? clamp(sp / 30) * 0.3 : 0) : 0, 0.8 + sp * 0.008, 1200 + sp * 60); L.road.set(wheels && !afloat ? clamp(sp / 42) * 0.5 : v?.kind === 'plane' ? 0.12 : 0, 0.7 + sp * 0.008, 300 + sp * 9);
    L.wash.set(afloat ? clamp(sp / 24) * 0.5 + 0.05 : P.swim ? clamp(P.v.length() / 4) * 0.35 + 0.05 : 0, afloat ? 0.8 + sp * 0.008 : 0.9, 700 + sp * 90);
    const air = Math.max(sp * (v?.spec.open || v?.kind === 'bike' ? 1.15 : v?.kind === 'balloon' ? 0 : 0.8), P.human.rag || (!P.grounded && !v) ? P.v.length() + (P.state === 'glide' ? 12 : 0) : 0), h = heightAt(c.x, c.z), up = c.y - Math.max(0, h); L.wind.set(clamp(air / 60) ** 1.6 * 0.9 + smooth(30, 130, c.y) * 0.16, 0.85 + air * 0.004, 420 + air * 22 + c.y);
    const covered = v && v.kind === 'car' && !v.spec.open, town = isTown(c.x, c.z, 60) ? 1 : 0, night = U.uNight.value, day = 1 - smooth(0.25, 0.6, night), low = clamp(1.3 - up / 70), cr = Math.hypot(c.x - VOLCANO.x, c.z - VOLCANO.z), calm = 1 - clamp(sky.rain * 2.5); L.rain.set(sky.rain * (covered ? 0.12 : 0.5)); L.roof.set(sky.rain * (covered ? 0.55 : 0)); L.city.set(town * lerp(0.42, 0.2, night) * clamp(1.4 - c.y / 90), 1, 2600 - 1700 * smooth(8, 70, c.y));
    const shore = clamp(1 - Math.max(0, h - 1) / 7) * (town ? 0.4 : 1) * clamp(1.2 - Math.max(0, c.y - 4) / 40); L.sea.set(shore * (0.34 + 0.08 * Math.sin(G.time * 0.31 + 1))); const green = town ? (Math.abs(c.x) < 60 && c.z > 70 && c.z < 290 ? 0.7 : 0) : smooth(3, 9, h) * smooth(250, 330, cr); L.birds.set(green * day * calm * low * 0.34); L.bugs.set((town ? 0.15 : smooth(3, 8, h)) * (1 - day) * calm * low * 0.2);
    L.lava.set(clamp(1 - cr / 250) ** 1.5 * 0.7 + sky.eruption * 0.4); L.quake.set(sky.eruption * 0.6 + (this.rumble || 0) * 1.1 + clamp(1 - cr / 150) * 0.15);
    let fire = 0, burn = 0; for (const o of G.fleet.list) if (o.fire || (o.dead && o.wreckT < 14)) fire = Math.max(fire, 1 / (1 + (o.p.distanceTo(c) / 8) ** 1.8)); else if (o.burn > 0.03) burn = Math.max(burn, (o.burn * 2.1) / (1 + (o.p.distanceTo(c) / 22) ** 1.8)); L.fire.set(fire * 0.7); L.burner.set(Math.min(1, burn * 0.6));
    let hd = 1e9, hv = null; for (const o of G.fleet.list) if (o.kind === 'heli' && (o.rotor || 0) > 0.05) { const d = o === v ? 6 : o.p.distanceTo(c); if (d < hd) { hd = d; hv = o; } } L.rotor.set(hv ? (0.9 * hv.rotor) / (1 + (hd / 34) ** 1.6) : 0, hv ? 0.4 + 0.6 * hv.rotor : 1, 900 + 5200 * Math.exp(-hd / 90), hv && hv !== v ? this.pan(hv.p.x - c.x, hv.p.z - c.z, hd) : 0);
    const S = G.fleet.list.filter((o) => o.siren && !o.dead && o.kind !== 'heli' && o.camD < 210).sort((a, b) => a.camD - b.camD); this.sirens.forEach((s, i) => { const o = S[i]; if (!o) return s.set(0); s.set((o === v ? 0.22 : 0.42) / (1 + (o.camD / 26) ** 1.5), 0.96 + (o.id % 5) * 0.025, 900 + 5000 * Math.exp(-o.camD / 80), o === v ? 0 : this.pan(o.p.x - c.x, o.p.z - c.z, o.camD)); });
    const H = G.fleet.list.filter((o) => o.horn > 0 && !(o.siren && o === v) && o.camD < 110).sort((a, b) => a.camD - b.camD); this.horns.forEach((s, i) => { const o = H[i]; if (!o) return s.set(0); const m = o.spec.mass; s.swap(m > 4000 ? 'horn2' : 'horn'); s.set(0.42 / (1 + (o.camD / 13) ** 1.6), m < 500 ? 1.4 : o.kind === 'boat' ? 0.7 : 0.94 + (o.id % 5) * 0.035, 0, o === v ? 0 : this.pan(o.p.x - c.x, o.p.z - c.z, o.camD)); });
    this.places(c, day, calm);
    if ((this.gull -= dt) < 0) { this.gull = rand(5, 16); if (night < 0.4 && calm > 0.4 && h < 14) this.at('gull', { x: c.x + rand(-40, 40), y: c.y + 20, z: c.z + rand(-40, 40) }, 1.5); }
    if ((this.horn -= dt) < 0) { this.horn = rand(90, 220); this.at('ship', { x: 340, y: 12, z: 590 }, 0.8); } if ((this.crow -= dt) < 0) { this.crow = rand(14, 40); const H2 = sky.hour; if (H2 > 5 && H2 < 7.6 && G.started) this.at('rooster', { x: 226, y: 6, z: 440 }, 1.2); }
    if (sky.flash > 0.9 && !this.fl) { this.fl = true; setTimeout(() => this.at('thunder', null, 0.55), rand(400, 1900)); } else if (sky.flash < 0.2) this.fl = false;
    const under = G.post.u.uUnder.value > 0.5, cut = under ? 480 : G.wheelOpen ? 1500 : P.dead ? 700 : 20000; L.under.set(under ? 0.6 : 0); if (cut !== this.cut) { this.cut = cut; set(this.lp.frequency, cut, t, 0.09); }
  }
  /** Children at the playground, voices at the market, bubbling pools: whichever is loudest here. */
  places(c, day, calm) {
    const best = new Map(); for (const [n, x, y, z, ref, v, when] of SPOTS) { const dx = x - c.x, dz = z - c.z, d = Math.hypot(dx, y - c.y, dz), k = (v * (when === 'day' ? day * calm : when === 'night' ? (1 - day) * calm : 1)) / (1 + (d / ref) ** 2.2); if (d < ref * 5 && k > (best.get(n)?.[0] || 0.004)) best.set(n, [k, this.pan(dx, dz, d)]); }
    for (const [n, l] of this.spots) { const q = best.get(n); if (q) l.set(q[0], 1, 0, q[1]); else l.set(0); }
  }
}
