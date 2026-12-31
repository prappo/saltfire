import { G, ease } from '../../core/ctx.js';
import { clamp } from '../../core/util.js';
import { poi } from '../../world/city.js';
import { VOLCANO as V, edges } from '../../world/layout.js';
import { sampleLine } from '../../world/roads.js';
import { level } from '../job.js';
import { CAST, COP, civilian } from '../looks.js';
import { N, S, E, W, LOT, em } from './common.js';

const AT = { x: 206, z: 441.5, yaw: S }, HUB = { x: 66, z: -545.5 }, TOP = [60, -510], QUAY = { x: 344, z: 541 }, DUE = { x: 66.3, z: 142, yaw: N }, NICK = { x: -98, z: 66.4 };
/** Crane's people at the top: x, z, weapon. */
const MEN = [[52, -531, 'rifle'], [57.5, -534.5, 'smg'], [72, -532.5, 'smg'], [48, -523, 'pistol'], [70.5, -521, 'shotgun'], [56, -517, 'smg'], [75.6, -537, 'rifle'], [64.6, -525.5, 'pistol']];
/** Wheels stand on the seaward side of the platform, facing in. */
const WHEELS = [1.22, 1.93, 2.66].map((a) => ({ a, x: HUB.x + Math.sin(a) * 12, z: HUB.z + Math.cos(a) * 12 }));
/** Metres up Rim Road: where the mountain has left something, and where Crane has. */
const STONES = [[250, 1], [330, -1], [420, 1], [640, -1], [700, 1], [820, -1], [930, 1], [1010, -1], [1110, 1], [1360, -1], [1440, 1], [1560, -1], [1650, 1], [1760, -1], [1850, 1]], BLOCKS = [[528, 1], [1236, -1]];
const ash = (k, a, hail, now) => G.volcano.set({ k, ash: a, hail, now });

