import { G, ease } from '../../core/ctx.js';
import { clamp } from '../../core/util.js';
import { poi } from '../../world/city.js';
import { VOLCANO } from '../../world/layout.js';
import { GOLD, level } from '../job.js';
import { N, S, E, em } from './common.js';

const AT = { x: 331, z: 364.4, yaw: S }, TOP = 17.4, FAR = 235, HUB = [368, -340], BEACH = [22, 566];
/** The three pumps on the pad at Bore Nine, and the people paid to stand next to them. */
const PUMPS = [[352, -327, 0.3], [322, -368, 1.2], [398, -322, -0.4]];
const POSTS = [[345, -333, 'smg'], [361, -323, 'rifle'], [327, -360, 'smg'], [316, -376, 'rifle'], [391, -329, 'smg'], [405, -316, 'rifle']];
/** Night shift at Gannet Field: x, z, facing, weapon, does he pace about. */
const CREW = [[852, 197, -1.9, 'pistol', 4], [838, 213, 2.6, 'smg'], [857, 214, -2.4, 'pistol', 5], [836, 190, 0.6, 'shotgun']];

/** Seven: a borrowed helicopter, three charges, and a mistake. */
export const heli = {
  id: 'heli', name: 'Kittiwake', who: 'dolly', about: 'Three pumps push brine into Bore Nine. Dolly knows how to stop a pump. The road up there is watched, so it will have to be the air.', now: 'Stop the three pumps at Bore Nine, from above.', at: AT, pay: 2500,
  call: ['Dolly: Teo tells me you want three pumps switched off.', 'Kai: I was going to ask them nicely.', 'Dolly: I have eleven kilos of asking nicely. Come down to the docks.'],
  news: ['Thorne Geothermal calls the loss of three pumps "routine". It has not said how often.', 'The plume over Cindra is only steam, says Thorne Geothermal. It is black because it is tired.', 'If you are missing a helicopter, please do not ring this station.'],
  stages: [
    {
      setup(m) { m.sky(16.2, 'clear'); m.at(331.6, 367.4, N); m.ped('dolly', AT.x, AT.z, AT.yaw); m.lift = m.car('pickup', 345, 374.5, E, { color: '#2f7f86', mine: true, dirt: 0.4 }); m.bird = bird(m); m.men = CREW.map(([x, z, yaw, gun, w]) => m.foe('guard', x, z, yaw, gun, { skill: 0.7, wander: w, y: 6 })); },
      *run(m) {
        yield* m.cut(function* () {
          const P = m.P; P.place(AT.x + 0.7, 4.2, AT.z + 1.8, N); m.face('kai', 'dolly'); m.face('dolly', 'kai'); G.radio.cue('theme', 1); G.ui.card('chapter', 'Kittiwake', 'Kane Shipping, late afternoon', 4.6);
          m.two('kai', 'dolly', { side: -1, d: 4, dur: 9, h: 0.3 }); yield m.say('Dolly: Three pumps feed Bore Nine. Stop them, and the mountain gets a night off.', 'Kai: There is one road up there. It ends at a gate and a man with a list.');
          m.shot([880, 13, 226], [846, 7, 205], { to: [872, 9, 231], fov: 42, dur: 9, raw: true }); yield m.say('Dolly: So don\'t use the road. Thorne keeps a helicopter at Gannet Field. A Kittiwake.', 'Kai: Isn\'t that a gull?', 'Dolly: It is. It turns up, it takes things, it goes.');
          m.over('kai', 'dolly', { side: -1 }); yield m.say('Dolly: (point) I\'ve packed three harbour charges. We clear the channel with them. Bats has them already.');
          m.close('kai', { side: 1 }); yield m.say('Kai: Bats has explosives.');
          m.close('dolly', { side: 1, d: 1.8 }); yield m.say('Dolly: (cross) He was going up Thorne Tower anyway, to put his aerial on it. Collect him from the roof. He\'ll do the dropping.', 'Dolly: Take my pickup. If it comes back with holes in it, you are filling them.');
        }, () => { m.P.place(334, 4.2, 368.4, 1.2); m.need('pistol', 60); }, { yaw: 1.2 });
        const { bird: h, men } = m; G.radio.cue(null); lost(m); const P = poi.heli; let near = 0, wake = null;
        yield* m.go(P.x - 14, P.z - 20, { r: 42, obj: `Go to ${em('Gannet Field')}`, each: () => { if (!near && Math.hypot(m.me.x - 420, m.me.z - 180) < 40) { near = 1; m.call('Kai: What happens to all the brine, once the pumps stop?', 'Dolly: It stays in the tankers, where I can send somebody a bill for it.'); } } });
        G.police.off = true; wake = m.posts(men, { see: 27, hear: 60, wake: () => { G.radio.cue('score', 2); m.say('Guard: Oi! That is not a taxi!'); } }); m.mark('bird', { ref: h, kind: 'goal', way: false }); m.obj(`Take the ${em('Kittiwake')}`); m.say('Kai: One gull. Four people looking after it.');
        yield () => m.P.veh === h && m.P.state === 'drive'; m.unmark('bird'); wake(); G.radio.cue('score', 2);
      },
    },
    {
      setup(m) { m.sky(16.9, 'clear'); m.at(poi.heli.x, poi.heli.z - 6, 0, { y: 6 }); m.bird = bird(m); m.board(m.bird); m.men = []; },
      *run(m) {
        const h = m.bird, [x, z, y] = pad(); lost(m); G.police.off = true; m.P.veh === h && (h.rotor = Math.max(h.rotor || 0, 0.5)); m.help(`${G.ui.ways.up} climbs, ${G.ui.ways.down} comes down. ${G.ui.ways.tilt} Let go of everything and it hangs there.`, 14); let said = 0, up = 0;
        const b = m.ped('bats', x + 5.6, z + 2.6, -1.9, { y: y + 0.4, role: 'friend' }); b.watch = 90;
        yield* m.go(x, z, { r: 7.5, y, dy: 2.6, veh: h, name: 'Kittiwake', stop: true, obj: `Land on ${em('Thorne Tower')} and pick up Bats`, each: (dt) => {
          if (h.onGround) return; up += dt; if (!said && up > 5) { said = 1; G.radio.cue('score', 1); m.call('Bats: Kai! I can see you! You are the small dot!', 'Kai: Which side is up?', 'Bats: The side with me on it. Big orange letters. I am standing on the N.'); } const D = Math.hypot(h.p.x - x, h.p.z - z); if (said === 1 && D < 42) { said = 2; b.human.play('wave', 3); m.help('Come in slowly and set it down inside the lights.', 7); } if (D < 60) m.bar('alt', 'Height over the pad', `${Math.max(0, Math.round(h.y - y))} m`); else m.bar('alt');
        } });
        m.bar('alt'); m.obj('Wait for Bats'); b.set('follow'); let t = 0; yield (dt) => { t += dt; if (t > 9 && b.veh !== h && h.onGround) b.rideIn(h, -1); return b.veh === h; }; G.audio.at('door', h.p, 0.6); m.obj('');
      },
    },
    {
      setup(m) { m.sky(17.3, 'clear'); const [x, z, y] = pad(); m.at(x, z + 5, 0, { y: y + 0.4 }); m.bird = bird(m, x, y, z, 0.6); m.board(m.bird); m.bird.rotor = 0.9; const b = m.ped('bats', x + 3, z, 0, { y: y + 0.4, role: 'friend' }); b.rideIn(m.bird, -1); },
      *run(m) {
        const h = m.bird, b = m.cast.bats; b.stay = true; lost(m); G.police.off = true; m.guard('bats', () => b.dead, 'Bats got hurt, and the show is off'); G.radio.cue('score', 1);
        const P = PUMPS.map(([x, z, yaw], i) => { const it = m.prop('pump', x, z, yaw, { y: 14 }), o = { i, x, z, y: it.y, it, t: 0, done: false }; m.mark('pump' + i, { x, z, y: it.y, r: ease(17, 9), h: 22, kind: 'goal', way: false, col: GOLD }); return o; });
        m.men = POSTS.map(([x, z, gun]) => m.foe('guard', x, z, Math.random() * 6, gun, { skill: 0.42, wander: 5, y: 14 })); let woke = false, left = 3, chat = 0, air = 0; m.obj(`Fly to the three pumps at ${em('Bore Nine')}`);
        m.say('Bats: I have brought three charges, a sandwich, and a parachute for the sandwich.', 'Kai: Is there one for you?', 'Bats: The sandwich and I discussed it.');
        yield (dt) => {
          const D = Math.hypot(h.p.x - HUB[0], h.p.z - HUB[1]); air += dt; if (!chat && D < 330 && !m.talking) { chat = 1; m.say('Kai: I hold it still. You lean out and drop them on the orange things.', 'Bats: How still?', 'Kai: How good is your aim?', 'Bats: Very still.'); }
          if (!woke && D < 150) { woke = true; G.radio.cue('score', 3); m.alert(m.men); m.obj(`Hover over each ${em('pump')} while Bats drops a charge`); m.help(`Stay inside the ring of light, slow and low. Let go of everything and it levels out.`, 11); }
          for (const o of P) {
            if (o.done) continue; const d = Math.hypot(h.p.x - o.x, h.p.z - o.z), up = h.y - TOP; if (d > ease(24, 15)) { if (o.t > 0) { o.t = 0; m.bar('drop'); } continue; } const sp = h.speed; let why = up > ease(48, 30) ? 'Lower' : up < 0.5 ? 'Higher' : sp > ease(15, 8) ? 'Slower' : d > ease(20, 11.5) ? 'Closer' : '';
            if (why) { o.t = Math.max(0, o.t - dt * 1.4); G.ui.prompt(why); } else { o.t += dt; G.ui.prompt('Hold it there'); if (Math.floor(o.t * 3) !== Math.floor((o.t - dt) * 3)) G.audio.ui('tick'); } m.bar('drop', 'Charge', `${Math.round(clamp(o.t / ease(1.1, 2)) * 100)}%`, why ? 'bad' : '');
            if (o.t >= ease(1.1, 2)) { o.done = true; left--; m.bar('drop'); m.unmark('pump' + o.i); drop(m, h, o); m.say(...[['Bats: Three! Go, go, go! The dial has numbers on it, but not what of!'], ['Bats: Two! Somebody down there is very upset with us!'], ['Bats: One! It bounced, but in a good way!']][left]); }
          }
          m.bar('left', 'Pumps left', String(left)); return left === 0;
        };
        m.bar('left'); m.obj(`Get ${em('clear')} of the plant`); m.timer(26, 'Fuse', 'Still overhead when they went off'); G.radio.cue('score', 4);
        yield () => { const D = Math.hypot(h.p.x - HUB[0], h.p.z - HUB[1]); m.bar('far', 'Distance', `${Math.round(D)} m`, D < FAR * 0.7 ? 'bad' : ''); return D > FAR; }; m.timer(0); m.bar('far'); m.obj(''); G.radio.cue(null);
        hang(h, 40); m.men.forEach((p) => { p.hostile = false; p.foe = null; });
        yield* m.cut(function* () {
          const burst = (o) => { G.weapons.explode(o.x, o.y + 2.4, o.z, 12, 1, null); o.it.remove(); G.fx.geyser(o.x, o.y, o.z, 40); G.fx.geyser(o.x + 1.5, o.y, o.z - 1, 40); for (let i = 0; i < 4; i++) G.fx.emit.push({ t: 26, x: o.x + (Math.random() - 0.5) * 6, y: o.y, z: o.z + (Math.random() - 0.5) * 6, k: 1.7, next: 0, kind: 'fire' }); G.cam.trauma = 0.7; };
          m.shot([436, 46, -258], [362, 17, -344], { to: [428, 42, -262], fov: 40, dur: 9, raw: true }); yield 0.7; burst(P[0]); yield 0.75; burst(P[2]); yield 0.95; burst(P[1]); yield 1.5; m.say('Bats: And that is that. Now listen.');
          yield 1.6; side(m, h, 1); yield m.say('Kai: I can\'t hear anything.', 'Bats: No. No humming. No shaking. It is beautiful.'); yield 0.7;
          G.volcano.set({ k: 0.42 }); G.volcano.burst(); m.quake(5.5, 0.85); G.audio.at('thunder', null, 1); m.shot([40, 236, -330], [VOLCANO.x, 176, VOLCANO.z], { to: [46, 240, -318], fov: 52, dur: 12, raw: true }); yield 3.4; yield m.say('Bats: Kai. That is not one of ours.');
          m.close('kai', { side: 1, d: 1.75, turn: 0.5 }); yield m.call('Osei: Which genius has turned off my pumps?', 'Kai: Who is this?', 'Osei: Doctor Imre Osei. I wrote the note in the margin.');
          side(m, h, -1); yield m.call('Kai: Then you know what Thorne was doing. He was filling the mountain up.', 'Osei: He was. And those same wells let it breathe out again. You have put a cork in it.');
          m.close('bats', { side: -1, d: 1.75, turn: 0.55 }); yield m.say('Bats: Can we un-press it?');
          m.close('kai', { side: 1, d: 1.7, turn: 0.52 }); yield m.call('Kai: You said six weeks.', 'Osei: Now I would say two nights.', 'Osei: There is an old relief gallery at the top. How to open it is in my report. The only copy is in Thorne\'s box at Cindra Savings.', 'Kai: Good. I owe that bank a visit.');
        }, () => { G.volcano.set({ k: 0.32, now: true }); h.auto = null; for (const o of P) o.it.remove(); }, {});
        m.guards.delete('bats');
      },
    },
    {
      setup(m) { m.sky(18.1, 'clear'); m.at(150, -236, S, { y: 200 }); m.bird = bird(m, 150, 170, -236, S); m.board(m.bird); m.bird.rotor = 1; m.ped('bats', 152, -236, 0, { y: 200, role: 'friend' }).rideIn(m.bird, -1); G.volcano.set({ k: 0.32, now: true }); },
      *run(m) {
        const h = m.bird, b = m.cast.bats; b.stay = true; lost(m); G.police.off = true; m.guard('bats', () => b.dead, 'Bats got hurt, and the show is off'); G.radio.cue('theme', 1); let said = 0;
        yield* m.go(...BEACH, { r: 26, dy: 3, veh: h, name: 'Kittiwake', stop: true, obj: `Put it down on ${em('the beach')} by the pier`, each: () => { if (said === 0 && !m.talking) { said = 1; m.say('Kai: So I have made it worse.', 'Bats: You have made it sooner. That is not the same. Sooner is when people look up.'); } if (said === 1 && !m.talking && Math.hypot(h.p.x - BEACH[0], h.p.z - BEACH[1]) < 240) { said = 2; m.say('Bats: Put it down by the water. I want to stand on something that does not move.', 'Kai: You live on a volcano.', 'Bats: Let me have the sand.'); } } });
        h.auto = () => { h.lift = -1; h.pitchIn = h.steer = 0; }; yield 0.5;
        yield* m.cut(function* () {
          const P = m.P, x = h.p.x + 7, z = h.p.z + 6; b.stay = false; b.unride(-1); P.leaveCar(); P.setState('scene'); const y = level(x, z); P.place(x, y, z, N); b.pos.set(x - 1.7, level(x - 1.7, z - 0.2), z - 0.2); b.human.yaw = b.facing = N; b.set('idle');
          m.shot([x - 2.6, y + 1.5, z + 6.4], [x - 1.2, y + 3.4, z - 20], { to: [x - 2.2, y + 1.6, z + 5.6], fov: 44, dur: 9, raw: true }); yield 1.2; yield m.say('Bats: I should tell the listeners something.', 'Kai: Tell them it\'s the weather.');
          m.over('kai', 'bats', { side: 1 }); m.face('bats', 'kai'); yield m.say('Bats: It is always the weather.'); m.shot([64, 118, 640], [VOLCANO.x, 178, VOLCANO.z], { to: [52, 124, 622], fov: 42, dur: 9, raw: true }); yield m.say('Kai: Two nights. And the only way to open it is locked in a bank.', 'Bats: Which we are going to ask nicely.', 'Kai: Dolly has eleven kilos of that left.'); yield 0.8;
        }, () => { h.auto = null; b.stay = false; if (b.veh) b.unride(-1); if (m.P.veh) m.P.leaveCar(); const x = h.p.x + 7, z = h.p.z + 6; m.P.place(x, level(x, z), z, N); }, { yaw: N });
      },
    },
  ],
};

