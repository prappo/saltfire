import * as THREE from 'three';
import { G, bus } from '../core/ctx.js';
import { damp, money, pick, rand } from '../core/util.js';
import { Script } from '../core/script.js';
import { addBox, clearLine, floorAt } from '../world/colliders.js';
import { heightAt } from '../world/terrain.js';
import { chestGeo } from '../world/wonders.js';
import { HATS, putHat, turnHat } from '../entities/hats.js';

/**
 * Finding things: places that turn into postcards and stops for fast travel, treasure chests,
 * hats to wear, and lifts up to the rooftops.
 */
const PI = Math.PI, N = PI, S = 0, E = PI / 2, W = -PI / 2, TEAL = '#8fe3d2', SAND = '#ffe9a8', dist = (a, x, z) => Math.hypot(a.x - x, a.z - z);

/**
 * r: how close counts as being there. low / high: height limits. view: where the postcard is taken
 * from and what it looks at. at: where fast travel sets him down [x, z, yaw, height].
 */
export const SIGHTS = [
  { id: 'play', name: 'Rocket Playground', x: -18, z: 96, r: 17, view: [[-1, 10.5, 74], [-19, 6.4, 97]], at: [-18, 114, N], hint: 'Somebody has parked a rocket in Tamarind Gardens.', fact: 'The countdown has been stuck on three for years. Nobody minds.' },
  { id: 'fountain', name: 'Gardens Fountain', x: -1, z: 180, r: 13, view: [[15, 8.2, 203], [-2, 5.6, 178]], at: [-1, 197, N], hint: 'Make a wish in the middle of Tamarind Gardens.', fact: 'Wishes are collected every Tuesday morning.' },
  { id: 'band', name: 'The Bandstand', x: 23, z: 236, r: 10, view: [[8, 8.6, 250], [23, 6.6, 235]], at: [23, 250, N], hint: 'Listen for brass at the south end of the gardens.', fact: 'The band knows eleven songs and plays nine of them well.' },
  { id: 'castle', name: 'Fort Bucket', x: -194, z: 588, r: 21, view: [[-167, 11.5, 619], [-192, 6.8, 588]], at: [-168, 590, W], hint: 'Somebody took a very big bucket to the beach.', fact: 'Built in one summer by forty children, two diggers and a grandmother with a whistle.' },
  { id: 'whoosh', name: 'The Big Whoosh', x: 138, z: 602, r: 21, high: 40, view: [[186, 21, 646], [139, 15, 608]], at: [117, 588, E], hint: 'A long way up, and one very quick way down.', fact: 'The record is nineteen seconds. The record for shouting is also nineteen seconds.' },
  { id: 'pitch', name: 'Giant Football', x: 62, z: 590, r: 23, view: [[30, 11.5, 566], [66, 1.5, 596]], at: [36, 580, E], hint: 'There is a ball on the beach that is bigger than a car.', fact: 'A match lasts until somebody loses the ball in the sea.' },
  { id: 'wheel', name: 'The Pier Wheel', x: -43, z: 712, r: 25, view: [[-6, 11, 664], [-42, 23, 713]], at: [-60, 690, 0.65, 4.3], hint: 'It goes round and round at the far end of the pier.', fact: 'Sixteen cabins. The blue one squeaks.' },
  { id: 'duck', name: 'Admiral Waddle', x: 34, z: 742, r: 26, high: 40, view: [[54, 7.5, 772], [34, 4.6, 743]], at: [100, 655, -0.65, 1.05], hint: 'Something very yellow is floating off the Strand.', fact: 'Officially a ship. Unofficially, the best ship.' },
  { id: 'raft', name: 'Cloud Nine', x: -168, z: 806, r: 17, low: 140, high: 200, view: [[-138, 159, 778], [-168, 157, 806]], at: [-168, 801, S, 150], hint: 'Nine balloons and a deckchair, far above the Strand. Fly there.', fact: 'Nobody knows who ties the balloons back on.' },
  { id: 'ferry', name: 'Ferry Quay', x: 330, z: 556, r: 30, view: [[247, 19, 616], [325, 8, 578]], at: [286, 556, E], hint: 'A big white ship waits at the end of the docks road.', fact: 'She leaves twice a day, and only once without the captain.' },
  { id: 'docks', name: 'Gantry Docks', x: 369, z: 380, r: 42, view: [[424, 31, 452], [356, 12, 372]], at: [369.5, 409, N], hint: 'Boxes, boxes, boxes, and the tallest cranes in town.', fact: 'One container holds nothing but rubber ducks. Nobody remembers which.' },
  { id: 'kiln', name: 'Kiln Market', x: -180, z: 330, r: 36, view: [[-180, 8, 346], [-181, 6, 300]], at: [-170.4, 346, N], hint: 'Stripy awnings and good smells, a few streets up from the beach.', fact: 'You can buy anything here except a quiet moment.' },
  { id: 'lantern', name: 'Lanternside', x: -290, z: 262, r: 34, view: [[-284, 7.4, 232], [-292, 9, 292]], at: [-281.9, 236, S], hint: 'Follow the paper lanterns on the west side of town.', fact: 'Nobody has counted them twice and got the same number. One is upside down on purpose.' },
  { id: 'tower', name: 'Thorne Tower', x: 121, z: -8, r: 22, low: 120, high: 175, view: [[166, 158, 34], [119, 138, -10]], at: [112, 2.4, S, 138.3], hint: 'The tallest roof in town has a lift. Take the lift.', fact: 'One hundred and thirty-eight metres. The lift plays the same song all the way.' },
  { id: 'bridge', name: 'Harp Bridge', x: 608, z: 180, r: 46, view: [[508, 17, 262], [604, 24, 178]], at: [560, 184.4, E], hint: 'The road to the airfield, with strings attached.', fact: 'In a strong wind the cables play a chord. It is nearly in tune.' },
  { id: 'control', name: 'Gannet Tower', x: 822, z: 207, r: 20, view: [[858, 12, 247], [820, 20, 205]], at: [838, 214, W], hint: 'The people up here tell aeroplanes where to go.', fact: 'They can see the whole island, and who left their bins out.' },
  { id: 'bean', name: 'Bean Bowl', x: 836, z: -38, r: 56, view: [[808, 27, 66], [831, 5, -24]], at: [823, 44, N], hint: 'Tiny cars go round and round on the airfield island.', fact: 'The track is shaped like a bean because the man who drew it was hungry.' },
  { id: 'zone', name: 'Crumple Zone', x: 836, z: 392, r: 46, view: [[812, 15, 332], [842, 6.5, 392]], at: [835, 337, S], hint: 'Old cars go here to be jumped over. Or jumped on.', fact: 'The cars were going to be scrapped anyway. This way is louder.' },
  { id: 'plant', name: 'Thorne Geothermal', x: 366, z: -352, r: 46, view: [[300, 34, -286], [366, 34, -388]], at: [386, -330, N], hint: 'Follow the steam on the east side of the volcano.', fact: 'The mountain boils the water, the water turns the wheel, the wheel lights your kitchen.' },
  { id: 'obs', name: 'Cindra Observatory', x: 63, z: -534, r: 25, low: 140, view: [[24, 168, -500], [66, 156, -544]], at: [60, -519, N, 151.2], hint: 'Where the road up the volcano ends, the stars begin.', fact: 'They found a comet from here once. It was a moth on the lens. The next one was real.' },
  { id: 'crater', name: 'The Crater', x: -40, z: -520, r: 98, low: 155, high: 330, view: [[64, 236, -640], [-42, 128, -512]], at: [-4, -607, -0.39, 176], hint: 'The mountain has a hole in the top. Climb up behind the observatory and peek over the edge.', fact: 'Warm enough to toast bread at two hundred metres.' },
  { id: 'heads', name: 'The Humming Heads', x: -332, z: -152, r: 21, view: [[-330, 11, -119], [-332, 5.4, -152]], at: [-332, -131, N], hint: 'Seven stone faces stand in a ring west of the volcano, and hum.', fact: 'Seven stones, seven notes. They have been practising for a thousand years.' },
  { id: 'tree', name: 'Treetop House', x: -352, z: -230, r: 19, view: [[-379, 18, -205], [-351, 12.5, -230]], at: [-368, -247, 0.9], hint: 'Three giant trees and a red roof in the western woods.', fact: 'No grown-ups without the password. The password is marmalade.' },
  { id: 'kettles', name: 'The Kettles', x: -486, z: -322, r: 27, view: [[-458, 15, -287], [-487, 4, -325]], at: [-466, -300, -2.4], hint: 'Hot puddles near the lagoon keep blowing their tops.', fact: 'Stand on one and wait. That is all the advice the sign gives.' },
  { id: 'lagoon', name: 'Shear Lagoon', x: -575, z: -372, r: 34, view: [[-548, 13, -318], [-580, 0, -404]], at: [-575, -338, N], hint: 'Still water on the wild north-west coast.', fact: 'So calm that the clouds come here to do their hair.' },
  { id: 'grotto', name: 'Glimmer Grotto', x: -440, z: -692, r: 16, view: [[-435.6, 9.8, -682.4], [-445, 9, -698]], at: [-427, -671, 0.55 + PI], hint: 'The north coast hides a cave that glows.', fact: 'The crystals grow as fast as your fingernails. The big ones are very old indeed.' },
  { id: 'villa', name: 'Fern Ridge', x: -616, z: 72, r: 30, view: [[-606, 42.4, 96], [-621, 37, 79]], at: [-623.4, 84.9, 2.16, 36.6], hint: 'The posh houses have the best view of everybody else.', fact: 'The pools are always full. Most of the swimming is done by ducks.' },
  { id: 'swing', name: 'The Big Swing', x: -742, z: -10, r: 15, view: [[-722, 74.5, 10], [-745, 71.5, -11]], at: [-730, 1, -2.2], hint: 'High on Fern Ridge somebody hung a swing over the view.', fact: 'On a good push you can see your own feet above the horizon.' },
  { id: 'light', name: "Widow's Point Light", x: -924, z: 220, r: 25, high: 60, view: [[-880, 22, 262], [-930, 28, 222]], at: [-915, 209, -1.0], hint: 'Follow the turning light to the far west.', fact: 'The lamp has turned every night for a century and a half. The keeper is a bit dizzy.' },
  { id: 'wreck', name: 'The Gilded Gull', x: -866, z: 302, r: 24, view: [[-844, 13, 338], [-867, 5.4, 302]], at: [-838, 291, -1.14], hint: "A pirate ship parked rather badly near Widow's Point.", fact: 'She sank in four metres of water on a sunny day. The captain blamed a seagull.' },
];

