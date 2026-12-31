import { G, bus } from './ctx.js';
import { clamp, lerp, pick, rand } from './util.js';

/**
 * The island's radio. Four stations compose themselves as they go: each has its
 * own instruments, harmony and drum language, and songs are built from seeded
 * motifs so they have verses, a hook and a break. A fifth player scores chases.
 */
const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
const rng = (s) => () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
const SCALE = { min: [0, 2, 3, 5, 7, 8, 10], maj: [0, 2, 4, 5, 7, 9, 11], dor: [0, 2, 3, 5, 7, 9, 10], pent: [0, 3, 5, 7, 10], mpent: [0, 2, 4, 7, 9] };
const CH = { m: [0, 3, 7], M: [0, 4, 7], m7: [0, 3, 7, 10], M7: [0, 4, 7, 11], 7: [0, 4, 7, 10], m9: [0, 3, 7, 10, 14], M9: [0, 4, 7, 11, 14], 9: [0, 4, 10, 14], s4: [0, 5, 7], dim: [0, 3, 6, 9] };

/** Instruments. Every note is a couple of nodes that clean themselves up. */
class Kit {
  constructor(audio, out) {
    const x = (this.x = audio.ctx); this.a = audio; const g = (v, to) => { const n = x.createGain(); n.gain.value = v; if (to) n.connect(to); return n; }; this.out = g(1, out); this.dry = g(1, this.out);
    this.dly = x.createDelay(1.5); this.fb = g(0.42); this.dlf = x.createBiquadFilter(); this.dlf.type = 'lowpass'; this.dlf.frequency.value = 2600; this.send = g(1, this.dly); this.dly.connect(this.dlf); this.dlf.connect(this.fb); this.fb.connect(this.dly); this.dlf.connect(g(0.6, this.out)); this.rs = g(0, audio.hall); this.pump = g(1, this.dry);
  }
  tempo(b) { this.dly.delayTime.value = Math.min(1.4, (60 / b) * 0.75); }
  end(n, t) { n.start(t); }
  fx(n, d, r) { if (d) { const g = this.x.createGain(); g.gain.value = d; n.connect(g); g.connect(this.send); } if (r) { const g = this.x.createGain(); g.gain.value = r; n.connect(g); g.connect(this.rs); } }
  osc(t, f, d, v, o = {}) {
    const x = this.x, g = x.createGain(), fl = x.createBiquadFilter(), at = o.a ?? 0.005, rl = o.r ?? 0.06; fl.type = o.ft || 'lowpass'; fl.Q.value = o.q ?? 1; const c = o.cut ?? 3000; fl.frequency.setValueAtTime(c, t); if (o.env) { fl.frequency.setValueAtTime(c * o.env, t); fl.frequency.exponentialRampToValueAtTime(Math.max(60, c), t + (o.ed ?? 0.15)); } g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(v, t + at); if (o.dec) g.gain.exponentialRampToValueAtTime(Math.max(0.0001, v * (o.sus ?? 0.0002)), t + at + o.dec); else g.gain.setValueAtTime(v, t + Math.max(at, d - rl)); g.gain.linearRampToValueAtTime(0.0001, t + d + rl); fl.connect(g); g.connect(o.bus || this.pump);
    for (const dt of o.det || [0]) { const s = x.createOscillator(); s.type = o.type || 'sawtooth'; s.frequency.setValueAtTime(o.from ? o.from : f, t); if (o.from) s.frequency.exponentialRampToValueAtTime(f, t + (o.gl ?? 0.06)); s.detune.value = dt; if (o.vib) { const l = x.createOscillator(), lg = x.createGain(); l.frequency.value = 5.2; lg.gain.setValueAtTime(0, t); lg.gain.linearRampToValueAtTime(o.vib, t + Math.min(0.4, d * 0.6)); l.connect(lg); lg.connect(s.detune); l.start(t); l.stop(t + d + rl + 0.05); } s.connect(fl); s.start(t); s.stop(t + d + rl + 0.05); } this.fx(g, o.dl, o.rv); return g;
  }
  nz(t, d, v, type, f, o = {}) { const x = this.x, s = x.createBufferSource(), fl = x.createBiquadFilter(), g = x.createGain(); s.buffer = this.a.white; s.loop = true; fl.type = type; fl.frequency.value = f; fl.Q.value = o.q ?? 0.8; g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(v, t + (o.a ?? 0.001)); g.gain.exponentialRampToValueAtTime(0.0001, t + (o.a ?? 0.001) + d); s.connect(fl); fl.connect(g); g.connect(o.bus || this.dry); s.start(t, Math.random() * 1.5); s.stop(t + d + 0.05); this.fx(g, o.dl, o.rv); }
  kick(t, v = 1, o = {}) { const x = this.x, s = x.createOscillator(), g = x.createGain(); s.frequency.setValueAtTime(o.f0 ?? 165, t); s.frequency.exponentialRampToValueAtTime(o.f1 ?? 47, t + (o.p ?? 0.07)); g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.0001, t + (o.d ?? 0.3)); s.connect(g); g.connect(this.dry); s.start(t); s.stop(t + (o.d ?? 0.3) + 0.03); this.nz(t, 0.012, v * 0.3, 'highpass', 1800); if (o.duck) { const p = this.pump.gain; p.cancelScheduledValues(t); p.setValueAtTime(1 - o.duck, t); p.linearRampToValueAtTime(1, t + 0.24); } }
  snare(t, v = 0.6, o = {}) { this.nz(t, o.d ?? 0.17, v, 'highpass', o.f ?? 1500, { rv: o.rv ?? 0.25, dl: o.dl }); const x = this.x, s = x.createOscillator(), g = x.createGain(); s.type = 'triangle'; s.frequency.setValueAtTime(o.t ?? 215, t); s.frequency.exponentialRampToValueAtTime((o.t ?? 215) * 0.72, t + 0.08); g.gain.setValueAtTime(v * 0.8, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.12); s.connect(g); g.connect(this.dry); s.start(t); s.stop(t + 0.16); }
  clap(t, v = 0.5) { for (const d of [0, 0.011, 0.023]) this.nz(t + d, d > 0.02 ? 0.16 : 0.014, v, 'bandpass', 1350, { q: 1.1, rv: 0.3 }); }
  hat(t, v = 0.2, open) { this.nz(t, open ? 0.24 : 0.038, v, 'highpass', 8200); }
  rim(t, v = 0.3, dl) { const x = this.x, s = x.createOscillator(), g = x.createGain(); s.type = 'square'; s.frequency.value = 1720; g.gain.setValueAtTime(v * 0.5, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.035); s.connect(g); g.connect(this.dry); this.fx(g, dl, 0.2); s.start(t); s.stop(t + 0.05); this.nz(t, 0.02, v, 'bandpass', 2400, { q: 3 }); }
  shaker(t, v = 0.1) { this.nz(t, 0.05, v, 'bandpass', 6400, { q: 0.9, a: 0.018 }); }
  tom(t, f, v = 0.5, d = 0.3) { const x = this.x, s = x.createOscillator(), g = x.createGain(); s.frequency.setValueAtTime(f * 1.5, t); s.frequency.exponentialRampToValueAtTime(f, t + 0.06); g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.0001, t + d); s.connect(g); g.connect(this.dry); this.fx(g, 0, 0.25); s.start(t); s.stop(t + d + 0.03); }
  /** Two-operator bell or electric piano. */
  fm(t, f, d, v, o = {}) { const x = this.x, c = x.createOscillator(), m = x.createOscillator(), mg = x.createGain(), g = x.createGain(); c.frequency.value = f; m.frequency.value = f * (o.ratio ?? 1); mg.gain.setValueAtTime(f * (o.idx ?? 1.4), t); mg.gain.exponentialRampToValueAtTime(f * 0.05 + 0.01, t + (o.md ?? 0.5)); m.connect(mg); mg.connect(c.frequency); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(v, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + d); c.connect(g); g.connect(o.bus || this.pump); this.fx(g, o.dl, o.rv); c.start(t); m.start(t); c.stop(t + d + 0.03); m.stop(t + d + 0.03); }
  /** Plucked string, rendered once and then pitched. */
  string(t, f, v, o = {}) { const x = this.x; if (!this.a.ks) { const sr = x.sampleRate, b = x.createBuffer(1, sr * 1.8, sr), d = b.getChannelData(0), N = Math.round(sr / 220), r = new Float32Array(N); let l = 0; for (let i = 0; i < N; i++) { l += (Math.random() * 2 - 1 - l) * 0.55; r[i] = l; } let p = 0; for (let i = 0; i < d.length; i++) { const q = (p + 1) % N; d[i] = r[p]; r[p] = (r[p] * 0.5 + r[q] * 0.5) * 0.9962; p = q; } let pk = 0; for (const s of d) pk = Math.max(pk, Math.abs(s)); for (let i = 0; i < d.length; i++) d[i] *= 0.9 / pk; this.a.ks = b; this.a.ksf = sr / N; } const s = x.createBufferSource(), g = x.createGain(), fl = x.createBiquadFilter(); s.buffer = this.a.ks; s.playbackRate.value = f / this.a.ksf; fl.type = 'lowpass'; fl.frequency.value = o.cut ?? 3400; g.gain.setValueAtTime(v, t); g.gain.setValueAtTime(v, t + (o.d ?? 0.8)); g.gain.linearRampToValueAtTime(0.0001, t + (o.d ?? 0.8) + 0.08); s.connect(fl); fl.connect(g); g.connect(o.bus || this.pump); this.fx(g, o.dl, o.rv ?? 0.15); s.start(t); s.stop(t + (o.d ?? 0.8) + 0.1); }
}

