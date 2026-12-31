import { G, ease } from '../../core/ctx.js';
import { clamp } from '../../core/util.js';
import { castRay } from '../../world/colliders.js';
import { VOLCANO } from '../../world/layout.js';
import { level } from '../job.js';
import { N, S, E, W, LOT, TEO, em } from './common.js';

/** Where the plan gets drawn up, outside the last garage door. */
const DESK = { x: 246.5, z: 434 }, VAN = { x: 66.2, z: 127, yaw: N }, WATCH = { x: 55.6, z: 92 }, BOAT = { x: 196, z: 641.5 }, COVE = [-908, 281], ROCK = { x: -914.5, z: 212.5 };
/** Out past the park, along to the quay road, and over the bridge to the airfield. */
const WAY = [[66.2, 127], [66, 108], [65, 88], [67.5, 77.5], [76, 73.4], [90, 73.2], [170, 73.2], [186, 73.2], [290, 73.2], [306, 73.2], [402, 73.2], [412, 75.5], [416.6, 84], [416.8, 100], [416.8, 164], [419, 175], [428, 182], [440, 183], [600, 183], [780, 183.4]];

/** Eight: rob the bank, to pay the bank. */
export const bank = {
  id: 'bank', name: 'Savings and loans', who: 'teo', about: 'Cindra Savings holds every mortgage on the Row. Tonight its cash leaves by road, along with a box that belongs to Augustin Thorne.', now: 'Stop the bullion van before it reaches Gannet Field.', at: TEO, pay: 12000,
  call: ['Teo: Are you sitting down?', 'Kai: I\'m driving.', 'Teo: Keep doing that, and come to the yard. There\'s a table. Dolly brought biscuits.'],
  news: ['Cindra Savings thanks the public for its patience, and would like its van back.', 'Every mortgage on Netmakers Row was paid off this morning, in cash, in noodle boxes.', 'The Constabulary has confirmed that it does not own a boat.'],
  stages: [
    {
      setup(m) { m.sky(20.1, 'clear'); m.at(252, 441, W); plan(m); m.maul = maul(m, LOT.x, LOT.z, LOT.yaw); },
      *run(m) {
        yield* m.cut(function* () {
          const P = m.P, y = level(DESK.x, DESK.z); P.place(DESK.x, y, DESK.z + 1.45, N); m.face('kai', 'teo'); G.radio.cue('theme', 1); G.ui.card('chapter', 'Savings and loans', 'Quill & Sons, after hours', 4.6);
          m.shot([DESK.x + 3.4, y + 2.7, DESK.z + 4.4], [DESK.x, y + 1.1, DESK.z - 0.4], { to: [DESK.x + 2.6, y + 2.3, DESK.z + 4.2], fov: 42, dur: 11, lit: true }); yield m.say('Teo: Cindra Savings. Thirty-one houses, one yard and a church hall. They hold the paper on every one of them.', 'Dolly: And every Friday at nine, what they squeezed out of you leaves by the front door. In a van.');
          m.over('kai', 'teo', { side: -1 }); yield m.say('Kai: So we rob the bank, to pay the bank.', 'Teo: We rob the van. I\'m not an animal.');
          m.close('dolly', { side: 1 }); yield m.say('Dolly: Thorne\'s box is in it too. He wants it off the island before somebody reads what\'s inside.', 'Bats: The doctor\'s report.', 'Dolly: Among other things.');
          m.shot([DESK.x + 0.5, y + 2.5, DESK.z + 1.0], [DESK.x + 0.1, y + 0.9, DESK.z - 0.1], { fov: 44, dur: 9, push: 0.12, lit: true }); yield m.say('Kai: What opens it?', 'Dolly: A key, at the airfield. Or a Blast Can, anywhere.');
          m.close('kai', { side: 1 }); yield m.say('Kai: And after that? There\'s one bridge. Crane will be sitting on it.');
          m.over('kai', 'dolly', { side: 1 }); yield m.say('Dolly: There\'s one bridge. There\'s a great deal of water. My boat\'s on the sand by the ferry.');
          m.close('teo', { side: -1, d: 1.75 }); yield m.say('Teo: (still) If they catch you, I never said this. Be careful.', 'Teo: (still) If they don\'t, I never said it either.');
        }, () => { m.P.place(DESK.x - 5, level(DESK.x - 5, DESK.z + 5), DESK.z + 5, W + 0.5); arm(m); }, { yaw: W + 0.5 });
        const c = m.maul; G.radio.cue(null); m.guard('car', () => c.dead && !m.loose, 'You will need a car for this'); yield* m.ride(c, `Get in the ${em('Maul')}`); let t = 0, said = 0;
        yield* m.go(WATCH.x, WATCH.z, { r: 9, veh: c, name: 'Maul', stop: true, calm: true, obj: `Park across the road from ${em('Cindra Savings')}`, each: (dt) => { t += dt; if (!said && t > 5) { said = 1; m.call('Teo: I did the sums. On the back of a noodle menu.', 'Kai: What does it come to?', 'Teo: Two bags. Take four. There\'s interest.'); } if (said === 1 && Math.hypot(m.me.x - 60, m.me.z - 110) < 170) { said = 2; van(m); } } });
      },
    },
    {
      setup(m) { m.sky(20.8, 'clear'); m.at(WATCH.x, WATCH.z, S); m.maul = maul(m, WATCH.x, WATCH.z, S); m.board(m.maul); arm(m); van(m); },
      *run(m) {
        const c = m.maul, v = m.van || van(m), P = m.P; m.loose = true; c.auto = () => { c.throttle = 0; c.hand = true; }; let men = [];
        yield* m.cut(function* () { m.shot([57.5, 6.1, 143.5], [66.6, 5.3, 128], { to: [58.4, 5.9, 139.6], fov: 40, dur: 8, raw: true }); yield 0.6; yield m.say('Kai: One van. One driver, one shotgun, and one box with Thorne\'s name on it.', 'Kai: Evening, gentlemen.'); }, () => { c.auto = null; });
        c.auto = null; v.engineOn = true; v.hand = false; m.traffic(0.45); G.police.off = true; const go = m.pilot(v, WAY.map(([x, z]) => ({ x, y: 4, z })), { top: ease(13.5, 17.5), grip: 0.7, avoid: true }), max = v.spec.hp, end = max * ease(0.72, 0.55); let pin = 0, t = 0, warm = 0;
        G.radio.cue('score', 3); m.mark('van', { ref: v, kind: 'goal', way: false }); m.obj(`Stop the ${em('bullion van')} before it reaches the airfield`); m.help(`Ram it, shoot it, or get in front and box it in. ${m.key('aim')} and ${m.key('fire')} work from the driving seat.`, 11);
        m.on('carHit', (e) => { if (v.stopped || !P.veh || (e.a !== v && e.b !== v) || (e.a !== P.veh && e.b !== P.veh) || warm > m.time) return; warm = m.time + 0.35; v.hp = Math.max(1, v.hp - e.dv * ease(150, 105)); G.audio.ui('hit'); }); m.guard('van', () => go.done && !v.stopped, 'The van caught its flight');
        yield (dt) => { t += dt; const D = Math.hypot(m.me.x - v.p.x, m.me.z - v.p.z); pin = t > 3 && v.speed < 2.4 && D < 11 ? pin + dt : Math.max(0, pin - dt * 0.6); m.bar('van', 'Bullion van', `${Math.round(clamp((v.hp - end) / (max - end)) * 100)}%`, pin > 0.4 ? 'bad' : ''); if (go.left < 330 && !v.warned) { v.warned = true; m.say('Kai: That\'s the bridge. It\'s now or it\'s the airport.'); } return v.hp <= end || pin > ease(1.6, 3.2) || !v.npc; };
        v.stopped = true; go.off = true; m.guards.delete('van'); m.bar('van'); m.unmark('van'); v.god = true; v.hp = Math.max(v.hp, 700); v.throttle = 0; v.hand = true; v.auto = () => { v.throttle = 0; v.hand = true; }; v.engineOn = false; const n0 = m.peds.length; yield 0.9; const mate = v.shotgun; m.bail(v, 'guard', 'shotgun'); men = m.peds.slice(n0); if (mate && !men.includes(mate)) { m.pin(mate); men.push(mate); }
        m.say('Kai: Out. Hats off, if you have them.'); yield* m.clear(men, `Deal with the ${em('guards')}`, 'Guards');
        const R = v.toWorld(0, 0, -v.spec.half[2] - 0.75, m.P.pos.clone()); yield* m.use(R.x, R.z, 'Set the Blast Can on the doors', { r: 2, way: false, lit: true, obj: `Put a ${em('Blast Can')} on the rear doors` });
        const K = v.toWorld(0, 0, -v.spec.half[2] - 0.12, m.P.pos.clone()), can = m.prop('charge', K.x, K.z, v.yaw + Math.PI, { air: true, y: v.y + 1.05 }); m.P.human.play('point', 0.8); G.audio.ui('equip'); m.obj(`${em('Stand back')}`); let f = 4.4, tick = 5; yield (dt) => { f -= dt; const e = f * (f < 1.6 ? 4 : 1), s = Math.ceil(e), q = Math.max(0, e % 1); G.fx.frameLight(R.x, v.y + 1.35, R.z, 9, 0.4 + 3.6 * q, 0.1 + 0.4 * q, 0.1 + 0.2 * q); if (s !== tick) { tick = s; G.audio.ui('tick'); } m.bar('fuse', 'Fuse', `${Math.max(0, f).toFixed(1)}`, f < 2 ? 'bad' : ''); return f <= 0; };
        m.bar('fuse'); can.remove(); G.weapons.explode(K.x, v.y + 1, K.z, 5, 0.75, P); m.prop('doors', K.x, K.z, v.yaw, { air: true, y: v.y + 0.18 }); G.police.off = false; G.police.set(ease(2, 3)); const at = (l, b) => { const q = v.toWorld(l, 0, -v.spec.half[2] - b, m.P.pos.clone()), dx = q.x - R.x, dz = q.z - R.z, L = Math.hypot(dx, dz) || 1, h = castRay(R.x, v.y + 0.6, R.z, dx / L, 0, dz / L, L + 0.5, false, (c) => !c.see); if (h && h.t < L + 0.5) { const k = Math.max(0, h.t - 0.7) / L; q.x = R.x + dx * k; q.z = R.z + dz * k; } return q; }; let got = 0; // never through a wall
        m.bags = [[-1.3, 1.9], [0.9, 2.5], [-0.3, 3.7], [1.9, 4.4]].map(([l, b]) => { const q = at(l, b); return m.item(q.x, q.z, { look: 'loot', way: false, take: () => { got++; G.ui.toast(`Bag ${got} of 4`, 'good'); G.audio.ui('cash'); } }); }); { const q = at(-2.1, 3.3); m.bags.push(m.item(q.x, q.z, { look: 'book', way: false, take: () => { G.ui.toast('Thorne\'s box', 'good'); m.say('Kai: A shoe box. The richest man on the island, and he keeps it in a shoe box.'); } })); }
        m.obj(`Pick up the ${em('money')} and ${em('Thorne\'s box')}`); yield () => m.bags.every((b) => b.taken); G.police.set(ease(3, 4));
      },
    },
    {
      setup(m) { m.sky(21.2, 'clear'); m.at(56, 232, S); m.maul = maul(m, 56, 232, S, 2.3); m.board(m.maul); arm(m); G.police.set(ease(3, 4)); },
      *run(m) {
        skiff(m); G.radio.cue('score', 4); G.police.maxHeat = ease(3, 4); m.P.armour = 100; m.call('Kai: Dolly. Which bit of sand?', 'Dolly: South of the ferry road, at the water. The key\'s in it. The key\'s always in it. That\'s how I find out who my friends are.');
        yield* m.go(BOAT.x, BOAT.z - 12, { r: 13, dy: 8, obj: `Get to ${em('Dolly\'s boat')} on the beach`, each: () => { if (!G.police.noCars && Math.hypot(m.me.x - BOAT.x, m.me.z - BOAT.z) < 90) G.police.noCars = true; } }); yield* m.ride(m.boat, `Get in the ${em('boat')}`);
      },
    },
    {
      setup(m) { m.sky(21.5, 'clear'); skiff(m, 150, 700, W); m.at(150, 640, S); m.board(m.boat); arm(m); G.police.set(ease(3, 4)); },
      *run(m) {
        const b = m.boat || skiff(m), band = (t) => { G.ui.dispatch(t); G.audio.dispatch(t); }; G.radio.cue('score', 3); m.guard('boat', () => b.dead, 'That was the only boat'); G.police.maxHeat = ease(3, 4); m.mark('sea', { x: -60, z: 780, r: 12, h: 5, way: false }); m.obj(`Get out to ${em('sea')}, round the end of the pier`); let t = 0; const out = () => Math.max(0, m.me.z - 632);
        yield (dt) => { t += dt; m.bar('sea', 'From the shore', `${Math.round(out())} m`); return m.P.veh === b && out() > 118 || (t > 8 && Math.hypot(m.me.x + 60, m.me.z - 780) < 40); }; m.bar('sea'); m.unmark('sea');
        band('Suspect is on the water. Send a boat.'); yield 3.4; band('What boat?'); yield 2.4; band('The boat. The Constabulary boat.'); yield 3; band('The Superintendent sold it.'); yield 1.6; G.police.clear(true); G.police.off = true; G.radio.cue('score', 1); let said = 0; const T = m.time;
        yield* m.go(...COVE, { r: 15, y: 0, dy: 6, veh: b, name: 'boat', stop: true, obj: `Cross the bay to the ${em('lighthouse')}`, back: `Get back in the ${em('boat')}`, each: () => { if (!said && m.time - T > 4) { said = 1; m.call('Bats: This is Halogen 98. If anybody has lost a van, it is on the quay road with its doors open.', 'Kai: Bats. Stop helping.', 'Bats: And to the driver of a small boat, with no lights: we are all cheering.'); } } });
        yield* m.cut(function* () {
          const P = m.P, x = ROCK.x, z = ROCK.z, y = level(x, z, 20); G.ui.fade(1, 0.4); yield 0.45; P.leaveCar(); P.setState('scene'); P.place(x, y, z, N); const at = (n, dx, dz) => m.ped(n, x + dx, z + dz, 0, { y: 20 }); at('teo', 0.1, -1.9); at('dolly', 1.75, -1.5); at('bats', -1.6, -1.35); m.face('kai', 'teo'); m.face('teo', 'kai'); m.face('dolly', 'kai'); m.face('bats', 'kai'); m.sky(6.42, 'clear'); G.radio.cue('theme', 1); G.ui.card('chapter', 'The next morning', 'Widow\'s Point', 3.4);
          m.shot([x + 8, y + 1.5, z - 14], [x - 5.5, y + 5.6, z + 5.5], { to: [x + 4.4, y + 1.7, z - 8.4], fov: 55, dur: 9, raw: true }); G.ui.fade(0, 0.7); yield 1.4; yield m.say('Teo: (text) Thirty-one. I\'ve counted it four times. It keeps coming out right.', 'Kai: Enough?', 'Teo: To the cent. I put a bit on top for their pens.');
          m.over('kai', 'dolly', { side: 1 }); yield m.say('Dolly: So as of this morning, the Row owns the Row.');
          m.over('kai', 'bats', { side: -1 }); yield m.say('Bats: (text) Here is the doctor\'s report. And here is something else. Receipts. "O. Crane, monthly." Two years of them.');
          m.close('kai', { side: 1, d: 1.7 }); yield m.say('Kai: What\'s the date on the first one?'); m.close('bats', { side: -1, d: 1.7 }); yield m.say('Bats: (still) The fourteenth of March.'); m.close('kai', { side: 1, d: 1.45 }); yield 0.7; yield m.say('Kai: That\'s the day she arrested me.');
          m.close('teo', { side: -1, d: 1.7 }); yield m.say('Teo: (still) He wanted the yard even then. He only needed you out of it.'); m.over('teo', 'kai', { side: 1 }); yield m.say('Kai: I never took that car, Teo.', 'Teo: I know. You\'d have picked a better one.');
          m.two('kai', 'teo', { side: 1, d: 3.6, along: 0.2 }); yield m.say('Kai: (text) "Relief gallery. Three wheels, behind the dome. Open all three, and she lets go to the north, over the sea."', 'Dolly: And if nobody opens them?'); m.shot([-980, 74, 340], [VOLCANO.x - 60, 150, VOLCANO.z + 260], { to: [-960, 78, 330], fov: 40, dur: 8, raw: true }); yield m.say('Kai: Then she lets go to the south.'); yield 0.9;
          m.two('kai', 'teo', { side: -1, d: 3.4 }); yield m.say('Teo: Well. I\'m going home to put the kettle on. The bank can\'t have that one.');
        }, () => { if (m.P.veh) m.P.leaveCar(); m.P.place(ROCK.x, level(ROCK.x, ROCK.z, 20), ROCK.z, N); m.sky(6.6, 'clear'); const c = m.car('pickup', -912, 199, N, { color: '#2f7f86', mine: true, dirt: 0.5 }); c.fuelled = true; }, { yaw: N, dark: true });
      },
    },
  ],
};

