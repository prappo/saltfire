import { G } from '../../core/ctx.js';
import { COP } from '../looks.js';
import { TEAL } from '../job.js';
import { N, S, W, em } from './common.js';

const AT = { x: 23, z: 243.7, yaw: S }, CAR = { x: 53.4, z: 243, yaw: S }, LAST = { x: 121, z: 312.3, yaw: S, y: 17.4 };
const BOXES = [
  { id: 'hosp', name: 'The hospital', x: 252.4, z: 39, yaw: S, say: ['Bats: That\'s the hospital. Somewhere a surgeon has started humming.'] },
  { id: 'law', name: 'Constabulary House', x: -98, z: 47, yaw: W, say: ['Bats: And Constabulary House is now my strongest transmitter.', 'Kai: Two of them are looking at me.', 'Bats: Wave.'] },
  { id: 'kiln', name: 'Kiln Market', x: -104.5, z: 300.4, yaw: N, say: ['Bats: Kiln Market is live. The fish are dancing. They are on ice, but still.'] },
];

/** Three: put a pirate radio station back on the air. */
export const air = {
  id: 'air', name: 'Dead air', who: 'bats', about: 'The Constabulary has unplugged Halogen 98. Its presenter, engineer and only employee wants it back before his show.', now: 'Switch on Bats\'s four relays before he goes on air.', at: AT, pay: 700,
  news: ['Halogen 98 is back at full strength. The Constabulary has asked us not to gloat. So: gloat.', 'Tremor hotline tonight. If you woke up at half past four, ring in. If you slept through it, what is your secret?'],
  stages: [
    {
      setup(m) { m.at(23.6, 245.6, N); m.ped('bats', AT.x, AT.z, AT.yaw); m.ride0 = halyard(m, CAR.x, CAR.z, CAR.yaw); m.boxes = BOXES.map((b) => box(m, b)); },
      *run(m) {
        yield* m.cut(function* () {
          const P = m.P; P.place(AT.x + 0.9, 4.2, AT.z + 1.7, N); m.face('kai', 'bats'); m.face('bats', 'kai'); G.radio.cue('theme', 1); G.ui.card('chapter', 'Dead air', 'Tamarind Gardens, off the record', 4.6);
          m.two('kai', 'bats', { side: 1, d: 4, dur: 9, h: 0.3 }); yield m.say('Bats: (wave) Kai Quill! I heard you had been eaten by a whale.', 'Kai: I was in Halcyon.', 'Bats: That is worse. The whale lets you out.');
          m.over('bats', 'kai', { side: 1 }); yield m.say('Kai: Teo says you know when the ground shakes.');
          m.close('bats', { side: -1 }); yield m.say('Bats: I know when everything shakes. People ring me up and tell me. They did, until the Constabulary switched off my relays.');
          m.over('kai', 'bats', { side: -1 }); yield m.say('Bats: Four boxes. The hospital, Kiln Market, a car park roof, and Constabulary House.', 'Kai: You put one at the police station.', 'Bats: Best signal in town. Nobody ever looked.');
          m.shot([57.8, 5.5, 247.5], [CAR.x, 4.7, CAR.z], { fov: 40, dur: 9, push: 0.12 }); yield m.say('Bats: Take my Halyard. I am on air in four minutes, and I have promised people a show.', 'Kai: And if somebody stops me?', 'Bats: Then I play something slow.');
        }, () => m.P.place(26.4, 4.2, 246.4, Math.PI / 2), { yaw: Math.PI / 2 });
        G.radio.cue(null); const c = m.ride0; m.guard('car', () => c.dead, 'Bats loved that car. He said so on air'); yield* m.ride(c, `Get in Bats's ${em('Halyard')}`); m.timer(235, 'On air in', 'Four minutes of silence. Bats will never live it down'); m.help('Three relays, any order. The gold line leads to the nearest one.', 8);
        m.ped(COP(), -108, 45.2, -2.4, { role: 'cop', cop: true }); m.ped(COP(), -109.6, 43.9, 0.8, { role: 'cop', cop: true }); m.call('Bats: Each box has a big handle. Up is on. I labelled it, in case it was ever me.'); yield* relays(m);
      },
    },
    {
      setup(m) { m.at(62, 330, S); m.ride0 = halyard(m, 56, 322, S); m.board(m.ride0); m.timer(105, 'On air in', 'Four minutes of silence. Bats will never live it down'); },
      *run(m) {
        const c = m.ride0; m.guard('car', () => c.dead, 'Bats loved that car. He said so on air'); m.watch.left = Math.max(m.watch.left, 90); const b = (m.top = box(m, { id: 'top', name: 'The car park roof', ...LAST, say: [] })); m.call('Bats: One to go. The roof of the Cooper Street car park, all the way up.', 'Kai: Who puts an aerial on a car park?', 'Bats: Somebody who can\'t afford a tower.');
        yield* m.go(87, 319, { r: 8, dy: 4, obj: `Drive up the ${em('Cooper Street car park')}` }); m.boxes = [b]; yield* relays(m);
      },
    },
    {
      setup(m) { m.at(121, 315, S, { y: 17.4 }); m.ride0 = halyard(m, 126, 318, S, 17.4); m.top = box(m, { id: 'top', ...LAST }); flip(m, m.top); },
      *run(m) {
        m.timer(0); const c = m.ride0; c.station = 0; G.radio.i = 0; m.guard('car', () => c.dead, 'Bats loved that car. He said so on air'); G.police.noCars = false; G.police.set(2); m.say('Bats: And we are LIVE! Good evening, Port Cinder! Kai, they traced that last one. They are coming up the ramp.', 'Kai: There\'s only one ramp.', 'Bats: There is a second ramp. It\'s shorter. It ends early.'); m.mark('jump', { x: 143.5, z: 361, y: 17.4, r: 3, h: 3.4, col: TEAL, way: false }); m.help('The yellow ramp on the roof jumps the street. Take a long run at it.', 9);
        m.each(() => { if (m.me.y !== undefined && (m.P.veh ? m.P.veh.y : m.P.y) < 13) { m.unmark('jump'); return false; } return true; }); yield* m.lose(); m.unmark('jump');
        m.obj(''); yield m.call('Bats: Every line is lit. Guess what time they all wake up.', 'Kai: Half past four.', 'Bats: Half past four. Every night except Sunday.', 'Kai: What does a volcano do on Sunday?', 'Bats: Same as Thorne\'s night shift, I should think. It rests.');
      },
    },
  ],
};

