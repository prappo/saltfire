import * as THREE from 'three';
import { G, bus, ease } from '../core/ctx.js';
import { TAU, clamp, damp, money, smooth } from '../core/util.js';
import { waveAt } from '../gfx/water.js';
import { hoopGeo } from '../world/wonders.js';
import { clock } from './race.js';

/**
 * Hoops to fly or sail through, one after another. The first one is always there for anybody
 * with the right kind of craft: go through it and the clock starts. Nothing can go wrong, a
 * missed hoop simply waits.
 */
const GOLD = '#ffc53a', PALE = '#fff4dc', TEAL = '#3fe0cf', p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3(), m = new THREE.Matrix4(), UP = new THREE.Vector3(0, 1, 0), col = new THREE.Color();
export const COURSES = [
  { id: 'hoops', name: 'Sky Hoops', icon: 'plane', prize: 1000, r: 19, fits: (v) => v.kind === 'plane' || v.kind === 'heli', ask: 'Fly through the golden hoop', about: 'Fifteen hoops round the bay and over the volcano. Take any plane.', pts: [[890, 48, 560], [815, 62, 760], [600, 74, 860], [330, 72, 850], [100, 62, 800], [-150, 58, 700], [-330, 96, 790], [-560, 128, 520], [-430, 150, 180], [-215, 205, -190], [-40, 262, -520], [290, 190, -560], [620, 118, -420], [800, 70, -260], [890, 34, -110]] },
  { id: 'buoys', name: 'Buoy Dash', icon: 'boat', prize: 600, r: 11, sea: true, fits: (v) => v.kind === 'boat' || v.kind === 'hover' || !!v.spec.floats, ask: 'Sail through the golden arch', about: 'Twelve arches round the pier, the duck and the ferry. Any boat will do.', pts: [[120, 690], [88, 782], [-18, 806], [-112, 742], [-200, 700], [-330, 716], [-300, 800], [-120, 850], [70, 850], [230, 800], [250, 690], [170, 668]] },
];