/** Nine: up the mountain, and down again. */
export const fire = {
  id: 'fire', name: 'Saltfire', who: 'bats', about: 'Teo went home to put the kettle on. He has not answered since, and the mountain has run out of patience.', now: 'Bring Teo home, and turn the mountain round.', at: AT, pay: 5000,
  call: ['Bats: Kai? Teo went home for the kettle. That was hours ago.', 'Kai: So?', 'Bats: So he is not answering, and he always answers. He likes to tell people he is busy.', 'Bats: I am outside the yard. The gate is open. The gate is never open.'],
  news: ['Good morning, Port Cinder. It is snowing. Do not eat it.', 'Mount Cindra is resting. So is Halogen 98, after this one.', 'Augustin Thorne is helping the Constabulary with its enquiries. The Constabulary is new.'],
  after(first) { if (first) G.ui.help('That was the last job. The city is still here: races, fares, recoveries, glass floats, and any job again from the menu.', 14); },
  stages: [
    {
      setup(m) { m.sky(20.3, 'clear'); ash(0.5, 0, null, true); m.at(206, 445.4, N); m.ped('bats', AT.x, AT.z, AT.yaw, { role: 'friend' }); mess(m); m.dash = dash(m, 226, 451, W); },
      *run(m) {
        yield* m.cut(function* () {
          const P = m.P; P.place(AT.x + 0.3, level(AT.x, AT.z + 1.9), AT.z + 1.9, N); m.face('kai', 'bats'); m.face('bats', 'kai'); G.radio.cue('score', 1); G.ui.card('chapter', 'Saltfire', 'The second night', 4.6);
          m.two('kai', 'bats', { side: -1, d: 3.9, dur: 9, h: 0.25 }); yield m.say('Bats: They broke the kettle.', 'Kai: Where is he?');
          m.over('kai', 'bats', { side: -1 }); yield m.say('Bats: (point) Up there. Superintendent Crane and her men. She says bring Thorne\'s box to the observatory by nine. Or Teo stays for the view.');
          ash(0.86, 0.22); G.volcano.burst(); m.quake(5, 0.9); m.shot([150, 40, 640], [V.x, 165, V.z], { to: [140, 43, 610], fov: 38, dur: 9, raw: true }); yield 2.6; yield m.say('Kai: What time is it?', 'Bats: I don\'t think that matters any more.');
          m.close('kai', { side: 1 }); yield m.call('Osei: It has started. Do you have my report?', 'Kai: Three wheels, behind the dome.', 'Osei: Then why are you talking to me?');
          m.over('bats', 'kai', { side: 1 }); yield m.say('Kai: Get the Row onto the ferry. Everybody.', 'Bats: Dolly is loading already. She is charging half price.', 'Kai: She\'s charging?', 'Bats: Half.');
          m.close('bats', { side: 1 }); yield m.say('Kai: And keep that transmitter switched on.', 'Bats: What do I play?'); m.close('kai', { side: -1, d: 1.6 }); yield m.say('Kai: Whatever I send you.');
        }, () => { ash(0.86, 0.22); m.P.place(AT.x + 3, level(AT.x + 3, AT.z + 4), AT.z + 4, E); }, { yaw: E });
        kit(m); m.guard('dash', () => m.dash.dead, 'The mountain got the Obsidian'); yield* m.ride(m.dash, `Get in ${em('Thorne\'s Obsidian')}`);
      },
    },
    {
      setup(m) { m.sky(20.55, 'clear'); ash(0.88, 0.25, null, true); m.at(214, 458, W); m.dash = dash(m, 214, 454, W); m.board(m.dash); kit(m); },
      *run(m) {
        const c = m.dash, P = m.P; G.police.off = true; m.traffic(0.3); G.radio.cue('score', 3); m.guard('dash', () => c.dead, 'The mountain got the Obsidian'); m.timer(156, 'Nine o\'clock', 'Nine o\'clock came. Nobody else did'); trail(m); m.block = BLOCKS.map(([s, k]) => block(m, s, k)); let said = 0, wild = false; m.call('Bats: This is Halogen 98. If you can hear this, go to the ferry. If you cannot hear this, go to the ferry.');
        yield* m.go(TOP[0], TOP[1], { r: 17, y: 149, dy: 12, veh: c, name: 'Obsidian', obj: `Get to the ${em('observatory')}`, each: () => {
          const s = climb(m); if (!wild && m.me.z < -70) { wild = true; ash(0.95, 0.4, { every: 1.35, miss: 7.5, power: 0.6 }); m.help('Red rings mark where the rocks will land. Keep moving.', 7); }
          if (said === 0 && s > 60 && !m.talking) { said = 1; m.call('Crane: Young Mr Quill. You\'re cutting it fine.', 'Kai: There\'s traffic.'); } if (said === 1 && s > 900 && !m.talking) { said = 2; m.call('Crane: Two years, and you came back for a scrapyard.', 'Kai: It has a nice view.', 'Crane: Not for long.'); }
          for (const b of m.block) if (!b.woke && s > b.s - 95) { b.woke = true; m.alert(b.men); }
        } });
        m.timer(0);
      },
    },
    {
      setup(m) { m.sky(20.95, 'clear'); m.at(60.5, -486, N, { y: 150 }); m.dash = dash(m, 56.8, -489, N, 150); kit(m); },
      *run(m) {
        const P = m.P; ash(0.95, 0.5, { every: 3.4, miss: 12, power: 0.55 }); G.police.off = true; m.traffic(0); G.peds.enabled = false; m.sweep(62, -520, 90); G.radio.cue('score', 4); m.guards.delete('dash'); if (m.block) for (const b of m.block) for (const p of b.men) if (!p.dead) { G.ui.blip('foe:' + p.idn, null); p.gone || G.peds.remove(p); }
        m.car('suv', 52.5, -520.5, 1.9, { color: '#1d2f3d', y: 152 }); m.car('suv', 67.5, -526.5, -1.1, { color: '#1d2f3d', y: 152 }); m.car('police', 60.4, -513.5, 1.35, { y: 151 });
        const men = MEN.slice(0, ease(5, 8)).map(([x, z, gun], i) => m.foe('guard', x, z, Math.atan2(60 - x, -490 - z), gun, { skill: 0.72, y: 153, hold: i % 2 === 0 })), boss = m.foe('crane', 62.6, -533.4, S, 'smg', { skill: 0.9, hp: 460, y: 153, hold: true }); boss.bark = 'guard'; const teo = m.ped('teo', 66.6, -535.6, S, { y: 153 }); teo.god = true; teo.watch = 60; let beat = false; m.alert([...men, boss]);
        m.say('Crane: That\'s far enough!', 'Kai: Teo! Are you all right?', 'Teo: (cross) They broke my kettle!'); m.on('pedHurt', (e) => { if (e.p === boss && boss.hp < 190 && !beat) { beat = true; boss.god = true; } });
        m.obj(`Deal with ${em('Crane\'s men')}`); yield () => { const n = men.filter((p) => !p.dead).length; m.bar('foes', 'Crane\'s men', String(n)); if (beat && boss.mode !== 'hands') yieldUp(boss); if (!n && !beat && boss.hp < 330) { beat = true; boss.god = true; } if (!n && !beat) m.obj(`Make ${em('Crane')} give up`); return !n && beat; };
        yieldUp(boss); m.bar('foes'); ash(0.95, 0.5); G.radio.cue('score', 1); yield* m.go(boss.x, boss.z, { r: 4.2, y: boss.y, foot: true, obj: `Walk up to ${em('Crane')}`, kind: 'letter' });
        yield* m.cut(function* () {
          const x = 62.6, z = -532.6, y = level(x, z, 153); boss.unpin?.(); boss.hostile = false; boss.foe = null; P.place(x, y, z + 2.1, N); boss.pos.set(x, y, z); boss.human.yaw = boss.facing = S; teo.pos.set(x + 2.3, level(x + 2.3, z - 0.6, 153), z - 0.6); m.face('teo', 'kai'); m.face('kai', 'crane');
          m.two('kai', 'crane', { side: -1, d: 4, dur: 9, h: 0.2 }); boss.set('hands'); yield m.say('Crane: (still) You won\'t hurt a police officer.', 'Kai: No. I\'d sooner you talked.'); boss.set('idle'); yield m.say('Crane: (still) To whom?');
          m.close('kai', { side: 1, d: 1.7 }); P.human.play('phone', 5); yield m.say('Kai: Bats?'); yield m.call('Bats: Good evening, Port Cinder! Halogen 98, live from the observatory! Superintendent, you are coming through beautifully.');
          m.close('crane', { side: -1, d: 1.6 }); yield 0.8; yield m.say('Crane: (still) He paid all of us. The bank. The Gazette. The council, twice. I only signed what he put in front of me.'); yield m.call('Bats: Could you spell that, for the listeners?');
          m.over('crane', 'kai', { side: 1 }); yield m.say('Kai: The fourteenth of March, Superintendent.', 'Crane: (still) You were in the way. You weren\'t anything else. You were just in the way.', 'Kai: Run. It\'s downhill.');
          boss.path = [[60.2, -528, 3.6], [60, -520, 4.8], [60, -486, 5.4], [61, -450, 5.4]]; boss.facing = undefined; boss.set('path'); m.over('kai', 'teo', { side: -1 }); m.face('kai', 'teo'); yield m.say('Teo: (cross) You\'re late.', 'Kai: The mountain was early.'); G.volcano.burst(); m.quake(4, 1); m.close('teo', { side: -1, d: 1.6 }); yield m.call('Osei: Mr Quill! I can see it from the mainland! The wheels! Now!');
        }, () => { G.peds.remove(boss); delete m.cast.crane; const y = level(64, -530, 153); P.place(64, y, -530, N); teo.pos.set(66.4, level(66.4, -533, 153), -533); }, { yaw: 2.4 });
      },
    },
    {
      setup(m) { m.sky(21.05, 'clear'); m.at(64, -530, 2.4, { y: 153 }); const t = m.ped('teo', 66.4, -533, 0, { y: 153 }); t.god = true; m.dash = dash(m, 56.8, -500, S, 150); kit(m); },
      *run(m) {
        const P = m.P, teo = m.cast.teo; ash(1, 0.55, { every: 2.2, miss: 9, power: 0.5 }); G.police.off = true; m.traffic(0); G.peds.enabled = false; m.sweep(62, -520, 90); G.radio.cue('score', 4); teo.watch = 60; let left = 3, press = 0.52; const hands = P.human; const L = WHEELS.map((w, i) => { const o = { ...w, i, done: false, body: m.prop('valve', w.x, w.z, w.a + Math.PI, { y: 153 }) }, f = 0.68; o.y = o.body.y; o.disc = m.prop('wheel', w.x - Math.sin(w.a) * f, w.z - Math.cos(w.a) * f, w.a + Math.PI, { air: true, solid: false, y: o.y + 1.4 }); m.mark('wheel' + i, { x: w.x - Math.sin(w.a) * 1.3, z: w.z - Math.cos(w.a) * 1.3, y: o.y, r: 0.8, way: false }); return o; });
        m.obj(`Open the ${em('three wheels')} behind the dome`); m.say('Teo: Righty tighty?', 'Kai: Lefty loosey. Get behind the dome!'); let turn = null, t = 0;
        yield (dt) => {
          press += dt / 118 / ease(2.2); m.bar('press', 'Pressure', clamp(press), press > 0.85 ? 'bad' : ''); if (press >= 1) { m.fail('The mountain went first'); return false; }
          if (turn) { t += dt; G.volcano.next = 1.2; G.volcano.spare(P.x, P.z, 13); const k = clamp(t / 2.3); turn.disc.mesh.rotation.z = k * k * (3 - 2 * k) * Math.PI * 5; G.ui.prompt('Turning'); if (Math.random() < dt * 9) G.fx.smoke(turn.x, turn.y + 1, turn.z, { g: 0.9, s0: 0.2, s1: 1.4, a: 0.5 }); if (t < 2.3) return false; vent(m, turn); turn.done = true; G.lockMove = false; m.unmark('wheel' + turn.i); left--; press = Math.max(0.3, press - 0.1); turn = null; G.ui.prompt(''); if (left) m.say(left === 2 ? 'Osei: One! That is one! Two more!' : 'Teo: That one\'s singing!'); return left === 0; }
          for (const o of L) { if (o.done || P.veh || P.state !== 'foot') continue; const s = 1.35, dx = P.x - (o.x - Math.sin(o.a) * s), dz = P.z - (o.z - Math.cos(o.a) * s); if (Math.hypot(dx, dz) > 1.5) continue; G.ui.prompt(`${G.ui.key('use')} Turn the wheel`); if (G.input.take('use')) { turn = o; t = 0; G.lockMove = true; P.aiming = false; hands.aim = false; hands.yaw = o.a; hands.play('turn', 2.4); G.audio.at('clang', o, 0.7); } } return false;
        };
        m.bar('press'); G.lockMove = false; G.radio.cue('theme', 1);
        yield* m.cut(function* () {
          yield 0.5; G.volcano.set({ k: 1, ash: 0.5, lean: 1 }); G.volcano.river(true); G.volcano.burst(); m.quake(7, 1); G.audio.at('thunder', null, 1); m.shot([176, 74, -1040], [V.x + 10, 175, V.z - 130], { to: [150, 84, -1010], fov: 50, dur: 14, raw: true }); yield 3.6; yield m.call('Osei: It\'s leaning. It is leaning! North! All of it!', 'Kai: What\'s north?', 'Osei: Fish.'); yield 0.8;
          const x = 61.2, z = -529.4; P.place(x, level(x, z, 153), z, N); teo.pos.set(x + 0.3, level(x + 0.3, z - 2, 153), z - 2); m.face('kai', 'teo'); m.face('teo', 'kai'); m.two('kai', 'teo', { side: 1, d: 3.8, dur: 8, h: -0.15 }); yield m.say('Teo: Can we go home now?', 'Kai: The road\'s on fire.', 'Teo: Then drive quickly.');
        }, () => { G.volcano.set({ k: 1, ash: 0.6, lean: 1 }); if (!G.volcano.flow) G.volcano.river(true); P.place(62.4, level(62.4, -528, 153), -528, 0); teo.pos.set(60.6, level(60.6, -528.4, 153), -528.4); }, { yaw: 0 });
      },
    },
    {
      setup(m) { m.sky(21.3, 'clear'); m.at(60, -500, S, { y: 150 }); m.dash = dash(m, 57, -497, S, 150); m.board(m.dash); const t = m.ped('teo', 62, -497, 0, { y: 150, role: 'friend' }); t.rideIn(m.dash, -1); t.stay = true; kit(m); G.volcano.set({ k: 1, ash: 0.6, lean: 1, now: true }); G.volcano.river(true); },
      *run(m) {
        const P = m.P, teo = m.cast.teo; G.police.off = true; m.traffic(0.15); G.peds.enabled = true; teo.role = 'friend'; teo.god = true; let c = m.dash; if (!c || c.dead || c.gone || Math.hypot(c.p.x - 60, c.p.z + 500) > 75) c = m.dash = dash(m, 57, -497, S, 150); else if (P.veh !== c) c.repair(); m.guard('dash', () => c.dead, 'The mountain got the Obsidian');
        if (teo.veh !== c) { teo.set('follow'); G.radio.cue('score', 2); yield* m.ride(c, `Get Teo into the ${em('Obsidian')}`); let t = 0; m.obj('Wait for Teo'); yield (dt) => { t += dt; if (t > 7 && teo.veh !== c) teo.rideIn(c, -1); return teo.veh === c; }; teo.stay = true; } if (!m.stones) trail(m);
        G.volcano.set({ k: 1, ash: 0.7, lean: 1, hail: { every: 0.95, miss: 7, power: 0.6 } }); G.radio.cue('score', 4); m.timer(142, 'The road', 'The road went before you did'); let said = 0; const line = (n, ...L) => { if (said === n && !m.talking) { said = n + 1; m.say(...L); } };
        yield* m.go(QUAY.x, QUAY.z, { r: 12, y: 4.2, veh: c, name: 'Obsidian', stop: true, obj: `Get Teo down to the ${em('ferry')}`, each: () => { const s = climb(m); if (s < 1900) line(0, 'Teo: Whose car is this?', 'Kai: Thorne\'s.', 'Teo: Scratch it.'); if (s < 1350) line(1, 'Teo: Mind the rock.', 'Kai: Which one?', 'Teo: All of them.'); if (s < 700) line(2, 'Teo: Did you eat?', 'Kai: Teo!', 'Teo: I\'m only asking. I ordered for two.'); if (m.me.z > 60) { if (said < 9) { said = 9; G.volcano.set({ k: 1, ash: 0.7, lean: 1, hail: { every: 3.5, miss: 14, power: 0.5 } }); } line(9, 'Teo: Take Caldera Avenue. It\'s quicker.', 'Kai: It has a hole in it.', 'Teo: Go round the hole.'); } } });
        m.timer(0); G.volcano.set({ k: 1, ash: 0.6, lean: 1 }); G.radio.cue('theme', 1);
        yield* m.cut(function* () {
          G.ui.fade(1, 0.35); yield 0.4; teo.unride(-1); P.leaveCar(); P.setState('scene'); const y = 4.2, f = -2.8, put = (p, x, z) => { p.pos.set(x, level(x, z, 5), z); p.human.yaw = p.facing = f; }; P.place(345.6, y, 549, f); put(teo, 347.3, 549.3); put(m.ped('dolly', 343.9, 549.2, f), 343.9, 549.2); put(m.ped('bats', 342.2, 550.1, f), 342.2, 550.1); m.crowd = Array.from({ length: 11 }, (_, i) => m.ped(civilian(i), 337 + i * 1.9 + (i % 2) * 0.6, 553.4 + (i % 3) * 1.3, f, { role: 'friend' })); teo.set('idle');
          m.shot([342.6, 5.75, 541.6], [346, 5.55, 551], { to: [343.4, 5.8, 542.6], fov: 48, dur: 10, raw: true, lit: true }); G.ui.fade(0, 0.6); yield 1.4; yield m.say('Bats: (phone) It is leaning. Ladies and gentlemen, it is leaning the right way.');
          m.shot([210, 126, 700], [V.x - 10, 210, V.z], { to: [196, 130, 680], fov: 38, dur: 11, raw: true }); yield 3.4;
          m.over('kai', 'teo', { side: -1 }); m.face('kai', 'teo'); yield m.say('Teo: (still) The Row\'s still there.'); m.close('dolly', { side: 1 }); yield m.say('Dolly: (cross) Of course it\'s still there. It\'s paid for.');
          m.face('teo', 'kai'); m.over('kai', 'teo', { side: 1 }); yield m.say('Teo: (still) You scratched it.', 'Kai: You told me to scratch it.', 'Teo: (still) I\'m only saying. It looks better.'); yield 0.8; G.ui.fade(1, 0.9); yield 1.1;
        }, () => { for (const p of m.crowd || []) G.peds.remove(p); if (teo.veh) teo.unride(-1); for (const k of ['teo', 'dolly', 'bats']) if (m.cast[k]) { G.peds.remove(m.cast[k]); delete m.cast[k]; } G.fleet.remove(c); m.cars.splice(m.cars.indexOf(c), 1); m.guards.delete('dash'); for (const t of m.stones || []) t.remove(); m.stones = null; morning(m); }, { dark: true });
      },
    },
    {
      setup(m) { morning(m); },
      *run(m) {
        const t = m.truck, c = m.last, P = m.P, q = m.cast.thorne; G.police.off = true; G.ui.fade(0, 1.2); G.ui.card('chapter', 'Ash Thursday', 'Three days later', 5.5); G.radio.cue('theme', 1); m.guard('truck', () => t.dead, 'The truck is scrap, which is ironic'); m.guard('car', () => c.dead, 'He was supposed to arrive in one piece'); let mode = '', said = 0, on = 0, seen = false; c.auto = () => { if (!c.towed) { c.throttle = 0; c.hand = true; } };
        m.call('Teo: The bank rang. What\'s left of it.', 'Kai: And?', 'Teo: They have one last car for us. An Obsidian. Silver.', 'Kai: He bought another one?', 'Teo: On credit.', 'Kai: How far behind is he?', 'Teo: Four payments.', 'Kai: It\'s been three days.', 'Teo: He\'s consistent.');
        yield (dt) => {
          const D = Math.hypot(c.p.x - m.me.x, c.p.z - m.me.z), hook = c.towed === t, want = P.veh !== t ? 'truck' : hook ? 'home' : 'hook'; if (hook) on += dt;
          if (want !== mode) { mode = want; m.unmark('t'); if (want === 'truck') { m.mark('t', { ref: t, kind: 'goal' }); m.obj(`Get back in the ${em('tow truck')}`); } else if (want === 'hook') { m.mark('t', { ref: c, kind: 'goal' }); m.obj(`Repossess the ${em('silver Obsidian')} outside the bank`); } else { m.mark('t', { x: NICK.x, z: NICK.z, r: 6, h: 5 }); m.obj(`Tow it to ${em('Constabulary House')}`); } }
          if (!seen && D < 24) { seen = true; m.hush(); m.say('Thorne: (still) Oh, no.'); m.help(`Back up to the nose of the car and press ${m.key('grab')}.`, 9); } if (said === 0 && on > 0.4) { said = 1; m.hush(); m.say('Thorne: Do you know who I am?', 'Kai: Four payments behind.'); } if (said === 1 && on > 9 && !m.talking) { said = 2; m.say('Thorne: I am on my way to the airport!', 'Kai: So was your van.'); } if (said === 2 && on > 19 && !m.talking) { said = 3; m.say('Thorne: A hundred thousand. To unhook this car.', 'Kai: On credit?'); }
          return hook && P.veh === t && Math.hypot(t.p.x - NICK.x, t.p.z - NICK.z) < 11 && t.speed < 1.8;
        };
        m.unmark('t'); m.obj('');
        yield* m.cut(function* () {
          const at = (l, f) => { const v = c.toWorld(l, 0, f, P.pos.clone()); return [v.x, v.z]; }, [cx, cz] = at(2.1, 1.5), [mx, mz] = at(2.5, -0.5), k = (m.cast.constable = m.ped(COP(), cx, cz, 0, { role: 'friend' })); k.name = 'Constable'; P.leaveCar(); P.setState('scene'); P.place(mx, level(mx, mz), mz, 0); m.face('kai', 'constable'); m.face('constable', 'kai'); t.auto = () => { t.throttle = 0; t.hand = true; };
          m.two('kai', 'constable', { side: -1, d: 3.9, dur: 9, h: 0.15 }); yield m.say('Constable: (cross) What\'s this?', 'Kai: Augustin Thorne. Four payments behind.'); m.face('constable', 'thorne'); const h = m.head('thorne'), [sx, sz] = at(2.3, 1.2); m.shot([sx, h[1] + 0.12, sz], [h[0], h[1] - 0.06, h[2]], { fov: 34, lit: true, raw: true }); yield m.say('Thorne: You can\'t bring me here. I own this building.');
          m.close('constable', { side: 1 }); yield m.say('Constable: You did, sir. It was on the list.', 'Constable: We\'ve all heard the recording. My mother has it as her ringtone.');
          m.over('constable', 'kai', { side: 1 }); m.face('constable', 'kai'); yield m.say('Constable: Is there a form for this?', 'Kai: Bring all of them.'); yield 0.7;
          G.ui.fade(1, 0.7); yield 0.8; const x = 231.4, z = 443.6; P.place(x, level(x, z), z, N); const teo = m.ped('teo', x + 1.6, z + 0.1, N); teo.watch = 0; m.sky(9.2, 'cloudy'); G.volcano.set({ k: 0.08, ash: 0.75, now: true }); m.shot([x + 0.9, 5.2, z + 6.6], [x + 1.0, 8.3, z - 14], { to: [x + 0.8, 5.1, z + 5.6], fov: 46, dur: 14, raw: true }); G.ui.fade(0, 0.9); yield 2.2;
          yield m.say('Teo: (still) I keep meaning to fix that sign. There\'s only the one of you.', 'Kai: Leave it. It frightens people.'); m.face('kai', 'teo'); m.face('teo', 'kai'); m.two('kai', 'teo', { side: -1, d: 3.5, dur: 8 }); yield 0.6; yield m.say('Teo: I ordered noodles. For two.', 'Kai: Both of them yours?'); m.close('teo', { side: -1, d: 1.7 }); yield 0.5; yield m.say('Teo: (still) One each, this time.'); yield 1.1; G.ui.fade(1, 1.1); yield 1.3;
          const R = 47; G.ui.credits(CREDITS, R); G.radio.cue('theme', 2); for (const [hour, from, to, look, end, fov] of VIEWS) { G.world.sky.hour = hour; G.world.sky.dirtyEnv = true; m.shot(from, look, { to, lookTo: end, fov, dur: R / VIEWS.length + 0.6, raw: true }); G.ui.fade(0, 0.8); yield R / VIEWS.length - 0.75; G.ui.fade(1, 0.7); yield 0.75; }
        }, () => { G.ui.credits(null); if (P.veh) P.leaveCar(); for (const p of [m.cast.thorne, m.cast.constable]) if (p) { if (p.veh) p.unride(); G.peds.remove(p); } if (c.tow || t.tow) G.fleet.unhook(t); if (!c.gone) G.fleet.remove(c); m.cars.splice(m.cars.indexOf(c), 1); m.sky(9.6, 'clear'); P.place(232, level(232, 444), 444, N); if (!m.cast.teo) m.ped('teo', 234, 444, N); t.setPose(LOT.x, 4.1, LOT.z, LOT.yaw); t.auto = null; t.hand = true; }, { yaw: N, dark: true });
      },
    },
  ],
};