/** Bats's car: tuned to Bats, and stronger than it looks. */
function halyard(m, x, z, yaw, y) { const v = m.tough(m.car('coupe', x, z, yaw, { y, color: '#6a4a9c', mine: true }), 2.2); v.station = 0; return v; }
/** A relay box with a place to stand in front of it. */
function box(m, b) { const p = m.prop('relay', b.x, b.z, b.yaw, { y: b.y }); return { ...b, p, y: p.y, ux: b.x + Math.sin(b.yaw) * 1.2, uz: b.z + Math.cos(b.yaw) * 1.2 }; }
function flip(m, b) { b.on = true; m.unmark(b.id); G.audio.at('clang', b.p.mesh.position, 0.8); b.p.remove(); b.p = m.prop('relayOn', b.x, b.z, b.yaw, { y: b.y + 0.5 }); G.fx.glow(b.x, b.y + 4.5, b.z, 5, 0.3, 1.5, 1.2, 0.5); }
/** Switch on everything in `m.boxes`, nearest first or not. */
function* relays(m) {
  const L = m.boxes, many = L.length > 1; let near = null, n = -1; yield () => {
    const P = m.P, me = m.me, left = L.filter((b) => !b.on), far = (b) => Math.hypot(me.x - b.ux, me.z - b.uz); if (left.length !== n) { n = left.length; if (!n) return true; m.obj(many ? `Switch on the relays: ${em(n === 1 ? 'one left' : ['', '', 'two left', 'three left'][n])}` : `Switch on the ${em('last relay')}`); }
    let best = left[0]; for (const b of left) if (far(b) < far(best)) best = b; if (!near || near.on || far(best) < far(near) - 45) { near = best; for (const b of left) m.mark(b.id, { x: b.ux, z: b.uz, y: b.y, r: 0.85, h: 2.6, way: b === near }); }
    const b = left.find((q) => far(q) < (P.veh ? 9 : 1.9) && Math.abs((P.veh ? P.veh.y : P.y) - q.y) < 2.6); if (!b) return false; if (P.veh) { if (P.veh.speed < 4) G.ui.prompt(`${G.ui.key('enter')} Get out`); return false; } if (P.state !== 'foot') return false; G.ui.prompt(`${G.ui.key('use')} Switch it on`); if (!G.input.take('use')) return false;
    P.yaw = b.yaw + Math.PI; P.human.play('point', 0.9); flip(m, b); if (many) { G.ui.toast(`${b.name}: on air`, 'good'); if (b.id === 'law') { G.police.noCars = true; G.police.set(1); } } 
    if (b.say.length) { m.hush(); m.call(...b.say); } return false;
  };
}
