import { G, bus, ease } from '../core/ctx.js';
import { clamp, money } from '../core/util.js';
import { Script } from '../core/script.js';
import { CAST } from './looks.js';
import { clock } from './race.js';
import { GOLD, Job, level } from './job.js';
import { MISSIONS } from './jobs/index.js';

/** Keeps the list of jobs: who is waiting where, what is running, and what happens when it goes wrong. */
export class Story {
  constructor(h) { this.h = h; this.total = MISSIONS.length; this.done = []; this.best = {}; this.offer = null; this.job = null; this.seq = null; }
  get active() { return this.job; }
  get progress() { return Math.round((this.done.length / this.total) * 100); }
  skipped() { const I = G.input; return I.take('skip') || I.take('confirm'); }
  reset() { this.stop(); this.done = []; this.best = {}; }
  stop() { this.seq?.stop(); this.seq = null; if (this.job) { this.job.halted = true; this.job.tidy(true); this.job = null; } this.drop(); }
  restore(done, best) { this.done = done.filter((id) => MISSIONS.some((d) => d.id === id)); this.best = { ...best }; }
  free() { this.drop(); }

  update(dt) {
    if (this.seq) { this.seq.update(dt); if (this.seq?.done) this.seq = null; } const j = this.job;
    if (j) { if (j.halted) return; j.tick(dt); if (j.halted) return; if (j.failed) this.lose(j.failed); else if (j.script?.done) this.win(); } else if (this.offer && G.started) this.meet(dt);
  }

  /* ---------------------------------------------------------------- between jobs */

  /** Put the next contact on the map. */
  next(from) { this.drop(); const i = MISSIONS.findIndex((d) => !this.done.includes(d.id)); if (i < 0 || G.free) return; const d = MISSIONS[i], a = d.at; this.offer = { i, d, x: a.x, z: a.z, y: level(a.x, a.z, a.y), yaw: a.yaw, ped: null, met: false, wait: from ? 6 : 0.5 }; const q = from?.[d.who]; if (q && !q.gone && !q.dead && Math.hypot(q.x - a.x, q.z - a.z) < 7) { this.wait(q, this.offer); if (Math.hypot(q.x - a.x, q.z - a.z) > 0.5) { q.path = [[a.x, a.z, 1.4]]; q.set('path'); } } G.ui.blip('story', { x: a.x, z: a.z, kind: 'letter', col: '#ffc24a', edge: true, top: true, route: 'soft' }); if (d.call) this.ring = { t: from ? 8 : 5, L: [...d.call] }; }
  /** Somebody standing about until Kai turns up. */
  wait(p, o) { o.ped = p; p.keep = p.god = p.brave = true; p.facing = o.yaw; p.watch = 11; }
  drop() { const o = this.offer; if (o?.ped && !o.ped.gone) G.peds.remove(o.ped); this.offer = null; this.ring = null; G.ui.blip('story', null); }
  /** The contact waits at their spot and Kai walks up to them. */
  meet(dt) {
    const o = this.offer, P = G.player, c = CAST[o.d.who], D = Math.hypot(P.x - o.x, P.z - o.z), busy = G.act.race || G.act.job || G.act.script || G.menu; const r = this.ring; if (r && !busy && !G.police.heat && (r.t -= dt) < 0) { const l = r.L.shift(); if (l) { const m = /^([^:]+): (.*)$/.exec(l), k = CAST[m[1].toLowerCase()]; const T = m[1] === 'Kai' ? G.audio.voice(m[2], null, k.voice, 0.5, 7) : G.audio.phone(m[2], k?.voice ?? 130); r.t = clamp(Math.max((T || 0) + 0.35, m[2].length * 0.05 + 0.7), 1.4, 8); G.ui.sub(m[1], m[2], r.t + 0.1); if (!P.veh && !P.aiming && P.state === 'foot') P.human.play('phone', r.t + 0.3); } else { this.ring = null; if (o.d.tip) G.ui.help(o.d.tip, 9); } }
    if (c && D < 105 && !o.ped) { const p = (o.ped = G.peds.add(c.look, o.x, o.y, o.z, o.yaw, { keep: true, role: 'story', name: c.name, scale: 1 })); this.wait(p, o); } else if (o.ped && D > 150) { G.peds.remove(o.ped); o.ped = null; }
    if ((o.wait -= dt) > 0 || D > 95 || busy) return; const s = o.ped ? 1.25 : 0, x = o.x + Math.sin(o.yaw) * s, z = o.z + Math.cos(o.yaw) * s; if (Math.abs(P.y - o.y) < 14) G.fx.beacon(x, level(x, z, o.y + 0.6), z, 0.85, GOLD, 2.3); if (o.ped && !o.met && D < 13 && !P.veh) { o.met = true; o.ped.human.play('wave', 1.8); }
    if (P.veh ? D > 7 : D > 2.7) return; if (Math.abs(P.y - o.y) > 2.5) return; if (P.veh) { if (P.veh.speed < 4) G.ui.prompt(`${G.ui.key('enter')} Get out`); return; } if (P.state !== 'foot') return; if (G.police.heat) { G.ui.prompt('Lose the Constabulary first'); return; } G.ui.prompt(`${G.ui.key('use')} ${c ? `Talk to ${c.name.split(' ')[0] === 'Supt.' ? 'Crane' : c.name.split(' ')[0]}` : o.d.verb || 'Begin'}`); if (G.input.take('use')) this.begin(o.i);
  }

