import * as THREE from 'three';
import { G, bus } from '../core/ctx.js';
import { clamp, money, pick } from '../core/util.js';
import { Script } from '../core/script.js';
import { floorAt } from '../world/colliders.js';
import { measure, nearestEdge, walk } from '../world/roads.js';
import { jumps, poi } from '../world/city.js';
import { OUTFITS } from '../entities/player.js';
import { SPEC } from '../entities/vehicle.js';
import { GUNS } from './guns.js';
import { civilian } from './looks.js';
import { Race, clock, place } from './race.js';

const GOLD = [1.5, 0.75, 0.12], TEAL = [0.15, 1.1, 0.95], EMBER = [1.5, 0.42, 0.12], a = new THREE.Vector3();
const far = (p, q) => Math.hypot(p.x - q.x, p.z - q.z);

/* ------------------------------------------------------------------- content */

export const RACES = [
  { id: 'strand', name: 'Strand Circuit', tag: 'Two laps, beach to market', at: [-24, 516.2], way: [[-10, 510], [-180, 480], [-180, 320], [-140, 290], [30, 290], [60, 320], [60, 480], [30, 510]], loop: true, laps: 2, prize: 900, rivals: [{ type: 'compact', color: '#d8a62e', top: 34 }, { type: 'coupe', color: '#12857f', top: 37 }, { type: 'muscle', color: '#c4402c', top: 36 }, { type: 'sedan', color: '#e9e5da', top: 34 }] },
  { id: 'harp', name: 'Harp Dash', tag: 'City to airfield over the bridge', at: [-246, 516.2], way: [[-256, 510], [300, 510], [420, 440], [420, 230], [500, 180], [760, 180], [800, 110], [800, -60]], prize: 1300, rivals: [{ type: 'coupe', color: '#e8662e', top: 44 }, { type: 'super', color: '#24282c', top: 47 }, { type: 'muscle', color: '#1f4d73', top: 43 }, { type: 'coupe', color: '#c4402c', top: 45 }] },
  { id: 'ridge', name: 'Ridge Runners', tag: 'Two laps of the posh hill', at: [-383, 63], way: [[-424, 70], [-470, 66], [-586, 22], [-622, -128], [-548, -170], [-452, -64], [-400, -10], [-400, 40]], loop: true, laps: 2, prize: 1500, rivals: [{ type: 'suv', color: '#c9ced1', top: 34, grip: 0.98 }, { type: 'coupe', color: '#6a4a9c', top: 39, grip: 1 }, { type: 'coupe', color: '#c4402c', top: 38, grip: 1 }, { type: 'super', color: '#d8a62e', top: 41, grip: 0.96 }] },
  { id: 'ring', name: 'Cindra Ring', tag: 'All the way round the volcano', at: [-396, 283], way: [[-396, 290], [-505, 293], [-680, 312], [-856, 160], [-786, -165], [-690, -296], [-530, -610], [-240, -900], [150, -922], [412, -716], [487, -430], [476, -160], [422, -52]], prize: 2500, gap: 190, rivals: [{ type: 'super', color: '#e8662e', top: 56 }, { type: 'super', color: '#12857f', top: 55 }, { type: 'coupe', color: '#e8e4d8', top: 53 }, { type: 'muscle', color: '#24282c', top: 52 }] },
];
const FARES = [
  ['The hospital. No rush, it\'s only a bit swollen.', 'the hospital', 'hospital'], ['Constabulary House. I\'m reporting my brother.', 'Constabulary House', 'police'], ['Port Cinder Savings, before they find out.', 'the bank', 'bank'], ['Ferry terminal. I\'ve had enough of this rock.', 'the ferry', 'ferry'], ['Magma Noodle. Do not ask me to share.', 'Magma Noodle', 'food'], ['Tamarind Gardens. There\'s a brass band, apparently.', 'the bandstand', 'bandstand'], ['Boom and Bait. For the bait.', 'Boom & Bait', 'guns'], ['Gantry Docks, and keep your windows up.', 'the docks', 'docks'], ['Gannet Field. My plane left an hour ago.', 'Gannet Field', 'airfield'], ['The pier. I promised my grandson the big wheel.', 'the pier', 'wheel'], ['Widow\'s Point lighthouse. My gran\'s got the kettle on.', 'the lighthouse', 'lighthouse'], ['Fern Ridge. I clean for people up there.', 'Fern Ridge', 'villa'], ['Second Coat. Don\'t scratch anything.', 'Second Coat', 'paint'], ['The observatory. I like looking down on everyone.', 'the observatory', 'observatory'],
];
const RIDE = { crash: ['Was that a lamp post?', 'I felt that in my teeth!', 'You do have a licence?', 'My insurance does not cover you.', 'Mind the paint! And the wall!'], fast: ['I said no rush!', 'Lovely. My life. All of it, flashing by.', 'Is this thing meant to do that?'], air: ['We are FLYING!', 'Wheels! The road needs wheels!'], good: ['Keep it. Keep all of it.', 'Best driver this month.', 'You should do this for a living.'], ok: ['That\'ll do.', 'Here. It\'s mostly exact.', 'Ta.'], late: ['I could have walked.', 'I\'ve aged. Visibly.'], cops: ['Are those for us? Let me out!'] };
const TOWS = ['Somebody left this outside the fish market. It smells of fish and entitlement.', 'Four parking fines and a wheel in a flower bed. Bring it home.', 'Owner says it was stolen. Thief says it was awful. Fetch it.', 'It\'s been there since the last election. Hook it.', 'Double-parked across an ambulance bay. Be rude about it.'];
const SPRAY = ['#d8a62e', '#c4402c', '#12857f', '#e8e4d8', '#24282c', '#3466a8', '#e8662e', '#6a4a9c', '#5d7f95', '#3c4a34', '#8d1f3a', '#7fb5b0'];

