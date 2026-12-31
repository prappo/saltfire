import * as THREE from 'three';
import { G, bus, ease } from '../core/ctx.js';
import { angleDelta, clamp } from '../core/util.js';
import { Script } from '../core/script.js';
import { castRay, clearLine, floorAt } from '../world/colliders.js';
import { groundAt } from '../world/terrain.js';
import { Hunter, Pilot, speedTo } from './driving.js';
import { CAST, EEL, GUARD } from './looks.js';
import { U } from '../gfx/materials.js';
import { clock } from './race.js';
import { prop } from './setpieces.js';

/**
 * A job is a list of stages, and each stage is a generator that reads like a
 * screenplay. Stages with a `setup` double as checkpoints: retrying restores
 * what Kai was carrying and runs that setup.
 */
export const GOLD = [1.5, 0.75, 0.12], RED = [1.7, 0.28, 0.14], TEAL = [0.2, 1.15, 1.0];
const v1 = new THREE.Vector3(), solid = (c) => !c.see, copy = (o) => JSON.parse(JSON.stringify(o));
/** Ground, or whatever low thing covers it, unless a height is given. */
export const level = (x, z, y) => floorAt(x, z, y ?? groundAt(x, z) + 1.6, 0.4);
const far = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

/** Everything a job may ask for while it runs. Whatever it adds to the world is tracked and taken away again. */
export class Job {
  constructor(story, def, replay) {
    this.story = story; this.def = def; this.replay = replay; this.stage = 0; this.time = 0; this.halted = true; this.failed = null; this.script = null; this.rows = [];
    this.cars = []; this.peds = []; this.items = []; this.marks = new Map(); this.pins = new Set(); this.things = []; this.meters = new Set(); this.guards = new Map(); this.hooks = new Set(); this.off = []; this.cast = {}; this.q = []; this.cur = null; this.watch = null; this.n = 0;
  }
  get P() { return G.player; }
  /** What the player is moving in: a vehicle, or his own two feet. */
  get me() { const P = G.player; return P.veh ? P.veh.p : P.pos; }

  /* ---------------------------------------------------------------- running */

  enter(k, setup) { const S = this.def.stages; while (setup && k > 0 && !S[k].setup) k--; this.stage = k; this.failed = null; this.halted = false; this.snap = this.kit(); if (setup) S[k].setup?.(this); this.script = new Script(this.play(k)); }
  *play(k) { const S = this.def.stages; for (let i = k; i < S.length; i++) { if (i !== k) { this.stage = i; if (S[i].setup) this.snap = this.kit(); } yield* S[i].run(this); } }
  kit() { const P = G.player; return { inv: copy(P.inv), weapon: P.stow || P.weapon, armour: P.armour, time: this.time }; }
  /** Hand back what he was carrying at the checkpoint. */
  refit() { const P = G.player, s = this.snap; if (!s) return; P.inv = copy(s.inv); P.stow = null; P.weapon = P.inv[s.weapon] ? s.weapon : 'fists'; P.armour = Math.max(s.armour, 35); this.time = s.time; }
  tick(dt) {
    if (!G.cutscene) this.time += dt; this.speak(dt); for (const f of [...this.hooks]) if (f(dt) === false) this.hooks.delete(f); if (this.failed) return;
    if (!G.cutscene && !G.player.dead && G.player.state !== 'busted') {
      for (const g of this.guards.values()) if (g.fn(dt)) return this.fail(typeof g.why === 'function' ? g.why() : g.why);
      const c = this.watch; if (c) { c.left -= dt; const s = Math.ceil(c.left); if (s !== c.said) { c.said = s; if (s <= 10 && s > 0) G.audio.ui('tick'); } G.ui.bar('clock', c.label, clock(Math.max(0, c.left)).replace(/\.\d$/, ''), c.left < 15 ? 'bad' : ''); if (c.left <= 0) { this.timer(0); return this.fail(c.why); } }
    }
    for (const k of this.marks.values()) this.show(k); if (!G.player.dead && G.player.state !== 'busted') this.script?.update(dt);
  }
  fail(why) { this.failed ||= why; }
  /** End the job at once if `fn` ever holds. */
  guard(id, fn, why) { if (fn) this.guards.set(id, { fn, why }); else this.guards.delete(id); }
  on(type, fn) { this.off.push(bus.on(type, fn)); }
  each(fn) { this.hooks.add(fn); return () => this.hooks.delete(fn); }
  timer(secs, label = 'Time left', why = 'Out of time') { if (secs) this.watch = { left: secs * ease(2), label, why }; else { this.watch = null; G.ui.unbar('clock'); } }