/** A two-bar melodic idea: [ step, scale degree, length ]. */
function motif(R, dens = 0.42, lo = 0, hi = 9) { const o = []; let d = lo + Math.floor(R() * (hi - lo)); for (let s = 0; s < 32; ) { const strong = s % 8 === 0; if (R() < (strong ? 0.86 : s % 4 === 0 ? dens + 0.16 : s % 2 === 0 ? dens : dens * 0.3)) { const len = pick2(R, [2, 2, 3, 4, 6]); o.push([s, d, len]); s += len; d += pick2(R, [-2, -1, -1, 1, 1, 2, 3, -3]); if (d < lo) d += 3; if (d > hi) d -= 4; } else s += s % 2 ? 1 : 2; } return o; }
const pick2 = (R, a) => a[Math.floor(R() * a.length)];
const deg = (sc, d) => sc[((d % sc.length) + sc.length) % sc.length] + 12 * Math.floor(d / sc.length);

export const STATIONS = [
  { id: 'halogen', name: 'Halogen 98', sub: 'Synthwave and house after dark', host: 'Bats', col: '#7df9ff', songs: [
    { t: 'Neon Undertow', by: 'Velvet Harbour', bpm: 104, key: 45, sc: 'min', prog: [[0, 'm7'], [-4, 'M7'], [3, 'M'], [-2, 's4']], seed: 11 }, { t: 'Glass Avenue', by: 'Nora Static', bpm: 116, key: 42, sc: 'min', prog: [[0, 'm9'], [5, 'm7'], [-4, 'M7'], [-2, '7']], seed: 27, house: 1 }, { t: 'Last Tow Home', by: 'Cassette Weather', bpm: 92, key: 50, sc: 'dor', prog: [[0, 'm7'], [5, '9'], [-2, 'M7'], [3, 'M7']], seed: 43, half: 1 } ] },
  { id: 'tidewater', name: 'Tidewater FM', sub: 'Dub from the deep end', host: 'Sister Marlow', col: '#9dffd6', songs: [
    { t: 'Barnacle Version', by: 'The Slack Tides', bpm: 144, key: 40, sc: 'min', prog: [[0, 'm'], [0, 'm'], [5, 'm'], [0, 'm']], seed: 5 }, { t: 'Low Water Dub', by: 'King Isopod', bpm: 138, key: 43, sc: 'min', prog: [[0, 'm7'], [-2, 'M'], [-4, 'M'], [-2, 'M']], seed: 19 }, { t: 'Mooring Line', by: 'Anchor & Chain', bpm: 150, key: 45, sc: 'dor', prog: [[0, 'm'], [3, 'M'], [-2, 'M'], [5, 'M']], seed: 31 } ] },
  { id: 'cinder', name: 'Cinder Pirate', sub: 'Unlicensed. Unwell. Very loud.', host: 'DJ Fumarole', col: '#ff8a4a', songs: [
    { t: 'Magma Chamber', by: 'Tremor Unit', bpm: 168, key: 41, sc: 'min', prog: [[0, 'm9'], [0, 'm9'], [-4, 'M9'], [-2, 's4']], seed: 71 }, { t: 'Pyroclast', by: 'Ash Wednesday', bpm: 172, key: 38, sc: 'min', prog: [[0, 'm7'], [3, 'M7'], [-2, 'M'], [-4, 'M7']], seed: 88 }, { t: 'Seismograph', by: 'Lena Fault', bpm: 164, key: 43, sc: 'dor', prog: [[0, 'm9'], [5, '9'], [0, 'm9'], [-2, 'M7']], seed: 93 } ] },
  { id: 'calma', name: 'Radio Calma', sub: 'Bossa, breeze, and ferry times', host: 'Inês', col: '#ffd9b0', songs: [
    { t: 'Sombra do Vulcão', by: 'Trio Maré', bpm: 126, key: 48, sc: 'maj', prog: [[0, 'M9'], [9, 'm7'], [2, 'm9'], [7, '9']], seed: 3 }, { t: 'Paper Umbrella', by: 'Alma Quay', bpm: 118, key: 45, sc: 'dor', prog: [[0, 'm9'], [5, '9'], [-2, 'M9'], [-5, '7']], seed: 14 }, { t: 'Terrace at Six', by: 'Os Pelicanos', bpm: 132, key: 53, sc: 'maj', prog: [[0, 'M7'], [-1, 'dim'], [2, 'm7'], [7, '9']], seed: 29 } ] },
];