function plan(m) { const y = 4.4; m.prop('table', DESK.x, DESK.z, 0); m.ped('teo', DESK.x, DESK.z - 1.35, S, { y }); m.ped('dolly', DESK.x + 1.9, DESK.z - 0.1, W, { y }); m.ped('bats', DESK.x - 1.9, DESK.z - 0.2, E, { y }); }
function maul(m, x, z, yaw, k = 1.9) { return m.tough(m.car('muscle', x, z, yaw, { color: '#1d2023', mine: true }), k); }
function arm(m) { m.need('can', 3); m.need('smg', 150); m.need('shotgun', 28); if (['fists', 'iron'].includes(m.P.weapon)) m.P.equip('smg'); m.P.armour = Math.max(m.P.armour, 60); }
function van(m) { if (m.van) return m.van; m.room(VAN.x, VAN.z, 9); const v = (m.van = m.tough(m.car('cashvan', VAN.x, VAN.z, VAN.yaw), 1)); m.crew(v, 'guard', 400); m.gunner(v, 'guard', 'pistol'); v.noEnter = true; v.engineOn = false; v.hand = true; v.auto = null; return v; }
function skiff(m, x = BOAT.x, z = BOAT.z, yaw = W) { if (m.boat && !m.boat.gone) return m.boat; return (m.boat = m.tough(m.car('boat', x, z, yaw, { mine: true, color: '#c4402c', y: 0.5, asleep: false }), 1.6)); }