  /* ---------------------------------------------------------------- telling the player */

  obj(t) { if (t && G.ui.goalT !== t && G.ui.goalT) G.audio.ui('check'); G.ui.objective(t || ''); }
  help(t, secs) { G.ui.help(t, secs); }
  key(a) { return G.ui.key(a); }
  bar(id, label, v, cls) { if (v === undefined) { G.ui.unbar(id); this.meters.delete(id); } else { this.meters.add(id); G.ui.bar(id, label, v, cls); } }
  /** Queue dialogue: 'Teo: words'. Functions in the list run when their turn comes. Returns something to wait on. */
  say(...L) { let last = { done: true }; for (const l of L) { if (typeof l === 'function') last = { fn: l }; else { const m = /^([^:]{2,18}): ([^]*)$/.exec(l), t = m ? m[2] : l, g = /^\((\w+)\) /.exec(t); last = { who: m ? m[1] : '', text: g ? t.slice(g[0].length) : t, g: g?.[1] }; } this.q.push(last); } return () => last.done; }
  /** A phone call: Kai holds the handset, everyone else is small and far away. */
  call(...L) { const from = this.q.length, w = this.say(...L); for (let i = from; i < this.q.length; i++) this.q[i].phone = true; return w; }
  get talking() { return !!this.cur || this.q.length > 0; }
  hush() { for (const l of this.q) l.done = true; this.q.length = 0; if (this.cur) { this.cur.done = true; this.cur = null; G.ui.clearSub(); } }
  speak(dt) {
    if (this.cur) { if ((this.cur.t -= dt) > 0) return; this.cur.done = true; this.cur = null; } while (this.q.length) { const n = this.q.shift(); if (n.fn) { n.fn(); n.done = true; continue; } this.voice(n); this.cur = n; return; }
  }
  voice(n) {
    const id = n.who.toLowerCase(), c = CAST[id], P = G.player, a = id === 'kai' ? P : this.cast[id], cam = G.camera.position, here = a && !a.dead && !n.phone && Math.hypot(a.x - cam.x, a.z - cam.z) < 48, pitch = c?.voice ?? n.pitch ?? 130; const T = !n.who ? 0 : (id !== 'kai' && !here ? G.audio.phone(n.text, pitch) : G.audio.voice(n.text, here && a !== P ? a.pos : null, pitch, here || id !== 'kai' ? 0.7 : 0.5, 7)) || 0;
    n.t = clamp(Math.max(T + 0.3, n.text.length * 0.05 + 0.7), 1.4, 8.5); G.ui.sub(n.who, n.text, n.t + 0.12); if (a && !a.dead && (here || id === 'kai')) a.human.speak = Math.min(n.t - 0.15, T || n.t - 0.4); if (n.phone) { if (!P.veh && !P.aiming && P.state !== 'rag') P.human.play('phone', n.t + 0.35); } else if (here && !a.veh && !a.human.rag && a.human.sp < 1 && n.g !== 'still') a.human.play(n.g || 'talk', n.t - 0.15);
  }

  /* ---------------------------------------------------------------- markers */

