import { G, bus, ease } from '../core/ctx.js';
import { angleDelta, clamp, damp, money } from '../core/util.js';
import { Script } from '../core/script.js';
import { poi } from '../world/city.js';
import { floorAt } from '../world/colliders.js';

const WHY = { gun: ['Outgunned', 'Keep your head down next time'], car: ['Look both ways', 'The road won that one'], fall: ['Gravity: undefeated', 'That was higher than it looked'], crash: ['Seat belts are a thing', 'The engine is in the back seat now'], boom: ['Too close to the fireworks', 'Leave the bangs to the professionals'], blast: ['Too close to the fireworks', 'Leave the bangs to the professionals'], melee: ['Knocked flat', 'They were bigger than they looked'], bomb: ['The mountain has good aim', 'Mind the sky'] };

/** What happens when things go wrong: hospital bills, police cells and second chances. */
export class Rules {
  constructor() {
    this.seq = null; this.grey = 0; bus.on('playerDead', (e) => this.play(this.wiped(e))); bus.on('busted', () => this.play(this.nicked()));
    bus.on('heat', (e) => { G.stats.maxHeat = Math.max(G.stats.maxHeat || 0, e.level); });
  }
  get busy() { return !!this.seq && !this.seq.done; }
  play(g) { this.seq?.stop(); this.seq = new Script(g); }
  *wiped(e) {
    G.stats.wiped++; G.ui.clearSub(); G.ui.card('down', 'Wiped out', (WHY[e.how] || WHY.gun)[(Math.random() * 2) | 0], 4.4); G.audio?.ui('wiped'); G.timeScale = 0.35; this.greyTo = 0.95; yield 1.3; G.timeScale = 0.75; yield 2.3; G.ui.fade(1, 0.55); yield 0.7; if (G.story?.active) return G.story.lost('You were wiped out'); this.respawn('hospital', 'Hospital bill');
  }
  *nicked() { G.stats.busted++; G.ui.clearSub(); G.ui.card('nick', 'Nicked', 'The Constabulary sends its regards', 4.2); G.audio?.ui('fail'); G.timeScale = 0.6; this.greyTo = 0.6; yield 2.9; G.ui.fade(1, 0.55); yield 0.7; if (G.story?.active) return G.story.lost('You were arrested'); this.respawn('police', 'Fine and paperwork'); }
  respawn(at, why) { const p = poi[at], fee = ease(0, Math.min(1500, Math.round(G.stats.money * 0.1))); this.put(p.x, p.z, p.yaw || 0); if (fee > 0) { bus.emit('cash', { n: -fee, why: 'fee' }); G.ui.toast(`${why}: ${money(fee)}`, 'bad'); } }
  /** Set Kai down somewhere with a clean slate around him. */
  put(x, z, yaw = 0, o = {}) {
    const P = G.player; G.timeScale = 1; this.greyTo = 0; this.grey = 0; G.police.reset(); G.weapons.live.length = 0; G.weapons.pend.length = 0; P.revive(x, o.y ?? floorAt(x, z, 30, 1), z, yaw); P.armour = o.armour ?? Math.min(P.armour, 50); if (P.stow) { P.weapon = P.stow; P.stow = null; } P.human.hold = P.gun.hold || null; P.sneak = false; G.cam.play(null); G.cam.snap(yaw, -0.12); this.refresh(); if (!o.dark) G.ui.fade(0, 0.7); G.ui.cardE.classList.remove('on'); G.input.clear();
  }
  /** Fill the streets around the camera at once, after a jump cut. */
  refresh() { G.cam.update(1e-4); G.traffic.fresh = G.peds.fresh = true; G.traffic.tick = G.peds.tick = 0; }
  /** Easy: whoever drives at something for six seconds and gets nowhere is set down on the nearest free lane, tow and all. */
  unstick(dt) {
    const P = G.player, v = P.veh, R = G.act.race || G.story.job?.race; if (!v || !G.control || P.state !== 'drive' || !v.spec.wr || v.flies || v.dead || v.drowned > 0 || v.towed || this.busy || (R && R.state !== 'run') || !ease(true, false)) { this.jam = 0; this.spot = null; if (v) v.shove = 0; return; }
    const s = (this.spot ||= { x: v.p.x, z: v.p.z }); if (Math.hypot(v.p.x - s.x, v.p.z - s.z) > 2.4) { s.x = v.p.x; s.z = v.p.z; this.jam = v.shove = 0; return; }
    const was = this.jam || 0; if (Math.abs(v.throttle) > 0.3 && !v.hand) this.jam = was + dt; v.shove = clamp((this.jam - 1.2) * 4, 0, 12); if (was < 3 && this.jam >= 3) G.ui.help('Stuck? Keep trying for a moment and you will be set back on the road.', 3.4); if (!(this.jam > 6)) return;
    this.jam = v.shove = 0; this.spot = null; if (R) { R.rescue(); return; } const o = v.tow; let best = null, bd = 130;
    for (const p of G.traffic.pts) { const D = Math.hypot(p.x - v.p.x, p.z - v.p.z), d = D + Math.abs(p.y - v.y) * 3 + (1 - (p.tx * v.Z.x + p.tz * v.Z.z)) * 5; if (d > bd || D < 5 || G.fleet.list.some((q) => q !== v && q !== o && Math.hypot(q.p.x - p.x, q.p.z - p.z) < (o ? 11 : 7.5))) continue; bd = d; best = p; } if (!best) return;
    const yaw = Math.atan2(best.tx, best.tz); v.setPose(best.x, best.y + 0.15, best.z, yaw); v.wake(); if (o) { const D = v.spec.half[2] + o.spec.half[2] + 0.4; o.setPose(best.x - best.tx * D, best.y + 0.35, best.z - best.tz * D, o.towEnd < 0 ? yaw + Math.PI : yaw); o.wake(); } G.cam.snap(yaw, -0.12); G.audio?.ui('check'); G.ui.toast('Back on the road');
  }
  update(dt) { this.unstick(dt); this.seq?.update(dt); this.grey = damp(this.grey, this.greyTo || 0, 2.2, dt); G.post.u.uGrey.value = this.grey; void angleDelta; }
}