  /* ---------------------------------------------------------------- a job, start to finish */

  open(i) { this.begin(i, { fresh: true }); }
  begin(i, o = {}) {
    const d = MISSIONS[i]; if (!d || this.job) return; G.act.stop(); this.drop(); const j = (this.job = new Job(this, d, !!o.replay)); j.index = i;
    this.seq = new Script((function* () { G.lockMove = true; G.ui.prompt(''); G.ui.fade(1, o.fresh ? 0 : 0.35); yield o.fresh ? 0.05 : 0.42; G.lockMove = false; j.enter(0, true); })());
  }
  replay(id) { const i = MISSIONS.findIndex((d) => d.id === id); if (i < 0) return; if (this.job) { this.seq?.stop(); this.seq = null; this.job.halted = true; this.job.tidy(true); this.job = null; } this.begin(i, { replay: true }); }
  win() {
    const j = this.job, d = j.def, first = !this.done.includes(d.id), was = this.best[d.id], rec = !j.skipped && (!was || j.time < was), pay = Math.round(d.pay * (first ? 1 : 0.5)), rows = [['Time', clock(j.time)], ...j.rows, ['Paid', money(pay)]]; if (rec && was) rows.splice(1, 0, ['Best before', clock(was)]); if (rec) this.best[d.id] = Math.round(j.time * 10) / 10; if (j.skipped) rows.shift(); if (first) this.done.push(d.id); j.halted = true; const cast = { ...j.cast }; j.tidy(false); this.job = null;
    G.ui.card('pass', 'Job done', d.name, 6, rows); G.audio.ui('pass'); if (pay) bus.emit('cash', { n: pay, why: 'job' }); for (const l of d.news || []) G.radio.news.push(l); d.after?.(first); this.next(cast); this.h.save();
  }
  lose(why) { this.seq?.stop(); this.seq = new Script(this.losing(why)); }
  /** From the rules: the screen is already black. */
  lost(why) { if (!this.job) return; this.seq?.stop(); this.seq = new Script(this.losing(why, true)); }
  *losing(why, dark) {
    const j = this.job; j.halted = true; j.script?.stop(); j.hush(); G.ui.objective(''); G.radio.cue(null); G.ui.prompt(''); G.lockMove = true; if (!dark) { G.ui.card('lost', 'Job failed', why, 3); G.audio.ui('fail'); G.timeScale = 0.45; yield 1.05; G.ui.fade(1, 0.5); yield 0.28; } G.timeScale = 1; j.tidy(true); G.lockMove = true; const at = j.def.at; G.rules.put(at.x + Math.sin(at.yaw) * 3, at.z + Math.cos(at.yaw) * 3, at.yaw + Math.PI, { y: at.y, dark: true });
    let pick = null; j.lost = (j.lost || 0) + 1; const items = [[j.stage ? 'Try again from the checkpoint' : 'Try again', () => { pick = 'again'; }]]; if (j.lost >= ease(1, 2)) items.push(['Skip this part', () => { pick = 'skip'; }, 'Carry on from the next one']); items.push(['Leave it for now', () => { pick = 'leave'; }]); G.menus.choice({ title: 'Job failed', line: why, items }); yield () => pick; G.lockMove = false; if (pick === 'again') { j.refit(); j.enter(j.stage, true); return; } if (pick === 'skip') { this.onward(j); return; } this.job = null; G.ui.fade(0, 0.7); this.next();
  }
  /** Go straight to the next checkpoint, or to the end of the job if there are no more. */
  onward(j) { const S = j.def.stages; let k = j.stage + 1; while (k < S.length && !S[k].setup) k++; j.skipped = true; j.lost = 0; if (k < S.length) { j.refit(); j.enter(k, true); } else { const at = j.def.at; G.rules.put(at.x + Math.sin(at.yaw) * 3, at.z + Math.cos(at.yaw) * 3, at.yaw + Math.PI, { y: at.y }); this.win(); } }
  /** From the pause menu: this bit is not fun, so do the next bit. */
  skipPart() { const j = this.job; if (!j || j.halted) return; this.seq?.stop(); const me = this; this.seq = new Script((function* () { j.halted = true; j.script?.stop(); j.hush(); G.lockMove = true; G.ui.prompt(''); G.ui.fade(1, 0.35); yield 0.45; j.tidy(true); G.lockMove = false; me.onward(j); })()); }
  giveUp() { if (!this.job) return; this.seq?.stop(); const me = this; this.seq = new Script((function* () { const j = me.job; j.halted = true; j.script?.stop(); G.ui.fade(1, 0.35); yield 0.4; j.tidy(true); const at = j.def.at; G.rules.put(at.x + Math.sin(at.yaw) * 3, at.z + Math.cos(at.yaw) * 3, at.yaw + Math.PI, { y: at.y }); me.job = null; me.next(); })()); }

  view() { const now = this.job && !this.job.replay ? this.job.def.id : MISSIONS.find((d) => !this.done.includes(d.id))?.id; return { active: !!this.job, now: this.job ? this.job.def.now : undefined, list: G.free ? [] : MISSIONS.map((d) => ({ id: d.id, name: d.name, about: d.about, pay: d.pay, best: this.best[d.id] ? clock(this.best[d.id]) : '', state: this.done.includes(d.id) ? 'done' : d.id === now ? 'now' : 'todo' })) }; }
}