/** Three laps of the kart track. Its line is not where the drawn path begins, so the path is turned round to start 40 m before it. */
function bowl() {
  const K = G.world.spots.kart, L = K.path, n = L.length, d = (i, j) => Math.hypot(L[i].x - L[j].x, L[i].z - L[j].z), line = K.z - 23; let i = 0, back = line; while (back < 40) { const j = (i + n - 1) % n; back += d(i, j); i = j; } const pts = [...L.slice(i), ...L.slice(0, i), L[i]];
  return { id: 'bowl', name: 'Bean Bowl', tag: 'Three laps in a kart', at: [K.x, 23], path: measure(pts.map((p) => ({ ...p }))), lineAt: back, loop: true, laps: 3, prize: 500, gap: 52, reach: 6.5, only: 'kart', room: [K.x, K.z, 40], rivals: [{ type: 'kart', color: '#6a4a9c', top: 23, grip: 1.35 }, { type: 'kart', color: '#4aa84a', top: 24, grip: 1.4 }, { type: 'kart', color: '#e8e4d8', top: 25, grip: 1.45 }] };
}

/** Everything to do in Port Cinder when nobody is telling you what to do. */
export class Activities {
  constructor(h) {
    if (!RACES.some((r) => r.id === 'bowl')) RACES.splice(1, 0, bowl()); this.h = h; this.jumps = jumps; this.best = {}; this.race = null; this.job = null; this.script = null; this.fly = null; this.armed = null; this.hint = {}; this.cool = 0;
    this.shops = [
      { id: 'guns', at: poi.guns, icon: 'gun', name: 'Boom & Bait', ask: 'look at the bait', open: () => this.bait() }, { id: 'clothes', at: poi.clothes, icon: 'shirt', name: 'Ropewalk Outfitters', ask: 'try things on', open: () => this.wardrobe(), calm: true },
      { id: 'food', at: poi.food, icon: 'food', name: 'Magma Noodle', ask: 'order', open: () => this.noodles() }, { id: 'save', at: poi.save, icon: 'home', name: 'Quill & Sons', ask: 'go inside', open: () => this.home(), calm: true, col: '#8fe3d2' },
    ];
    this.board = { x: 249.5, z: 430.6 }; bus.on('crash', (e) => { const j = this.job; if (j?.kind === 'taxi' && j.p?.veh && e.v === G.player.veh && e.dv > 4) { j.dents = (j.dents || 0) + e.dv; this.chat(j, 'crash'); } });
  }

  /* ----------------------------------------------------------------- bookkeeping */

  reset() { this.stop(true); this.best = {}; this.hint = {}; this.pins(); }
  stop(now) { this.race?.stop(now); this.race = null; this.endJob(); this.script?.stop(); this.script = null; if (this.fly) this.land(true); G.ui.prompt(''); }
  saved() { return { best: this.best, hint: this.hint }; }
  restore(d) { this.best = d?.best || {}; this.hint = d?.hint || {}; this.pins(); }
  get landed() { return jumps.filter((j) => this.best['jump:' + j.id]).length; }
  /** Small signs on the radar as you come near things. */
  pins() { for (const s of this.shops) G.ui.blip('shop:' + s.id, { x: s.at.x, z: s.at.z, kind: s.icon, col: s.col || '#f4eddc', near: 210, quiet: true, k: 1.1 }); G.ui.blip('shop:paint', { x: poi.paint.x, z: poi.paint.z, kind: 'spray', col: '#f4eddc', near: 260, quiet: true, k: 1.1 }); for (const r of RACES) G.ui.blip('race:' + r.id, { x: r.at[0], z: r.at[1], kind: 'flag', col: this.best['race:' + r.id]?.pos === 1 ? '#8fe3d2' : '#ff9a6b', near: 300, k: 1.1 }); for (const j of jumps) G.ui.blip('jump:' + j.id, { x: j.x, z: j.z, kind: 'ramp', col: this.best['jump:' + j.id] ? '#8fe3d2' : '#ffc24a', near: 190, k: 0.95, quiet: !this.best['jump:' + j.id] }); }
  gift(type, x, z, yaw, color) { G.traffic.room(x, z, 4); const v = G.fleet.spawn(type, x, floorAt(x, z, 9, 1), z, yaw, { asleep: true, color }); v.owned = true; v.dirt = 0.1; return v; }
  /** Nothing else going on that owns the player. */
  get free() { return !G.story.active && !this.race && !this.script && G.control; }