  /** A place or a thing worth going to. o: { x, z, y, ref, r, h, col, kind, way: false to leave the road guide off, ring: false } */
  mark(id, o) {
    const ref = o.ref, col = o.hex || (o.col === RED ? '#ff5a46' : o.col === TEAL ? '#8fe3d2' : '#ffc24a'); if (!ref && o.y === undefined) o.y = level(o.x, o.z); this.marks.set(id, o); G.ui.blip('job:' + id, { x: o.x, y: o.y, z: o.z, ref, kind: o.kind, col, edge: true, top: true, route: o.way !== false, k: o.k }); return o;
  }
  unmark(id) { this.marks.delete(id); G.ui.blip('job:' + id, null); }
  show(k) {
    if (G.cutscene || k.ring === false) return; const c = G.camera.position; let { x, y, z, r = 1.2, h } = k; if (k.ref) { const v = k.ref; if (v.spec) { if (v === G.player.veh || v.gone) return; x = v.p.x; z = v.p.z; y = v.y - 0.02; r = k.r ?? v.spec.half[2] + 0.5; h ??= 1.7; } else { if (v.veh || v.dead) return; x = v.x; y = v.y; z = v.z; r = k.r ?? 0.55; h ??= 2.3; } } if (Math.hypot(x - c.x, z - c.z) < 420) G.fx.beacon(x, y, z, r, k.col || GOLD, h ?? (r > 3 ? 4.5 : 2.4));
  }

  /* ---------------------------------------------------------------- people and vehicles */