function pad() { const { x, z } = poi.helipad; return [x, z, level(x, z, 400)]; }
function bird(m, x, y, z, yaw) { const o = poi.heli, h = m.tough(m.car('heli', x ?? o.x, z ?? o.z, yaw ?? o.yaw, { y: y ?? o.y + 0.5, mine: true, color: '#d06a3b' }), 2.6); if (y !== undefined && y > 20) h.setPose(x, y + 0.02, z, yaw); return h; }
function lost(m) { const h = m.bird; m.guard('bird', () => h.dead || h.gone || h.hp <= 0, 'The Kittiwake is in several places'); m.guard('wet', () => h.drowned > 0.8, 'Gulls float. Helicopters do not'); }
/** Hold it still in the air for a scene, with the faintest sway. `up` is how far off the ground it must be. */
function hang(h, up) { const p = h.p.clone(), yaw = h.yaw; let t = 0; h.auto = (dt) => { t += dt; h.lift = h.pitchIn = h.steer = 0; p.y += (Math.max(p.y, level(p.x, p.z, 300) + up) - p.y) * Math.min(1, dt); h.setPose(p.x, p.y - h.spec.cg + Math.sin(t * 0.9) * 0.07, p.z, yaw + Math.sin(t * 0.5) * 0.02); }; }
/** From alongside, a little ahead of the nose. */
function side(m, h, s) { const c = Math.cos(h.yaw), n = Math.sin(h.yaw), at = (l, u, f) => [h.p.x + c * l + n * f, h.p.y + u, h.p.z - n * l + c * f]; m.shot(at(4.4 * s, 0.7, 5.4), at(0, 0.15, 0.6), { to: at(3.9 * s, 0.6, 5.0), fov: 36, dur: 9, raw: true, lit: true, lamp: s }); }
/** Out of the door, down, and it stays where it lands. */
function drop(m, h, o) { const p = m.prop('charge', h.p.x, h.p.z, h.yaw, { air: true, y: h.p.y - 0.8 }), c = p.mesh.position, x0 = c.x, z0 = c.z, y0 = c.y, y1 = o.y + 4.3; let t = 0; const T = Math.sqrt(Math.max(0.1, (2 * (y0 - y1)) / 13)); m.each((dt) => { t += dt; const k = Math.min(1, t / T); c.x = x0 + (o.x - x0) * k; c.z = z0 + (o.z - z0) * k; c.y = Math.max(y1, y0 - 6.5 * t * t); p.mesh.rotation.set((1 - k) * 2, h.yaw + k * 2, 0); if (k < 1) return true; G.audio.at('clang', c, 0.8); G.fx.spark(c.x, c.y, c.z, 0, 1, 0, 5); return false; }); }