  update(dt) {
    if (!G.started) return; this.cool -= dt; const P = G.player; this.script?.update(dt); if (this.script?.done) this.script = null;
    if (this.race) { this.race.update(dt); } else if (this.job) this.work(dt); this.stunts(dt); if (P.dead || P.state === 'busted') { if (this.job) this.endJob(); return; } if (!G.control || this.script) return;
    this.counters(dt); this.booth(dt); if (this.free && !this.job) { this.flags(dt); this.offers(dt); }
  }

  /* ----------------------------------------------------------------- shops */

  counters() {
    const P = G.player; if (P.veh || P.state !== 'foot') return; const U = G.story.job?.marks.get('use'); for (const s of this.shops) { if (U && Math.hypot(U.x - s.at.x, U.z - s.at.z) < 5) continue; const D = far(P, s.at); if (D > 70) continue; if (s.calm && (G.story.active || this.job)) continue; const y = floorAt(s.at.x, s.at.z, P.y + 1, 1); G.fx.beacon(s.at.x, y, s.at.z, 0.85, s.id === 'save' ? TEAL : GOLD, 1.7); if (D < 1.7) { if (G.police.heat) G.ui.prompt('Lose the Constabulary first'); else { G.ui.prompt(`${G.ui.key('use')} ${s.name}: ${s.ask}`); if (G.input.take('use')) { P.v.set(0, 0, 0); s.open(); } } } }
    const B = this.board; if (!G.story.active && !this.job && far(P, B) < 60) { G.fx.beacon(B.x, floorAt(B.x, B.z, P.y + 1, 1), B.z, 0.85, GOLD, 1.7); if (far(P, B) < 1.7) { G.ui.prompt(`${G.ui.key('use')} Job board: take a recovery`); if (G.input.take('use')) this.tow(); } }
  }
  bait() {
    const P = G.player; G.menus.shop({ name: 'Boom & Bait', line: 'Everything for the angler, and everything for the other thing.', items: () => { const L = []; for (const id in GUNS) { const g = GUNS[id]; if (!g.price) continue; const s = P.inv[id]; if (!s) L.push({ name: g.name, sub: g.clip ? `${g.thrown ? 'Throw it and leave' : `${g.clip} round${g.clip > 1 ? 's' : ''} a load`}` : 'For wheels. Mostly.', price: g.price, buy: () => { P.give(id, g.ammoPack || 0); if (P.weapon === 'fists') P.equip(id); } }); else if (g.max) { const full = s.ammo >= g.max; L.push({ name: `${g.name} ${g.thrown ? 'refill' : 'rounds'}`, sub: `${s.clip + s.ammo} carried, ${g.ammoPack} more`, price: g.ammoPrice, no: full ? 'Full' : '', buy: () => P.give(id, g.ammoPack) }); } } L.push({ name: 'Padded vest', sub: 'Takes the knocks so you need not', price: 250, no: P.armour >= 100 ? 'Wearing it' : '', buy: () => { P.armour = 100; } }); return L; } });
  }
  noodles() {
    const P = G.player, eat = (n) => () => { P.hp = Math.min(100, P.hp + n); G.audio.at('steam', P.pos, 0.4); }, full = () => (P.hp >= 100 ? 'Full' : ''); G.menus.shop({ name: 'Magma Noodle', line: 'Hot, hotter, or a signed form.', items: () => [{ name: 'Tepid cup', sub: 'Mends a little', price: 8, no: full(), buy: eat(35) }, { name: 'Regular eruption', sub: 'Mends most things', price: 18, no: full(), buy: eat(70) }, { name: 'The Form', sub: 'Mends everything, regrets included', price: 35, no: full(), buy: eat(100) }] });
  }
  wardrobe() {
    const P = G.player, had = P.outfit; let kept = had; P.yaw = 0; const at = () => [P.x + 0.5, P.y + 1.2, P.z + 3.2]; G.cam.play({ from: at, look: () => [P.x + 0.95, P.y + 0.98, P.z], dur: 9e9, fov: 40, hand: 0.4 }); G.lockMove = true; P.human.play('');
    G.menus.shop({ name: 'Ropewalk Outfitters', line: 'If it is loud enough, nobody looks at your face.', items: () => Object.entries(OUTFITS).map(([id, o]) => { const own = P.owned.has(id); return { name: o.name, sub: own ? (kept === id ? 'Wearing it' : 'Already yours') : '', price: own ? 0 : o.price, no: own && kept === id ? 'On' : '', buy: () => { P.owned.add(id); kept = id; if (P.outfit !== id) P.wear(id); }, peek: () => { if (P.outfit !== id) { P.wear(id, true); P.yaw = 0; } } }; }), done: () => { if (P.outfit !== kept) P.wear(kept); G.lockMove = false; G.cam.play(null); this.h.save(); } });
  }
  home() {
    const P = G.player, rest = (h) => () => { G.menus.leave(); this.script = new Script(this.sleep(h)); }; G.menus.shop({ name: 'Quill & Sons', line: 'Home. It smells of diesel and toast.', items: () => [{ name: 'Sleep until morning', sub: 'Wake at seven, mended', price: 0, buy: rest(7) }, { name: 'Sleep until dark', sub: 'Wake at nine, mended', price: 0, buy: rest(21) }, { name: 'Save', sub: 'The game also saves itself after every job', price: 0, buy: () => { this.h.save(); G.ui.toast('Saved', 'good'); } }, ...[...P.owned].filter((id) => id !== P.outfit).map((id) => ({ name: 'Change into: ' + OUTFITS[id].name, price: 0, buy: () => P.wear(id) }))] });
  }
  *sleep(h) { G.lockMove = true; G.ui.fade(1, 0.7); yield 0.9; const S = G.world.sky; S.hour = h; S.dirtyEnv = true; if (!S.lockWeather) S.setWeather(pick(['clear', 'clear', 'clear', 'cloudy', 'rain'])); G.player.hp = 100; G.rules.refresh(); this.h.save(); yield 0.5; G.ui.fade(0, 1); G.lockMove = false; G.ui.toast('Saved', 'good'); }