  floor(x, z, y) { return level(x, z, y); }
  /** Clear parked and passing cars off a patch of ground. */
  room(x, z, r = 5) { G.traffic.room(x, z, r); }
  /** Send strangers away so they do not wander through a scene. */
  sweep(x, z, r) { for (const p of [...G.peds.list]) if (!p.keep && Math.hypot(p.x - x, p.z - z) < r) G.peds.remove(p); }
  car(type, x, z, yaw, o = {}) { this.room(x, z, 3.5); const v = G.fleet.spawn(type, x, level(x, z, o.y), z, yaw, { role: 'mission', color: o.color, dirt: o.dirt ?? 0.12, asleep: o.asleep ?? true }); v.keep = true; v.owned = !!o.mine; this.cars.push(v); return v; }
  /** Build a vehicle to survive the job it has been given. */
  tough(v, k) { if (k > 1) k *= ease(1.5, 1); v.spec = { ...v.spec, hp: v.spec.hp * k }; v.hp = v.spec.hp; return v; }
  /** Put a stock driver behind the wheel. */
  crew(v, look, hp = 130) { const T = G.traffic; v.npc = { look: look === 'eel' ? T.eelLook : look === 'guard' ? T.guardLook : look === 'cop' ? T.copLook : look ?? T.lookFor(v.type), hp }; v.engineOn = true; v.hand = false; v.wake(); return v; }
  /** Add somebody. `who` is a cast name or a look. */
  ped(who, x, z, yaw, o = {}) { const c = typeof who === 'string' ? CAST[who] : null, p = G.peds.add(c ? c.look : who, x, level(x, z, o.y), z, yaw, { keep: true, role: c ? 'story' : 'gang', mode: 'idle', scale: 1, ...o }); if (c) { this.cast[who] = p; p.brave = true; p.name = c.name; } p.facing = yaw; this.peds.push(p); return p; }
  /** An armed problem, marked in red. */
  foe(kind, x, z, yaw, weapon, o = {}) { const p = this.ped(kind === 'guard' ? GUARD() : kind === 'eel' ? EEL() : kind, x, z, yaw, { role: kind === 'guard' ? 'guard' : 'gang', weapon, skill: (o.skill ?? 1) * ease(0.5), wander: o.wander, hp: o.hp, y: o.y, cop: o.cop }); p.holdPos = !!o.hold; p.bark = kind === 'guard' ? 'guard' : 'eel'; if (o.wander) p.facing = undefined; this.pin(p); return p; }
  pin(p) { const id = 'foe:' + p.idn; this.pins.add(id); G.ui.blip(id, { ref: p, kind: 'dot', col: '#ff5a46', edge: true, quiet: true, k: 0.9 }); this.each(() => { if (!p.dead && !p.gone) return true; G.ui.blip(id, null); this.pins.delete(id); return false; }); }
  alert(list, foe = G.player) { let said = false; for (const p of list) if (!p.dead && p.mode !== 'fight') { p.aggro(foe); if (!said && far(p, foe) < 30) { said = true; p.say(p.bark || 'guard'); } } }
  /** Guards at their posts: they react to being seen, shot at, or hearing trouble. */
  posts(list, o = {}) {
    let done = false; const wake = () => { if (done) return; done = true; this.alert(list); o.wake?.(); }; this.on('gunshot', (e) => { if (!done && list.some((p) => !p.dead && Math.hypot(p.x - e.x, p.z - e.z) < (o.hear ?? 42))) wake(); }); this.on('explosion', (e) => { if (list.some((p) => !p.dead && Math.hypot(p.x - e.x, p.z - e.z) < 60)) wake(); }); this.on('pedHurt', (e) => { if (list.includes(e.p)) wake(); }); let t = 0;
    this.each((dt) => { if (done) return false; if ((t -= dt) > 0) return true; t = 0.2; const P = G.player, sneak = P.sneak ? 0.5 : 1; for (const p of list) { if (p.dead) continue; const D = far(p, P); if (D > (o.see ?? 24) * sneak * ease(0.7)) continue; const a = Math.abs(angleDelta(p.yaw, Math.atan2(P.x - p.x, P.z - p.z))); if ((a < 1.15 || D < 4 * sneak) && clearLine(p.x, p.y + 1.5, p.z, P.x, P.y + 1.1, P.z)) { p.notice2 = (p.notice2 || 0) + 0.2; if (p.notice2 > (D < 9 ? 0.25 : 0.8) * ease(2)) wake(); } else p.notice2 = 0; } return !done; }); return wake;
  }
  /** Drive after the player and lean on him. Whoever is inside gets out to finish it on foot. */
  hunt(v, o = {}) {
    const h = new Hunter(v, { top: o.top ?? 38 }), P = G.player; v.engineOn = true; v.keep = true; v.wake(); let lost = 0, pin = 0, age = 0; this.each((dt) => {
      if (v.dead || v.gone || !v.npc || v.drowned > 1) { if (v.shotgun && !v.shotgun.dead && !v.gone) { const p = v.shotgun; p.unride(); p.aggro(P); } return false; } const t = P.veh || P, x = P.veh ? P.veh.p.x : P.x, z = P.veh ? P.veh.p.z : P.z, D = Math.hypot(x - v.p.x, z - v.p.z), sp = P.veh ? P.veh.speed : 0; age += dt; const tired = clamp((age - 40) / 50); // nobody is paid to chase him all night
      h.o.top = clamp(sp + (D > 60 ? 12 : D > 25 ? 7 : 4), 16, (o.top ?? 38) * ease(0.82) * (1 - 0.35 * tired)); const kind = ease(true, false); if (kind && P.veh && sp < 4.5 && D < 15) { speedTo(v, 0, 3); v.steer *= 0.9; } else h.update(dt, x, z, t.v.x, t.v.z, o.gap ?? ease(7, 0));
      pin = P.veh && D < (kind ? 17 : 10) && sp < 2.5 && v.speed < 2.5 ? pin + dt : Math.max(0, pin - dt); if ((!P.veh && D < 15 && v.speed < 9 || pin > 2.6) && o.foot !== false) { this.bail(v, o.look || 'guard', o.gun || 'pistol'); return false; } if (o.lose) { lost = D > o.lose * (1 - 0.45 * tired) ? lost + dt : 0; if (lost > 3 && !v.seen) { this.drop(v); return false; } } return true;
    }); return h;
  }
  /** Wait until nobody on wheels is chasing any more. */
  *shake(list, text) { const left = () => list.filter((v) => !v.gone && !v.dead && v.npc && far(v.p, this.me) < 280).length; if (!left()) return; this.obj(text); yield () => !left(); }
  /** Pace between places until something happens. */
  patrol(p, pts) { let i = 0; p.facing = undefined; p.onArrive = () => { if (p.dead || p.foe) return; const [x, z] = pts[i++ % pts.length]; p.path = [[x, z, 1.35]]; p.set('path'); }; p.onArrive(); return p; }
  /** Everybody out. */
  bail(v, look, gun) { const p = v.shotgun; if (v.npc && !v.npc.actor) { v.npc = null; v.hand = true; v.throttle = 0; const d = v.doorAt(1, v1); const q = this.foe(look, d.x, d.z, v.yaw, gun, { y: v.y + 1 }); q.aggro(G.player); } if (p && !p.dead) { p.unride(); p.aggro(G.player); } }
  /** Forget a vehicle that has fallen behind. */
  drop(v) { if (v.shotgun?.keep) G.peds.remove(v.shotgun); if (v.npc?.actor) G.peds.remove(v.npc.actor); v.npc = null; v.keep = false; if (!v.gone) G.fleet.remove(v); }
  gunner(v, look, weapon, o = {}) { const p = this.ped(look === 'guard' ? GUARD() : look === 'eel' ? EEL() : look, v.p.x + 2, v.p.z, v.yaw, { role: look === 'guard' ? 'guard' : 'gang', weapon, y: v.y + 1, skill: ease(0.4, 0.85), ...o }); p.rideIn(v, -1); p.gunner = true; p.foe = G.player; p.hostile = true; return p; }
  /** Send a car down a path or between road points. */
  pilot(v, pts, o) { const p = new Pilot(v, pts, o); this.each((dt) => { if (v.gone || v.dead || p.off) return false; p.update(dt); return true; }); return p; }
  /** Leave something to collect. */
  item(x, z, o = {}) { const it = G.pickups.add({ kind: o.kind || 'item', look: o.look, x, z, y: level(x, z, o.y), n: o.n || 0, onTake: () => { it.taken = true; this.unmark('it' + it.key); o.take?.(it); } }); it.key = this.n++; this.items.push(it); if (o.mark !== false) this.mark('it' + it.key, { x, y: it.y, z, r: 0.7, h: 2.1, way: o.way ?? false }); return it; }
  /** Set Kai down at a checkpoint, on foot or behind a wheel. */
  at(x, z, yaw, o = {}) { G.rules.put(x, z, yaw, { ...o, y: o.y === undefined ? undefined : level(x, z, o.y), armour: this.snap?.armour }); }
  board(v) { const P = G.player; if (P.veh === v) return; if (P.veh) P.leaveCar(); P.board(v); G.cam.snap(v.yaw, -0.13); }
  need(id, n) { const P = G.player; if (!P.has(id)) P.give(id, n); else { const s = P.inv[id]; s.ammo = Math.max(s.ammo, n); } }

