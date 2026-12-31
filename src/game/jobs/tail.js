import { G, ease } from '../../core/ctx.js';
import { clamp } from '../../core/util.js';
import { poi } from '../../world/city.js';
import { route } from '../../world/roads.js';
import { E, N, S, W, em } from './common.js';

const AT = { x: -86.2, z: 296.9, yaw: -1.9 }, CAR = { x: -78, z: 294.6, yaw: W }, PAD = { x: 850.6, z: 214.5 }, SPY = { x: 834.6, z: 227.4 };

/** Six: follow the Superintendent to a meeting she would rather nobody saw. */
export const tail = {
  id: 'tail', name: 'Soft tyres', who: 'bats', about: 'Somebody in the Constabulary keeps the Row\'s complaints at the bottom of the pile. On Tuesdays Superintendent Crane drives off alone and tells nobody where.', now: 'Follow Superintendent Crane without being noticed.', at: AT, pay: 1500,
  call: ['Bats: I am at Magma Noodle, and I have ordered for you.', 'Kai: What did you order?', 'Bats: Surveillance.'],
  news: ['Superintendent Crane has denied everything in a statement nobody asked for.', 'Listeners are asking who photographed whom at Gannet Field. The Gazette is asking its lawyers.'],
  stages: [
    {
      setup(m) { m.sky(11.6, 'clear'); m.at(-87.6, 299, N); m.ped('bats', AT.x, AT.z, AT.yaw, { role: 'friend' }); m.ride0 = regent(m, CAR.x, CAR.z, CAR.yaw); },
      *run(m) {
        yield* m.cut(function* () {
          const P = m.P; P.place(AT.x - 1.7, 4.2, AT.z + 0.4, E); m.face('kai', 'bats'); m.face('bats', 'kai'); G.radio.cue('theme', 1); G.ui.card('chapter', 'Soft tyres', 'Kiln Market, a little before noon', 4.6);
          m.two('kai', 'bats', { side: 1, d: 3.9, dur: 9, h: 0.25 }); yield m.say('Bats: The Row has filed two hundred complaints about the shaking. Do you know where they go?', 'Kai: In a drawer.', 'Bats: In Superintendent Crane\'s drawer. She had a bigger one built.');
          m.over('kai', 'bats', { side: -1 }); yield m.say('Bats: On Tuesdays at noon she sends her driver home and goes out alone. I would like to know what is worth driving yourself for.');
          m.close('kai', { side: 1 }); yield m.say('Kai: I know Crane. Two years ago she put a stolen car in our yard and gave me a day to leave town.');
          m.close('bats', { side: -1 }); yield m.say('Bats: Then you know what her car looks like from behind.', 'Kai: No. I know what it looks like in the mirror.');
        }, null, { yaw: -0.9 });
        const c = m.ride0, b = m.cast.bats; G.radio.cue(null); b.set('follow'); m.guard('car', () => c.dead, 'That was a very unremarkable car'); m.guard('bats', () => b.dead, 'Bats got hurt, and the show is off'); yield* m.ride(c, `Get in the ${em('grey Regent')}`); let k = 0, t = 0;
        yield* m.go(-78, 66, { r: 13, veh: c, name: 'Regent', stop: true, calm: true, obj: `Wait outside ${em('Constabulary House')}`, each: (dt) => { t += dt; if (!k && t > 3 && b.veh) { k = 1; m.say('Kai: Why "soft tyres"?', 'Bats: It is what you say when you are parked for no reason. "Soft tyre, officer."', 'Kai: Has that ever worked?', 'Bats: It has never been tested.'); } } });
      },
    },
    {
      setup(m) { m.sky(11.9, 'clear'); m.at(-80, 62, S); const c = (m.ride0 = regent(m, -78, 65.4, E)); m.board(c); m.ped('bats', -84, 58, 0, { role: 'friend' }).rideIn(c, -1); },
      *run(m) {
        const c = m.ride0, b = m.cast.bats; m.guard('car', () => c.dead, 'That was a very unremarkable car'); m.guard('bats', () => b.dead, 'Bats got hurt, and the show is off'); const her = (m.her = m.crew(m.car('sedan', -101, 50, S, { color: '#16232e', dirt: 0, asleep: false }), 'cop')), boss = m.ped('crane', -103, 46, 0); boss.rideIn(her, 1); her.god = true; her.noEnter = true; m.sweep(-101, 58, 10); m.room(-100, 64, 6);
        const way = [{ x: -101, y: 4, z: 52 }, { x: -100.5, y: 4, z: 60 }, ...route(-86, 70, 770, 180), { x: 808, y: 5, z: 181 }, { x: 831, y: 5, z: 183 }, { x: 842, y: 5, z: 193 }, { x: 843, y: 5, z: 215 }, { x: 843, y: 5, z: 231 }]; m.say('Bats: That is her. Dark blue, very clean, no passenger.', 'Kai: And nobody waving goodbye.'); m.traffic(0.55); G.radio.cue('score', 1); yield 1.2; const p = m.pilot(her, way, { top: 17.5, grip: 0.72, off: 1.9 });
        m.mark('her', { ref: her, col: [1.4, 0.6, 0.12], kind: 'goal', way: false, r: 1.6, h: 1.6 }); m.obj(`Follow ${em('Crane\'s car')}`); m.help('Keep her in sight, but well ahead of you. If she sees the same grey car in every mirror, she will wonder why.', 10); let sus = 0, lost = 0, said = 0, t = 0, warned = false, away = false; const jolt = (n) => { sus += n; }; m.on('crash', (e) => { if (e.v === c && e.dv > 5 && Math.hypot(c.p.x - her.p.x, c.p.z - her.p.z) < 70) jolt(0.2); }); m.on('carHit', (e) => { if ((e.a === her || e.b === her) && (e.a === c || e.b === c)) jolt(0.7); });
        yield (dt) => {
          const me = m.me, D = Math.hypot(me.x - her.p.x, me.z - her.p.z), near = ease(20, 30); t += dt; away ||= D > 42 || t > 12; sus = clamp(sus + (away && D < near ? (0.05 + 0.3 * clamp((near - D) / 20)) * ease(0.35) : D > near + 8 ? ease(-0.12, -0.07) : 0) * dt + (c.horn > 0 && D < 60 ? 0.3 * dt : 0) + (G.police.heat ? 0.12 * dt : 0)); lost = D > ease(270, 175) ? lost + dt : 0; p.o.top = D > ease(75, 120) ? ease(8, 13) : ease(14.5, 17.5); m.bar('sus', 'Suspicion', sus, sus > 0.6 ? 'bad' : ''); m.bar('gap', 'Distance', `${Math.round(D)} m`, D > ease(200, 140) || D < near - 2 ? 'bad' : 'good');
          if (sus >= 1) { m.fail('She noticed the same grey car once too often'); return false; } if (lost > ease(14, 6)) { m.fail('Crane got away from you'); return false; } if (D > ease(200, 140) && !m.talking) m.say('Bats: She is getting away. Slowly, but she is.'); else if (D < near - 6 && !m.talking && sus > 0.35 && !warned) { warned = true; m.say('Bats: I can read her number plate. I should not be able to read her number plate.'); }
          if (!m.talking) { if (said === 0 && t > 14) { said = 1; m.say('Bats: You drive very normally. It is unsettling.', 'Kai: It\'s costing me a lot.'); } else if (said === 1 && t > 34) { said = 2; m.say('Bats: She indicated. She is a criminal, but she indicated.'); } else if (said === 2 && her.p.x > 440) { said = 3; m.say('Kai: The bridge. There\'s nothing out here but the airfield.', 'Bats: Then somebody is leaving, or somebody has landed.'); } } return p.done || her.p.x > 838;
        };
        m.bar('sus'); m.bar('gap'); m.unmark('her');
      },
    },
    {
      setup(m) { m.sky(12.3, 'clear'); m.at(797, 205, S, { y: 6 }); const c = (m.ride0 = regent(m, 797, 214, S, 6)); m.board(c); m.ped('bats', 792, 206, 0, { role: 'friend', y: 6 }).rideIn(c, -1); },
      *run(m) {
        const c = m.ride0, b = m.cast.bats; m.guard('car', () => c.dead, 'That was a very unremarkable car'); if (!m.her) { m.her = m.car('sedan', 843, 231, S, { color: '#16232e', dirt: 0, y: 6 }); m.her.noEnter = m.her.god = true; } b.stay = true; G.police.off = true; G.radio.cue('score', 1); const h = (m.heli = m.car('heli', poi.heli.x, poi.heli.z, E, { y: 6, color: '#d06a3b' })); h.noEnter = true; m.ped('thorne', PAD.x + 1.3, PAD.z + 0.4, -1.8, { y: 6 });
        if (m.cast.crane) { const q = m.cast.crane; if (q.veh) q.unride(1); q.path = [[846, 224, 1.7], [PAD.x - 0.5, PAD.z, 1.7]]; q.set('path'); q.onArrive = () => { q.facing = Math.PI / 2; }; } else m.ped('crane', PAD.x - 0.5, PAD.z, E, { y: 6 });
        const men = [m.foe('guard', 856, 224, -2.4, 'pistol', { y: 6 }), m.foe('guard', 842, 199, 2.9, 'pistol', { y: 6 }), m.foe('guard', 848, 239, -1.9, 'smg', { y: 6 })]; m.patrol(men[0], [[862, 206], [858, 226]]); m.patrol(men[2], [[838, 245.5], [850, 240]]); let seen = false; m.posts(men, { see: ease(15, 21), hear: 80, wake: () => { seen = true; } });
        m.say('Bats: I will wait here and look like a passenger.'); m.guard('seen', () => seen && !m.shotOff, 'They saw you, and the meeting is over'); m.help(`Leave the car on the road and go round behind the terminal. ${m.key('crouch')} to creep: they see half as far.`, 10); yield* m.go(SPY.x, SPY.z, { r: 1.6, y: 5.1, foot: true, obj: `Get close enough to ${em('take a photograph')}` });
        m.shotOff = true; yield* m.cut(function* () {
          const P = m.P, T = m.cast.thorne, C = m.cast.crane; if (C.mode === 'path') { C.path = null; C.set('idle'); C.place(PAD.x - 0.5, 5.05, PAD.z, E); } m.face(C, T); m.face(T, C); P.yaw = P.human.yaw = 0.9; const from = [SPY.x + 0.3, 6.62, SPY.z - 0.2], snap = (fov, look) => { G.audio.ui('shutter'); G.ui.blink(); G.cam.play({ from, look, fov, dur: 9, hand: 1.6, linear: true }); };
          G.radio.cue('theme', 1); m.shot([SPY.x - 1.5, 6.5, SPY.z + 1.8], [PAD.x, 6.2, PAD.z], { fov: 40, dur: 6 }); yield m.say('Thorne: (still) Six more weeks, Superintendent, and it pays for itself.'); snap(17, [PAD.x + 0.4, 6.3, PAD.z]); yield m.say('Crane: (still) You said that six weeks ago. My windows have cracked.');
          snap(9.5, [T.x, 6.55, T.z]); yield m.say('Thorne: (still) Then I shall buy you new windows. And the Row?'); snap(9.5, [C.x, 6.5, C.z]); yield m.say('Crane: (still) Empty by the first. Quill\'s yard too. I ran his nephew out over a car once. I can find another car.');
          snap(15, [PAD.x + 0.4, 6.2, PAD.z]); C.human.play('point', 1.4); yield m.say('Thorne: (still) Twelve thousand, in used notes, as ever. Do count it. I would.'); m.close('kai', { side: 1, d: 1.6 }); yield m.say('Kai: Got you both.');
        }, null, { yaw: -2.2 });
        G.radio.cue('score', 3); m.guard('seen'); m.alert(men); m.say('Thorne: Who is THAT?', 'Crane: That is the other car.'); for (const w of ['thorne', 'crane']) { const q = m.cast[w]; q.brave = false; q.scare(m.P.x, m.P.z, 12); }
        const cars = [m.crew(m.car('suv', 835, 266, N, { color: '#24282c', y: 6 }), 'guard'), m.crew(m.car('suv', 841, 262, N, { color: '#24282c', y: 6 }), 'guard')]; m.gunner(cars[0], 'guard', 'smg'); yield* m.ride(c, `Get back to ${em('Bats')}`); m.hush(); m.say('Bats: Did you get them?', 'Kai: Both. Hold on to something.', 'Bats: I am holding on to you.'); for (const v of cars) m.hunt(v, { top: 40, lose: 170, look: 'guard' });
        yield* m.go(432, 180, { r: 15, veh: c, name: 'Regent', dy: 14, obj: `Get back over ${em('Harp Bridge')}` }); yield* m.shake(cars, `Lose ${em('Thorne\'s men')}`); G.radio.cue(null); m.obj(''); yield m.say('Bats: The law and the money, shaking hands. The Gazette will print this.', 'Kai: Thorne bought the Gazette in spring.', 'Bats: Then I will describe it on the radio. Very slowly.', 'Kai: No. We keep it. Let them wonder who has it.');
      },
    },
  ],
};
/** The dullest car in Port Cinder, built better than it looks. */
function regent(m, x, z, yaw, y) { return m.tough(m.car('sedan', x, z, yaw, { color: '#8b9298', mine: true, dirt: 0.5, y }), 1.8); }