  /** Second Coat: drive in, come out a different colour. */
  booth() {
    const P = G.player, v = P.veh, s = poi.paint; if (!v || P.state !== 'drive' || v.kind !== 'car' && v.kind !== 'bike') return; const D = Math.hypot(v.p.x - s.x, v.p.z - s.z); if (D > 90) return; G.fx.beacon(s.x, floorAt(s.x, s.z, 6, 1), s.z, 2.4, GOLD, 2.6); if (D > 5) return; if (this.cool > 0) return;
    if (['police', 'cashvan', 'ambulance', 'bus'].includes(v.type)) { G.ui.prompt('Second Coat will not touch that'); return; } if (G.police.heat && G.police.seen) { G.ui.prompt('Not while they are watching'); return; } if (G.stats.money < 150) { G.ui.prompt('A respray costs $150'); return; } G.ui.prompt(`Stop here for a respray: ${money(150)}`); if (v.speed < 1.2) this.script = new Script(this.respray(v));
  }
  *respray(v) {
    G.lockMove = true; G.ui.fade(1, 0.5); G.audio.at('steam', v.p, 1); yield 0.7; for (let i = 0; i < 3; i++) { G.audio.at('steam', G.camera.position, 0.9); yield 0.35; } const was = v.color; v.repair(); let c = was; while (c === was) c = pick(SPRAY); v.color = c; bus.emit('cash', { n: -150, why: 'spray' }); G.stats.sprays++; const wanted = G.police.heat; if (wanted) { G.police.clear(true); for (const u of [...G.police.units]) if (!u.v || far(u.v.p, v.p) > 30) G.police.remove(u); } v.setPose(poi.paint.x, floorAt(poi.paint.x, poi.paint.z, 6, 1), poi.paint.z, 0); G.cam.snap(0, -0.15); this.cool = 9; yield 0.2; G.ui.fade(0, 0.6); G.lockMove = false; G.ui.toast(wanted ? 'New colour. Nobody is looking for this one' : 'Good as new', 'good');
  }

  /* ----------------------------------------------------------------- races */