/** What is inside. Chests without a hat hold more money. */
const PRIZE = { stand: ['cone', 300], table: ['viking', 300], rocket: ['propeller', 300], castle: ['party', 300], heads: ['mushroom', 500], grotto: [null, 1000], wreck: ['pirate', 400], tree: ['safari', 300], kettle: ['chef', 300], swing: [null, 800], raft: ['sundae', 1500], tower: ['tophat', 500], light: [null, 800], control: [null, 800], obs: ['volcano', 500], docks: [null, 700], pier: ['duck', 300], villa: ['crown', 500], lagoon: ['cat', 300], hospital: [null, 900] };
const MORE = [
  { id: 'tower', x: 92, z: -16, y: 138.27, yaw: 0.8, hint: 'On the highest roof in town, in the corner nobody sweeps' }, { id: 'light', x: -934.65, z: 226.25, y: 39.5, yaw: 2.28, hint: 'Up at the lamp of the lighthouse, on the side that looks at the open sea' },
  { id: 'control', x: 817.4, z: 204.2, y: 31.82, yaw: 0.97, hint: 'On top of the airfield control tower. There is a lift' }, { id: 'obs', x: 69, z: -557.4, y: 151.55, yaw: 0.2, hint: 'Round the back of the observatory, where the railing stops' },
  { id: 'docks', x: 390, z: 331, yaw: 0.3, hint: 'Lost between the containers at Gantry Docks' }, { id: 'pier', x: -65, z: 732.4, y: 4.3, yaw: 2.6, hint: 'Walk to the very end of the pier, then look behind the wheel' },
  { id: 'villa', x: -614.4, z: 78.9, y: 36.6, yaw: -0.98, hint: 'Beside the bluest pool on Fern Ridge' }, { id: 'lagoon', x: -596, z: -458, yaw: 0.7, hint: 'On the far bank of the lagoon. A boat would help, or patience' }, { id: 'hospital', x: 232, z: 14, y: 24, yaw: 2.4, hint: 'On the hospital roof. Drop in from above' },
];