  /* ---------------------------------------------------------------- things to wait for */

  /**
   * Get to a place. o: { r, y, dy, obj, veh: must be in this vehicle, foot: must be out of one,
   * stop: must pull up, calm: no police in tow, back: text while out of the vehicle, each( dt ) }
   */
  *go(x, z, o = {}) {
    const r = o.r ?? 5, y = o.y ?? level(x, z); let mode = ''; const id = o.id || 'go';
    yield (dt) => {
      const P = G.player, v = P.veh, in_ = !o.veh || v === o.veh, hot = o.calm && G.police.heat > 0, want = hot ? 'hot' : in_ ? 'go' : 'car', M = this.me;
      if (want !== mode) { mode = want; if (want === 'hot') { this.unmark(id); this.obj('Lose the <em>Constabulary</em>'); } else if (want === 'car') { this.mark(id, { ref: o.veh, kind: 'goal' }); this.obj(o.back || `Get back in the <em>${o.name || 'car'}</em>`); } else { this.mark(id, { x, z, y, r: Math.min(r, 6), h: r > 3 ? 5 : 2.4, kind: o.kind }); this.obj(o.obj); } } o.each?.(dt);
      if (want !== 'go' || Math.hypot(M.x - x, M.z - z) > r || Math.abs((v ? v.y : P.y) - y) > (o.dy ?? 5)) return false; if (o.foot && v) { G.ui.prompt(`${G.ui.key('enter')} Get out`); return false; } return !o.stop || !v || v.speed < 1.6;
    }; this.unmark(id);
  }
  /** Get into a particular vehicle. */
  *ride(v, text) { if (G.player.veh === v) return; this.mark('ride', { ref: v, kind: 'goal' }); this.obj(text); yield () => G.player.veh === v && G.player.state === 'drive'; this.unmark('ride'); }
  /** Deal with everyone on the list. */
  *clear(list, text, label) { this.obj(text); let was = -1; yield () => { const n = list.filter((p) => !p.dead && !p.gone).length; if (n !== was) { was = n; if (label) this.bar('foes', label, String(n)); } return n === 0; }; this.bar('foes'); }
  *lose(text = 'Lose the <em>Constabulary</em>') { if (!G.police.heat) return; this.obj(text); yield () => G.police.heat === 0; }
  /** Wait at a spot for a key press. */
  *use(x, z, text, o = {}) { const r = o.r ?? 1.8, y = o.y ?? level(x, z); this.mark('use', { x, z, y, r: 0.85, way: o.way }); if (o.obj) this.obj(o.obj); yield () => { const P = G.player; if (o.lit) { const k = U.uNight.value; if (k > 0.05) G.fx.frameLight(x, y + 2.2, z, 9, 2.2 * k, 1.9 * k, 1.5 * k); } if (P.veh || P.state !== 'foot' || Math.hypot(P.x - x, P.z - z) > r || Math.abs(P.y - y) > 2.4) { if (P.veh && Math.hypot(P.x - x, P.z - z) < r + 7 && Math.abs(P.y - y) < 4 && P.veh.speed < 4) G.ui.prompt(`${G.ui.key('enter')} Get out`); return false; } G.ui.prompt(`${G.ui.key('use')} ${text}`); return G.input.take('use'); }; G.ui.prompt(''); this.unmark('use'); }

