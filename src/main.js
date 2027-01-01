import * as THREE from 'three';
import { G, bus } from './core/ctx.js';
import { Input } from './core/input.js';
import { Save } from './core/save.js';
import { Pace } from './core/pace.js';
import { App } from './core/app.js';
import { clamp, damp, money, smooth } from './core/util.js';
import { buildWorld } from './world/world.js';
import { floorAt } from './world/colliders.js';
import { poi } from './world/city.js';
import { waveAt } from './gfx/water.js';
import { Post } from './gfx/post.js';
import { comparesDepth } from './gfx/shade.js';
import { Lite } from './gfx/materials.js';
import { FX } from './gfx/fx.js';
import { Fleet } from './entities/fleet.js';
import { Player } from './entities/player.js';
import { Cam } from './entities/camera.js';
import { Weapons } from './game/weapons.js';
import { Traffic } from './game/traffic.js';
import { Peds } from './game/peds.js';
import { Police } from './game/police.js';
import { Pickups } from './game/pickups.js';
import { Rules } from './game/rules.js';
import { Story } from './game/story.js';
import { Activities } from './game/activities.js';
import { Stands } from './game/stands.js';
import { Explore } from './game/explore.js';
import { Play } from './game/play.js';
import { Audio } from './core/audio.js';
import { Radio, STATIONS } from './core/radio.js';
import { Hud } from './ui/hud.js';
import { Menus } from './ui/menus.js';
import { Touch } from './ui/touch.js';
import { Pets } from './entities/pets.js';
import * as roads from './world/roads.js';
import * as city from './world/city.js';
import { Volcano } from './game/volcano.js';
import * as layout from './world/layout.js';
import * as colliders from './world/colliders.js';
import * as terrain from './world/terrain.js';
import * as driving from './game/driving.js';

const $ = (s) => document.querySelector(s), canvas = $('#view'), load = $('#load'), say = (t, k) => { load.classList.add('on'); load.querySelector('p').textContent = t; if (k !== undefined) load.querySelector('.track i').style.transform = `scaleX(${k})`; };
const breathe = () => new Promise((ok) => { let hit = false; const go = () => { if (!hit) { hit = true; ok(); } }; requestAnimationFrame(() => setTimeout(go, 0)); setTimeout(go, 120); });

/* -------------------------------------------------------------------- picture */

/** `mp` is how many million pixels the scene is drawn with at most, so a large screen costs no more than a small one. */
const TIER = {
  low: { dpr: 1, mp: 0.6, msaa: 2, shadow: 1024, detail: 0.6, beams: 2, cars: 0.6, crowd: 0.5, reflect: false, lite: true },
  medium: { dpr: 1.5, mp: 1.0, msaa: 2, shadow: 1024, detail: 0.75, beams: 2, cars: 0.75, crowd: 0.65, reflect: false, lite: true },
  high: { dpr: 1.5, mp: 1.9, msaa: 4, shadow: 2048, detail: 1, beams: 6, cars: 1, crowd: 1, reflect: true },
  ultra: { dpr: 2, mp: 4.4, msaa: 4, shadow: 4096, detail: 1.35, beams: 6, cars: 1.1, crowd: 1.15, reflect: true },
};
const pace = new Pace();
function resize() {
  const q = TIER[G.settings.quality] || TIER.high, w = $('#ui').clientWidth || innerWidth, h = $('#ui').clientHeight || innerHeight, r = Math.min(devicePixelRatio || 1, q.dpr), R = G.renderer; if (!w || !h) return;
  const k = Math.min(1, Math.sqrt((q.mp * 1e6) / (w * h * r * r))) * (G.settings.autoRes ? pace.k : 1); R.setPixelRatio(q.lite ? r * k : r); R.setSize(w, h, false); /* the light way leaves enlarging the picture to the screen itself, which costs nothing */ G.post.setSize(w * r * k, h * r * k, q.msaa); G.post.u.uSharp.value = q.lite ? 0 : smooth(1, 0.7, k); G.camera.aspect = w / h; G.camera.updateProjectionMatrix();
}
function quality() {
  const q = TIER[G.settings.quality] || TIER.high; if (Lite.on !== !!q.lite) G.world.sky.dirtyEnv = true; Lite.set(!!q.lite); G.post.lite = !!q.lite; G.world.sky.sun.shadow.lite(!!q.lite); G.world.shade = q.lite ? 0.45 : 1; G.world.detail = q.detail; G.fleet.beams = q.beams; G.traffic.density = q.cars; G.peds.density = q.crowd; G.post.reflect = q.reflect; G.world.sky.shade(q.shadow); pace.fresh(true); resize();
}