const PLAY = {
  halogen(k, t, i, bar, S) { // i: sixteenth within the bar
    const { s, R, st, ch, root, sc, sec } = S, dr = sec !== 'intro' && sec !== 'break', h = s.half; if (dr) { if (h ? i === 0 || i === 10 : i % 4 === 0) k.kick(t, 0.85, { duck: 0.45, d: 0.34 }); if (h ? i === 8 : i === 4 || i === 12) { if (s.house) k.clap(t, 0.4); else k.snare(t, 0.5, { d: 0.24, f: 1100, rv: 0.6 }); } if (s.house ? i % 4 === 2 : i % 2 === 0) k.hat(t, s.house ? 0.16 : 0.09 + (i % 4 ? 0.03 : 0), s.house); else if (i % 2) k.hat(t, 0.045); if (bar % 8 === 7 && i > 11) k.tom(t, 190 - (i - 12) * 28, 0.5); } else if (sec === 'break' && i % 8 === 4) k.rim(t, 0.12, 0.5);
    const b = mtof(root - 12); if (sec !== 'intro' && (h ? [0, 3, 6, 10, 13].includes(i) : i % 2 === 0)) k.osc(t, b * (i % 4 === 2 && !h ? 2 : 1), st * 1.5, 0.3, { type: 'sawtooth', cut: 260 + (sec === 'hook' ? 260 : 60), env: 3.2, ed: 0.12, q: 4, det: [-5, 5] });
    if (i === 0) for (const n of ch) k.osc(t, mtof(root + 12 + n), st * 15.6, 0.036, { type: 'sawtooth', cut: sec === 'hook' ? 2300 : 1250, a: 0.12, r: 0.4, det: [-11, 9], rv: 0.35 });
    const ar = [0, 1, 2, 3, 2, 1, 3, 2][i % 8] % ch.length; if (sec !== 'intro' || bar % 8 > 3) if (sec !== 'verse' || i % 2 === 0) k.osc(t, mtof(root + 24 + ch[ar] + (i % 16 > 11 ? 12 : 0)), st * 0.8, 0.05, { type: 'square', cut: 1500 + 900 * Math.sin(bar * 0.4 + i * 0.1), env: 2, dec: 0.16, dl: 0.4 });
    if (sec === 'hook' || (sec === 'break' && bar % 4 > 1)) for (const [q, d, l] of S.mel) if (q === (bar % 2) * 16 + i) k.osc(t, mtof(s.key + 24 + deg(SCALE.pent, d)), st * l, 0.085, { type: 'sawtooth', cut: 2600, det: [-7, 7], vib: 14, dl: 0.35, rv: 0.4, from: mtof(s.key + 24 + deg(SCALE.pent, d) - 1), gl: 0.05 }); void R; void sc;
  },
  tidewater(k, t, i, bar, S) {
    const { s, st, ch, root, sec } = S, sw = i % 2 ? st * 0.12 : 0; t += sw; const thin = sec === 'break'; if (!thin || bar % 4 > 1) { if (i === 8) { k.kick(t, 0.9, { f1: 42, d: 0.36 }); k.rim(t, 0.42, bar % 4 === 3 ? 0.8 : 0.1); } if (sec === 'hook' && i % 8 === 0) k.kick(t, 0.6, { f1: 42 }); } if (i % 4 === 2 || (i % 4 === 0 && sec !== 'intro')) k.hat(t, i % 4 === 2 ? 0.13 : 0.06, i === 14 && bar % 2); if (bar % 8 === 7 && i === 14) k.snare(t, 0.4, { dl: 1, rv: 0.6 });
    if ((i === 4 || i === 12) && !(thin && bar % 2)) { for (const n of ch) k.osc(t, mtof(root + 24 + n), st * 0.9, 0.055, { type: 'square', cut: 1500, dec: 0.12, rv: 0.2, dl: (bar + i) % 8 === 4 ? 0.8 : 0.12 }); } if (sec !== 'intro' && [6, 7].includes(i % 8) && !thin) k.fm(t, mtof(root + 24 + ch[i % 2]), 0.09, 0.05, { ratio: 1, idx: 0.7 });
    if (!(thin && bar % 4 < 2)) for (const [q, d, l] of S.bass) if (q === i) k.osc(t, mtof(root - 12 + d), st * l, 0.5, { type: 'triangle', cut: 420, q: 0.8, r: 0.05 });
    if (sec === 'hook' || sec === 'verse2') for (const [q, d, l] of S.mel) if (q === (bar % 2) * 16 + i && bar % 4 < 3) k.osc(t, mtof(s.key + 36 + deg(SCALE.pent, d) - 12), st * l * 0.9, 0.075, { type: 'square', cut: 1300, a: 0.03, vib: 18, dl: 0.55, rv: 0.3 }); if (thin && i === 0 && bar % 4 === 0) k.nz(t, 1.6, 0.05, 'bandpass', 900, { a: 0.7, dl: 0.8, q: 2 });
  },
  cinder(k, t, i, bar, S) {
    const { s, st, ch, root, sec, R } = S, two = (bar % 2) * 16 + i, full = sec !== 'intro' && sec !== 'break', K = [0, 10, 16, 18, 27], N = [4, 12, 20, 28], gh = [7, 9, 15, 23, 25, 31]; if (full) { if (K.includes(two)) k.kick(t, 0.85, { f0: 190, d: 0.18 }); if (N.includes(two)) k.snare(t, 0.62, { f: 1700, d: 0.13, rv: 0.15 }); if (gh.includes(two) && R() < 0.7) k.snare(t, 0.16, { f: 2200, d: 0.06, rv: 0.05 }); if (bar % 8 === 7 && i > 7) k.snare(t, 0.2 + i * 0.024, { f: 1500 + i * 70, d: 0.07 }); } k.hat(t, i % 2 ? 0.05 : i % 4 === 2 ? 0.15 : 0.1, i === 14 && bar % 2 && full);
    if (full && (i === 0 || i === 6 || (i === 11 && bar % 2))) k.osc(t, mtof(root - 12 + (i === 11 ? 3 : 0)), st * (i === 0 ? 5.4 : 4.4), 0.26, { type: 'sawtooth', cut: 330 + 210 * Math.sin(bar * 1.1 + i), q: 5, det: [-16, 0, 15], r: 0.03 }); if (full && i % 8 === 0) k.osc(t, mtof(root - 12), st * 6, 0.3, { type: 'sine', cut: 300 });
    if (i === 0 && bar % 2 === 0) for (const n of ch) k.osc(t, mtof(root + 24 + n), st * 31, 0.026, { type: 'triangle', cut: 2400, a: 0.5, r: 0.8, det: [-9, 9], rv: 0.7, bus: k.dry }); if ((sec === 'hook' || sec === 'verse2') && [0, 3, 6].includes(i) && bar % 4 === 0) for (const n of ch.slice(0, 4)) k.osc(t, mtof(root + 24 + n), st * 1.2, 0.05, { type: 'sawtooth', cut: 3200, env: 1.7, dec: 0.18, dl: 0.6, rv: 0.3 });
    if (sec === 'hook' || sec === 'break') for (const [q, d, l] of S.mel) if (q === two) k.fm(t, mtof(s.key + 36 + deg(SCALE.pent, d)), 0.3 + l * 0.06, 0.075, { ratio: 3, idx: 1.1, md: 0.2, dl: 0.45, rv: 0.4 });
  },
  calma(k, t, i, bar, S) {
    const { s, st, ch, root, sec } = S, two = (bar % 2) * 16 + i; t += i % 2 ? st * 0.06 : 0; if (sec !== 'intro') { if ([0, 6, 12, 20, 26].includes(two)) k.rim(t, 0.17); if (i % 8 === 0 || i % 8 === 6) k.kick(t, i % 8 === 0 ? 0.34 : 0.2, { f0: 110, f1: 52, d: 0.16 }); } k.shaker(t, i % 4 === 0 ? 0.075 : i % 2 ? 0.032 : 0.055);
    if ([0, 6, 8, 14].includes(i)) k.osc(t, mtof((i === 8 || i === 6 ? root + 7 : root) - 12), st * (i % 8 ? 1.7 : 4.6), 0.26, { type: 'triangle', cut: 520, a: 0.008, r: 0.05 });
    if ([0, 3, 6, 11, 14, 19, 22, 28].includes(two)) ch.forEach((n, j) => k.string(t + j * 0.007, mtof(root + 12 + n), 0.15 + (two % 8 ? 0 : 0.03), { d: st * 2.4, cut: 2300 })); if (sec !== 'intro' && i === 0 && bar % 2 === 1) k.fm(t, mtof(root + 24 + ch[ch.length - 1]), 1.6, 0.045, { ratio: 2, idx: 0.5, rv: 0.5 });
    if (sec === 'hook' || sec === 'verse2' || sec === 'break') for (const [q, d, l] of S.mel) if (q === two && bar % 4 < 3) { const m = s.key + 24 + deg(s.sc === 'maj' ? SCALE.mpent : SCALE.dor, d); if (sec === 'break') k.fm(t, mtof(m), 0.9, 0.09, { ratio: 1, idx: 1.2, rv: 0.4 }); else k.osc(t, mtof(m), st * l * 0.95, 0.11, { type: 'sine', cut: 4200, a: 0.045, r: 0.09, vib: 16, rv: 0.4, det: [0, 3] }); }
  },
  /** Chase and combat score. Layers come in with intensity. */
  score(k, t, i, bar, S) {
    const { st, root, ch } = S, n = S.level, two = (bar % 2) * 16 + i; if (i % 8 === 0) k.kick(t, 0.7, { f0: 120, f1: 38, d: 0.4 }); if ([0, 3, 6, 8, 11, 14].includes(i)) k.tom(t, i % 8 === 0 ? 72 : 98, 0.3 + n * 0.05, 0.22); const ost = [0, 0, 12, 0, 3, 0, 7, 0, 0, 0, 12, 0, 8, 7, 3, 2]; k.osc(t, mtof(root - 12 + ost[i]), st * 0.8, 0.16, { type: 'sawtooth', cut: 340 + n * 170, env: 2, dec: 0.12, q: 3, det: [-6, 6] }); if (n > 1) { if (i === 4 || i === 12) k.snare(t, 0.4, { rv: 0.5, f: 1200 }); k.hat(t, i % 4 === 2 ? 0.12 : 0.05); if ([2, 7, 10, 15].includes(i)) k.rim(t, 0.14); } if (i === 0 && bar % 2 === 0) for (const c of ch) k.osc(t, mtof(root + 12 + c), st * 31, 0.03, { type: 'sawtooth', cut: 900 + n * 300, a: 0.7, r: 0.6, det: [-13, 12], rv: 0.6, bus: k.dry }); if (n > 2 && (two === 0 || two === 6 || two === 28)) for (const c of ch) k.osc(t, mtof(root + 24 + c), st * 1.8, 0.055, { type: 'sawtooth', cut: 2600, env: 1.8, dec: 0.3, det: [-8, 8], rv: 0.6 }); if (n > 0 && bar % 4 === 3 && i === 8) k.nz(t, st * 8, 0.07, 'bandpass', 1500, { a: st * 7, q: 1 });
  },
  /** Quiet cue for the title screen and cutscenes. */
  theme(k, t, i, bar, S) { const { st, root, ch, s } = S; if (i === 0) { for (const c of ch) k.osc(t, mtof(root + 12 + c), st * 15.8, 0.034, { type: 'sawtooth', cut: 760 + 420 * Math.sin(bar * 0.5), a: 0.6, r: 0.9, det: [-12, 11], rv: 0.7 }); k.osc(t, mtof(root - 12), st * 15, 0.2, { type: 'triangle', cut: 400, a: 0.05, r: 0.3 }); } if (bar > 3 && i % 2 === 0) k.fm(t, mtof(root + 24 + ch[[0, 2, 1, 3, 2, 1, 2, 0][i / 2] % ch.length]), 0.7, 0.034, { ratio: 2, idx: 0.6, dl: 0.5, rv: 0.4 }); if (bar > 7) { if (i % 8 === 0) k.kick(t, 0.3, { f1: 42, d: 0.4 }); if (i % 4 === 2) k.shaker(t, 0.05); for (const [q, d, l] of S.mel) if (q === (bar % 2) * 16 + i && bar % 8 > 3) k.osc(t, mtof(s.key + 24 + deg(SCALE.pent, d)), st * l, 0.06, { type: 'sawtooth', cut: 1900, a: 0.03, det: [-8, 8], vib: 14, dl: 0.4, rv: 0.6 }); } },
};
const FORM = [['intro', 4], ['verse', 8], ['hook', 8], ['verse2', 8], ['break', 8], ['hook', 12]];