const m4 = new THREE.Matrix4(), q1 = new THREE.Quaternion(), q2 = new THREE.Quaternion(), p1 = new THREE.Vector3(), p2 = new THREE.Vector3(), ONE = new THREE.Vector3(1, 1, 1), AX = new THREE.Vector3(1, 0, 0), AY = new THREE.Vector3(0, 1, 0);

export class Explore {
  constructor(h) {
    this.h = h; const S0 = G.world.spots; this.chests = [...S0.chests, ...MORE].map((c) => ({ ...c, y: c.y ?? floorAt(c.x, c.z, heightAt(c.x, c.z) + 1.5, 1), got: false, lid: 0, prize: PRIZE[c.id] || [null, 500] })); for (const c of this.chests) addBox(c.x, c.z, 1.1, 0.7, c.y - 0.4, c.y + 0.72, c.yaw);
    this.boxes = [false, true].map((lid) => { const I = new THREE.InstancedMesh(chestGeo(lid), G.world.staticMat, 32); I.castShadow = I.receiveShadow = true; I.frustumCulled = false; I.count = 0; I.matrixAutoUpdate = false; G.scene.add(I); return I; });
    this.lifts = S0.lifts; this.seen = {}; this.cards = {}; this.hats = new Set(); this.hat = null; this.open = new Set(); this.script = null; this.tick = 0; this.reset();
  }

