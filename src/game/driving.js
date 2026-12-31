import { G } from '../core/ctx.js';
import { clamp, lerp, smooth } from '../core/util.js';
import { measure, sampleLine, project, route, nearestEdge } from '../world/roads.js';
import { ROAD } from '../world/layout.js';
import { clearLine, castRay } from '../world/colliders.js';

/** Steering and speed primitives shared by traffic, police, racers and scripted cars. */
const P = {}, Q = {}, R = {};

/** Aim the front wheels so the car's arc passes through ( tx, tz ). Returns the lateral offset. */
export function steerTo(v, tx, tz) {
  // at speed a car points into the bend while travelling wide of it, so steer by where it is going, not where it is looking
  let fx = v.Z.x, fz = v.Z.z; const k = v.fwd > 6 ? smooth(6, 18, v.speed) * 0.85 : 0; if (k) { const l = Math.hypot(v.v.x, v.v.z) || 1, vx = v.v.x / l, vz = v.v.z / l; if (vx * fx + vz * fz > 0.9) { fx += (vx - fx) * k; fz += (vz - fz) * k; } } const n = Math.hypot(fx, fz) || 1; fx /= n; fz /= n;
  const dx = tx - v.p.x, dz = tz - v.p.z, lx = dx * fz - dz * fx, lz = dx * fx + dz * fz, s = v.spec, L2 = Math.max(4, lx * lx + lz * lz), sp = Math.abs(v.fwd), base = (s.zf ?? 1.4) - (s.zr ?? -1.4);
  const max = (s.lock || 0.6) * lerp(1, 0.16, smooth(4, 46, sp)); let a = Math.atan((2 * lx * base) / L2); if (lz < 0) a = Math.sign(lx || 1) * max; v.steer = clamp((a / max) * 1.12, -1, 1); return lx;
}
/** Throttle or brake towards a target speed. */
export function speedTo(v, want, hard = 1) { const f = v.fwd, e = want - f; if (want < 0.3 && Math.abs(f) < 0.6) { v.throttle = 0; v.hand = true; return; } v.hand = false; v.throttle = e > 0 ? clamp(e * 0.42 * hard + 0.06) : clamp(e * 0.16 * hard, -1, 0); }

const STEP = 5;
/** Curvature every few metres along a path, smoothed so that coarse polylines read as the curves they stand for. */
function bends(path, loop) {
  if (path.bend) return path.bend; const L = path.len, n = Math.max(2, Math.ceil(L / STEP) + 1), h = 11, k = new Float32Array(n), out = new Float32Array(n), at = (u) => (loop ? (u + L) % L : clamp(u, 0, L));
  for (let i = 0; i < n; i++) { const s = i * STEP; sampleLine(path, at(s - h), P); sampleLine(path, at(s), Q); sampleLine(path, at(s + h), R); const ax = Q.x - P.x, az = Q.z - P.z, bx = R.x - Q.x, bz = R.z - Q.z, la = Math.hypot(ax, az), lb = Math.hypot(bx, bz); k[i] = la < 1 || lb < 1 ? 0 : (2 * Math.acos(clamp((ax * bx + az * bz) / (la * lb), -1, 1))) / (la + lb); }
  for (let i = 0; i < n; i++) out[i] = k[i] * 0.5 + (k[Math.max(0, i - 1)] + k[Math.min(n - 1, i + 1)]) * 0.25; return (path.bend = out);
}
/** Fastest speed that still makes the bends ahead. */
export function bendSpeed(path, s, v, top, grip, loop) {
  const K = bends(path, loop), n = K.length, f = Math.max(6, v.fwd), b = v.spec.brake * 0.58, reach = 12 + f * 0.5 + (f * f) / (2 * b), g = grip * 8.3; let lim = top * top;
  for (let d = 0; d < reach; d += STEP) { let i = Math.round((s + d) / STEP); if (i >= n) { if (!loop) break; i %= n - 1; } const k = K[i]; if (k > 2e-3) lim = Math.min(lim, g / k + 2 * b * Math.max(0, d - 4)); } return Math.sqrt(lim);
}