  flags() {
    const P = G.player; for (const r of RACES) { const p = { x: r.at[0], z: r.at[1] }, D = far(P, p); if (D > 140) continue; const e = floorAt(p.x, p.z, P.y + 4, 2); G.fx.beacon(p.x, e, p.z, 2.6, EMBER, 4); if (D > 6.5) continue; const v = P.veh, b = this.best['race:' + r.id]; if (!v || (v.kind !== 'car' && v.kind !== 'bike')) { G.ui.prompt(`${r.name}: ${r.only ? 'hop in a kart and come back' : 'bring something with an engine'}`); continue; } if (r.only && v.type !== r.only) { G.ui.prompt(`${r.name} is for karts. Take one from beside the track`); continue; } if (G.police.heat) { G.ui.prompt('Lose the Constabulary first'); continue; } G.ui.prompt(`${G.ui.key('grab')} ${r.name}: ${r.tag}. Win ${money(r.prize)}${b?.time ? `. Best ${clock(b.time)}` : ''}`); if (G.input.take('grab') && v.speed < 9) this.script = new Script(this.lineUp(r, v)); }
  }
  *lineUp(r, v) { G.lockMove = true; G.ui.fade(1, 0.35); yield 0.45; v.hp = Math.max(v.hp, v.spec.hp * 0.6); G.police.reset(); if (r.room) G.stands?.room(...r.room); this.race = new Race({ ...r, end: (res) => this.result(r, res) }).start(v); yield 0.15; G.ui.fade(0, 0.5); G.ui.card('yay', r.name, r.tag, 2.4); }
  result(r, res) {
    const race = this.race; setTimeout(() => race.stop(), 0); this.race = null; if (!res || res.why) { if (res) { G.ui.card('lost', 'Race over', res.why, 3.4); G.audio.ui('fail'); } return; } const k = 'race:' + r.id, b = this.best[k], first = res.pos === 1 && b?.pos !== 1, pay = Math.round(r.prize * ([0, 1, 0.4, 0.15][res.pos] || 0) * (first || res.pos > 1 ? 1 : 0.5)), rec = !b?.time || res.time < b.time; this.best[k] = { pos: Math.min(b?.pos || 9, res.pos), time: rec ? res.time : b.time }; if (first) G.stats.races = RACES.filter((q) => this.best['race:' + q.id]?.pos === 1).length;
    G.ui.card(res.pos === 1 ? 'pass' : 'lost', res.pos === 1 ? 'You won' : `${place(res.pos)} place`, r.name, 5, [['Time', clock(res.time)], ['Best', rec && b?.time ? 'New record' : clock(this.best[k].time)], ['Winnings', money(pay)]]); G.audio.ui(res.pos === 1 ? 'pass' : 'fail'); if (pay) bus.emit('cash', { n: pay, why: 'race' }); this.pins(); this.h.save();
  }

  /* ----------------------------------------------------------------- jobs on wheels */

  /** Say what the vehicle you are sitting in could be doing. */
  offers() { const v = G.player.veh; if (!v || G.player.state !== 'drive') return; if (v.type === 'taxi' && !G.police.heat) { if (!this.hint.taxi || this.hintV !== v) { this.hint.taxi = 1; this.hintV = v; G.ui.help(`${G.ui.key('grab')} Switch the light on and pick up fares`, 7); } if (G.input.take('grab')) { this.job = { kind: 'taxi', v, n: 0, sum: 0, state: 'seek' }; G.audio.ui('go'); G.ui.toast('For hire'); this.seek(); } } }
  endJob(why) {
    const j = this.job; if (!j) return; this.job = null; if (j.p && !j.p.gone) { if (j.p.veh) j.p.unride(-1); j.p.keep = false; j.p.set('walk'); j.p.human.gesture = null; } if (j.owner && !j.owner.gone) j.owner.keep = false; if (j.car && !j.car.gone) j.car.keep = false; G.ui.blip('job', null); for (const b of ['fare', 'left', 'worth']) G.ui.unbar(b); G.ui.objective(''); if (why) G.ui.toast(why, j.sum ? 'good' : ''); if (j.sum) this.h.save();
  }
  work(dt) {
    const j = this.job, P = G.player; if (j.kind === 'taxi') { if (P.veh !== j.v) { j.off = (j.off || 0) + dt; if (j.off > 10 || j.v.dead || j.v.gone) this.endJob(j.sum ? `Shift over: ${j.n} fares, ${money(j.sum)}` : 'Shift over'); return; } j.off = 0; if (G.input.take('grab') && !j.p?.veh) return this.endJob(j.sum ? `Shift over: ${j.n} fares, ${money(j.sum)}` : 'Shift over'); this.taxi(j, dt); } else this.recover(j);
  }
  chat(j, k) { if ((j.said || 0) > G.time) return; j.said = G.time + 5; const t = pick(RIDE[k]); G.ui.bark(t); G.audio.voice(t, j.p.pos, j.p.look[0].fem ? 200 : 120, 0.6); }

