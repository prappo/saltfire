import { G } from '../../core/ctx.js';
import { poi } from '../../world/city.js';
import { level } from '../job.js';
import { E, N, S, TEO, W, em } from './common.js';

/** One: Kai comes home. */
export const bag = {
  id: 'bag', name: 'Two years, one bag', about: 'Kai comes home on the morning ferry. Uncle Teo has left him a car and very little else.', now: 'Take Teo\'s old Pip to the yard.', at: { x: 336, z: 541, yaw: N }, verb: 'Step off the ferry', pay: 200,
  news: ['Ferry\'s in. If you\'re on it: sorry. If you\'re meeting it: sorrier.', 'Netmakers Row, third week of eviction letters. Lovely paper. Awful prose.'],
  stages: [
    {
      setup(m) { m.sky(9.15, 'clear'); m.at(330.5, 560, N); m.pip = m.car('compact', 325, 523.4, W, { color: '#d8a62e', mine: true, dirt: 0.75 }); m.room(338, 530, 14); },
      *run(m) {
        yield* m.cut(function* () {
          const P = m.P; G.radio.cue('theme', 1); G.ui.card('chapter', 'Two years, one bag', 'Port Cinder, a little after nine', 5.5);
          m.shot([426, 34, 668], [250, 34, 420], { to: [398, 24, 650], lookTo: [262, 26, 440], dur: 8.5, fov: 40, raw: true }); m.say('Bats: Halogen 98. Nine o\'clock, thirty degrees, and the mountain is snoring. Ferry\'s in. If you\'re on it, sorry.'); yield 7.2;
          P.mark = [334.5, 541.5, 1.55]; m.shot([339.5, 5.5, 543], [331, 5.6, 556], { to: [338.6, 5.6, 537.5], lookTo: () => [P.x, P.y + 1.35, P.z], dur: 9, fov: 36 }); yield 4.6;
          G.audio.ui('select'); yield 0.5; const eye = () => [P.x + 0.1, P.y + 1.42, P.z]; m.shot([335.9, 5.72, 538.2], [P.x, P.y + 1.42, P.z], { fov: 34, dur: 13, to: [335.6, 5.68, 538.9] }); G.cam.shot.look = eye;
          yield m.call('Teo: You\'re late.', 'Kai: The ferry\'s late. I was on it.', 'Teo: Then the ferry can apologise. I left you the Pip. It\'s by the kerb.');
          m.shot([329.5, 5.3, 519.6], [325, 4.9, 523.4], { to: [328, 5.5, 518.9], fov: 40, dur: 9 }); yield m.call('Kai: The yellow one?', 'Teo: It was yellow once. Don\'t scratch it.', 'Kai: Teo, where would the scratch go?');
        }, () => m.P.place(334.5, level(334.5, 540.5), 540.5, N + 0.35), { yaw: N + 0.35 });
        G.radio.cue(null); m.help(G.ui.ways.walk, 9);
        m.guard('car', () => m.pip.dead, 'Teo\'s Pip did not deserve that'); let told = false; m.each(() => { if (told || !m.P.nearCar() || m.P.veh) return !told; told = true; m.help(`${m.key('enter')} gets in and out of anything with a door.`, 7); return false; }); yield* m.ride(m.pip, `Get in Teo's ${em('Pip')}`);
        m.help(`${G.ui.ways.drive} The gold line on the radar is the way.`, 11);
        const F = poi.food, away = () => m.P.veh !== m.pip; let part = 0, t = 0; yield* m.go(F.x + 3, 293, { r: 9, veh: m.pip, name: 'Pip', stop: true, obj: `Pick up Teo's order at ${em('Magma Noodle')}`, each: (dt) => { if (away()) return; t += dt; if (!part && t > 3) { part = 1; m.call('Teo: And stop at Magma Noodle on the way. I ordered for two.', 'Kai: How did you know I\'d be hungry?', 'Teo: I didn\'t. I ordered for me, twice.'); } if (part === 1 && !m.talking && t > 24) { part = 2; m.call('Teo: Mind Caldera Avenue. They moved the roundabout.', 'Kai: Moved it where?', 'Teo: Down. It fell in.'); } } });
        yield* m.use(F.x, F.z, 'Collect the order', { obj: `Pick up Teo's order at ${em('Magma Noodle')}` }); G.audio.ui('pickup'); m.P.human.play('point', 1); yield m.say('Kai: Two number nines for Quill.', 'Magma Noodle: For Quill? That\'s been under the lamp since Tuesday.'); part = 2; t = 0; const d0 = Math.hypot(m.pip.p.x - 215, m.pip.p.z - 453);
        yield* m.go(212, 453.5, { r: 9, veh: m.pip, name: 'Pip', stop: true, dy: 3, obj: `Drive to ${em('Quill & Sons')}`, each: (dt) => {
          if (away()) return; t += dt; const d = Math.hypot(m.pip.p.x - 215, m.pip.p.z - 453) / d0;
          if (part === 2 && !m.talking && (d < 0.72 || t > 30)) { part = 3; m.quake(4.2, 0.62); const Z = m.pip.Z, p = m.pip.p; G.fx.geyser(p.x + Z.x * 38 + Z.z * 9, 4, p.z + Z.z * 38 - Z.x * 9, 9); m.call('Kai: Teo. What was that?', 'Teo: The mountain clearing its throat. Every night now, and some mornings.', 'Kai: It never used to.', 'Teo: No. It never did.'); }
        } });
      },
    },
    {
      setup(m) { m.sky(9.6, 'clear'); m.at(206, 455, E); m.pip = m.car('compact', 212, 453.5, E, { color: '#d8a62e', mine: true, dirt: 0.75 }); },
      *run(m) {
        m.guard('car'); const teo = m.ped('teo', TEO.x, TEO.z, TEO.yaw, { }); teo.watch = 30; m.mark('teo', { x: TEO.x - 1.4, z: TEO.z + 0.5, r: 0.85, h: 2.3 }); m.obj(`Go and see ${em('Teo')}`); let hi = false;
        yield () => { const P = m.P, D = Math.hypot(P.x - TEO.x, P.z - TEO.z); if (D < 16 && !hi) { hi = true; teo.human.play('wave', 2); } if (P.veh && D < 14 && P.veh.speed < 3) G.ui.prompt(`${G.ui.key('enter')} Get out`); return D < 3 && P.state === 'foot'; }; m.unmark('teo'); teo.watch = 0;
        yield* m.cut(function* () {
          const P = m.P; G.radio.cue('theme', 1); P.place(TEO.x - 1.75, level(TEO.x - 1.75, TEO.z + 0.7), TEO.z + 0.7, 0); m.face('kai', 'teo'); m.face('teo', 'kai');
          m.two('kai', 'teo', { side: 1, d: 4.2, dur: 7, h: 0.25 }); yield m.say('Teo: (wave) Two years. And you bring one bag.', 'Kai: I left with less.');
          m.over('kai', 'teo', { side: -1 }); yield m.say('Teo: You look like your mother. Right before she hit something.', 'Teo: I\'d put the kettle on, but the bank took the kettle.');
          m.over('teo', 'kai', { side: 1 }); yield m.say('Kai: How bad is it?');
          m.close('teo', { side: -1 }); yield m.say('Teo: Cindra Savings wants the yard. The yard, the Row, the whole hill down to the water.', 'Teo: Cindra Savings is Augustin Thorne with a nicer door.');
          m.close('kai', { side: 1 }); yield m.say('Kai: And what does a man who drills volcanoes want with a scrapyard?');
          m.two('kai', 'teo', { side: 1, d: 3.4, along: -0.5 }); yield m.say('Teo: (cross) If you find out, tell me. I\'m the one who has to sign.', 'Teo: Here. First week\'s wages. Try to look employed.');
        }, () => { m.P.place(TEO.x - 1.9, level(TEO.x - 1.9, TEO.z + 0.9), TEO.z + 0.9, W); });
        m.help(`The letter on the radar is your next job. ${m.key('map')} opens the map, with shops, races and a bed to save in. Choose Explore there for planes, boats and things to find.`, 14);
      },
    },
  ],
};