/* -------------------------------------------------------------------- the frame */

function step(dt) {
  G.dt = dt; G.time += dt; G.frame++; const P = G.player; G.control = G.started && !G.menu && !G.cutscene && !G.lockMove;
  G.world.landmarks.turn(dt); P.update(dt); G.traffic.update(dt); G.peds.update(dt); G.police.update(dt); G.fleet.update(dt, P.veh); P.late(); G.peds.late(); G.weapons.update(dt); G.story.update(dt); G.act.update(dt); G.stands.update(dt); G.explore.update(dt); G.play.update(dt); G.pets.update(dt); G.cam.update(dt); G.world.update(dt, G.camera); G.fleet.render(G.camera); G.pets.late(); G.traffic.draw(G.camera); G.weapons.draw(G.camera); G.pickups.update(dt, G.camera); G.volcano.update(dt); G.fx.update(dt, G.camera);
}
/** Take a photograph from anywhere in one extra frame. film: { view: [from, look at], done(picture) } */
function develop(film) {
  const C = G.camera, u = G.post.u, [a, b] = typeof film.view === 'function' ? film.view() : film.view, p = C.position.clone(), q = C.quaternion.clone(), f = C.fov, W = canvas.width, H = canvas.height, w = Math.min(W, H * 1.5), h = w / 1.5, keep = [u.uSpeed.value, u.uHurt.value, u.uUnder.value, u.uGrey.value, G.post.reflect], her = G.player.human, shown = her.visible; let img = ''; her.visible = true;
  try { C.position.set(...a); C.lookAt(...b); C.fov = 2 * Math.atan(Math.tan((film.fov || 44) * Math.PI / 360) * H / h) * 180 / Math.PI; C.updateProjectionMatrix(); C.updateMatrixWorld(true); u.uExp.value = G.world.sky.exposure * (1 + 0.55 * (G.world.sky.night || 0)); u.uSpeed.value = u.uHurt.value = u.uUnder.value = u.uGrey.value = 0; G.post.reflect = false; G.renderer.shadowMap.autoUpdate = true; G.post.render(G.scene, C); const c = document.createElement('canvas'); c.width = 270; c.height = 180; const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(canvas, (W - w) / 2, (H - h) / 2, w, h, 0, 0, 270, 180); img = c.toDataURL('image/jpeg', 0.8); } catch (e) { console.warn(e); }
  [u.uSpeed.value, u.uHurt.value, u.uUnder.value, u.uGrey.value, G.post.reflect] = keep; C.position.copy(p); C.quaternion.copy(q); C.fov = f; C.updateProjectionMatrix(); C.updateMatrixWorld(true); her.visible = shown; film.done(img.length > 200 ? img : '');
}
function draw() {
  if (G.explore?.film) develop(G.explore.film);
  const u = G.post.u, v = G.player.veh, c = G.camera.position, S = G.renderer.shadowMap; G.renderer.info.reset(); S.autoUpdate = !Lite.on || pace.g > 20 || !!G.cutscene || (v ? v.speed > 3 : G.player.trip) || (odd = !odd); /* on foot, shadows drawn every other time look the same */ u.uExp.value = G.world.sky.exposure; u.uTime.value += G.dt; u.uSpeed.value = damp(u.uSpeed.value, v && !G.cutscene && G.cam.vmode !== 3 ? smooth(24, 68, v.speed) : 0, 4, G.dt || 0.016); u.uUnder.value = c.y < waveAt(c.x, c.z) - 0.05 ? 1 : 0; G.post.render(G.scene, G.camera);
}
/** One turn of the whole game: input, menus, simulation, interface and sound. */
function frame(dt) {
  const I = G.input; I.poll(); touch.update(); const was = G.menu; if (G.menu) menus.update(dt); if (G.paused) { G.audio.update(dt); G.radio.update(dt); I.endFrame(); return false; }
  if (G.started && !was && !G.menu) { if (I.pressed('pause')) { pause(); } else if (I.pressed('map')) pause('map'); if (I.pressed('photo')) { G.photo = !G.photo; G.audio.ui('shutter'); } if (I.pressed('zoomRadar')) G.ui.wide = !G.ui.wide; } if (G.paused) { I.endFrame(); return false; }
  const s = dt * G.timeScale * (G.wheelOpen ? 0.22 : 1); G.playTime += G.started ? dt : 0; step(Math.max(1e-4, s)); G.rules.update(dt); G.ui.update(dt); if (!G.started) flyover(); G.ui.show(G.started && !G.cutscene && !G.photo && !(G.menu && menus.open !== 'shop')); G.audio.update(dt); G.radio.update(dt); I.endFrame(); return true;
}
let stale = true, bent = 0, odd = false;
function tick(t) {
  if (idle()) { pace.park(); return; } requestAnimationFrame(tick); if (document.hidden) return; const ms = pace.due(t); if (!ms) return; if (bent && t - bent > 140) { bent = 0; stale = true; resize(); } pace.touch();
  try { if (frame(clamp(ms / 1000, 0.001, 0.05)) || stale) { stale = false; draw(); if (pace.balance(ms)) resize(); } } catch (e) { if (!tick.said) { tick.said = true; console.error(e); } G.input.endFrame(); }
}
/** Nobody there? Pause the game after three minutes; rest completely on a menu after one or two, sooner when another window is in front. */
function idle() { const q = pace.quiet, away = !App.tablet && !document.hasFocus(); /* a tablet says no until the first touch */ if (G.started && !G.menu) { if (q > 180000 && !G.cutscene && !G.player.trip) pause(); return false; } return G.menu && q > (away ? 12000 : G.started ? 60000 : 100000); }