  /** Find someone on the pavement who wants to be somewhere else. */
  seek() {
    const P = G.player, j = this.job, c = walk.filter((w) => { const d = far(w, P); return d > 55 && d < 190 && nearestEdge(w.x, w.z).d < 12; }), w = pick(c.length ? c : walk), l = w.links.find((q) => !q.cross) || w.links[0], x = w.x + (l.to.x - w.x) * 0.4, z = w.z + (l.to.z - w.z) * 0.4; j.p = G.peds.add(civilian(), x, w.y, z, 0, { role: 'civ', keep: true, mode: 'idle' }); j.p.brave = true; j.p.watch = 40; j.p.human.play('wave'); j.state = 'seek'; G.ui.blip('job', { ref: j.p, x, z, kind: 'goal', route: true, top: true }); G.ui.objective('Pick up the <em>fare</em>');
  }
  taxi(j, dt) {
    const v = j.v, p = j.p; if (!p || p.gone || p.dead) { if (p) p.keep = false; j.p = null; this.endJob('Nobody wants that cab now'); return; }
    if (j.state === 'seek') { G.fx.beacon(p.x, p.y, p.z, 1.6, GOLD, 2.4); if (p.mode === 'idle' && !p.human.gesture) p.human.play('wave'); if (far(p, v.p) < 11 && v.speed < 1.5) { j.state = 'board'; j.t = 0; p.human.gesture = null; p.watch = 0; G.ui.objective(''); } else if (far(p, v.p) > 420) { p.keep = false; this.seek(); } return; }
    if (j.state === 'board') { j.t += dt; const s = (p.x - v.p.x) * v.X.x + (p.z - v.p.z) * v.X.z > 0 ? 1 : -1; v.toWorld((v.spec.half[0] + 0.5) * s, 0.1, -0.7, a); if (far(p, v.p) > 16) { j.state = 'seek'; p.set('idle'); return; } p.path = [[a.x, a.z, 2.6]]; if (p.mode !== 'path') p.set('path'); if (Math.hypot(p.x - a.x, p.z - a.z) < 0.7 || j.t > 7) { p.rideIn(v, s > 0 ? 2 : 3); G.audio.at('door', v.p, 0.5); this.dest(j); } return; }
    // under way
    const d = Math.hypot(v.p.x - j.to.x, v.p.z - j.to.z); j.left -= dt; j.fast = v.speed > 33 ? (j.fast || 0) + dt : 0; if (j.fast > 2) { j.fast = -20; this.chat(j, 'fast'); } if (v.airT > 0.7) this.chat(j, 'air'); G.fx.beacon(j.to.x, j.to.y, j.to.z, 3.2, GOLD, 3.4); const mood = clamp(j.left / j.time) * clamp(1 - (j.dents || 0) / 60), now = Math.round(j.base * (0.55 + mood * 0.9)); G.ui.bar('fare', 'Fare', money(now), mood > 0.45 ? 'good' : mood < 0.15 ? 'bad' : ''); G.ui.bar('left', 'Patience', clamp(j.left / j.time), j.left < 12 ? 'bad' : '');
    if (G.police.heat >= 2) { this.chat(j, 'cops'); if (v.speed < 4) { p.unride(-1); p.keep = false; p.scare(v.p.x, v.p.z); j.p = null; this.endJob('Your fare ran for it'); return; } }
    if (d < 9 && v.speed < 1.4) { p.unride((j.to.x - v.p.x) * v.X.x + (j.to.z - v.p.z) * v.X.z > 0 ? 1 : -1); p.brave = false; p.keep = false; p.set('walk'); G.audio.at('door', v.p, 0.5); j.said = 0; this.chat(j, j.left < 0 ? 'late' : mood > 0.55 ? 'good' : 'ok'); bus.emit('cash', { n: now, why: 'fare' }); G.audio.ui('cash'); j.n++; j.sum += now; G.stats.fares++; j.p = null; j.dents = 0; G.ui.unbar('left'); G.ui.unbar('fare'); if (j.n % 5 === 0) { bus.emit('cash', { n: 150, why: 'bonus' }); G.ui.toast('Five in a row: $150 bonus', 'good'); } this.seek(); }
  }
  dest(j) {
    const v = j.v, L = FARES.filter(([, , k]) => poi[k] && far(poi[k], v.p) > 220 && k !== j.lastK), near = L.filter(([, , k]) => far(poi[k], v.p) < 640), f = pick(near.length > 2 && Math.random() < 0.75 ? near : L), q = poi[f[2]], e = nearestEdge(q.x, q.z), l = e.edge.pts, i = Math.max(0, Math.min(l.length - 2, e.edge.cum.findIndex((c) => c > e.s) - 1)), x0 = l[i], x1 = l[i + 1], t = clamp((e.s - e.edge.cum[i]) / (e.edge.cum[i + 1] - e.edge.cum[i] || 1)), px = x0.x + (x1.x - x0.x) * t, pz = x0.z + (x1.z - x0.z) * t, k = Math.min(3.4, e.d) / Math.max(e.d, 0.1); j.lastK = f[2];
    j.to = { x: px + (q.x - px) * k, z: pz + (q.z - pz) * k }; j.to.y = floorAt(j.to.x, j.to.z, (x0.y ?? 4) + 2, 1); const d = Math.hypot(j.to.x - v.p.x, j.to.z - v.p.z); j.time = j.left = 18 + d / 9.5; j.base = 24 + d * 0.13; j.state = 'ride'; j.dents = 0; j.said = G.time + 3; G.ui.sub('Fare', f[0], undefined, '#f4eddc'); G.audio.voice(f[0], j.p.pos, j.p.look[0].fem ? 200 : 120, 0.6); G.ui.objective(`Drive to <em>${f[1]}</em>`); G.ui.blip('job', { ...j.to, kind: 'goal', route: true, top: true });
  }

