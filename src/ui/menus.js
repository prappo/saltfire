import { named } from './icons.js';
import { G, bus } from '../core/ctx.js';
import { clamp, damp, money } from '../core/util.js';
import { HALF, blocks } from '../world/layout.js';
import { districtAt } from '../world/layout.js';
import { poi } from '../world/city.js';
import { glyph } from './chart.js';
import { el, esc } from './hud.js';
import { SIGHTS } from '../game/explore.js';
import { HATS } from '../entities/hats.js';
import { App } from '../core/app.js';
import CREDITS from '../assets/sounds/credits.json';

export const LOGO = `<div class="logo"><span>SALT</span><span>FIRE</span><div class="hot"><span>SALT</span><span>FIRE</span></div></div>`;
const k = (...a) => a.map((x) => `<kbd>${x}</kbd>`).join('');
const KEYS = [
  ['On foot', [['Walk', k('W', 'A', 'S', 'D')], ['Run', k('Shift')], ['Jump or climb', k('Space')], ['Sneak', k('C')], ['Get in a vehicle', k('F')], ['Interact', k('E')], ['Aim and fire', 'Right and left mouse'], ['Punch or swing', k('X')], ['Reload', k('R')], ['Weapon wheel', `Hold ${k('Tab')}`], ['Quick weapon', k('1', '8') + ' or scroll']]],
  ['Driving', [['Steer', k('W', 'A', 'S', 'D')], ['Handbrake', k('Space')], ['Horn', k('E')], ['Radio', k('Q')], ['Camera', k('V')], ['Look behind', k('C')], ['Lights or siren', k('H')], ['Tow hook', k('G')], ['Get out', k('F')]]],
  ['Flying', [['Take off', `Hold ${k('W')}`], ['Climb', k('Space')], ['Go down', k('Shift')], ['Turn', k('A', 'D')], ['Slow down and land', k('S')], ['Coloured smoke', k('H')], ['Jump out and glide', k('F')]]],
  ['Glider', [['Open it', k('Space') + ' in the air'], ['Steer', k('A', 'D')], ['Dive, float', k('W', 'S')], ['Let go', k('Space')]]],
  ['In the air in a car', [['Flips', k('W', 'S')], ['Spins', k('A', 'D')], ['Barrel roll', k('Space') + ' and ' + k('A', 'D')]]],
  ['Fun and animals', [['Open a chest, stroke a pet', k('E')], ['Sit down on a ride', k('E')], ['Jump off a ride', k('Space')], ['Leave a ride', k('F')], ['Swing or slide faster', k('W')]]],
  ['Anywhere', [['Map and postcards', k('M')], ['Look around', 'Mouse or arrow keys'], ['Pause', k('Esc')], ['Wider radar', k('Z')], ['Skip a scene', k('T')], ['Photo without the display', k('F2')]]],
  ['Gamepad', [['Move, look', 'Sticks'], ['Run, sneak', 'A, press left stick'], ['Jump or handbrake', 'X'], ['Get in or out', 'Y'], ['Aim and fire', 'Left and right trigger'], ['Throttle, brake', 'Right and left trigger'], ['Climb, go down', 'X, A'], ['Open the glider', 'X in the air'], ['Interact', 'Right bumper'], ['Horn', 'B'], ['Drive-by', 'Both bumpers'], ['Weapon wheel', 'Hold left bumper'], ['Map, lights', 'D-pad up, down'], ['Radio, tow hook', 'D-pad left, right']]],
];

const TOUCH = [
  ['Touch screen', [['Walk, steer or fly', 'Left stick'], ['Run', 'Stick all the way up'], ['Look around', 'Drag on the right side'], ['Do what a message says', 'Tap the message'], ['Map', 'Tap the radar'], ['Skip a scene', 'Tap anywhere']]],
  ['On foot', [['Jump or climb', 'Jump'], ['Glide', 'Jump, in the air'], ['Get in a vehicle', 'Get in'], ['Open a chest, stroke a pet', 'Use'], ['Sit down on a ride', 'Use'], ['Sneak', 'Creep'], ['Next weapon', 'Weapon']]],
  ['Driving and boats', [['Go, stop', 'Gas, Brake'], ['Slide round a corner', 'Drift'], ['Other views', 'Camera'], ['Leave the vehicle', 'Get out']]],
  ['Flying', [['Take off', 'Stick up'], ['Climb, go down', 'Climb, Sink'], ['Turn', 'Stick left or right'], ['Slow down and land', 'Stick down'], ['Coloured smoke', 'Smoke'], ['Jump out and glide', 'Get out']]],
  ['Glider', [['Steer', 'Stick left or right'], ['Dive, float', 'Stick up or down'], ['Let go', 'Let go']]],
];