export class Courses {
  constructor(play) {
    this.play = play; this.run = null; this.shown = null; this.I = new THREE.InstancedMesh(hoopGeo(), G.world.staticMat, 4); this.I.frustumCulled = false; this.I.castShadow = false; this.I.count = 0; this.I.visible = false; G.scene.add(this.I); this.sets = COURSES.map((c) => {
      const n = c.pts.length, g = c.pts.map((a) => (c.sea ? [a[0], 0, a[1]] : a)); return { ...c, gates: g.map((a, i) => { const b = g[Math.min(n - 1, i + 1)], o = g[Math.max(0, i - 1)]; return { x: a[0], y: a[1], z: a[2], yaw: Math.atan2(b[0] - o[0], b[2] - o[2]) }; }) };
    });
  }
  reset() { this.stop(); this.shown = null; }
  /** The course this vehicle could do. */
  forCraft(v) { return v && !v.dead ? this.sets.find((c) => c.fits(v)) : null; }
  stop() { if (this.run) { G.ui.unbar('hoop'); G.ui.unbar('hoopT'); } this.run = null; G.ui.blip('hoop', null); G.ui.blip('hoop2', null); this.tag = null; }
  update(dt) {
    const P = G.player, v = P.veh, c = this.forCraft(v), busy = G.story.active || G.act.race || G.police.heat > 0 || G.cutscene; const R = this.run; if (busy || !c || (R && R.c !== c)) { if (R && !busy && !c) { R.lost = (R.lost || 0) + dt; if (R.lost < 25 && !P.dead) { this.draw(R.c, R.i); return; } } if (R || this.shown) this.stop(); this.shown = null; this.I.visible = false; return; }
    if (R) { R.lost = 0; R.t += dt; } this.shown = c; const i = R ? R.i : 0, g = c.gates[i], far = Math.hypot(g.x - v.p.x, g.z - v.p.z); this.draw(c, i); this.pin(c, i, far);
    if (!R && far > 900) { this.I.visible = false; return; } if (this.through(c, g, v)) this.pass(c, i, v); this.was = this.side(g, v); if (R) { G.ui.bar('hoop', c.sea ? 'Arches' : 'Hoops', `${R.i} / ${c.gates.length}`); G.ui.bar('hoopT', 'Time', clock(R.t)); } else if (far < 260 && !this.told?.[c.id]) { (this.told ||= {})[c.id] = 1; G.ui.help(`${c.name}: ${c.ask.toLowerCase()} to begin. No hurry, and you cannot lose.`, 8); }
  }
  side(g, v) { return (v.p.x - g.x) * Math.sin(g.yaw) + (v.p.z - g.z) * Math.cos(g.yaw); }
  /** Crossing the hoop's own plane inside the ring, from either side. Touching the ring counts on Easy. */
  through(c, g, v) { const now = this.side(g, v), was = this.key === g ? this.was : now; this.key = g; const y = c.sea ? 0 : v.p.y - g.y, along = (v.p.x - g.x) * Math.cos(g.yaw) - (v.p.z - g.z) * Math.sin(g.yaw), r = c.r * ease(1.16, 1); return Math.sign(now) !== Math.sign(was || now) && Math.hypot(along, y) < r && Math.abs(now) < 30; }
  pass(c, i, v) {
    if (!this.run) { this.run = { c, i: 0, t: 0 }; G.ui.card('yay', c.name, c.sea ? 'Follow the arches' : 'Follow the hoops', 1.8); G.audio.ui('go'); } else G.audio.ui('check'); const R = this.run, g = c.gates[i]; R.i++; this.spray(g, c, v); if (R.i < c.gates.length) return; const k = c.id, first = !this.play.best[k], best = first || R.t < this.play.best[k], pay = first ? c.prize : best ? Math.round(c.prize * 0.35) : Math.round(c.prize * 0.15); if (best) this.play.best[k] = R.t; const t = R.t; this.stop(); this.shown = null;
    G.ui.card('pass', first ? `${c.name} done` : best ? 'New best time' : `${c.name} again`, first ? 'Every single one' : 'Smooth as butter', 4.5, [['Time', clock(t)], ['Best', clock(this.play.best[k])], ['Prize', money(pay)]]); G.audio.ui('pass'); bus.emit('cash', { n: pay, why: 'course' }); this.play.show(6); this.play.done(k);
  }
  /** Sparkles where the nose went through. */
  spray(g, c, v) { for (let i = 0; i < 46; i++) { const a = (i / 46) * TAU, r = c.r, x = g.x + Math.cos(g.yaw) * Math.sin(a) * r, z = g.z - Math.sin(g.yaw) * Math.sin(a) * r, y = (c.sea ? waveAt(g.x, g.z) : g.y) + Math.cos(a) * r; if (c.sea && y < 0) continue; G.fx.add({ x, y, z, vx: v.v.x * 0.35 + (Math.random() - 0.5) * 5, vy: (Math.random() - 0.3) * 6, vz: v.v.z * 0.35 + (Math.random() - 0.5) * 5, life: 0.9 + Math.random() * 0.7, s0: 0.9, s1: 0.15, type: 1, r: 2.6, g: 1.6, b: 0.4, grav: 3, drag: 0.8 }); } }
  pin(c, i, far) { const g = c.gates[i], tag = c.id + i + (this.run ? 'r' : ''); if (this.tag !== tag) { this.tag = tag; const h = c.gates[i + 1]; G.ui.blip('hoop', { x: g.x, z: g.z, y: g.y, kind: i === c.gates.length - 1 ? 'flag' : 'goal', col: '#ffc24a', top: !!this.run, near: this.run ? 0 : 700, quiet: !this.run, k: 1.1 }); G.ui.blip('hoop2', h && this.run ? { x: h.x, z: h.z, kind: 'dot', col: '#b98d3c', quiet: true } : null); } void far; }
  draw(c, i) {
    const v = G.player.veh, C = G.camera.position; let n = 0; for (let k = i; k < Math.min(c.gates.length, i + (this.run ? 3 : 1)); k++) { const g = c.gates[k], near = k === i ? 1 : 0, d = Math.hypot(g.x - C.x, g.z - C.z), pulse = near ? 1 + Math.sin(G.time * 4) * 0.02 : 0.92, r = c.r * pulse; p.set(g.x, c.sea ? waveAt(g.x, g.z) - 0.4 : g.y, g.z); q.setFromAxisAngle(UP, g.yaw); s.set(r, r, r * (1 + 0.6 * smooth(250, 900, d))); this.I.setMatrixAt(n, m.compose(p, q, s)); col.set(near ? GOLD : k === i + 1 ? PALE : TEAL); this.I.setColorAt(n, near ? col.multiplyScalar(1.6) : col.multiplyScalar(0.55)); n++; if (near && d < 120) G.fx.frameLight(g.x, p.y + (c.sea ? 5 : 0), g.z, 34, 2.2, 1.4, 0.4); } void v; void clamp; void damp; this.I.count = n; this.I.visible = n > 0; this.I.instanceMatrix.needsUpdate = true; if (this.I.instanceColor) this.I.instanceColor.needsUpdate = true;
  }
}