  /* ----------------------------------------------------------------- bookkeeping */

  reset() { this.seen = {}; this.cards = {}; this.hats = new Set(); this.hat = null; this.open = new Set(); if (this.script) { this.script.stop(); G.lockMove = false; } this.script = null; this.film = null; this.waits = []; this.told = 0; for (const c of this.chests) { c.got = false; c.lid = 0; c.t = 0; } this.worn = null; if (G.player) putHat(G.player.human, null); this.pins(); }
  saved() { return { seen: Object.keys(this.seen), cards: this.cards, chests: this.chests.filter((c) => c.got).map((c) => c.id), hats: [...this.hats], hat: this.hat, open: [...this.open], told: this.told }; }
  restore(d) { if (!d) return; for (const id of d.seen || []) this.seen[id] = true; this.cards = d.cards || {}; for (const c of this.chests) if (d.chests?.includes(c.id)) { c.got = true; c.lid = 1; } this.hats = new Set((d.hats || []).filter((h) => HATS[h])); this.hat = HATS[d.hat] ? d.hat : null; this.open = new Set(d.open || []); this.told = d.told || 0; this.pins(); }
  get places() { return SIGHTS.reduce((n, s) => n + (this.seen[s.id] ? 1 : 0), 0); }
  get found() { return this.chests.reduce((n, c) => n + (c.got ? 1 : 0), 0); }
  /** Unknown places are question marks; known ones are stars. */
  pins() {
    for (const s of SIGHTS) { const k = this.seen[s.id]; G.ui.blip('sight:' + s.id, { x: s.x, z: s.z, kind: k ? 'sight' : 'what', col: k ? TEAL : SAND, near: k ? 180 : 330, k: k ? 0.95 : 1.05, name: k ? s.name : 'Something to find' }); }
    for (const c of this.chests) G.ui.blip('chest:' + c.id, c.got ? null : { x: c.x, z: c.z, kind: 'chest', col: '#ffd23c', near: 120, quiet: true, k: 1.1 });
    for (const l of this.lifts) if (l.lift || l.id === 'lamp') G.ui.blip('lift:' + l.id, { x: l.from.x, z: l.from.z, kind: 'lift', col: TEAL, near: 170, quiet: true, k: 1.05 });
  }
  /** The nearest thing still waiting to be found, for a dog with a good nose. */
  nearest(x, z, max = 400) { let b = null, bd = max; for (const c of this.chests) if (!c.got) { const d = dist(c, x, z); if (d < bd) { bd = d; b = { x: c.x, z: c.z, y: c.y, what: 'chest', d }; } } for (const s of SIGHTS) if (!this.seen[s.id] && !(s.low > 100)) { const d = dist(s, x, z); if (d < bd && d > s.r) { bd = d; b = { x: s.x, z: s.z, what: 'place', id: s.id, d }; } } return b; }