/** Schedules one song at a time a little ahead of the clock. */
class Player {
  constructor(audio, id, songs, out) { this.a = audio; this.id = id; this.songs = songs; this.g = audio.ctx.createGain(); this.g.gain.value = 0; this.g.connect(out); this.k = new Kit(audio, this.g); this.n = Math.floor(Math.random() * songs.length); this.on = false; this.level = 1; this.talk = 0; }
  load(i, bar = 0) { const s = (this.s = this.songs[i % this.songs.length]), R = rng(s.seed * 7919); this.R = R; this.st = 15 / s.bpm; this.i = 0; this.bar = bar; this.mel = motif(R, 0.4, 0, 8); this.mel2 = motif(R, 0.34, 2, 9); const B = [[0, 0, 3], [3, 7, 2], [6, 10, 2], [8, 12, 3], [11, 7, 2], [14, 5, 2]]; this.bass = B.filter((_, j) => j === 0 || R() < 0.72); this.k.tempo(s.bpm); }
  start(bar) { if (this.on) return; this.on = true; this.load(this.n, bar ?? Math.floor(Math.random() * 24)); this.next = this.a.ctx.currentTime + 0.06; }
  stop() { this.on = false; }
  /** The echo is shared by all players, so what each sends there has to follow its volume. */
  vol(v, k = 0.25) { if (v === this.v) return; this.v = v; const t = this.a.ctx.currentTime; this.g.gain.setTargetAtTime(v, t, k); this.k.rs.gain.setTargetAtTime(v, t, k); }
  tick(ahead = 0.22) {
    if (!this.on) return; const x = this.a.ctx, now = x.currentTime; if (this.next < now - 0.3) this.next = now + 0.03; while (this.next < now + ahead) {
      if (this.talk > 0) { this.next += this.st; this.talk -= this.st; if (this.talk <= 0) { this.n++; this.load(this.n); } continue; } let b = this.bar, sec = 'verse'; const loop = this.id === 'score' || this.id === 'theme'; if (!loop) { for (const [n, l] of FORM) { if (b < l) { sec = n; break; } b -= l; sec = null; } if (!sec) { this.talk = 5.5; this.onEnd?.(this.s, this.songs[(this.n + 1) % this.songs.length]); continue; } }
      const c = this.s.prog[Math.floor(this.bar / (this.id === 'score' ? 2 : 1)) % this.s.prog.length], root = this.s.key + c[0]; PLAY[this.id](this.k, this.next, this.i, this.bar, { s: this.s, R: this.R, st: this.st, ch: CH[c[1]], root, sc: SCALE[this.s.sc], sec, mel: sec === 'break' ? this.mel2 : this.mel, bass: this.bass, level: this.level }); this.next += this.st; if (++this.i >= 16) { this.i = 0; this.bar++; } }
  }
}

