import { G } from '../../core/ctx.js';
import { Race } from '../race.js';
import { E, N, W, em } from './common.js';

const AT = { x: 70.6, z: 4, yaw: W }, DESK = { x: 61.9, z: -536.4, yaw: -0.5 };
const WAY = [[60, 34], [60, -40], [61, -520]], RIVALS = [{ type: 'coupe', color: '#12857f', top: 43.5, grip: 0.95 }, { type: 'muscle', color: '#c4402c', top: 42, grip: 0.92 }, { type: 'coupe', color: '#e8e4d8', top: 44.5, grip: 0.96 }, { type: 'super', color: '#24282c', top: 46.5, grip: 0.94 }];

/** Five: win a race so that nobody is watching the observatory's side door. */
export const rim = {
  id: 'rim', name: 'Round the rim', who: 'bats', about: 'The rim runners race to the observatory every Thursday, and even the night watchman comes out to cheer. While everybody watches the winner, Bats can visit the seismograph.', now: 'Win the race up Rim Road.', at: AT, pay: 1500,
  call: ['Bats: Do you still drive like somebody is chasing you?', 'Kai: Somebody usually is.', 'Bats: Good. Top of Caldera Avenue. Wear something you can win in.'],
  news: ['A record fell on Rim Road last night. So did two wing mirrors and a goat.', 'The observatory reports a missing roll of paper. It says this in a very worried voice.'],
  stages: [
    {
      setup(m) { m.sky(21.4, 'clear'); m.at(68.6, 4, E); m.ped('bats', AT.x, AT.z, AT.yaw); m.ride0 = m.car('super', 65.6, 12, N, { color: '#e8662e', mine: true, dirt: 0 }); field(m); },
      *run(m) {
        yield* m.cut(function* () {
          const P = m.P; P.place(AT.x - 1.8, 4.2, AT.z + 0.5, E); m.face('kai', 'bats'); m.face('bats', 'kai'); G.radio.cue('theme', 1); G.ui.card('chapter', 'Round the rim', 'Top of Caldera Avenue, half past nine', 4.6);
          m.two('kai', 'bats', { side: 1, d: 4.2, dur: 9, h: 0.25 }); yield m.say('Kai: That\'s Thorne\'s Obsidian.', 'Bats: The bank\'s Obsidian. Teo is storing it. I am exercising it.');
          m.shot([54, 5.4, -8], [59, 4.9, 12], { fov: 44, dur: 10, to: [54, 5.3, -4], lookTo: [60, 4.8, 18] }); yield m.say('Bats: Rim runners. Every Thursday, bottom to top. The observatory\'s night watchman holds the stopwatch.', 'Kai: So on Thursdays nobody is watching the observatory.');
          m.over('kai', 'bats', { side: 1 }); yield m.say('Bats: (point) They have a machine up there that writes down every tremor. I want to read its diary.');
          m.over('bats', 'kai', { side: -1 }); yield m.say('Kai: Then why do I need to win?', 'Bats: Because everybody looks at the winner. Nobody ever looked at fourth. I have checked.');
        }, null, { yaw: W });
        const c = m.ride0; c.station = 0; yield* m.ride(c, `Get in the ${em('Obsidian')}`); m.hush(); G.lockMove = true; G.ui.fade(1, 0.35); yield 0.42;
      },
    },
    {
      setup(m) { m.sky(21.5, 'clear'); m.at(68.6, 4, W); m.ride0 = m.car('super', 65.6, 12, N, { color: '#e8662e', mine: true, dirt: 0 }); m.board(m.ride0); },
      *run(m) {
        const c = m.ride0; if (m.cast.bats) { G.peds.remove(m.cast.bats); delete m.cast.bats; } for (const v of m.grid0 || []) if (!v.gone) G.fleet.remove(v); m.tough(c, 2.2); G.police.off = true; let res = null; m.guard('car', () => c.dead, 'The bank would like a word about its Obsidian'); m.race = new Race({ way: WAY, rivals: RIVALS, gap: 150, end: (r) => { res = r || { why: 'You left the race' }; } }).start(c); G.ui.fade(0, 0.5); G.radio.cue('score', 3); m.obj(`Win the race to the ${em('observatory')}`); let said = 0;
        yield (dt) => { m.race.update(dt); const t = m.race.time; if (!said && t > 9) { said = 1; m.call('Bats: I\'m through the side door. They have left the kettle on.'); } if (said === 1 && t > 27 && !m.talking) { said = 2; m.call('Bats: Thirty nights of paper, and somebody has drawn a frowning face on every one.', 'Kai: Bats, I\'m on a cliff.', 'Bats: You are doing very well on it.'); } return res; };
        if (res.why) return m.fail(res.why); if (res.pos !== 1) return m.fail(res.pos === 2 ? 'Second. Everybody was looking at first' : `${['', '', '', 'Third', 'Fourth', 'Last'][res.pos]}. Nobody was looking at you, or anywhere else`); G.radio.cue(null); m.rows.push(['Climb', res.time.toFixed(1) + ' s']); G.audio.ui('pass'); m.obj(''); yield 1.6; G.ui.fade(1, 0.4); yield 0.5; m.race.stop(true); m.race = null; if (m.P.veh) m.P.leaveCar(); c.setPose(63.5, m.floor(63.5, -512, 153), -512, 2.7); c.hand = true;
        yield* m.cut(function* () {
          const P = m.P; m.ped('bats', DESK.x, DESK.z, DESK.yaw, { y: 153 }); P.place(DESK.x - 0.95, m.floor(DESK.x - 0.95, DESK.z + 1.6, 153), DESK.z + 1.6, 1); m.face('kai', 'bats'); m.face('bats', 'kai'); G.radio.cue('theme', 1);
          m.shot([53.4, 153.4, -527.4], [62.4, 153.3, -538.2], { fov: 40, dur: 9, push: 0.16, lit: true }); yield m.say('Kai: How did you get up here before me?', 'Bats: I left at eight. You race. I plan.');
          m.over('kai', 'bats', { side: 1 }); yield m.say('Bats: (text) Look. Every tremor starts at half past four. Every one starts under Bore Nine. And look at the size of them.');
          m.over('bats', 'kai', { side: -1 }); yield m.say('Kai: They\'re getting bigger.');
          m.close('bats', { side: -1, d: 1.7 }); yield m.say('Bats: There is a note in the margin. Doctor Osei. "If this continues: six weeks."', 'Kai: Six weeks from when?', 'Bats: From five weeks ago.');
          m.shot([34, 180, -558], [-40, 128, -518], { to: [22, 173, -553], fov: 52, dur: 9, raw: true }); m.quake(4, 0.45); yield m.say('Kai: He\'s not drilling a volcano. He\'s waking one up.'); yield 1.2;
        }, () => m.P.place(DESK.x - 0.4, m.floor(DESK.x - 0.4, DESK.z + 2.4, 153), DESK.z + 2.4, 0.4), { yaw: 0.4 });
      },
    },
  ],
};
/** The other cars, waiting for the start with their lights on. */
function field(m) { m.grid0 = RIVALS.map((r, i) => { const v = m.car(r.type, 60 + (i % 2 ? 3.4 : -1.6), 20 + i * 5.4 - (i % 2 ? 2 : 0), N, { color: r.color }); v.engineOn = true; return v; }); }