/** Follows a polyline quickly: racers, escaping targets and pursuing police all use it. */
export class Pilot {
  constructor(v, pts, o = {}) { this.v = v; this.o = { top: 40, grip: 0.92, off: 0, loop: false, avoid: true, ...o }; this.set(pts); this.stuck = 0; this.back = 0; this.side = 0; this.done = false; this.t = 0; this.trim = 0; this.bands = []; this.cap = 1e9; this.lim = 5; this.still = true; }
  set(pts) { this.path = pts.cum ? pts : measure(pts.map((p) => ({ x: p.x, y: p.y ?? 0, z: p.z }))); this.s = project(this.path, this.v.p.x, this.v.p.z).s; this.done = false; }
  get left() { return this.path.len - this.s; }
  update(dt) {
    const v = this.v, o = this.o, path = this.path; this.t += dt; if (v.dead || this.done) { v.throttle = 0; if (this.done) speedTo(v, 0); return; }
    if (this.back > 0) { this.back -= dt; v.throttle = -0.9; v.hand = false; v.steer = this.bs || 0; return; }
    const pr = project(path, v.p.x, v.p.z, this.s, 40); this.s = pr.s; if (pr.d > 40) { const q = project(path, v.p.x, v.p.z); this.s = q.s; } if (path.len - this.s < 5) { if (o.loop) this.s = 0; else { this.done = true; o.onEnd?.(this); return; } }
    const f = Math.max(0, v.fwd), look = 5 + f * 0.42; sampleLine(path, o.loop ? (this.s + look) % path.len : Math.min(path.len, this.s + look), P); const lat = pr.side * pr.d; if (o.avoid) this.dodge(dt, f, lat); let off = o.off + this.side; const e = off - lat; this.trim = f > 12 && Math.abs(e) < 2.6 && this.still ? clamp(this.trim + (e * 1.3 - this.trim * 0.25) * dt, -3.6, 3.6) : this.trim * (1 - Math.min(1, 1.2 * dt)); off += clamp(e * 0.3, -1.2, 1.2) + this.trim; if (o.avoid) off = clamp(off, -this.lim - 0.4, this.lim + 0.4); let want = Math.min(o.top * (o.boost || 1), bendSpeed(path, this.s, v, o.top * (o.boost || 1), o.grip * (v.surf?.mu ?? 1) * v.spec.grip, o.loop)); const tx = P.x - P.tz * off, tz = P.z + P.tx * off; const lx = steerTo(v, tx, tz); if (Math.abs(lx) > look * 0.7) want = Math.min(want, 9); want = Math.min(want, this.cap); speedTo(v, want, 1.7);
    if (f < 1.2 && want > 4) { this.stuck += dt; if (this.stuck > 1.5) { this.stuck = 0; this.back = 1.1 + Math.random() * 0.5; this.bs = v.steer > 0 ? -0.9 : 0.9; } } else this.stuck = Math.max(0, this.stuck - dt * 2);
  }
  /**
   * Find a gap between the cars ahead and drift into it. Works in road space:
   * every car in the way blocks a strip, and the nearest free strip wins.
   * Leaves `cap`, the speed that is safe while still behind something.
   */
  dodge(dt, f, lat) {
    const v = this.v, o = this.o, path = this.path, hw = v.spec.half[0]; this.cap = 1e9; this.near = null; if ((this.wideT = (this.wideT || 0) - dt) < 0) { this.wideT = 0.6; const e = nearestEdge(v.p.x, v.p.z); this.lim = (e.d < 14 ? ROAD[e.edge.type].hw : 5.5) - hw - 0.35; }
    const lim = this.lim, wrap = (u) => (o.loop ? (u + path.len) % path.len : clamp(u, 0, path.len)), B = this.bands; B.length = 0; sampleLine(path, this.s, R); const tx = R.tx, tz = R.tz, reach = 16 + f * 2.3;
    for (const c of G.fleet.list) {
      if (c === v || c === o.ignore || c.towed) continue; const dx = c.p.x - v.p.x, dz = c.p.z - v.p.z; if (dx * dx + dz * dz > reach * reach || Math.abs(c.p.y - v.p.y) > 4) continue; const al = dx * tx + dz * tz; if (al < -2) continue;
      sampleLine(path, wrap(this.s + al), Q); const a2 = (c.p.x - Q.x) * Q.tx + (c.p.z - Q.z) * Q.tz; if (Math.abs(a2) > 1) sampleLine(path, wrap(this.s + al + a2), Q); const cl = (c.p.x - Q.x) * -Q.tz + (c.p.z - Q.z) * Q.tx, cs = Math.abs(c.Z.x * Q.tx + c.Z.z * Q.tz), sn = Math.sqrt(Math.max(0, 1 - cs * cs)), wide = c.spec.half[0] * cs + c.spec.half[2] * sn, long = c.spec.half[2] * cs + c.spec.half[0] * sn; if (Math.abs(cl) - wide > lim + hw + 0.4) continue;
      const cv = c.v.x * Q.tx + c.v.z * Q.tz, gap = al + a2 - long - v.spec.half[2]; if (gap < -long - v.spec.half[2] || cv > f + 0.3 && cv > 4) continue; const close = Math.max(f, 3) - cv; if (gap > 9 + close * 1.7) continue; const air = 0.55 + Math.min(0.5, close * 0.012); B.push({ lo: cl - wide - hw - air, hi: cl + wide + hw + air, gap, cv, close, cl, w: wide + hw });
    }
    if (!B.length) { this.side += (0 - this.side) * Math.min(1, 0.9 * dt); this.still = Math.abs(this.side) < 1.5; return; }
    const free = (u) => B.every((b) => u <= b.lo + 1e-3 || u >= b.hi - 1e-3), cost = (u) => { let k = Math.abs(u - lat) * 0.7 + Math.abs(u - o.off - this.side) * 0.4 + Math.abs(u - o.off) * 0.3 + Math.abs(u) * 0.05; for (const b of B) if (b.gap < 6 && ((lat <= b.cl && u > b.cl) || (lat >= b.cl && u < b.cl))) k += 5; return k; }; const cur = o.off + this.side; let best = null, bc = 1e9; for (const u of [o.off, cur, ...B.flatMap((b) => [b.lo, b.hi])]) { if (Math.abs(u) > lim || !free(u)) continue; const k = cost(u); if (k < bc) { bc = k; best = u; } }
    const to = best ?? clamp(cur, -lim, lim), rate = 2.6 + f * 0.13, d = to - o.off - this.side; this.side += clamp(d, -rate * dt * 1.6, rate * dt * 1.6); const move = Math.abs(to - lat); this.still = Math.abs(d) < 0.3; this.to = to; this.best = best;
    for (const b of B) { if (Math.abs(lat - b.cl) > b.w + 0.2) continue; const need = move / rate * 1.25 + 0.4; if (best !== null && b.gap / Math.max(0.5, b.close) > need && b.gap > 1.5 + move) continue; const c = Math.max(0, b.cv) + Math.sqrt(13 * Math.max(0, b.gap - 1.2)) * (best === null ? 0.8 : 1) + (best === null ? 0 : 1.6); if (c < this.cap) { this.cap = c; this.near = b; } }
    // nose to tail with something parked: back off and take a run at the gap
    const n = this.near; if (n && best !== null && f < 1.6 && n.cv < 1 && n.gap < 1.6 + move * 0.9) { this.jam = (this.jam || 0) + dt; if (this.jam > 0.45) { this.jam = 0; this.back = 0.9 + move * 0.12; this.bs = to > lat ? 0.5 : -0.5; } } else this.jam = 0;
  }
}