/* -------------------------------------------------------------------- title screen */

const SHOTS = [
  { from: [470, 26, 640], to: [330, 34, 676], look: [120, 46, 300], lookTo: [60, 40, 240], dur: 17, fov: 40, hour: 18.35 },
  { from: [-120, 5.9, 517.5], to: [-20, 5.7, 516.5], look: [60, 8.5, 503], lookTo: [160, 9.5, 502], dur: 15, fov: 44, hour: 18.7 },
  { from: [30, 178, -650], to: [-150, 214, -640], look: [-40, 140, -520], lookTo: [-38, 120, -470], dur: 16, fov: 46, hour: 19.1 },
  { from: [118, 13, 176], to: [118, 24, 214], look: [100, 26, 60], lookTo: [106, 44, 30], dur: 14, fov: 46, hour: 20.4 },
  { from: [-250, 7, 238], to: [-215, 6.4, 232], look: [-292, 9, 300], lookTo: [-290, 10, 330], dur: 14, fov: 40, hour: 21.2 },
  { from: [560, 9, 246], to: [640, 16, 262], look: [640, 24, 180], lookTo: [560, 20, 160], dur: 15, fov: 42, hour: 6.5 },
];
let shot = -1;
function flyover() { const c = G.cam; if (c.shot && c.shot.t < c.shot.dur) return; if (shot >= 0 && !flyover.cut) { flyover.cut = true; } shot = (shot + 1) % SHOTS.length; const s = SHOTS[shot]; G.world.sky.hour = s.hour; G.world.sky.dirtyEnv = true; c.play({ ...s, linear: true }); G.rules.refresh(); }

function toTitle() {
  G.started = false; G.paused = false; G.cutscene = false; G.lockMove = false; G.timeScale = 1; G.photo = false; G.rules.seq?.stop(); G.rules.greyTo = 0; G.story.stop(); G.act.stop(); G.ui.clearSub(); G.ui.objective(''); G.ui.unbar(); G.ui.letterbox(false); G.ui.cardE.classList.remove('on'); G.police.reset(); G.player.revive(poi.save.x + 3, floorAt(poi.save.x + 3, poi.save.z + 3, 9, 1), poi.save.z + 3, 0); G.volcano.set({ k: 0, now: true }); G.world.sky.lockWeather = false; G.world.sky.setWeather('clear'); shot = -1; G.cam.play(null); flyover(); G.input.enabled = false; G.input.unlock(); menus.title(saveLine()); G.radio.cue('theme'); G.ui.fade(0, 0.8);
}
const saveLine = () => { const s = Save.read(); return s ? `${s.free ? 'Free roam' : s.done?.length >= G.story.total ? 'Story complete' : `${s.done?.length || 0} of ${G.story.total} jobs done`}, ${money(s.stats.money)}` : ''; };

