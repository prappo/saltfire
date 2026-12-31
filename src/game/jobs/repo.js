import { G, ease } from '../../core/ctx.js';
import { clamp } from '../../core/util.js';
import { level } from '../job.js';
import { E, LOT, S, TEO, W, em } from './common.js';

const CAR = { x: -604, z: 55, yaw: -2.5 };
/** Two: the hook, the orange car, and the first clue. */
export const repo = {
  id: 'repo', name: 'Repossession', who: 'teo', about: 'Augustin Thorne is four payments behind on a very orange car. Teo has the paperwork and a hook.', now: 'Tow Thorne\'s Obsidian back to the yard.', at: TEO, pay: 600,
  news: ['An orange Obsidian has gone missing on Fern Ridge. If found, please do not return it. Nobody asked for it.', 'Augustin Thorne would like it known that he is "between cars".'],
  stages: [
    {
      setup(m) { m.at(TEO.x - 1.75, TEO.z + 0.7, 1.7); m.truck = m.tough(m.car('tow', LOT.x, LOT.z, LOT.yaw, { mine: true, dirt: 0.4 }), 2.4); m.ped('teo', TEO.x, TEO.z, TEO.yaw); },
      *run(m) {
        yield* m.cut(function* () {
          m.face('kai', 'teo'); m.face('teo', 'kai'); G.ui.card('chapter', 'Repossession', 'Quill & Sons, open for business', 4.6);
          m.two('teo', 'kai', { side: -1, d: 3.8, dur: 9 }); yield m.say('Teo: The bank sends us its bad debts. We fetch the car, they send us half of what they promised.', 'Teo: Read me the top one.');
          m.over('teo', 'kai', { side: 1 }); yield m.say('Kai: (text) One Zeffra Obsidian, orange. Four payments behind. Registered to...', 'Kai: You\'re joking.');
          m.close('teo', { side: 1 }); yield m.say('Teo: (cross) Rich men don\'t pay, Kai. They reschedule.');
          m.over('teo', 'kai', { side: -1 }); yield m.say('Kai: The man taking our yard hasn\'t paid for his car.');
          m.shot([LOT.x - 9, 5.4, LOT.z - 7], [LOT.x, 5.4, LOT.z], { fov: 38, dur: 9, push: 0.12 }); yield m.say('Teo: It\'s outside his villa on Fern Ridge. Back up, drop the hook, bring it home. Quietly.', 'Kai: It\'s a tow truck, Teo. It beeps.', 'Teo: Then beep politely.');
        }, null, { yaw: -1.9 });
        yield* repo.fetch(m);
      },
    },
    {
      setup(m) { m.at(-566, 39, -1.1); m.truck = m.car('tow', -572, 34, -1.05, { mine: true, dirt: 0.4 }); m.board(m.truck); m.tough(m.truck, 2.4); },
      *run(m) {
        m.truck.keep = true; m.guard('truck', () => m.truck.dead, 'The truck is scrap, which is ironic'); const c = (m.prize = m.car('super', CAR.x, CAR.z, CAR.yaw, { color: '#e8662e', dirt: 0 })); c.noEnter = true; m.tough(c, 1.7);
        const men = [m.foe('guard', -599.5, 47, -0.8, 'pistol', { y: 36 }), m.foe('guard', -609, 60, -1.6, 'pistol', { y: 36 })]; m.ped('thorne', -596.4, 45.6, -0.9, { y: 36 }); m.guard('prize', () => c.dead, 'The Obsidian is now in instalments'); m.mark('car', { ref: c, kind: 'goal' }); m.obj(`Back up to the ${em('Obsidian')} and hook it`); m.help(`Reverse until the hook is close, then ${m.key('grab')} hitches the car up. The same key lets it go.`, 12); m.posts(men, { see: 15, hear: 40, wake: () => m.say('Thorne: You there! That is a limited edition!') });
        yield () => c.towed; m.unmark('car'); c.alarm = 7; m.alert(men); m.hush(); m.say('Thorne: (point) That is MY CAR!', 'Kai: Four payments say otherwise.');
        yield* repo.home(m, c);
      },
    },
  ],
  /** Drive out to the villa. */
  *fetch(m) {
    const t = m.truck; m.guard('truck', () => t.dead, 'The truck is scrap, which is ironic'); yield* m.ride(t, `Get in the ${em('tow truck')}`); let k = 0, s = 0;
    yield* m.go(-592, 27, { r: 20, veh: t, name: 'tow truck', dy: 12, calm: true, obj: `Drive to Thorne's villa on ${em('Fern Ridge')}`, each: (dt) => { if (m.P.veh !== t) return; s += dt; if (!k && s > 5) { k = 1; m.call('Teo: She pulls to the left.', 'Kai: She pulled to the left when I was nine.', 'Teo: She\'s consistent. More than I can say for family.'); } if (k === 1 && !m.talking && s > 34) { k = 2; m.call('Kai: What if he\'s home?', 'Teo: Then say hello. You were raised properly.', 'Kai: I was raised in a garage.', 'Teo: A proper one.'); } } });
  },
  /** Bring it back with half of Thorne's security behind you. */
  *home(m, c) {
    const t = m.truck; G.radio.cue('score', 2); G.police.off = ease(true, false); let n = 0, off = 0, gone = 0; const chase = (x, z, yaw, gun) => { m.room(x, z, 5); const v = m.crew(m.car('suv', x, z, yaw, { color: '#24282c', asleep: false, y: level(x, z) }), 'guard'); if (gun) m.gunner(v, 'guard', 'pistol'); m.hunt(v, { top: 33, lose: 190, look: 'guard' }); return v; };
    m.each(() => { const M = m.me, d = Math.hypot(M.x + 600, M.z - 50); if (n === 0 && d > 34) { n = 1; chase(-634, 60, 0.98); chase(-641, 65, 0.98, true); m.say('Thorne: After her! Mind the paint!'); } if (n === 1 && M.x > -420) { n = 2; chase(-452, 80, 1.4); } return n < 2; });
    m.guard('left', () => { if (c.towed) { off = 0; return false; } return (off += G.dt) > 4 && Math.hypot(c.p.x - m.me.x, c.p.z - m.me.z) > 130; }, 'You left the Obsidian behind'); let mode = '';
    yield () => {
      const q = clamp(c.hp / c.spec.hp), on = c.towed === t, want = !on ? 'hook' : m.P.veh !== t ? 'truck' : 'home'; m.bar('car', 'Obsidian', q, q < 0.35 ? 'bad' : 'good'); gone = q; if (want !== mode) { mode = want; m.unmark('t'); if (want === 'hook') { m.mark('t', { ref: c, kind: 'goal' }); m.obj(`Hook up the ${em('Obsidian')} again`); } else if (want === 'truck') { m.mark('t', { ref: t, kind: 'goal' }); m.obj(`Get back in the ${em('tow truck')}`); } else { m.mark('t', { x: LOT.x, z: LOT.z, r: 6, h: 5 }); m.obj(`Tow the Obsidian to ${em('the yard')}`); } }
      return on && m.P.veh === t && Math.min(Math.hypot(t.p.x - LOT.x, t.p.z - LOT.z), Math.hypot(c.p.x - LOT.x, c.p.z - LOT.z)) < 9 && t.speed < 2;
    };
    m.unmark('t'); m.bar('car'); m.hooks.clear(); m.guards.clear(); G.radio.cue(null); G.ui.fade(1, 0.35); yield 0.42; for (const v of [...m.cars]) if (v !== t && v !== c) m.drop(v); for (const p of [...m.peds]) { G.ui.blip('foe:' + p.idn, null); if (!p.gone) G.peds.remove(p); } G.fleet.unhook(t); m.P.leaveCar(); t.setPose(LOT.x - 6, level(LOT.x, LOT.z), LOT.z, W); c.setPose(LOT.x + 6, level(LOT.x + 6, LOT.z), LOT.z - 1, W - 0.35); c.alarm = 0;
    yield* m.cut(function* () {
      const P = m.P, x = LOT.x + 8.2, z = LOT.z - 4.6; m.ped('teo', x, z, S); P.place(x - 1.8, level(x - 1.8, z), z + 0.1, E); m.face('kai', 'teo'); m.face('teo', 'kai'); m.shot([x - 6.2, 5.5, z + 7.4], [x - 1.4, 5.0, z + 1.6], { fov: 42, dur: 8, push: 0.14 });
      yield m.say(gone > 0.75 ? 'Teo: Not a scratch. I\'m almost disappointed.' : gone > 0.4 ? 'Teo: It\'s a bit... shorter than the photograph.' : 'Teo: Which end is the front?', 'Kai: His security says hello.');
      m.over('kai', 'teo', { side: 1 }); yield m.say('Teo: Glovebox. Sunglasses. More sunglasses. And one very boring notebook.');
      m.over('teo', 'kai', { side: -1 }); yield m.say('Kai: (text) "Bore Nine. Pumps on, four in the morning. Pumps on, four in the morning." Every night for a month.');
      m.close('teo', { side: -1 }); yield m.say('Teo: The ground shakes every night. About half past four.');
      m.close('kai', { side: 1, d: 1.7 }); yield m.say('Kai: Then the mountain isn\'t clearing its throat, Teo. Somebody has a finger down it.');
    }, () => { m.P.place(LOT.x + 5, level(LOT.x + 5, LOT.z - 5), LOT.z - 5, W); }, { yaw: W });
    m.rows.push(['Condition', Math.round(gone * 100) + '%']); m.help(`The job board by the office door has more recoveries. ${m.key('map')} shows everything else.`, 10);
  },
};