/** Title screen, pause screens and shop counters. Everything works with keys, pad, mouse or touch. */
export class Menus {
  constructor(root, hooks) {
    this.hooks = hooks; this.open = null; this.tab = 'map'; this.t = 0; this.mv = { x: 0, z: 200, s: 0.62 }; this.root = root;
    root.insertAdjacentHTML('beforeend', '<svg width="0" height="0" style="position:absolute"><clipPath id="tide" clipPathUnits="objectBoundingBox"><path d="M0 1H1V.55H0z"/></clipPath></svg>'); this.tide = root.querySelector('#tide path');
    this.titleE = el('div', 'menu', '', root); this.titleE.id = 'title'; this.pauseE = el('div', 'menu', '', root); this.pauseE.id = 'pause'; this.shopE = el('div', 'menu', '', root); this.shopE.id = 'shop'; this.askE = el('div', 'menu', '', root); this.askE.id = 'choice';
    for (const m of [this.titleE, this.pauseE, this.shopE, this.askE]) { m.addEventListener('mouseover', (e) => { const b = e.target.closest('button'); if (b && b !== document.activeElement && !b.disabled && !b.classList.contains('tab')) b.focus({ preventScroll: true }); }); m.addEventListener('focusin', () => { if (this.t > 0.15) G.audio?.ui('hover'); }); }
  }
  get on() { return !!this.open; }
  show(m) { for (const e of [this.titleE, this.pauseE, this.shopE, this.askE]) e.classList.toggle('on', e === m); this.t = 0; }
  hide() { this.open = null; G.menu = false; this.root.classList.remove('shopping'); this.show(null); document.activeElement?.blur?.(); }

  /* ---------------------------------------------------------------- title */

  title(save) {
    this.open = 'title'; G.menu = true; const b = (id, t, s = '') => `<button class="btn" data-a="${id}">${t}${s ? `<small>${s}</small>` : ''}</button>`;
    this.titleE.innerHTML = `<div class="in sh">${LOGO}<p class="line">Port Cinder. One tow truck, one volcano, and a whole island to explore.</p>${save ? b('continue', 'Continue', save) : ''}${b('new', save ? 'New story' : 'Start the story')}${b('free', 'Free roam', 'No missions, everything unlocked')}${b('settings', 'Settings')}${b('keys', 'Controls')}${App.installed ? '' : b('app', 'Save as an app', 'Play without the internet')}<p class="foot">${this.foot()}</p></div>`;
    this.titleE.onclick = (e) => { const a = e.target.closest('[data-a]')?.dataset.a; if (!a) return; G.audio?.start(); G.audio?.ui('select'); if (a === 'settings' || a === 'keys' || a === 'app') return this.pause(a === 'keys' ? 'controls' : a, true); this.hooks.start(a); }; this.show(this.titleE); this.titleE.querySelector('.btn').focus({ preventScroll: true });
  }

  foot() { return `${App.installed && App.state ? App.state : App.tablet ? 'Tap to play. Headphones help.' : 'Click to play. Headphones help.'} An original game: every name, place and song here is made up.`; }
  /** The copy on this device is ready, or a browser offers its install button: say so where it shows. */
  fresh() { if (this.open === 'title') { const f = this.titleE.querySelector('.foot'); if (f) f.textContent = this.foot(); } else if (this.open === 'pause' && this.tab === 'app') this.view('app'); }

  /* ---------------------------------------------------------------- pause */