/** Straight-line pursuit with a route fallback when buildings are in the way. */
export class Hunter {
  constructor(v, o = {}) { this.v = v; this.o = { top: 50, ...o }; this.pilot = null; this.next = 0; this.back = 0; this.stuck = 0; this.see = false; }
  update(dt, tx, tz, tvx = 0, tvz = 0, gap = 0) {
    const v = this.v, dx = tx - v.p.x, dz = tz - v.p.z, D = Math.hypot(dx, dz), f = v.fwd; this.next -= dt; this.D = D; if (v.dead) return;
    if (this.back > 0) { this.back -= dt; v.throttle = -1; v.hand = false; v.steer = this.bs; return; }
    if (this.next <= 0) { this.next = 0.5 + Math.random() * 0.35; const y = v.p.y + 0.5, g = G.player; this.see = D < 95 && clearLine(v.p.x, y, v.p.z, tx, (g?.y ?? y) + 0.9, tz); if (!this.see && (!this.pilot || this.pilot.done || Math.hypot(tx - this.rx, tz - this.rz) > Math.min(60, 14 + D * 0.22) || this.pilot.stuck > 1.2)) { const r = route(v.p.x, v.p.z, tx, tz); this.rx = tx; this.rz = tz; if (this.pilot) this.pilot.set(r); else this.pilot = new Pilot(v, r, { top: this.o.top, grip: 1.08, ignore: G.player?.veh }); this.pilot.o.off = 1.7; } }
    if (!this.see && this.pilot && !this.pilot.done) { this.pilot.o.top = this.o.top; this.pilot.o.boost = 1 + clamp((D - 40) / 160) * 0.35; this.pilot.o.ignore = G.player?.veh; this.pilot.update(dt); return; }
    const lead = clamp(D / Math.max(12, Math.abs(f)), 0, 1.1), px = tx + tvx * lead, pz = tz + tvz * lead, sp = Math.hypot(tvx, tvz); steerTo(v, px, pz); const al = Math.abs(v.steer); let want = Math.min(this.o.top, D < gap + 4 ? sp * 0.96 : sp + 4 + (D - gap) * 0.75); if (al > 0.75) want = Math.min(want, 13); if (gap && D < gap) want = Math.min(want, sp - 1); // feel for walls ahead
    const h = Math.abs(f) > 4 ? castRay(v.p.x, v.p.y + 0.2, v.p.z, v.Z.x, 0, v.Z.z, 7 + Math.abs(f) * 0.7, true, (c) => !c.brk) : null; if (h && h.t < D) { want = Math.min(want, Math.max(4, (h.t - 4) * 1.3)); v.steer = clamp(v.steer + (h.nx * v.X.x + h.nz * v.X.z) * 0.9, -1, 1); } speedTo(v, want, 2); if (al > 0.92 && f > 11) v.hand = true;
    if (Math.abs(f) < 1 && want > 4) { this.stuck += dt; if (this.stuck > 1.3) { this.stuck = 0; this.back = 1.2; this.bs = v.steer > 0 ? -1 : 1; } } else this.stuck = 0;
  }
}