  /** A recovery from the job board: find it, hook it, bring it home. */
  tow() {
    const P = G.player; let truck = G.fleet.nearest(P.x, P.z, 60, (v) => v.type === 'tow' && !v.dead); if (!truck) { truck = this.gift('tow', poi.yardLot.x, poi.yardLot.z, poi.yardLot.yaw); truck.keep = true; setTimeout(() => { truck.keep = false; }, 60000); }
    const spots = G.traffic.spots.filter((s) => s.kind === 'any' && !s.car && far(s, P) > 230 && far(s, P) < 720), s = pick(spots), type = pick(['sedan', 'compact', 'coupe', 'suv', 'pickup', 'muscle', 'van', 'taxi']), y = s.y ?? floorAt(s.x, s.z, 6, 1.5), car = G.fleet.spawn(type, s.x, y, s.z, s.yaw, { asleep: true }); car.keep = true; car.locked = true; s.used = true; const D = far(s, P); this.job = { kind: 'tow', car, truck, base: Math.round(160 + D * 0.32), hp0: car.hp, n: 0, sum: 0 }; if (Math.random() < 0.4) this.job.trap = true;
    G.ui.sub('Teo', pick(TOWS)); G.audio.voice('Fetch it home then', G.camera.position, 92, 0.5); G.ui.objective(`Take the tow truck and find the <em>${SPEC[type].name}</em>`); G.ui.blip('job', { ref: car, x: s.x, z: s.z, kind: 'goal', route: true, top: true }); G.audio.ui('select');
  }
  recover(j) {
    const c = j.car, P = G.player, v = P.veh, on = c.towed; if (c.dead || c.gone) return this.endJob('Nothing left to tow'); const val = clamp(c.hp / c.spec.hp), pay = Math.round(j.base * (0.4 + 0.6 * val)); G.ui.bar('worth', 'Worth', money(pay), val < 0.6 ? 'bad' : ''); if (!on) { a.copy(c.p); if (far(P, c.p) < 90) G.fx.beacon(c.p.x, c.y, c.p.z, 2.8, GOLD, 3); }
    if (!on && v?.type === 'tow' && far(v.p, c.p) < 12) G.ui.prompt(`Back up to it and press ${G.ui.key('grab')} to hook on`); else if (!on && far(P, c.p) < 14 && v?.type !== 'tow') G.ui.prompt('You will need the tow truck for this');
    if (on !== j.on) { j.on = on; if (on) { G.ui.objective('Bring it back to the <em>yard</em>'); G.ui.blip('job', { ...poi.yardLot, kind: 'goal', route: true, top: true }); if (j.trap && !j.owner) { const an = Math.random() * 6.28, x = c.p.x + Math.cos(an) * 9, z = c.p.z + Math.sin(an) * 9; j.owner = G.peds.add(civilian(), x, floorAt(x, z, c.y + 1, 1), z, 0, { role: 'civ', keep: true, hp: 80 }); j.owner.brave = true; j.owner.aggro(P); G.ui.bark('That is MY car!'); G.audio.voice('That is my car', j.owner.pos, 130, 0.8); } } else { G.ui.objective(`Hook up the <em>${c.spec.name}</em>`); G.ui.blip('job', { ref: c, x: c.p.x, z: c.p.z, kind: 'goal', route: true, top: true }); } }
    const Y = poi.yardLot; if (on || far(c.p, Y) < 20) { if (far(P, Y) < 160) G.fx.beacon(Y.x, floorAt(Y.x, Y.z, 6, 1), Y.z, 5, GOLD, 3.4); if (far(c.p, Y) < 11 && c.speed < 1.5) { if (on) G.fleet.unhook(on); bus.emit('cash', { n: pay, why: 'tow' }); G.audio.ui('cash'); j.sum = pay; G.stats.tows++; this.endJob(`Recovery done: ${money(pay)}`); } }
  }

  /* ----------------------------------------------------------------- stunt jumps */