function begin(kind) {
  if (begin.busy) return; begin.busy = true; G.ui.fade(1, 0.45); G.input.lock(); setTimeout(() => {
    begin.busy = false; const s = kind === 'continue' ? Save.read() : null; menus.hide(); G.cam.play(null); G.started = true; G.input.enabled = true; G.input.clear(); G.radio.cue(null); G.world.sky.dirtyEnv = true; reset(); if (s) restore(s); else if (kind === 'free') free(); else { G.stats.money = 120; G.ui.cashV = 120; G.story.open(0, true); }
  }, 520);
}
function reset() {
  const P = G.player; Object.assign(G.stats, { money: 0, kills: 0, carsStolen: 0, distance: 0, topSpeed: 0, busted: 0, wiped: 0, floats: 0, jumps: 0, bestJump: 0, races: 0, fares: 0, tows: 0, sprays: 0, maxHeat: 0, tricks: 0, crushed: 0, places: 0, chests: 0 }); G.playTime = 0; P.inv = { fists: { clip: 0, ammo: 0 } }; P.weapon = 'fists'; P.stow = null; P.armour = 0; P.owned = new Set(['jacket']); if (P.outfit !== 'jacket') P.wear('jacket'); G.free = false; G.story.reset(); G.act.reset(); G.pickups.reset(); G.world.sky.hour = 9.2; G.world.sky.setWeather('clear'); G.traffic.clear(); G.stands.reset(); G.explore.reset(); G.play.reset(); G.pets.reset(); G.peds.clear(); G.ui.way = null; G.ui.cashV = 0;
}
function free() { const P = G.player; G.free = true; G.world.sky.hour = 14.8; for (const [id, n] of [['iron', 0], ['pistol', 160], ['smg', 320], ['shotgun', 60], ['rifle', 300], ['launcher', 9], ['can', 10]]) P.give(id, n); G.stats.money = G.ui.cashV = 25000; P.armour = 100; G.story.free(); G.rules.put(-7, 520.4, Math.PI / 2 + 0.35, { armour: 100 }); G.act.gift('super', 1.5, 516.4, Math.PI / 2, '#e8662e'); G.act.gift('bike', -6.5, 516.6, Math.PI / 2 + 0.25); G.pets.join(); G.ui.help(`The whole island is yours. Planes wait at the airfield, boats at the jetties, games on the beach. ${G.ui.key('map')} opens the map: choose Explore for things to do.`, 13); }
function snapshot() { const P = G.player; return { free: G.free, done: G.story.done, best: G.story.best, stats: { ...G.stats }, play: Math.round(G.playTime), inv: P.inv, weapon: P.stow || P.weapon, armour: Math.round(P.armour), outfit: P.outfit, owned: [...P.owned], floats: G.pickups.saved, act: G.act.saved(), explore: G.explore.saved(), fun: G.play.saved(), pets: G.pets.saved(), hour: G.world.sky.hour }; }
function store() { if (!G.started) return true; const ok = Save.write(snapshot()); return ok; }
function restore(s) {
  const P = G.player; Object.assign(G.stats, s.stats); G.ui.cashV = G.stats.money; G.playTime = s.play || 0; P.inv = s.inv || P.inv; P.inv.fists ||= { clip: 0, ammo: 0 }; const now = (id) => (id === 'dress' ? 'hoodie' : id); P.owned = new Set((s.owned || ['jacket']).map(now)); if (s.outfit && now(s.outfit) !== P.outfit) P.wear(now(s.outfit)); P.weapon = P.inv[s.weapon] ? s.weapon : 'fists'; G.pickups.restore(s.floats); G.act.restore(s.act); G.explore.restore(s.explore); G.play.restore(s.fun); G.pets.restore(s.pets); G.world.sky.hour = s.hour ?? 9; G.free = !!s.free; G.story.restore(s.done || [], s.best || {}); if (G.free) G.story.free(); G.rules.put(poi.save.x, poi.save.z + 1, 0, { armour: s.armour || 0 }); G.act.gift(G.free ? 'super' : 'tow', poi.save.x + 9, poi.save.z + 8, -Math.PI / 2, G.free ? '#e8662e' : undefined); G.volcano.set({ now: true }); if (!G.free) G.story.next();
}

/* -------------------------------------------------------------------- pausing */