const CREDITS = [['Saltfire'], ['Kai Quill', 'as the one son'], ['Teo Quill', 'as himself, reluctantly'], ['Bats Oyelaran', 'all music, most of the noise'], ['Dolly Kane', 'freight, biscuits, eleven kilos of asking nicely'], ['Dr Imre Osei', 'margins'], ['Supt. Odile Crane', 'has left the island'], ['Augustin Thorne', 'is helping with enquiries'], ['The mountain', 'as the mountain'], ['Vehicles', 'returned to their owners, mostly'], ['The kettle', 'gone, but still whistling'], ['Everything you saw and heard', 'was drawn, written and played by your browser', 'with three.js'], ['Thank you for playing']];
/** Hour, camera from and to, looking from and to, lens. */
const VIEWS = [[17.6, [560, 11, 262], [600, 15, 268], [640, 26, 180], [600, 24, 170], 42], [18.2, [-120, 6, 517.5], [-60, 5.8, 516.8], [60, 8.5, 503], [120, 9, 502], 44], [18.6, [30, 178, -650], [-70, 204, -650], [-40, 140, -520], [-39, 126, -490], 46], [19.4, [430, 60, 330], [392, 66, 296], [80, 44, 60], [84, 46, 58], 40], [6.3, [-980, 30, 330], [-960, 34, 320], [-926, 22, 226], [-920, 24, 224], 42], [7.2, [190, 26, 560], [205, 20, 520], [236, 8, 432], [236, 7, 430], 40]];

