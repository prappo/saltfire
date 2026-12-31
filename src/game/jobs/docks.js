import { G, ease } from '../../core/ctx.js';
import { N, S, em } from './common.js';

const AT = { x: 331, z: 364.4, yaw: S }, BOOK = { x: 381.6, z: 311 };
/** Copper Eels sitting on containers that are not theirs: x, z, facing, weapon, does he pace about. */
const EELS = [[343.5, 374, -1.9, 'pistol', 5], [355.4, 356, 0.4, 'pistol'], [368.4, 346, -0.6, 'iron', 4], [356, 321, 2.7, 'pistol'], [381.6, 345, -0.4, 'smg'], [394.6, 336, -2.3, 'pistol', 5], [368.2, 321.6, 0.3, 'pistol'], [382.2, 318.4, 0, 'shotgun']];

/** Four: the first gunfight, and proof of who is paying for the trouble. */
export const docks = {
  id: 'docks', name: 'Union rates', who: 'dolly', about: 'A gang called the Copper Eels has settled on Dolly Kane\'s containers. She would like her ledger back, and them gone.', now: 'Get Dolly\'s ledger out of the container yard.', at: AT, pay: 1200,
  call: ['Dolly: Is this Quill\'s boy?', 'Kai: Depends who is asking.', 'Dolly: Dolly Kane. Kane Shipping. I have pests, and Teo says you can fix anything.', 'Kai: Teo says that about everybody he owes money.', 'Dolly: Then we both know him. Gantry Docks. Come hungry.'],
  news: ['Quiet morning at Gantry Docks after what residents call "a very loud afternoon".', 'Kane Shipping is hiring. Previous applicants have been swept up.'],
  stages: [
    {
      setup(m) { m.at(331.6, 367.4, N); m.ped('dolly', AT.x, AT.z, AT.yaw); eels(m); },
      *run(m) {
        yield* m.cut(function* () {
          const P = m.P; P.place(AT.x + 0.7, 4.2, AT.z + 1.8, N); m.face('kai', 'dolly'); m.face('dolly', 'kai'); G.radio.cue('theme', 1); G.ui.card('chapter', 'Union rates', 'Kane Shipping, Gantry Docks', 4.6);
          m.two('kai', 'dolly', { side: -1, d: 4.2, dur: 9, h: 0.3 }); yield m.say('Dolly: (cross) You\'re Quill\'s boy. You\'re shorter than the stories.', 'Kai: The stories were told by short people.');
          m.shot([360, 17.5, 412], [373, 5.4, 344], { fov: 40, dur: 11, to: [367, 16, 403], lookTo: [377, 5.2, 334], raw: true }); yield m.say('Dolly: The Copper Eels have taken my containers. Not what is in them. The containers. They sit on them.', 'Kai: And the Constabulary?', 'Dolly: Superintendent Crane sent a card.');
          m.close('dolly', { side: 1 }); yield m.say('Dolly: There\'s a blue ledger in the far corner. My whole business is in it. Bring it here, and if anybody objects, object louder.');
          m.over('dolly', 'kai', { side: 1 }); yield m.say('Kai: What\'s the rate?', 'Dolly: Union. Dental, if you need it after.'); G.audio.at('reload', P.pos, 0.6);
          m.over('kai', 'dolly', { side: -1 }); yield m.say('Dolly: (point) Take this. It\'s a Dockhand, it kicks to the left. So do I.');
        }, () => { m.P.place(334, 4.2, 368.4, 1.9); m.need('pistol', 84); m.P.equip('pistol'); }, { yaw: 1.75 });
        G.radio.cue(null); m.help(`Hold ${m.key('aim')} to aim, ${m.key('fire')} to shoot, ${m.key('reload')} to reload. ${m.key('crouch')} keeps your head down behind the containers.`, 12); G.police.off = true;
        m.posts(m.eels, { see: 26, hear: 55, wake: () => { G.radio.cue('score', 2); m.say('Eel: That\'s Quill\'s lot! Get him!'); } }); let got = false; m.item(BOOK.x, BOOK.z, { look: 'book', way: true, take: () => { got = true; m.alert(m.eels); } }); m.obj(`Take the ${em('blue ledger')}`); let near = 0;
        yield () => { const n = m.eels.filter((p) => !p.dead).length; m.bar('foes', 'Eels', String(n)); if (!near && Math.hypot(m.P.x - BOOK.x, m.P.z - BOOK.z) < 26) { near = 1; m.say('Kai: One ledger. Blue. Guarded by a man with a shotgun. Dolly undersold it.'); } return got; };
        G.ui.toast('Ledger recovered', 'good');
      },
    },
    {
      setup(m) { m.at(381.6, 308.6, S); m.need('pistol', 72); m.P.equip('pistol'); m.eels = []; G.police.off = true; },
      *run(m) {
        // two more carloads: one from the street, one across the open ground
        m.bar('foes'); G.radio.cue('score', 3); m.say(...ease(['Kai: Got it. Dolly, there\'s a car coming.', 'Dolly: That is not mine. Mine would be cleaner.'], ['Kai: Got it. Dolly, there are two cars coming.', 'Dolly: Those are not mine. Mine would be cleaner.'])); const lot = [...m.eels.filter((p) => !p.dead)], come = (pts, yaw, gun) => { const v = m.crew(m.car('muscle', pts[0][0], pts[0][1], yaw, { color: '#12857f', asleep: false }), 'eel'); v.gunner0 = m.gunner(v, 'eel', gun); let out = false; const p = m.pilot(v, pts.map(([x, z]) => ({ x, y: 4, z })), { top: 17, avoid: false }), t0 = m.time; m.each(() => { if (out || v.dead) return false; if (p.done || p.left < 4 || m.time - t0 > 14) { out = true; p.off = true; const n = m.peds.length; m.bail(v, 'eel', 'pistol'); lot.push(v.gunner0, ...m.peds.slice(n)); m.pin(v.gunner0); return false; } return true; }); return v; };
        m.room(400, 290, 8); m.room(420, 372, 8); come([[330, 290], [368, 291], [380, 296], [381.6, 301.5]], Math.PI / 2, ease('pistol', 'smg')); yield 2.6; if (!G.settings.gentle) come([[420, 326], [418, 362], [408, 372.6], [388, 372.8]], S, 'pistol'); yield 1.2;
        yield* m.clear({ filter: (f) => { const L = lot.filter(f); return m.cars.filter((v) => v.gunner0 && v.npc).length ? [...L, 1] : L; } }, `Deal with the ${em('Copper Eels')}`, 'Eels'); G.radio.cue('score', 1); m.say('Kai: Dolly, your pests are lying down.', 'Dolly: So I heard. So did half the city. Lose the Constabulary before you come to my door.');
        G.police.off = false; G.police.set(2); yield* m.lose(); G.radio.cue(null); yield* m.go(AT.x + 0.4, AT.z + 2, { r: 3, foot: true, calm: true, obj: `Take the ledger to ${em('Dolly')}`, kind: 'letter', each: () => { if (!m.cast.dolly && Math.hypot(m.me.x - AT.x, m.me.z - AT.z) < 90) m.ped('dolly', AT.x, AT.z, AT.yaw); } });
        yield* m.cut(function* () {
          const P = m.P; if (!m.cast.dolly) m.ped('dolly', AT.x, AT.z, AT.yaw); P.place(AT.x + 0.7, 4.2, AT.z + 1.8, N); m.face('kai', 'dolly'); m.face('dolly', 'kai'); m.two('kai', 'dolly', { side: -1, d: 3.8, dur: 8 }); yield m.say('Kai: One ledger. It has a hole in it.', 'Dolly: (text) That\'s all right, it was in the red anyway.');
          m.close('dolly', { side: 1 }); yield m.say('Dolly: (text) Now, look at this. The Eels keep books too, on the back pages. "Thorne Geothermal. Pest control. Monthly."');
          m.over('dolly', 'kai', { side: 1 }); yield m.say('Kai: He\'s paying the Eels to be the pests.');
          m.over('kai', 'dolly', { side: -1 }); yield m.say('Dolly: So that I sell him the docks. The way your Row will sell him the hill. One buyer, one week.', 'Kai: What does he need docks for?');
          m.close('dolly', { side: -1, d: 1.7 }); yield m.say('Dolly: Forty tankers of brine a night, up to Bore Nine, under somebody else\'s name. I thought it was mineral water.');
          m.close('kai', { side: 1, d: 1.7 }); yield m.say('Kai: He\'s filling the mountain up.');
        }, () => m.P.place(334, 4.2, 368, 0.4), { yaw: 0.4 });
      },
    },
  ],
};

function eels(m) { m.eels = EELS.filter((e, i) => ease([0, 1, 3, 5, 6].includes(i), true)).map(([x, z, yaw, gun, w]) => m.foe('eel', x, z, yaw, gun, { skill: 0.72, wander: w, y: 4.6 })); }