/** Evens out the measured loudness of each player. */
const TRIM = { halogen: 1.25, tidewater: 0.95, cinder: 0.62, calma: 1.45, score: 1.3, theme: 1.5 };
const TALK = {
  halogen: ['Halogen 98. If the ground is moving, it\'s either the bass or the mountain.', 'Bats here. Somebody\'s towed my car again. I respect the craft.', 'That one goes out to everyone stuck behind the ferry queue.', 'Thorne Geothermal says the tremors are "settling in". So is my landlord.', 'It\'s late, and the lamps on Lanternside are all lit. One more song, then everybody to bed.'],
  tidewater: ['Tidewater FM. Breathe out. Now breathe out again.', 'Sister Marlow with you. The tide is low and so is this bassline.', 'A listener asks what key the volcano hums in. It\'s E. It has always been E.', 'Lost: one small boat, answers to Kevin. Try the harbour, Kevin.'],
  cinder: ['CINDER PIRATE! We\'re broadcasting from a van and the van is moving!', 'Constabulary says this station does not exist. Correct. Turn it up.', 'Shout to the lads on the rim road, please slow down, please never slow down.', 'DJ Fumarole! I have not slept since the last tremor!'],
  calma: ['Radio Calma. The ferry leaves at six, or at seven, or tomorrow.', 'Here is Inês, and here is a little breeze.', 'Water temperature at The Strand: pleasant. Water temperature at the crater: please do not.', 'A quiet evening is forecast. We are choosing to believe it.'],
};