function kit(m) { m.need('rifle', 90); m.need('smg', 150); m.need('shotgun', 28); if (['fists', 'iron', 'can'].includes(m.P.weapon)) m.P.equip('rifle'); m.P.armour = 100; }
function dash(m, x, z, yaw, y) { return m.tough(m.car('super', x, z, yaw, { color: '#e8662e', mine: true, dirt: 0.2, y }), 2.4); }
/** The yard after visitors. */
function mess(m) { const t = m.prop('table', 243, 435, 0.4, { solid: false }); t.mesh.rotation.set(Math.PI * 0.52, 0.5, 0); t.mesh.position.y += 0.55; for (const [x, z, k] of [[262.4, 434.6, 1], [248, 437, 0.6]]) G.fx.emit.push({ t: 150, x, y: 4.2, z, k, next: 0, kind: 'fire' }); }
const rim = () => edges.find((e) => e.name === 'Rim Road');
/** How far up Rim Road the player is. */
function climb(m) { const e = rim(), M = m.me; let s = m.s0 ?? 0, best = 1e9, at = s; for (let i = 0; i <= 40; i++) { const u = m.s0 === undefined ? (i / 40) * e.len : clamp(s - 60 + i * 3, 0, e.len), p = sampleLine(e, u, {}), d = Math.hypot(p.x - M.x, p.z - M.z); if (d < best) { best = d; at = u; } } if (best > 60) { m.s0 = undefined; return M.z > -60 ? 0 : at; } return (m.s0 = at); }
/** A point on Rim Road, `lat` metres right of the middle for somebody driving up. */
function spot(s, lat) { const p = sampleLine(rim(), s, {}); return { x: p.x - p.tz * lat, y: p.y, z: p.z + p.tx * lat, yaw: Math.atan2(p.tx, p.tz) }; }
/** Things lying in the road. */
function trail(m) { m.stones = STONES.filter((e, i) => ease(i % 2 === 0, true)).map(([s, k], i) => { const p = spot(s, k * (2.3 + (i % 3) * 0.6)), b = m.prop('boulder', p.x, p.z, i * 1.7, { y: p.y + 1.2 }), q = 0.82 + (i % 4) * 0.1; b.mesh.scale.setScalar(q); if (i % 2) G.fx.emit.push({ t: 175, x: p.x + 0.4, y: p.y + 0.5, z: p.z, k: 0.8, next: 0, kind: 'fire' }); return b; }); }
/** Two cars, two men, and just enough room. */
function block(m, s, k) { const a = spot(s, 2.7 * k), b = spot(s + 25, -3.2 * k), men = []; m.car('suv', a.x, a.z, a.yaw + Math.PI / 2 + 0.15, { color: '#1d2f3d', y: a.y + 1 }); m.car('police', b.x, b.z, b.yaw + Math.PI / 2 - 0.2, { y: b.y + 1 }); for (const [u, l] of [[s + 4, 3.6 * k], [s + 29, -3.8 * k]]) { const p = spot(u, l); men.push(m.foe('guard', p.x, p.z, p.yaw + Math.PI, 'smg', { skill: 0.5, y: p.y + 1 })); } return { s, men, woke: false }; }
function yieldUp(p) { if (p.mode === 'hands') return; p.hostile = false; p.foe = null; p.weapon = 'fists'; p.human.hold = null; p.human.crouch = 0; p.set('hands'); p.facing = undefined; G.audio.at('clang', p.pos, 0.4); }
/** Steam, a long way out over the drop. */
function vent(m, o) { const x = HUB.x + Math.sin(o.a) * 19, z = HUB.z + Math.cos(o.a) * 19, y = level(x, z); for (let i = 0; i < 3; i++) G.fx.geyser(x + i, y + 0.5, z - i, 90); G.audio.at('steam', o, 1); G.audio.at('splash', o, 0.8); m.quake(2.4, 0.6); G.volcano.burst(); }
/** Three days on: grey, quiet, and one more car to fetch. */
function morning(m) {
  m.sky(8.2, 'cloudy'); G.volcano.set({ k: 0.12, ash: 0.95, now: true }); m.at(LOT.x, LOT.z, W); m.truck = m.tough(m.car('tow', LOT.x, LOT.z, LOT.yaw, { mine: true, dirt: 0.5 }), 2.4); m.board(m.truck); G.traffic.density && m.traffic(0.4); m.room(DUE.x, DUE.z, 12);
  const c = (m.last = m.tough(m.car('super', DUE.x, DUE.z, DUE.yaw, { color: '#cfd4d6', dirt: 0.1 }), 2)), t = m.ped('thorne', DUE.x + 2.4, DUE.z, 0); t.rideIn(c, 1); t.stay = true; t.god = true; c.noEnter = true; void CAST; void poi;
}