  update(dt) {
    if (!G.started) return; const P = G.player; this.script?.update(dt); if (this.script?.done) this.script = null; if (this.hat !== this.worn || (this.hat && P.human !== this.head)) { putHat(P.human, this.hat); this.worn = this.hat; this.head = P.human; } if (this.hat) turnHat(this.hat, dt, P.veh ? P.veh.speed : P.v.length());
    this.draw(dt); if (P.dead || G.cutscene || P.state === 'busted') return; if ((this.tick -= dt) <= 0) { this.tick = 0.25; this.look(); } if (!G.control || this.script) return; if (!P.veh && P.state === 'foot') { this.reach(); this.board(); }
  }

  /* ----------------------------------------------------------------- places */

  look() {
    const P = G.player, C = P.veh ? P.veh.p : P.pos; if (this.film || G.act.race || G.story.active) return; for (const s of SIGHTS) { if (this.seen[s.id] || dist(s, C.x, C.z) > s.r) continue; const top = s.high ?? (s.low || heightAt(s.x, s.z)) + 34; if (C.y > top || (s.low && C.y < s.low)) continue; this.discover(s); return; }
  }
  discover(s) {
    this.seen[s.id] = true; const n = this.places, all = SIGHTS.length, pay = 150; this.pins(); G.stats.places = n; this.film = { view: s.view, done: (img) => { this.film = null; if (img) this.cards[s.id] = img; G.ui.postcard({ img, name: s.name, line: s.fact, sub: `Postcard ${n} of ${all}` }); this.h.save(); } };
    G.audio.ui('discover'); bus.emit('cash', { n: pay, why: 'place' }); bus.emit('discover', s); const prize = { 10: 1000, 20: 2500, [all]: 10000 }[n]; if (prize) this.later(7.5, () => { G.ui.card('pass', n === all ? 'You have seen it all' : `${n} places found`, n === all ? 'Every corner of Isla Cindra, and then some' : 'The island has more where those came from', 5, [['Bonus', money(prize)]]); G.audio.ui('pass'); bus.emit('cash', { n: prize, why: 'place' }); this.party(); });
    if (n === 1 && this.told < 1) { this.told = 1; this.later(8, () => G.ui.help(`Places you have found are in your album. Open the map with ${G.ui.key('map')} and choose Explore, then pick a postcard to go straight there.`, 11)); }
  }
  later(t, fn) { (this.waits ||= []).push({ t, fn }); }
  /** A shower of paper wherever he is. */
  party(x = G.player.x, y = G.player.y + 1.6, z = G.player.z, k = 1) { for (let i = 0; i < 70 * k; i++) { const a = Math.random() * 6.28, v = rand(1, 5), c = pick([[1.6, 0.5, 0.3], [1.5, 1.1, 0.2], [0.2, 1.2, 1.1], [0.5, 0.6, 1.7], [1.4, 0.5, 1.0], [1.5, 1.4, 1.2]]); G.fx.add({ x: x + rand(-0.3, 0.3), y: y + rand(0, 0.5), z: z + rand(-0.3, 0.3), vx: Math.cos(a) * v, vy: rand(3, 8), vz: Math.sin(a) * v, life: rand(2, 3.6), s0: rand(0.05, 0.1), s1: 0.05, type: 6, r: c[0], g: c[1], b: c[2], drag: 1.5, grav: 5, vr: rand(-6, 6) }); } }