  /** Count the turns a car makes in the air and pay for the ones that end on the wheels. */
  tricks(dt, v) {
    const t = (this.turns ||= { x: 0, y: 0, z: 0, n: 0 }); if (!v || t.v !== v) { t.v = v; t.x = t.y = t.z = t.air = 0; return; } if (v.airT > 0.05) { t.air = v.airT; t.x += v.w.dot(v.X) * dt; t.y += v.w.y * dt; t.z += v.w.dot(v.Z) * dt; if (v.airT > 0.7 && !this.tipped && G.free !== undefined && !G.story.active) { this.tipped = true; G.ui.help(`In the air, ${G.ui.ways.trick} to flip and roll. Let go to land on your wheels.`, 9); } return; }
    if (!t.air || (v.onGround < (v.kind === 'bike' ? 1 : 2) && !v.dead)) return; const T = Math.PI * 2, f = Math.floor(Math.abs(t.x) / T + 0.22), r = Math.floor(Math.abs(t.z) / T + 0.22), s = Math.floor(Math.abs(t.y) / T + 0.15), ok = v.Y.y > 0.6 && !v.dead, x = t.x; t.x = t.y = t.z = t.air = 0; if (!ok || !(f || r || s)) return;
    const many = (n, w) => (n > 1 ? `${['', '', 'Double', 'Triple', 'Quadruple'][Math.min(n, 4)]} ${w}` : w[0].toUpperCase() + w.slice(1)), parts = [f && many(f, x < 0 ? 'backflip' : 'front flip'), r && many(r, 'barrel roll'), s && !f && !r && many(s, 'spin')].filter(Boolean), pay = 150 * (f * f + r * r + (f || r ? 0 : s)); t.n++; G.stats.tricks = (G.stats.tricks || 0) + 1; G.ui.toast(`${parts.join(' and ').replace(/ and (.)/g, (m, c) => ' and ' + c.toLowerCase())}! ${money(pay)}`, 'good'); bus.emit('cash', { n: pay, why: 'trick' }); G.audio.ui('float');
  }
  stunts(dt) {
    this.tricks(dt, G.player.state === 'drive' && (G.player.veh?.kind === 'car' || G.player.veh?.kind === 'bike') ? G.player.veh : null); const P = G.player, v = P.state === 'drive' && (P.veh?.kind === 'car' || P.veh?.kind === 'bike') ? P.veh : null; if (this.fly) return this.flight(dt, v); if (!v || !G.control && !this.race) { this.armed = null; return; }
    if (v.speed > 13) for (const j of jumps) { const dx = v.p.x - j.x, dz = v.p.z - j.z, s = Math.sin(j.yaw), c = Math.cos(j.yaw), al = dx * s + dz * c; if (Math.abs(al) > j.l / 2 + 2 || Math.abs(dx * c - dz * s) > 4 || Math.abs(v.y - j.y - j.h * 0.5) > j.h + 1 || v.v.x * s + v.v.z * c < 13) continue; this.armed = { j, t: G.time }; }
    if (this.armed && G.time - this.armed.t < 0.7 && v.airT > 0.16) this.launch(v, this.armed.j); 
  }
  launch(v, j) {
    this.armed = null; const s = Math.sin(j.yaw), c = Math.cos(j.yaw), k = Math.random() < 0.5 ? 1 : -1; this.fly = { j, v, x: v.p.x, z: v.p.z, t: 0, on: 0, spin: 0, yaw: v.yaw }; if (this.race || G.story.active) return; const side = 9 + v.speed * 0.12, x = j.x + s * (12 + v.speed * 0.5) + c * side * k, z = j.z + c * (12 + v.speed * 0.5) - s * side * k, y = Math.max(floorAt(x, z, j.y + 14, 2), j.y - 7) + 2.2; G.timeScale = 0.5; G.cam.play({ from: [x, y, z], to: [x + s * 7, y + 0.6, z + c * 7], look: () => [v.p.x, v.p.y + 0.3, v.p.z], dur: 3.4, fov: 46, fovTo: 34, linear: true, hand: 1.2 }); G.audio.at('whoosh', v.p, 0.8); this.fly.cam = true;
  }
  flight(dt, v) {
    const f = this.fly; f.t += dt; if (v !== f.v || f.t > 7 || G.player.dead) return this.land(true); f.spin += Math.abs(v.w.dot(v.Y)) * dt; if (v.onGround >= 2 || v.drowned > 0.2) { f.on += dt; if (f.cam && f.on > 0.05) this.view(f); if (!f.d) f.d = Math.hypot(v.p.x - f.x, v.p.z - f.z); if (f.on > 0.45 || v.drowned > 0.2) this.land(false); } else f.on = 0;
  }
  view(f) { f.cam = false; G.timeScale = 1; G.cam.play(null); G.cam.snap(f.v.yaw, -0.15); }
  land(off) {
    const f = this.fly, j = f.j; this.fly = null; if (f.cam) this.view(f); if (off || !f.d) return; const d = f.d, good = f.v.Y.y > 0.5 && !f.v.dead, k = 'jump:' + j.id, was = this.best[k] || 0; G.stats.bestJump = Math.max(G.stats.bestJump || 0, d);
    if (!good || d < j.need) { if (!this.race && !G.story.active) G.ui.toast(good ? `${j.name}: ${d.toFixed(0)} m. It wants ${j.need}` : `${j.name}: land it on the wheels`); return; } if (!was) { this.best[k] = Math.round(d * 10) / 10; G.stats.jumps = this.landed; G.ui.toast(`${j.name} landed: ${d.toFixed(0)} m. ${this.landed} of ${jumps.length}`, 'good'); bus.emit('cash', { n: 400, why: 'jump' }); G.audio.ui('float'); if (this.landed === jumps.length) { G.ui.card('pass', 'Every ramp in town', 'Port Cinder has run out of edges', 5, [['Bonus', money(5000)]]); bus.emit('cash', { n: 5000, why: 'jump' }); G.audio.ui('pass'); } this.pins(); this.h.save(); } else if (d > was + 0.5) { this.best[k] = Math.round(d * 10) / 10; G.ui.toast(`${j.name}: new best, ${d.toFixed(0)} m`, 'good'); bus.emit('cash', { n: 60, why: 'jump' }); }
  }
}