  /* ---------------------------------------------------------------- scenes */

  /** Play a scene with the controls off. It can be skipped, and `end` leaves everything where the scene would have. */
  *cut(body, end, o = {}) {
    const P = G.player, foot = !P.veh; this.hush(); G.cutscene = true; G.ui.letterbox(true); G.input.clear(); if (foot) { P.stand(); P.setState('scene'); P.mark = null; P.human.hold = null; P.human.aim = false; P.aiming = false; P.sneak = false; P.human.crouch = 0; } this.sweep(P.x, P.z, o.sweep ?? 12); G.ui.fade(0, 0.55); const s = new Script(body(this)); let skip = false;
    yield (dt) => { if (this.story.skipped()) return (skip = true); s.update(dt); this.lamp(); return s.done && !this.talking; }; if (skip) { G.ui.fade(1, 0.2); G.audio.ui('back'); G.ui.clearSub(); G.ui.uncard('chapter'); yield 0.24; s.stop(); this.hush(); }
    end?.(); G.cutscene = false; G.ui.letterbox(false); G.cam.play(null); if (P.state === 'scene') P.setState('foot'); P.mark = null; P.human.gesture = null; G.cam.snap(o.yaw ?? (P.veh ? P.veh.yaw : P.yaw), -0.12); G.input.clear(); if (skip || o.dark) G.ui.fade(0, 0.5);
  }
  /** Somebody holds a lamp beside the lens, so that faces read in shade and after dark. */
  lamp() { const s = G.cam.shot, k = clamp(0.42 + U.uNight.value * 0.8, 0, 1) * (1 + 0.28 * U.uNight.value); if (!s?.lit) return; const [x, y, z] = s.lit, c = G.camera.position, dx = c.x - x, dz = c.z - z, D = Math.hypot(dx, dz) || 1, ux = dx / D, uz = dz / D, d = Math.min(1.5, D * 0.7), w = 0.95 * (s.lamp || 1); G.fx.frameLight(x + ux * d + uz * w, y + 0.75, z + uz * d - ux * w, 6.5, 1.25 * k, 0.98 * k, 0.7 * k); }
  who(a) { return a === 'kai' ? G.player : typeof a === 'string' ? this.cast[a] : a; }
  head(a, up = 0) { a = this.who(a); if (a.veh) { a.human.joint(2, v1); return [v1.x, v1.y + 0.36 + up, v1.z]; } return [a.x, a.y + 1.56 * (a.human.scale || 1) + up, a.z]; }
  face(a, b) { a = this.who(a); b = this.who(b); const y = Math.atan2(b.x - a.x, b.z - a.z); a.human.yaw = y; if (!a.isPlayer) a.facing = y; }
  /** Hold a camera position, easing slowly so nothing looks frozen. Walls push the camera in. */
  shot(from, look, o = {}) {
    let f = from; if (!o.raw) { v1.set(from[0] - look[0], from[1] - look[1], from[2] - look[2]); const L = v1.length(); v1.divideScalar(L); const h = castRay(look[0], look[1], look[2], v1.x, v1.y, v1.z, L + 0.3, false, solid); if (h && h.t < L + 0.2) { const t = Math.max(0.6, h.t - 0.3); f = [look[0] + v1.x * t, look[1] + v1.y * t, look[2] + v1.z * t]; } const g = level(f[0], f[2], f[1]) + 0.3; if (f[1] < g) f[1] = g; } const k = o.push ?? 0.05;
    G.cam.play({ from: f, to: o.to || [f[0] + (look[0] - f[0]) * k, f[1] + (look[1] - f[1]) * k * 0.4, f[2] + (look[2] - f[2]) * k], look, lookTo: o.lookTo, dur: o.dur ?? 8, fov: o.fov ?? 40, fovTo: o.fovTo, linear: o.linear ?? true, hand: o.hand, lit: o.lit && look, lamp: o.lamp });
  }
  /** One face, slightly off centre. side picks the shoulder the light falls on. */
  close(a, o = {}) { a = this.who(a); const h = this.head(a), s = o.side ?? 1, y = a.yaw + (o.turn ?? 0.45) * s, d = o.d ?? 1.9, k = 0.17 * s; this.shot([h[0] + Math.sin(y) * d, h[1] + (o.h ?? 0.03), h[2] + Math.cos(y) * d], [h[0] - Math.cos(y) * k, h[1] - 0.1, h[2] + Math.sin(y) * k], { fov: 34, lit: true, lamp: s, ...o }); }
  /** Over one shoulder at the other person. */
  over(a, b, o = {}) { const A = this.head(a), B = this.head(b), dx = B[0] - A[0], dz = B[2] - A[2], D = Math.hypot(dx, dz) || 1, ux = dx / D, uz = dz / D, s = o.side ?? 1, w = o.w ?? 0.52, k = 0.14 * s; this.shot([A[0] - ux * 1.05 - uz * w * s, A[1] + (o.h ?? 0.12), A[2] - uz * 1.05 + ux * w * s], [B[0] + uz * k, B[1] - 0.12, B[2] - ux * k], { fov: 33, lit: true, lamp: s, ...o }); }
  /** Both of them, from the side. */
  two(a, b, o = {}) { const A = this.head(a), B = this.head(b), dx = B[0] - A[0], dz = B[2] - A[2], D = Math.hypot(dx, dz) || 1, s = o.side ?? 1, d = (o.d ?? 3.1) * s, mx = (A[0] + B[0]) / 2, mz = (A[2] + B[2]) / 2, y = (A[1] + B[1]) / 2 - 0.32, t = o.along ?? 0.6; this.shot([mx - (dz / D) * d + (dx / D) * t, y + (o.h ?? 0.1), mz + (dx / D) * d + (dz / D) * t], [mx, y, mz], { fov: 38, lit: true, lamp: s, ...o }); }
  /** The ground shudders for a while. */
  quake(secs = 3, k = 0.5) { let t = 0; G.audio.at('thunder', null, 0.55); this.each((dt) => { t += dt; G.cam.trauma = Math.max(G.cam.trauma, G.settings.shake ? k * Math.sin(Math.PI * clamp(t / secs)) : 0); return t < secs; }); }
  /** Set dressing that exists only for this job. */
  prop(kind, x, z, yaw = 0, o = {}) { const p = prop(kind, x, o.air ? o.y : level(x, z, o.y), z, yaw, o); this.things.push(p); return p; }
  /** Give the evening a mood. */
  sky(hour, weather) { const S = G.world.sky; if (hour !== undefined) { S.hour = hour; S.dirtyEnv = true; } if (weather) { S.setWeather(weather); S.lockWeather = true; } }