  /** Can he go anywhere he likes just now? */
  stuck() { const P = G.player; if (G.story.active) return 'Finish the job first'; if (G.act.race) return 'Finish the race first'; if (G.police.heat) return 'Lose the Constabulary first'; if (P.dead || G.rules.busy || this.script || G.act.script || G.cutscene) return 'Not just now'; return ''; }
  travel(id) { const s = SIGHTS.find((q) => q.id === id), why = this.stuck(); if (!s || !this.seen[id]) return; if (why) { G.ui.toast(why, 'bad'); G.audio.ui('fail'); return; } this.script = new Script(this.journey(s)); }
  *journey(s) { const [x, z, yaw, y] = s.at; G.act.endJob?.(); G.lockMove = true; G.ui.fade(1, 0.4); G.audio.ui('whoosh'); yield 0.6; if (G.player.veh) G.player.leaveCar(); G.rules.put(x, z, yaw, { y, armour: G.player.armour, dark: true }); bus.emit('travelled', s); yield 0.35; G.ui.fade(0, 0.8); G.lockMove = false; G.ui.toast(s.name); }

  /* ----------------------------------------------------------------- treasure */

  reach() {
    const P = G.player; for (const c of this.chests) { if (c.got || Math.abs(c.x - P.x) > 40 || Math.abs(c.z - P.z) > 40) continue; const d = dist(c, P.x, P.z); if (d < 40 && Math.random() < 0.3) G.fx.glow(c.x + rand(-0.6, 0.6), c.y + rand(0.4, 1.3), c.z + rand(-0.5, 0.5), rand(0.05, 0.13), 2.4, 1.7, 0.5, rand(0.3, 0.7)); if (d > 2.1 || Math.abs(c.y - P.y) > 1.6) continue;
      if (c.locked && !this.open.has(c.locked)) { G.ui.prompt('Shut tight. The stone heads know how to open it'); continue; } if (G.lockMove) continue; if (G.story.active) { G.ui.prompt('A treasure chest! Come back for it after the job'); continue; } G.ui.prompt(`${G.ui.key('use')} Open the chest`); if (G.input.take('use')) this.unlock(c); }
  }
  unlock(c) { this.script?.stop(); this.script = new Script(this.prize(c)); }
  *prize(c) {
    const P = G.player, H = P.human, yaw = Math.atan2(c.x - P.x, c.z - P.z), [hat, n] = c.prize; c.got = true; G.lockMove = true; P.v.set(0, 0, 0); P.face = H.yaw = yaw; H.play('point', 0.6); G.audio.at('hook', P.pos, 0.6); this.pins(); G.stats.chests = this.found; yield 0.5;
    this.party(c.x, c.y + 0.9, c.z); G.audio.ui('treasure'); bus.emit('cash', { n, why: 'chest' }); if (hat) { this.hats.add(hat); this.hat = hat; } H.play('cheer', 1.7); yield 0.45;
    // a picture of the finder with the find
    const R = hat ? 1.5 : 2.05, up = hat ? P.y + 1.74 : Math.max(P.y + 2.05, c.y + 1.75), w = [0, 0.5, -0.5, 1, -1, 1.6, -1.6, 2.3, -2.3, 3.14].map((o) => yaw + o).find((o) => clearLine(P.x, P.y + 1.5, P.z, P.x + Math.sin(o) * (R + 0.25), up, P.z + Math.cos(o) * (R + 0.25))) ?? yaw; H.yaw = w; let img; const d = [Math.sin(w), Math.cos(w)], key = hat ? 'hat:' + hat : 'chest:' + c.id, film = { fov: hat ? 44 : 58, view: () => [[P.x + d[0] * R, up, P.z + d[1] * R], [P.x, P.y + (hat ? 1.68 : 1.15), P.z]], done: (i) => { img = i || ''; this.film = null; } }; this.film = film; let t = 0; yield (dt) => img !== undefined || (t += dt) > 0.4; if (this.film === film) this.film = null; if (img) this.cards[key] = img;
    G.ui.postcard({ img, name: hat ? HATS[hat].name : 'Treasure!', line: hat ? 'It is yours to keep. Swap hats whenever you like on the Explore page.' : `${money(n)} in old gold coins, and one button.`, sub: `Chest ${this.found} of ${this.chests.length}`, gold: true }); bus.emit('chest', c); G.lockMove = false; this.h.save();
    if (this.found === this.chests.length) this.later(7, () => { G.ui.card('pass', 'Every chest on the island', 'Somewhere, a pirate is furious', 5, [['Bonus', money(10000)]]); bus.emit('cash', { n: 10000, why: 'chest' }); G.audio.ui('pass'); this.party(); });
  }
  draw(dt) {
    if (this.waits?.length) for (const w of [...this.waits]) if ((w.t -= dt) <= 0) { this.waits.splice(this.waits.indexOf(w), 1); w.fn(); }
    const C = G.camera.position, [body, lid] = this.boxes; let n = 0; for (const c of this.chests) { if (c.got && c.lid < 1) c.lid = Math.min(1, damp(c.lid, 1.02, 5, dt)); if (Math.hypot(c.x - C.x, c.z - C.z) > 170) continue; q1.setFromAxisAngle(AY, c.yaw); m4.compose(p1.set(c.x, c.y, c.z), q1, ONE).toArray(body.instanceMatrix.array, n * 16); p2.set(0, 0.55, -0.36).applyQuaternion(q1).add(p1); q1.multiply(q2.setFromAxisAngle(AX, -1.9 * c.lid)); m4.compose(p2, q1, ONE).toArray(lid.instanceMatrix.array, n * 16); n++; if (!c.got && Math.hypot(c.x - C.x, c.z - C.z) < 30) G.fx.frameLight(c.x, c.y + 1, c.z, 5, 1.3, 0.85, 0.25); }
    for (const I of this.boxes) { I.count = n; I.visible = n > 0; if (n) I.instanceMatrix.needsUpdate = true; }
  }