export class Radio {
  constructor(audio) {
    this.a = audio; this.i = 0; this.on = false; this.players = {}; this.cueName = null; this.heat = 0; this.shown = 0; this.news = [];
    bus.on('entered', (v) => { if (v.kind === 'bike' || v.type === 'police' || v.kind === 'boat' || v.kind === 'balloon' || v.spec.open || v.spec.jingle) { this.on = false; return; } if (v.station === undefined) v.station = v.type === 'tow' ? 0 : Math.random() < 0.12 ? -1 : (Math.random() * STATIONS.length) | 0; this.i = v.station < 0 ? this.i : v.station; this.on = v.station >= 0; if (this.on) setTimeout(() => this.show(), 700); }); bus.on('exited', () => { this.on = false; });
  }
  get station() { return this.on ? STATIONS[this.i] : null; }
  show() { const s = this.station; G.ui?.station(s, s && this.players[s.id]?.s); }
  next(d = 1) { const v = G.player.veh; if (!v) return; if (!this.on) { this.on = true; this.i = d > 0 ? 0 : STATIONS.length - 1; } else { this.i += d; if (this.i >= STATIONS.length || this.i < 0) { this.on = false; this.i = 0; } } v.station = this.on ? this.i : -1; this.a.ui('click'); this.show(); }
  player(id) { let p = this.players[id]; if (p) return p; const def = STATIONS.find((s) => s.id === id); const songs = def ? def.songs : id === 'score' ? [{ bpm: 138, key: 40, sc: 'min', prog: [[0, 'm'], [0, 'm'], [1, 'M'], [-2, 'm']], seed: 9 }] : [{ bpm: 88, key: 45, sc: 'min', prog: [[0, 'm9'], [-4, 'M7'], [3, 'M7'], [-2, 's4']], seed: 61 }]; p = this.players[id] = new Player(this.a, id, songs, this.a.mus); if (def) p.onEnd = (s, n) => this.dj(def, s, n); return p; }
  dj(def, s, n) { const t = this.news.length ? this.news.shift() : pick(TALK[def.id]); G.ui?.sub(def.host, t, 5.2); this.a.voice(t, null, { halogen: 128, tidewater: 170, cinder: 140, calma: 205 }[def.id], 0.4, 4.6); void s; void n; setTimeout(() => this.on && STATIONS[this.i] === def && this.show(), 5600); }
  /** Mission music: 'score' with an intensity, 'theme', or null to hand back control. */
  cue(name, level = 1) { this.cueName = name; this.cueLevel = level; }
  update(dt) {
    const x = this.a.ctx; if (!x || G.paused || (x.state !== 'running' && !this.a.offline)) return; const P = G.player, cue = this.cueName, h = G.police?.heat || 0; this.heatLv = lerp(this.heatLv || 0, h >= 2 && G.police.seen ? h : h >= 3 ? 1 : 0, clamp(dt * 0.6)); const inCar = this.on && P?.veh && !P.dead, chase = !inCar && this.heatLv > 1.2 && !G.settings.noScore; const want = {}; if (cue === 'theme') want.theme = 0.8; else if (cue === 'score' && !inCar) want.score = 0.62; else if (chase) want.score = 0.55; if (inCar && cue !== 'theme') want[STATIONS[this.i].id] = P.veh && G.cam?.vmode === 2 ? 0.9 : 0.72;
    for (const id in want) { want[id] *= TRIM[id]; const p = this.player(id); if (!p.on) p.start(id === 'theme' || id === 'score' ? 0 : undefined); if (id === 'score') p.level = cue === 'score' ? this.cueLevel : clamp(Math.round(this.heatLv - 1), 0, 3); p.vol(want[id]); p.idle = 0; } for (const id in this.players) if (!want[id]) { const p = this.players[id]; if (p.on) { p.vol(0); p.idle = (p.idle || 0) + dt; if (p.idle > 1.4) p.stop(); } } for (const id in this.players) this.players[id].tick(); void rand;
  }
}
