import { G, ease } from '../core/ctx.js';
import { clamp } from '../core/util.js';
import { Script } from '../core/script.js';
import { measure, sampleLine, project, route } from '../world/roads.js';
import { floorAt, queryColliders } from '../world/colliders.js';
import { Pilot, speedTo } from './driving.js';

const P = {}, GOLD = [1.5, 0.75, 0.12], PALE = [0.35, 0.3, 0.2], WHITE = [1.2, 1.2, 1.3];
export const clock = (t) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`;
export const place = (n) => n + (['th', 'st', 'nd', 'rd'][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] || 'th');

/** Join way points by road, then round the corners off the way a racing driver would. */
export function course(way, loop = false) {
  const raw = [], stops = loop ? [...way, way[0]] : way;
  for (let i = 0; i + 1 < stops.length; i++) for (const p of route(stops[i][0], stops[i][1], stops[i + 1][0], stops[i + 1][1])) { const l = raw[raw.length - 1]; if (!l || Math.hypot(l.x - p.x, l.z - p.z) > 0.9) raw.push({ x: p.x, y: p.y ?? 4, z: p.z }); }
  if (loop && Math.hypot(raw[0].x - raw[raw.length - 1].x, raw[0].z - raw[raw.length - 1].z) > 1) raw.push({ ...raw[0] });
  const out = [raw[0]];
  for (let i = 1; i < raw.length - 1; i++) {
    const a = raw[i - 1], b = raw[i], c = raw[i + 1], la = Math.hypot(a.x - b.x, a.z - b.z), lc = Math.hypot(c.x - b.x, c.z - b.z), dot = ((b.x - a.x) * (c.x - b.x) + (b.z - a.z) * (c.z - b.z)) / (la * lc || 1);
    if (dot > 0.8) { out.push(b); continue; }
    const cut = Math.min(17, la * 0.45, lc * 0.45), p = { x: b.x + ((a.x - b.x) / la) * cut, y: b.y, z: b.z + ((a.z - b.z) / la) * cut }, q = { x: b.x + ((c.x - b.x) / lc) * cut, y: b.y, z: b.z + ((c.z - b.z) / lc) * cut };
    for (let k = 0; k <= 7; k++) { const t = k / 7, u = 1 - t; out.push({ x: p.x * u * u + 2 * b.x * u * t + q.x * t * t, y: b.y, z: p.z * u * u + 2 * b.z * u * t + q.z * t * t }); }
  }
  out.push(raw[raw.length - 1]); return measure(out);
}

/** Is there a guard rail between these two spots? */
const near = [], fenced = (a, b) => { queryColliders((a.x + b.x) / 2, (a.z + b.z) / 2, Math.hypot(a.x - b.x, a.z - b.z) / 2 + 2, near); return near.some((c) => { if (!c.road) return false; const u = (a.x - c.x) * c.cs - (a.z - c.z) * c.sn, w = (b.x - c.x) * c.cs - (b.z - c.z) * c.sn, f = (a.x - c.x) * c.sn + (a.z - c.z) * c.cs, g = (b.x - c.x) * c.sn + (b.z - c.z) * c.cs; return u * w < 0 && Math.abs(f + ((g - f) * u) / (u - w)) < c.hz + 0.3; }); };
/**
 * A street race: grid, countdown, gates, rivals who keep it close, and a result.
 * o: { way | path, loop, laps, rivals: [{ type, color, top, grip, look }], end( result ), lineAt, gap, reach, runoff, traffic }
 */
export class Race {
  constructor(o) {
    this.o = o; this.path = o.path || course(o.way, o.loop); this.line = o.lineAt ?? 40; this.laps = o.loop ? o.laps || 1 : 1; this.reach = o.reach ?? 12.5; this.time = 0; this.state = 'grid'; this.cars = []; this.away = 0; this.late = 0;
    const L = this.path.len, total = o.loop ? L * this.laps : L - this.line - (o.runoff ?? 26), n = Math.max(3, Math.round(total / (o.gap || 125))); this.total = total; this.gates = [];
    for (let i = 1; i <= n; i++) { const at = (total * i) / n, s = (this.line + at) % L; sampleLine(this.path, s, P); this.gates.push({ at, x: P.x, y: P.y, z: P.z }); }
    this.next = 0;
  }
  /** Line everyone up. The player starts at the back, where the fun is. */
  grid(v) {
    const { path, line } = this, n = this.o.rivals.length, spot = (i) => { sampleLine(path, line - 7 - Math.floor(i / 2) * 7.5, P); const s = i % 2 ? 2.2 : -2.2, x = P.x - P.tz * s, z = P.z + P.tx * s; return [x, Math.max(floorAt(x, z, P.y + 1.6, 1), P.y - 0.3), z, Math.atan2(P.tx, P.tz)]; };
    this.o.rivals.forEach((r, i) => {
      const [x, y, z, yaw] = spot(i), c = G.fleet.spawn(r.type, x, y, z, yaw, { color: r.color, role: 'mission' }); c.keep = true; c.engineOn = true; c.npc = { look: r.look ?? G.traffic.lookFor(r.type), hp: 400 }; c.dirt = 0.1; c.hp = c.spec.hp * 2; // they take knocks better than they should
      this.cars.push({ v: c, r, s: line - 7, lap: 0, at: 0, pilot: new Pilot(c, path, { top: r.top ?? c.spec.top * 0.8, grip: r.grip ?? 0.95, loop: this.o.loop, off: i % 2 ? 1.4 : -1.4 }), done: 0 });
    });
    const [x, y, z, yaw] = spot(n); v.setPose(x, y, z, yaw); v.hand = true; v.wake(); this.me = { v, s: line - 7, lap: 0, at: 0, best: 0, done: 0 }; G.cam.snap(yaw, -0.14); G.cam.free = 9; G.traffic.fresh = true;
    this.dens = G.traffic.density; G.traffic.density = this.dens * (this.o.traffic ?? (this.o.loop ? 0 : 0.35)); const near = this.o.loop ? 1e9 : 60; for (const c of [...G.traffic.auto]) if (Math.hypot(c.p.x - x, c.p.z - z) < near && !c.keep) G.traffic.drop(c); // circuits are closed to traffic
    for (const c of [...G.fleet.list]) if (c !== v && !c.keep && !c.driver && Math.hypot(c.p.x - x, c.p.z - z) < 34 && project(path, c.p.x, c.p.z).d < 4.4) { if (c.spot) { c.spot.car = null; c.spot.used = true; } G.fleet.remove(c); }
  }
  start(v) { this.grid(v); this.script = new Script(this.count()); this.state = 'count'; G.lockMove = true; return this; }
  *count() { yield 0.9; for (const n of ['3', '2', '1']) { G.ui.card('count', n, '', 0.85); G.audio.ui('count'); yield 1; } G.ui.card('count', 'Go', '', 0.9); G.audio.ui('go'); G.lockMove = false; this.state = 'run'; for (const c of this.cars) { c.v.hand = false; c.v.v.addScaledVector(c.v.Z, 1.5); } }

  /** Easy rivals wait for a driver who is behind, most of all near the flag, and never quite catch one who is in front. */
  kind(gap, c) { const k = clamp(0.88 + gap / (gap > 0 ? 1100 : 150), 0.34, 0.96); return gap < 6 && this.total - c.at < 220 ? Math.min(k, 0.3) : k; }

  /** Distance covered since the line, counting laps. */
  track(c) {
    const L = this.path.len, was = c.s, p = c.v.p; let q = project(this.path, p.x, p.z, c.s, 70);
    if (this.o.loop) { const o = was > L - 90 ? project(this.path, p.x, p.z, 0, 90) : was < 90 ? project(this.path, p.x, p.z, L, 90) : null; if (o && o.d < q.d - 0.01) q = o; } // the circuit's end is also its start
    c.s = q.s; if (this.o.loop) { if (was - c.s > L * 0.5) c.lap++; else if (c.s - was > L * 0.5) c.lap--; } return c.lap * L + c.s - this.line;
  }

  update(dt) {
    if (this.state === 'over') return; this.script?.update(dt); const P0 = G.player, me = this.me, v = me.v;
    if (this.state === 'count') { for (const c of this.cars) speedTo(c.v, 0); v.v.x *= 0.9; v.v.z *= 0.9; return; }
    this.time += dt; const g = this.gates[this.next]; me.at = Math.min(this.track(me), g ? g.at : this.total);
    for (const c of this.cars) {
      if (c.v.gone || c.v.dead) { c.out = true; continue; } c.at = this.track(c); const gap = me.at - c.at; c.pilot.o.boost = ease(this.kind(gap, c), clamp(1 + gap / (gap > 0 ? 330 : 420), 0.8, 1.26) * (this.time < 4 ? 0.92 : 1)); if (!c.done && c.at >= this.total) { c.done = this.time; if (!this.o.loop) c.pilot.o.top = 12; } if (!this.o.loop && c.done && c.pilot.left < 14) { speedTo(c.v, 0); c.v.steer = 0; } else c.pilot.update(dt);
      if (c.v.Y.y < 0.2 || c.pilot.lost) { c.flip = (c.flip || 0) + dt; } else c.flip = 0; if (c.flip > 3 && !G.fleet.frustum.containsPoint(c.v.p)) { sampleLine(this.path, c.s, P); c.v.setPose(P.x, P.y + 0.1, P.z, Math.atan2(P.tx, P.tz)); c.flip = 0; }
    }
    // the gate ahead, and a hint of the one after
    if (g) {
      const w = Math.min(6.4, this.reach * 0.62); G.fx.beacon(g.x, g.y - 0.1, g.z, w, this.next === this.gates.length - 1 ? WHITE : GOLD, 9); const h = this.gates[this.next + 1]; if (h) G.fx.beacon(h.x, h.y - 0.1, h.z, w * 0.72, PALE, 6);
      const last = this.next === this.gates.length - 1; if (this.blip !== this.next) { this.blip = this.next; G.ui.blip('gate', { x: g.x, z: g.z, y: g.y, kind: last ? 'flag' : 'goal', col: '#ffc24a', route: true, top: true, quiet: true }); if (h) G.ui.blip('gate2', { x: h.x, z: h.z, kind: 'dot', col: '#b98d3c', quiet: true }); else G.ui.blip('gate2', null); }
      if (P0.veh === v && Math.hypot(v.p.x - g.x, v.p.z - g.z) < this.reach && Math.abs(v.p.y - g.y) < 14) { this.next++; if (this.next < this.gates.length) { G.audio.ui('check'); if (this.o.loop && this.laps > 1) { const lap = Math.floor((g.at + 1) / this.path.len); if (lap !== me.lapS && lap > 0) { me.lapS = lap; G.ui.toast(lap === this.laps - 1 ? 'Final lap' : `Lap ${lap + 1}`, 'good'); } } } else return this.finish(); }
    }
    this.pos = 1 + this.cars.filter((c) => !c.out && (c.done || c.at > me.at)).length; const n = this.cars.length + 1; G.ui.bar('pos', 'Position', `${place(this.pos)} of ${n}`, this.pos === 1 ? 'good' : ''); G.ui.bar('gate', this.o.loop && this.laps > 1 ? `Lap ${Math.min(this.laps, 1 + Math.floor((this.gates[Math.max(0, this.next - 1)].at + 1) / this.path.len))} of ${this.laps}` : 'Gate', `${this.next} / ${this.gates.length}`); G.ui.bar('time', 'Time', clock(this.time));
    // over the edge, behind the rail, on its roof or in the sea: one press puts him back on the tarmac, and on Easy it happens by itself
    const soft = ease(true, false), wet = v.drowned > 0.4, over = v.Y.y < 0.3; if (P0.veh === v) { const q = project(this.path, v.p.x, v.p.z, me.s, 70), low = v.p.y < sampleLine(this.path, q.s, P).y - 7; this.astray = q.d > Math.min(15, this.reach * 1.5) || low || over || wet || (q.d > 7 && fenced(v.p, P)) ? (this.astray || 0) + dt : 0; if (this.astray > 0.8 && !v.dead) { G.ui.prompt(`${G.ui.key('use')} Back to the road`); if (G.input.take('use')) this.rescue(); else if (soft && v.speed < 12 && this.astray > (wet ? 1.6 : 4)) { this.rescue(); G.ui.toast('Back on the road'); } } }
    // reasons to stop
    if (P0.dead || P0.state === 'busted') return this.end(null); if (P0.veh !== v) { this.away += dt; G.ui.help(`Get back in the car: ${Math.ceil(14 - this.away)}`, 0.4); if (this.away > 14 || v.dead || v.gone) return this.end({ why: v.dead || v.gone ? 'Your car did not make it' : 'You walked away' }); if (this.away > 0.8 && P0.state === 'foot' && (wet || over || this.astray > 0.8 || Math.hypot(v.p.x - P0.x, v.p.z - P0.z) > 12)) { G.ui.prompt(`${G.ui.key('use')} Back in the race`); if (G.input.take('use')) { P0.board(v); this.rescue(); } } } else this.away = Math.max(0, this.away - dt * 2);
    if (this.cars.some((c) => c.done) && this.cars.every((c) => c.done || c.out)) { this.late += dt; if (this.late > 20) G.ui.help(`They are packing up: ${Math.ceil(45 - this.late)}`, 0.4); if (this.late > 45) return this.end({ why: 'Everyone else has gone home' }); }
  }
  /** Set the player's car down where it left the course, standing still. */
  rescue() { const v = this.me.v, g = this.gates[this.next], from = this.next ? this.gates[this.next - 1].at : 0, top = g ? g.at : this.total; let s = Math.max(from, Math.min(this.me.at, top)); if (Math.abs(s - this.back) < 14) s = Math.max(s, Math.min(this.back + 14, top - 2)); this.back = s; /* twice in one place: a little further on */ sampleLine(this.path, (this.line + s + this.path.len) % this.path.len, P); v.setPose(P.x, Math.max(floorAt(P.x, P.z, P.y + 1.6, 1), P.y - 0.3), P.z, Math.atan2(P.tx, P.tz)); v.v.set(0, 0, 0); v.w.set(0, 0, 0); v.drowned = 0; v.engineOn = true; v.wake(); this.astray = 0; this.me.s = project(this.path, P.x, P.z).s; G.cam.snap(v.yaw, -0.14); G.ui.blink(0.4); G.audio.ui('back'); }
  finish() { const pos = 1 + this.cars.filter((c) => c.done).length; this.end({ pos, time: this.time, n: this.cars.length + 1 }); }
  end(result) { if (this.state === 'over') return; this.clean(); this.state = 'over'; this.o.end?.(result); }
  clean() { this.script?.stop(); G.lockMove = false; if (this.dens !== undefined) { G.traffic.density = this.dens; this.dens = undefined; } for (const id of ['pos', 'gate', 'time']) G.ui.unbar(id); G.ui.blip('gate', null); G.ui.blip('gate2', null); }
  /** Leave rivals to drive off, or take them away. */
  stop(now) { if (this.state !== 'over') { this.clean(); this.state = 'over'; } for (const c of this.cars) { if (c.v.gone) continue; c.v.keep = false; if (now) G.fleet.remove(c.v); else if (!G.traffic.takeBack(c.v)) c.v.npc = null; } this.cars.length = 0; }
}