  /* ----------------------------------------------------------------- hats */

  wear(id) { this.hat = this.hat === id || !this.hats.has(id) ? null : id; G.audio?.ui('equip'); }

  /* ----------------------------------------------------------------- lifts and ladders */

  board() {
    const P = G.player; for (const l of this.lifts) for (const up of [true, false]) { const q = up ? l.from : l.to; if (Math.abs(q.x - P.x) > 45 || Math.abs(q.z - P.z) > 45 || Math.abs(q.y - P.y) > 6) continue; const d = dist(q, P.x, P.z); if (d < 45) G.fx.beacon(q.x, floorAt(q.x, q.z, q.y + 0.8, 0.8), q.z, 0.7, [0.15, 1.1, 0.95], 1.5); if (d > 1.6) continue; G.ui.prompt(`${G.ui.key('use')} ${up ? l.name[0].toUpperCase() + l.name.slice(1) : l.lift ? 'Take the lift down' : 'Climb back down'}`); if (G.input.take('use')) { this.script = new Script(this.lift(l, up ? l.to : l.from, up)); return; } }
  }
  *lift(l, q, up) { const P = G.player; G.lockMove = true; P.v.set(0, 0, 0); G.audio.at(l.lift ? 'door' : 'grab', P.pos, 0.7); G.ui.fade(1, 0.3); yield 0.45; if (l.lift) { G.audio.ui('lift'); yield 1.1; } const y = floorAt(q.x, q.z, q.y + 0.6, 0.6), yaw = q.yaw ?? P.yaw + PI; P.place(q.x, y, q.z, yaw); P.grounded = true; P.human.yaw = yaw; P.human.update(0.016); G.cam.snap(yaw, up ? -0.16 : -0.1); G.rules.refresh(); bus.emit('travelled', l); yield 0.15; G.ui.fade(0, 0.5); G.lockMove = false; }
}