function pause(tab) { if (!G.started || G.menu || G.rules.busy) return; G.paused = true; G.input.unlock(); G.input.clear(); G.audio.quiet(true); G.audio.ui('select'); G.ui.show(false); menus.pause(tab); }
const hooks = {
  start: begin, saveLine, resume(from) { G.paused = false; if (from === 'pause') G.audio.quiet(false); G.input.clear(); if (G.started) G.input.lock(); stale = true; }, apply(k) { if (k === 'quality') quality(); else if (k === 'autoRes' || k === 'saver') { pace.fresh(true); resize(); } else G.audio.volume(); Save.saveSettings(); stale = true; }, save: store, quit() { store(); G.paused = false; G.audio.quiet(false); toTitle(); }, story: () => G.story.view(), progress: () => G.story.progress, replay(id) { this.resume('pause'); G.story.replay(id); }, abandon() { this.resume('pause'); G.story.giveUp(); }, skip() { this.resume('pause'); G.story.skipPart(); }, travel(id) { this.resume('pause'); G.explore.travel(id); },
};
let menus, touch;

/* -------------------------------------------------------------------- start-up */

async function boot() {
  let r; try { r = G.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'default' }); } catch { say('This browser could not start WebGL 2, which the game needs. Try a current Chrome, Edge, Firefox or Safari with hardware acceleration switched on.', 0); return; }
  Save.loadSettings(); if (App.tablet && G.settings.rev < 2) { G.settings.quality = App.android ? 'low' : 'medium'; G.settings.saver = true; G.settings.rev = 2; Save.saveSettings(); } // kind to a battery until told otherwise; once more for everybody since the light way of drawing came
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); if (pace.gone) return; pace.gone = true; store(); const Q = ['low', 'medium', 'high', 'ultra'], i = Q.indexOf(G.settings.quality); if (i > 0) G.settings.quality = Q[i - 1]; Save.saveSettings(); load.classList.remove('done'); document.body.append(load); say('This device ran short of memory. Starting again with simpler graphics. Your game is saved.', 0); setTimeout(() => location.reload(), i > 0 ? 1500 : 6000); });
  r.shadowMap.enabled = true; r.shadowMap.type = comparesDepth(r) ? THREE.PCFShadowMap : THREE.BasicShadowMap; r.info.autoReset = false; const scene = (G.scene = new THREE.Scene()), cam = (G.camera = new THREE.PerspectiveCamera(58, innerWidth / innerHeight, 0.25, 5200)); G.post = new Post(r);
  const T = (window.__times = []); let t0 = performance.now(), n = 0; const lap = async (label) => { const t = performance.now(); T.push([label, Math.round(t - t0)]); say(label, Math.min(1, n++ / 14) * 0.62); await breathe(); t0 = performance.now(); };
  await lap('Unlocking the yard'); await Promise.race([Promise.all(['900 60px "Big Shoulders"', '700 60px "Big Shoulders"', '600 20px "Barlow Semi Condensed"', '700 20px "Barlow Semi Condensed"'].map((f) => document.fonts.load(f))), new Promise((ok) => setTimeout(ok, 4000))]).catch(() => {});
  for (const s of buildWorld(scene)) await lap(s);
  await lap('Parking the cars'); G.input = new Input(canvas); G.fleet = new Fleet(scene); G.fleet.preload(); G.weapons = new Weapons(scene, G.world.staticMat); G.fx = new FX(scene, G.world.staticMat); G.cam = new Cam(cam);
  await lap('Waking the neighbours'); G.player = new Player(); G.peds = new Peds(); G.traffic = new Traffic(scene); G.police = new Police(scene); G.pickups = new Pickups(scene, G.world.staticMat); G.volcano = new Volcano(scene); G.audio = new Audio(); G.radio = new Radio(G.audio);
  await lap('Drawing the map'); const ui = $('#ui'); G.ui = new Hud(ui); G.rules = new Rules(); G.story = new Story({ save: store }); G.act = new Activities({ save: store }); G.stands = new Stands(); G.explore = new Explore({ save: store }); G.play = new Play({ save: store }); G.pets = new Pets({ save: store }); menus = G.menus = new Menus(ui, hooks); touch = G.touch = new Touch(ui); quality();
  await lap('Lighting the fuse'); await warm(); T.push(['shaders', Math.round(performance.now() - t0)]); await handover(); await pace.probe(); toTitle(); for (let i = 0; i < 3; i++) { step(1 / 60); draw(); await breathe(); } App.onChange = () => menus.fresh(); App.start();
  new ResizeObserver(() => { const c = G.camera, w = ui.clientWidth, h = ui.clientHeight; if (!w || !h) return; c.aspect = w / h; c.updateProjectionMatrix(); stale = true; bent = performance.now(); }).observe(ui); pace.onPark = (on) => { document.body.classList.toggle('nap', on && !G.started); G.audio.sleep(on); if (!on) requestAnimationFrame(tick); }; for (const e of ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown']) addEventListener(e, () => G.audio.start(), { passive: true, capture: true }); // a tablet lets sound begin only when the finger lifts
  for (const e of ['gesturestart', 'gesturechange', 'dblclick']) document.addEventListener(e, (q) => q.preventDefault(), { passive: false }); G.input.onUnlock = () => { if (G.started && !G.menu && !G.input.usingTouch) pause(G.story.active || G.free ? 'map' : 'story'); }; document.addEventListener('visibilitychange', () => { if (document.hidden) { if (G.started) { store(); pause(); } G.audio.sleep(true); } else { G.audio.sleep(false); pace.fresh(); } }); addEventListener('pagehide', store);
  T.push(['ready', Math.round(performance.now() - t0)]); pace.awake = performance.now(); say('', 1); load.classList.add('done'); setTimeout(() => load.remove(), 900); window.__ready = true; if (!location.search.includes('manual')) requestAnimationFrame(tick);
}
/** A hosted page may be reloaded under the player: pass the progress on, in case this browser refuses to store it. */
const handover = () => new Promise((ok) => {
  const h = window.claude?.hot, take = (d) => { try { if (d?.save && !Save.read()) Save.write(d.save); } catch { /* a fresh start, then */ } ok(); }; if (!h) return ok();
  try { h.snapshot?.(() => { const save = G.started ? snapshot() : Save.read(); return save ? { save } : {}; }); if (h.ready) { h.ready(take); setTimeout(ok, 1500); } else take(h.data); } catch { ok(); }
});
/** Draw everything once behind the loading screen, so no shader has to compile mid-chase. */
async function warm() {
  const back = [], S = G.scene, R = G.renderer, c = G.camera; S.traverse((o) => { if (!o.isMesh || (o.visible && o.count !== 0)) return; back.push([o, o.visible, o.count]); o.visible = true; if (o.isInstancedMesh && !o.count) o.count = 1; }); c.position.set(60, 30, 560); c.lookAt(0, 0, 200); c.updateMatrixWorld(); G.world.sky.update(0.016, R);
  try { // the graphics driver can translate many shaders side by side, and the bar keeps moving meanwhile
    R.setRenderTarget(G.post.rt); let done = false; const end = () => { done = true; }; R.compileAsync(S, c).then(end, end); R.setRenderTarget(null); const L = [...R.info.programs], t = performance.now(); while (!done && performance.now() - t < 40000) { say('Lighting the fuse', 0.62 + 0.3 * (L.filter((q) => q.isReady()).length / L.length)); await new Promise((ok) => setTimeout(ok, 50)); }
  } catch (e) { console.warn(e); }
  say('Lighting the fuse', 0.94); await breathe(); try { G.post.render(S, c); if (R.shadowMap.type !== THREE.PCFShadowMap) G.world.sky.shade(G.world.sky.sun.shadow.mapSize.x, true); /* three.js has just swapped in its own */ } catch (e) { console.warn(e); } for (const [o, v, n] of back) { o.visible = v; if (o.isInstancedMesh) o.count = n; }
}
window.__sf = { G, THREE, bus, poi, roads, city, layout, colliders, terrain, driving, STATIONS, Save, begin, frame, step, draw, pause, snapshot, get menus() { return menus; }, pace, get auto() { return [pace.k, pace.avg]; },
  look(p, q, h) { G.cam.shot = null; G.camera.position.set(...p); G.camera.lookAt(...q); G.camera.updateMatrixWorld(true); if (h !== undefined) G.world.sky.hour = h; },
  /** Advance n seconds without waiting for the clock, drawing only the last few frames. */
  run(sec, dt = 1 / 60, each) { const n = Math.max(1, Math.round(sec / dt)); for (let i = 0; i < n; i++) { const live = frame(dt); each?.(i * dt); if (i > n - 4 && live) draw(); } } };
boot().catch((e) => { console.error(e); say('Something went wrong while loading. Reload the page to try again.', 0); });