  /* ---------------------------------------------------------------- clearing up */

  /** Give back everything borrowed. `now` removes it on the spot; otherwise it stays until nobody is looking. */
  tidy(now) {
    this.script?.stop(); this.hush(); for (const f of this.off) f(); this.off.length = 0; this.hooks.clear(); this.guards.clear(); this.timer(0); for (const id of [...this.marks.keys()]) this.unmark(id); for (const id of this.pins) G.ui.blip(id, null); this.pins.clear(); for (const id of [...this.meters]) this.bar(id); for (const it of this.items) if (!it.taken) G.pickups.remove(it); this.items.length = 0; for (const t of this.things) t.remove(now); this.things.length = 0; this.race?.stop(now); this.race = null;
    const S = G.world.sky, p = G.police, P = G.player; S.lockWeather = false; G.volcano.set(); p.hold = p.off = p.noCars = p.noHeli = false; p.maxHeat = 5; G.traffic.enabled = G.peds.enabled = true; if (this.dens !== undefined) { G.traffic.density = this.dens; this.dens = undefined; } G.noFire = G.slowWalk = G.lockMove = G.cutscene = false; G.timeScale = 1; G.ui.letterbox(false); G.ui.objective(''); G.ui.credits(null); G.radio.cue(null); if (P.state === 'scene') P.setState('foot'); if (G.cam.shot) G.cam.play(null); P.god = false; if (P.veh) P.veh.auto = null;
    if (now) { if (P.veh && this.cars.includes(P.veh)) P.leaveCar(); for (const q of this.peds) if (!q.gone) G.peds.remove(q); for (const v of this.cars) if (!v.gone) { if (v.tow) G.fleet.unhook(v); G.fleet.remove(v); } } else { for (const q of this.peds) { if (q.gone) continue; q.keep = false; q.god = false; if (!q.dead && q.role !== 'story') { q.foe = null; q.hostile = false; if (q.mode === 'fight') q.set('idle'); } } for (const v of this.cars) if (!v.gone) { v.keep = false; v.auto = null; v.role = null; if (v.npc && !v.npc.auto && !v.npc.actor && !G.traffic.takeBack(v)) v.npc = null; } } this.cars.length = this.peds.length = 0; this.cast = {};
  }
  /** Thin out or stop ordinary traffic for a while. */
  traffic(k) { this.dens ??= G.traffic.density; G.traffic.density = this.dens * k; if (!k) for (const c of [...G.traffic.auto]) if (!c.keep) G.traffic.drop(c); }
}