  pause(tab = this.last, fromTitle = false) {
    this.open = 'pause'; this.back = fromTitle; G.menu = true; const T = fromTitle ? [['settings', 'Settings'], ['controls', 'Controls'], ['app', 'Save as an app'], ['thanks', 'Sounds']] : [['map', 'Map'], ['explore', 'Explore'], ['story', 'Story'], ['record', 'Record'], ['settings', 'Settings'], ['controls', 'Controls']]; this.tabs = T.map((t) => t[0]);
    this.pauseE.innerHTML = `<div class="top"><button class="tab" data-a="close">${fromTitle ? 'Back' : 'Resume'}</button>${T.map(([i, n]) => `<button class="tab" data-t="${i}">${n}</button>`).join('')}</div><div class="body"></div><div class="hint"></div>`;
    this.pauseE.onclick = (e) => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.a === 'close') this.close(); else if (b.dataset.t) { G.audio?.ui('click'); this.view(b.dataset.t); } else if (b.dataset.a) this.act(b.dataset.a, b); }; this.show(this.pauseE); this.view(this.tabs.includes(tab) ? tab : this.tabs[0]);
  }
  close() { G.audio?.ui('back'); if (this.back) { this.back = false; this.title(this.hooks.saveLine()); return; } const was = this.open; this.hide(); this.hooks.resume(was); }
  view(tab) {
    this.tab = tab; if (!this.back) this.last = tab; const B = this.pauseE.querySelector('.body'), H = this.pauseE.querySelector('.hint'); for (const t of this.pauseE.querySelectorAll('.tab')) t.classList.toggle('on', t.dataset.t === tab); B.innerHTML = ''; H.textContent = ''; this.mapE = null; B.scrollTop = 0;
    if (tab === 'map') this.mapView(B, H); else if (tab === 'explore') this.explore(B, H); else if (tab === 'story') this.story(B); else if (tab === 'record') this.record(B); else if (tab === 'settings') this.settings(B); else if (tab === 'app') this.app(B); else if (tab === 'thanks') this.thanks(B); else B.append(this.keys());
    const f = B.querySelector('button:not([disabled]), input'); if (f) f.focus({ preventScroll: true }); else this.pauseE.querySelector('.tab.on')?.focus({ preventScroll: true });
  }

  mapView(B, H) {
    this.drawn = this.nm = null; const w = (this.mapE = el('div', 'chart', '<canvas></canvas><div class="nm sh"></div>', B)), c = w.querySelector('canvas'), P = G.player; this.mv.x = P.x; this.mv.z = P.z; this.mv.s = Math.max(this.mv.s, 0.5); const pts = new Map(); let moved = 0, d0 = 0; const size = () => this.mv.s * (Math.max(c.clientWidth, c.clientHeight) / 1200), at = (e) => { const r = c.getBoundingClientRect(), s = size(); return [this.mv.x + (e.clientX - r.left - r.width / 2) / s, this.mv.z + (e.clientY - r.top - r.height / 2) / s]; };
    c.onpointerdown = (e) => { c.setPointerCapture(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]); moved = 0; }; c.onpointermove = (e) => { this.hover = at(e); const q = pts.get(e.pointerId); if (!q) return; const s = size(); if (pts.size > 1) { const [a, b] = [...pts.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (d0) this.zoom(d / d0); d0 = d; moved = 99; } else { const dx = e.clientX - q[0], dy = e.clientY - q[1]; moved += Math.abs(dx) + Math.abs(dy); this.mv.x -= dx / s; this.mv.z -= dy / s; } pts.set(e.pointerId, [e.clientX, e.clientY]); };
    c.onpointerup = (e) => { pts.delete(e.pointerId); d0 = 0; if (moved < 6) this.tap(...at(e), size()); }; c.onpointerleave = () => { this.hover = null; }; c.onwheel = (e) => { e.preventDefault(); this.zoom(e.deltaY < 0 ? 1.16 : 1 / 1.16); };
    const key = el('div', 'key', '', w); for (const [g, n, col] of [['goal', 'Current job', '#ffc24a'], ['letter', 'Story contact', '#ffc24a'], ['home', 'Safehouse', '#8fe3d2'], ['gun', 'Boom & Bait', '#f4eddc'], ['shirt', 'Clothes', '#f4eddc'], ['spray', 'Second Coat resprays', '#f4eddc'], ['food', 'Magma Noodle', '#f4eddc'], ['flag', 'Street race', '#ff9a6b'], ['cross', 'Hospital', '#f4eddc'], ['star', 'Constabulary', '#8db8ff'], ['pin', 'Your marker', '#c9a0ff'], ['what', 'Something to find', '#ffe9a8'], ['sight', 'Place you found', '#8fe3d2'], ['plane', 'Things that fly', '#9fd8ff'], ['boat', 'Boats', '#9fd8ff'], ['wheel', 'Fun on wheels', '#9fd8ff'], ['paw', 'Lost cat', '#ffb3c9']]) { const s = el('span', '', '<canvas width="48" height="48"></canvas>' + esc(n), key); glyph(s.firstChild.getContext('2d'), g, 24, g === 'pin' ? 28 : 24, 13, col); } this.pickE = el('div', 'pickd', '', w); this.picked = null;
    H.innerHTML = G.input.usingPad ? 'Left stick moves the map, triggers zoom, A sets a marker' : G.input.usingTouch ? 'Tap to set a marker, or tap a star to go there. Drag to move, pinch to zoom.' : `Click to set a marker, or click a star to go there. Drag or ${k('W', 'A', 'S', 'D')} to move, scroll to zoom.`;
  }
  /** A tap on the map: stars of places already found open a postcard, anywhere else gets a marker. */
  tap(x, z, s) {
    const X = G.explore, hit = SIGHTS.find((q) => X.seen[q.id] && Math.hypot(q.x - x, q.z - z) * s < 15); if (!hit) { this.picked = null; this.pickE.classList.remove('on'); G.ui.waypoint(x, z); return; } if (this.picked === hit && G.input.usingPad) { this.pickE.querySelector('button')?.click(); return; }
    this.picked = hit; const img = X.cards[hit.id], why = X.stuck(); this.pickE.innerHTML = `${img ? `<img alt="" src="${img}">` : ''}<b>${esc(hit.name)}</b><p>${esc(why || hit.fact)}</p>${why ? '' : `<button data-a="travel" data-p="${hit.id}">Go there now</button>`}<button data-a="mark" data-p="${hit.id}">Marker</button>`; this.pickE.classList.add('on'); G.audio?.ui('select');
  }
  zoom(f) { this.mv.s = clamp(this.mv.s * f, 0.36, 4.2); }
  drawMap(dt) {
    const w = this.mapE, c = w.querySelector('canvas'), I = G.input, dpr = Math.min(2, devicePixelRatio || 1), W = c.clientWidth, H = c.clientHeight; if (!W) return; if (c.width !== Math.round(W * dpr)) { c.width = Math.round(W * dpr); c.height = Math.round(H * dpr); } const v = 520 / this.mv.s * dt; this.mv.x = clamp(this.mv.x + (I.moveX + (I.down('lookRight') - I.down('lookLeft'))) * v, -HALF, HALF); this.mv.z = clamp(this.mv.z - (I.moveY + (I.down('lookUp') - I.down('lookDown'))) * v, -HALF, HALF); if (I.usingPad) this.zoom(1 + (I.pad.rt - I.pad.lt) * dt * 1.6); this.sm ||= { ...this.mv }; for (const q of ['x', 'z', 's']) { const n = damp(this.sm[q], this.mv[q], 16, dt); this.sm[q] = Math.abs(n - this.mv[q]) < (q === 's' ? 0.001 : 0.1) ? this.mv[q] : n; }
    const free = I.usingPad || !this.hover, h = this.hover || [this.sm.x, this.sm.z], n = Math.abs(h[0]) < HALF && Math.abs(h[1]) < HALF ? districtAt(...h) : ''; if (n !== this.nm) w.querySelector('.nm').textContent = this.nm = n; if (I.pressed('confirm') && free) this.tap(this.mv.x, this.mv.z, this.mv.s * (W / 1200));
    // the world stands still behind the menu: draw again only when something on the map has changed
    const P = G.player, ui = G.ui; if (ui.pathT <= 0) ui.guide(0); const is = [this.sm.x, this.sm.z, this.sm.s, c.width, c.height, ui.way?.x, ui.way?.z, ui.path?.length, ui.blips.size, free].join(); if (is === this.drawn) return; this.drawn = is;
    const x = c.getContext('2d'), s = this.sm.s * (Math.max(c.width, c.height) / 1200); x.setTransform(1, 0, 0, 1, 0, 0); x.fillStyle = '#0a1820'; x.fillRect(0, 0, c.width, c.height); ui.chart.paint(x, { w: c.width, h: c.height, cx: this.sm.x, cz: this.sm.z, s, route: ui.path, routeCol: ui.pathCol }); const at = (X, Z) => [c.width / 2 + (X - this.sm.x) * s, c.height / 2 + (Z - this.sm.z) * s], r = 9 * dpr;
    // names
    x.textAlign = 'center'; x.textBaseline = 'middle'; x.lineJoin = 'round'; for (const [n, X, Z] of PLACES) { const [a, b] = at(X, Z), z = clamp(15 * Math.sqrt(this.sm.s) * 1.25, 12, 30) * dpr; if (a < -200 || a > c.width + 200) continue; x.font = `900 ${z}px "Big Shoulders"`; x.lineWidth = z * 0.3; x.strokeStyle = 'rgba(7,16,19,.8)'; x.strokeText(n, a, b); x.fillStyle = 'rgba(244,237,220,.8)'; x.fillText(n, a, b); }
    for (const [g, id, col] of FIXED) { const p = poi[id]; if (p) glyph(x, g, ...at(p.x, p.z), r, col); } for (const b of ui.blips.values()) { const p = b.ref ? b.ref.p || b.ref.pos : b; if (b.quiet) continue; glyph(x, b.kind || 'goal', ...at(p.x, p.z), r * (b.route ? 1.15 : 1), b.col || '#ffc24a', b.a); } if (ui.way) glyph(x, 'pin', ...at(ui.way.x, ui.way.z), r * 1.2, '#c9a0ff'); glyph(x, 'me', ...at(P.x, P.z), r * 1.15, '', Math.PI - (P.veh ? P.veh.yaw : P.yaw));
    if (free) { x.strokeStyle = 'rgba(244,237,220,.85)'; x.lineWidth = 1.6 * dpr; const a = c.width / 2, b = c.height / 2, q = 9 * dpr; x.beginPath(); x.moveTo(a - q, b); x.lineTo(a + q, b); x.moveTo(a, b - q); x.lineTo(a, b + q); x.stroke(); }
  }

  /* ---------------------------------------------------------------- the album */

  explore(B, H) {
    const X = G.explore, K = G.pets, F = G.play.list, why = X.stuck(), parts = [['places', 'Postcards', `${X.places} of ${SIGHTS.length}`], ['fun', 'Things to do', `${F.reduce((n, f) => n + (f.best ? 1 : 0), 0)} of ${F.length}`], ['chests', 'Treasure', `${X.found} of ${X.chests.length}`], ['hats', 'Hats', `${X.hats.size} of ${Object.keys(HATS).length}`]]; if (K) parts.push(['cats', 'Lost cats', `${K.found} of ${K.cats.length}`], ['dog', 'Biscuit', K.on ? 'with you' : 'at home']); if (!parts.some((q) => q[0] === this.part)) this.part = 'places'; const at = this.part;
    el('div', 'chips', parts.map(([i, n, v]) => `<button data-a="part" data-p="${i}"${i === at ? ' class="on"' : ''}>${n}<b>${v}</b></button>`).join(''), B); const put = (box, cls, a, id, html) => { const b = el('button', cls, html, box); b.dataset.a = a; b.dataset.p = id; return b; }, pic = (key, alt) => (X.cards[key] ? `<img alt="" src="${X.cards[key]}">` : `<div class="pic">${alt}</div>`);
    if (at === 'places') { H.innerHTML = why ? `${why}, then you can travel by postcard.` : 'Pick a postcard to go there at once. Pick a question mark to put it on your map.'; const L = el('div', 'album', '', B); for (const s of [...SIGHTS].sort((p, q) => (X.seen[q.id] ? 1 : 0) - (X.seen[p.id] ? 1 : 0))) X.seen[s.id] ? put(L, '', 'travel', s.id, `${pic(s.id, '&#9733;')}<b>${esc(s.name)}</b><span>${esc(s.fact)}</span>`) : put(L, 'un', 'find', s.id, `<div class="pic">?</div><b>Not found yet</b><span>${esc(s.hint)}</span>`); }
    else if (at === 'fun') { H.innerHTML = 'Pick one and it goes on your map. Try them all for a big bonus.'; const L = el('div', 'riddles', '', B); for (const f of F) put(L, f.best ? 'got' : '', 'play', f.id, `<b>${esc(f.name)}</b>${f.about}${f.best ? `<i>${esc(f.best)}</i>` : ''}`); }
    else if (at === 'chests') { H.innerHTML = 'Each chest has a riddle. Stuck? Pick one and it goes on your map.'; const L = el('div', 'riddles', '', B); for (const c of X.chests) { const [hat, n] = c.prize; put(L, c.got ? 'got' : '', c.got ? '' : 'dig', c.id, `<b>${c.got ? esc(hat ? HATS[hat].name : money(n) + ' in gold') : 'A chest, somewhere'}</b>${esc(c.hint)}.`); } }
    else if (at === 'hats') { H.innerHTML = 'Pick a hat to wear it. Pick it again to take it off.'; const L = el('div', 'album small', '', B); for (const id in HATS) X.hats.has(id) ? put(L, X.hat === id ? 'worn' : '', 'hat', id, `${pic('hat:' + id, '')}<b>${esc(HATS[id].name)}</b><span>${X.hat === id ? 'Wearing it' : 'Put it on'}</span>`) : put(L, 'un', '', id, '<div class="pic">?</div><b>A secret hat</b><span>Waiting in a chest</span>'); }
    else if (at === 'cats') { H.innerHTML = 'The tremors frightened them away. Walk up slowly. Biscuit can smell where they are.'; const L = el('div', 'album small', '', B); for (const c of K.cats) c.found ? put(L, '', '', c.id, `${pic('cat:' + c.id, '')}<b>${esc(c.name)}</b><span>${esc(c.about)} Home at the yard.</span>`) : put(L, 'un', 'cat', c.id, `<div class="pic">?</div><b>${esc(c.name)}</b><span>${esc(c.hint)}</span>`); }
    else if (at === 'dog') { const w = el('div', 'cols', `<div><h2>Biscuit</h2><p>${K.on ? 'Biscuit is with you: on foot, in the passenger seat, on the boat. Not underwater. Biscuit has opinions about underwater.' : 'Biscuit is asleep in the kennel, by the cat yard behind the office.'}</p><p>Walk up and press ${G.ui.key('use')} for a good scratch behind the ears. Biscuit then leads the way to something you have not found yet.</p><button class="btn" data-a="dog">${K.on ? 'Send Biscuit home' : 'Whistle for Biscuit'}</button></div>${X.cards.dog ? `<div class="photo"><img alt="Kai and Biscuit" src="${X.cards.dog}"></div>` : ''}`, B); void w; H.textContent = ''; }
  }
  /** Put something on the map and look at it there. */
  aim(q) { G.ui.way = { x: q.x, z: q.z }; G.ui.pathT = 0; G.audio?.ui('select'); this.view('map'); this.mv.x = q.x; this.mv.z = q.z; this.sm = null; }

  story(B) {
    const S = this.hooks.story(), w = el('div', 'cols', '<div></div><div></div>', B), show = (m) => { w.children[1].innerHTML = m ? `<h2>${esc(m.name)}</h2><p>${esc(m.state === 'todo' ? 'Something is coming. Finish what is in front of you first.' : m.about)}</p>${m.state === 'done' ? `<p>Best time ${m.best}. Paid ${money(m.pay)}.</p><button class="btn" data-a="replay" data-m="${m.id}">Play it again</button>` : m.state === 'now' ? `<p>${S.now || 'Follow the marker on the map to begin.'}</p>${S.active ? '<button class="btn" data-a="skip">Skip this part</button><button class="btn" data-a="abandon">Give up this job</button>' : ''}` : ''}` : `<h2>Free roam</h2><p>No story here: every weapon is in your pockets and every road is open. Fly a plane, take a speedboat round the island, hunt for treasure, or just see what is over the next hill.</p>`; };
    for (const m of S.list) { const b = el('button', 'btn', `${esc(m.state === 'todo' ? 'Not yet' : m.name)}<small>${m.state === 'done' ? 'Done' : m.state === 'now' ? 'Now' : ''}</small>`, w.children[0]); b.style.cssText = `font-size:1.8rem!important;${m.state === 'todo' ? 'opacity:.4' : ''}`; b.onfocus = b.onmouseenter = () => show(m); } show(S.list.find((m) => m.state === 'now') || S.list[S.list.length - 1]);
  }
  record(B) {
    const s = G.stats, t = G.playTime || 0, hm = `${Math.floor(t / 3600)}h ${Math.floor((t % 3600) / 60)}m`, w = el('div', 'cols', '', B), rows = (h, a) => `<div><h2>${h}</h2><dl>${a.map(([n, v]) => `<dt>${n}</dt><dd>${v}</dd>`).join('')}</dl></div>`; w.style.gridTemplateColumns = 'repeat(auto-fit, minmax(17rem, 24rem))';
    w.innerHTML = rows('Kai Quill', [['Money', money(s.money)], ['Time in Port Cinder', hm], ['Story finished', this.hooks.progress() + '%'], ['Wiped out', s.wiped], ['Nicked', s.busted]]) + rows('Driving', [['Distance', (s.distance / 1000).toFixed(1) + ' km'], ['Top speed', Math.round(s.topSpeed * 3.6) + ' km/h'], ['Vehicles taken', s.carsStolen], ['Best jump', (s.bestJump || 0).toFixed(0) + ' m'], ['Stunt jumps landed', `${s.jumps} of ${G.act?.jumps?.length ?? 0}`], ['Flips and rolls', s.tricks || 0], ['Old cars flattened', s.crushed || 0]]) + rows('Around the island', [['Places found', `${G.explore.places} of ${SIGHTS.length}`], ['Treasure chests', `${G.explore.found} of ${G.explore.chests.length}`], ['Cats brought home', G.pets ? `${G.pets.found} of ${G.pets.cats.length}` : 0], ['Glass floats', `${s.floats} of ${G.pickups?.total ?? 30}`], ['Races won', s.races || 0], ['Taxi fares', s.fares || 0], ['Recoveries', s.tows || 0], ['Resprays', s.sprays || 0], ['Worst heat', s.maxHeat || 0], ['People knocked down', s.kills]]);
  }
  settings(B) {
    const S = G.settings, w = el('div', 'cols', '', B), box = el('div', 'set', '', w), opt = (label, key, list) => { el('label', '', label, box); const o = el('div', 'opts', '', box); for (const [v, n] of list) { const b = el('button', S[key] === v ? 'on' : '', n, o); b.onclick = () => { S[key] = v; for (const c of o.children) c.classList.toggle('on', c === b); G.audio?.ui('click'); this.hooks.apply(key); }; } }, range = (label, key, a, z, st) => { const l = el('label', '', label, box), i = el('input', '', undefined, box); i.type = 'range'; i.min = a; i.max = z; i.step = st; i.value = S[key]; i.id = 's-' + key; l.htmlFor = i.id; i.oninput = () => { S[key] = +i.value; this.hooks.apply(key); }; }; w.style.gridTemplateColumns = 'minmax(0, 46rem)'; const yn = [[true, 'On'], [false, 'Off']];
    opt('Graphics', 'quality', [['low', 'Low'], ['medium', 'Medium'], ['high', 'High'], ['ultra', 'Ultra']]); opt('Pictures a second', 'saver', [[true, '30, longest battery'], [false, '60, extra smooth']]); opt('Keep it smooth automatically', 'autoRes', yn); opt('Difficulty', 'gentle', [[true, 'Easy'], [false, 'Standard']]); range('Sound', 'volume', 0, 1, 0.02); range('Music and radio', 'music', 0, 1, 0.02); opt('Chase music', 'noScore', [[false, 'On'], [true, 'Radio only']]); range('Look speed', 'sens', 0.3, 2.5, 0.05); opt('Invert look', 'invertY', yn); opt('Camera shake', 'shake', yn);
    if (!this.back) { const d = el('div', '', '', w); d.style.marginTop = '1.2rem'; d.innerHTML = `<button class="btn" data-a="save">Save now</button><button class="btn" data-a="quit">Save and leave for the title screen</button>`; }
  }
  /** How to keep the game on this device, and whether it is there already. */
  app(B) {
    const s = App.state, S = App.steps(), w = el('div', 'app', `<h2>${App.installed ? 'Saltfire on this device' : 'Save Saltfire as an app'}</h2>${App.offer ? '<button class="btn" data-a="install">Install now</button>' : ''}${S.length > 1 && !App.installed && !App.framed && location.protocol !== 'file:' ? `<ol>${S.map((t) => `<li>${esc(t)}</li>`).join('')}</ol><p>Do this before you start a story: the app keeps its own saved game.</p>` : S.map((t) => `<p>${esc(t)}</p>`).join('')}${s ? `<p class="state${App.ready ? ' ok' : ''}">${esc(s)}</p>` : ''}`, B); void w;
  }
  /** Whose recordings these are. Names only, no links: children should not end up on the web from here. CREDITS.md has the links. */
  thanks(B) {
    el('div', 'app thanks', `<h2>Real sounds</h2><p>The engines, animals, waves, weather and footsteps are recordings of the real thing. Thank you to everyone who shared theirs!</p><dl>${CREDITS.map((c) => `<div><dt>${esc(c.by)}</dt><dd>${c.of.map(esc).join(', ')}<small>${c.lic}</small></dd></div>`).join('')}</dl>`
      + `<p class="fine">Each recording was cut, cleaned and looped to fit the game. They can be found by name on commons.wikimedia.org, and those of the NPS, the U.S. National Park Service, on nps.gov. CC BY 4.0 is at creativecommons.org/licenses/by/4.0 and CC BY 3.0 at creativecommons.org/licenses/by/3.0. The music and the voices were made for this game. It is drawn with three.js, © three.js authors.</p>`, B);
  }
  keys() { const w = el('div', 'keys'); for (const [h, r] of G.input.usingTouch ? [...TOUCH, KEYS[KEYS.length - 1]] : KEYS) el('div', '', `<h2>${h}</h2>${r.map(([a, b]) => `<span>${a}</span><span>${G.input.usingTouch ? named(b) : b}</span>`).join('')}`, w); return w; }
  act(a, b) {
    const X = G.explore, p = b.dataset.p, again = (sel) => { this.view('explore'); this.pauseE.querySelector(sel)?.focus({ preventScroll: true }); };
    if (a === 'part') { this.part = p; G.audio?.ui('click'); again('.chips .on'); } else if (a === 'travel') { const why = X.stuck(); if (why) { G.audio?.ui('fail'); this.pauseE.querySelector('.hint').textContent = why + ', then you can travel by postcard.'; return; } this.hide(); this.hooks.travel(p); } else if (a === 'find' || a === 'mark') this.aim(SIGHTS.find((s) => s.id === p)); else if (a === 'dig') this.aim(X.chests.find((c) => c.id === p)); else if (a === 'play') this.aim(G.play.list.find((c) => c.id === p)); else if (a === 'cat') this.aim(G.pets.cats.find((c) => c.id === p)); else if (a === 'hat') { X.wear(p); again(`.album [data-p="${p}"]`); } else if (a === 'dog') { G.pets.toggle(); again('.cols .btn'); }
    if (a === 'install') { App.install(); return; }
    if (a === 'save') { this.hooks.save(); b.textContent = 'Saved'; G.audio?.ui('check'); } else if (a === 'quit') { this.hide(); this.hooks.quit(); } else if (a === 'replay') { this.hide(); this.hooks.replay(b.dataset.m); } else if (a === 'abandon') { this.hide(); this.hooks.abandon(); } else if (a === 'skip') { this.hide(); this.hooks.skip(); }
  }

  /* ---------------------------------------------------------------- shops */

  /** { name, line, items: () => [{ name, sub, price, no, buy(), peek() }], done() } */
  shop(def) { this.open = 'shop'; this.def = def; G.menu = true; this.root.classList.add('shopping'); this.shopE.innerHTML = `<div class="in sh"><h1>${esc(def.name)}</h1><p class="line">${esc(def.line)}</p><div class="list"></div><div class="purse2"></div></div>`; this.shopE.onclick = (e) => { const b = e.target.closest('[data-i]'); if (!b) return; const i = +b.dataset.i; if (i < 0) return this.leave(); const it = this.items[i]; if (it.no || it.price > G.stats.money) { G.audio?.ui('fail'); return; } if (it.price) bus.emit('cash', { n: -it.price, why: 'shop' }); G.audio?.ui(it.price ? 'cash' : 'select'); it.buy(); if (this.open === 'shop') this.fill(i); }; this.show(this.shopE); this.fill(0); }
  fill(at) { const L = this.shopE.querySelector('.list'); this.items = this.def.items(); L.innerHTML = this.items.map((it, i) => `<button class="row${it.no || it.price > G.stats.money ? ' no' : ''}" data-i="${i}"><span><b>${esc(it.name)}</b>${it.sub ? `<i>${esc(it.sub)}</i>` : ''}</span><u>${it.no || (it.price ? money(it.price) : 'Free')}</u></button>`).join('') + '<button class="row" data-i="-1"><span><b>Leave</b></span></button>'; this.shopE.querySelector('.purse2').textContent = money(G.stats.money) + ' in your pocket'; for (const b of L.children) b.onfocus = () => this.items[+b.dataset.i]?.peek?.(); L.children[clamp(at, 0, L.children.length - 1)].focus({ preventScroll: true }); }
  leave() { const d = this.def; this.hide(); d.done?.(); this.hooks.resume('shop'); }

  /** A question on a dark screen: { title, line, items: [[label, act, small]] }. */
  choice(def) { this.open = 'choice'; G.menu = true; G.input.unlock(); const L = def.items; this.askE.innerHTML = `<div class="in sh"><h1>${esc(def.title)}</h1><p class="line">${esc(def.line || '')}</p>${L.map(([t, , s], i) => `<button class="btn" data-i="${i}">${esc(t)}${s ? `<small>${esc(s)}</small>` : ''}</button>`).join('')}</div>`; this.askE.onclick = (e) => { const b = e.target.closest('[data-i]'); if (!b || this.open !== 'choice') return; G.audio?.ui('select'); this.hide(); this.hooks.resume('choice'); L[+b.dataset.i][1](); }; this.show(this.askE); this.askE.querySelector('.btn').focus({ preventScroll: true }); }

  /* ---------------------------------------------------------------- frame */

  /** Arrow keys, WASD and the pad walk through whatever is on screen. */
  update(dt) {
    this.t += dt; if (!this.open) return; const I = G.input; if (this.open === 'title') { let d = 'M0 1H1V'; const u = this.t, lv = 0.44 - 0.07 * Math.sin(u * 0.45); for (let i = 0; i <= 24; i++) { const x = 1 - i / 24; d += `${i ? 'L' + x.toFixed(3) + ' ' : ''}${(lv + 0.018 * Math.sin(x * 9 + u * 1.7) + 0.009 * Math.sin(x * 21 - u * 2.3)).toFixed(4)}`; } this.tide.setAttribute('d', d + 'z'); }
    if (this.mapE) this.drawMap(dt); if (this.t < 0.18) return; const E = { title: this.titleE, pause: this.pauseE, shop: this.shopE, choice: this.askE }[this.open]; if (I.pressed('pause') || (I.usingPad && I.pressed('reload')) || (this.open === 'pause' && !this.back && I.pressed('map'))) { if (this.open === 'pause') { this.close(); return; } if (this.open === 'shop') { G.audio?.ui('back'); this.leave(); return; } }
    if (this.open === 'pause' && I.usingPad && (I.pressed('wheel') || I.pressed('use'))) { const i = this.tabs.indexOf(this.tab); G.audio?.ui('click'); this.view(this.tabs[(i + (I.pressed('use') ? 1 : -1) + this.tabs.length) % this.tabs.length]); return; } if (this.mapE) return;
    const ly = I.pad.ly, lx = I.pad.lx; this.rep = Math.abs(ly) > 0.5 || Math.abs(lx) > 0.5 ? (this.rep || 0) - dt : 0; const stick = this.rep < 0 || (this.rep === 0 && 0); if (Math.abs(ly) > 0.5 || Math.abs(lx) > 0.5) { if (stick || !this.was) { this.rep = this.was ? 0.13 : 0.34; this.was = true; if (Math.abs(ly) > Math.abs(lx)) this.move(E, 0, Math.sign(ly)); else this.move(E, Math.sign(lx), 0); } } else this.was = false;
    if (I.pressed('up') || I.pressed('lookUp') || (I.usingPad && I.pressed('map'))) this.move(E, 0, -1); if (I.pressed('down') || I.pressed('lookDown') || (I.usingPad && I.pressed('lights'))) this.move(E, 0, 1); if (I.pressed('left') || I.pressed('lookLeft') || (I.usingPad && I.pressed('radio'))) this.move(E, -1, 0); if (I.pressed('right') || I.pressed('lookRight') || (I.usingPad && I.pressed('grab'))) this.move(E, 1, 0); if (I.usingPad && I.pressed('confirm')) document.activeElement?.click?.();
  }
  move(E, dx, dy) {
    const L = [...E.querySelectorAll('button, input')].filter((e) => !e.disabled && e.offsetParent), a = document.activeElement, i = L.indexOf(a); if (i < 0) { L[0]?.focus({ preventScroll: true }); return; } if (a.type === 'range' && dx) { a.value = +a.value + dx * (a.max - a.min) / 20; a.dispatchEvent(new Event('input')); return; } const A = a.getBoundingClientRect(), ax = A.left + A.width / 2, ay = A.top + A.height / 2; let b = null, bs = 1e9; for (const e of L) { if (e === a) continue; const r = e.getBoundingClientRect(), x = r.left + r.width / 2 - ax, y = r.top + r.height / 2 - ay, f = dx * (Math.abs(x) > 2 ? x : 0) + dy * (Math.abs(y) > 4 ? y : 0); if (f <= 0) continue; const s = dy ? Math.abs(y) + (r.left < A.right && r.right > A.left ? 0 : Math.abs(x) * 0.35) : Math.abs(x) + Math.abs(y) * 6; if (s < bs) { bs = s; b = e; } } if (b) { b.focus({ preventScroll: true }); b.scrollIntoView({ block: 'nearest' }); }
  }
}
const PLACES = [['Gannet Field', 850, 40], ['Harp Bridge', 610, 150], ['Cindra Crater', -40, -520], ['The Strand', -120, 590], ['Gantry Docks', 350, 300], ['Lanternside', -290, 130], ['Tamarind Gardens', 0, 140], ['Highwater', 180, 20], ['Kiln Market', -120, 350], ['Thorne Geothermal', 372, -320], ['Fern Ridge', -620, 40], ["Widow's Point", -900, 270], ['Netmakers Row', 250, 470]];
const FIXED = [['gun', 'guns', '#f4eddc'], ['shirt', 'clothes', '#f4eddc'], ['spray', 'paint', '#f4eddc'], ['food', 'food', '#f4eddc'], ['cross', 'hospital', '#f4eddc'], ['star', 'police', '#8db8ff'], ['home', 'save', '#8fe3d2']];
void blocks;
