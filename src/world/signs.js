import * as THREE from 'three';
import { Geo, rgb } from '../core/util.js';
import { patch, drawnOnce } from '../gfx/materials.js';

/** Every sign and billboard in town, drawn into two canvas atlases. All businesses are invented. */
export const SHOPS = [
  ['LUCKY URCHIN', '#123c44', '#ffd166'], ['KELP & KETTLE', '#2a5d50', '#f7ead0'], ['FATHOM RECORDS', '#2b1d3a', '#ff8fa3'], ['PUMICE SOAP CO', '#dfe8e6', '#2a6f73'],
  ['SALT LICK DELI', '#b33a2b', '#fff1d6'], ['TWO BIT COMICS', '#1d1d22', '#f5c542'], ['BRINE AQUARIUM', '#101418', '#49d6c9'], ['SQUID INK BOOKS', '#243249', '#f2e3c6'],
  ['CORAL OPTICS', '#ff7a66', '#ffffff'], ['TIDEPOOL LAUNDRY', '#2f8fb3', '#ffffff'], ['NIGHT HERON CAFE', '#161b3a', '#ff5f8a'], ["GULL'S PHARMACY", '#f4f6f2', '#1f7a5c'],
  ['MOLTEN PIZZA', '#d8402a', '#ffe08a'], ['LANTERNFISH ARCADE', '#1b0f33', '#7df9ff'], ['ROPE & ANCHOR', '#3b2b20', '#e8cf9a'], ['CINDER COFFEE', '#4a2f24', '#ffd9b0'],
  ['HALYARD HARDWARE', '#e0a526', '#20262a'], ['OBSIDIAN CINEMA', '#0a0a10', '#c79bff'], ['DRIFTWOOD DINER', '#2f8f9d', '#fff3d9'], ['PAPER LANTERN TEA', '#a5322c', '#ffe9c4'],
  ['BIG TUNA AUDIO', '#20304a', '#ffb347'], ['EMBER NAILS', '#f7c6c0', '#8a2b3a'], ['SPOKE & BRINE CYCLES', '#335c3b', '#f3efe0'], ['BILGE PLUMBING', '#2a2018', '#7bd8a0'],
  ['BARNACLE BAGELS', '#e8d3a2', '#5a3420'], ['ASHFALL GYM', '#26282b', '#ff6a3a'], ['TERN & TWINE', '#8fb3a8', '#1f3a36'], ['SLOW CRAB SUSHI', '#101a26', '#ff7a66'],
  ['MOTH & LAMP', '#3a2c4a', '#ffdf8a'], ['HOT ROCK BAKERY', '#c96a35', '#fff1d6'], ['FERRYMAN TRAVEL', '#1f6f9d', '#ffe9a8'], ['SEVENTH WAVE SURF', '#17a2a0', '#fff6da'],
  ['CRATER CREAMERY', '#f6cfd6', '#7a2f46'], ['OLD SALT BARBER', '#f4f1ea', '#b3322c'], ['PERISCOPE CAMERAS', '#202426', '#9be0ff'], ['NO REFUNDS ELECTRONICS', '#f2d02c', '#1a1c1e'],
  ['THE GILDED PRAWN', '#2c1420', '#f2c96b'], ['CALDERA KEBAB', '#8f2b1c', '#ffd98a'], ['LITTLE TREMORS TOYS', '#4a5fc0', '#ffe04a'], ['PLUME FLORIST', '#e7efe0', '#3f7a45'],
  ['BLACK SAND SHOES', '#17181b', '#d9cdb4'], ['TIN MERMAID', '#4f7f8a', '#f4e6c4'], ['QUAYSIDE CREDIT', '#234a3a', '#e8dfc4'], ['VENT STREET VINTAGE', '#a8552f', '#f4e3c0'],
];
let deck = [], dealt = 0;
/** Deal shop names like cards, so the same business never turns up twice in one street. */
export function nextShop(r) { if (!deck.length || dealt >= deck.length) { deck = SHOPS.map((s) => s[0]); for (let i = deck.length - 1; i > 0; i--) { const j = r.int(0, i); [deck[i], deck[j]] = [deck[j], deck[i]]; } dealt = 0; } return deck[dealt++]; }
const KEY = {
  'MAGMA NOODLE': ['#c8321e', '#ffe9a8'], 'THREAD COUNT': ['#1c2a3a', '#ff9d7a'], 'BOOM & BAIT': ['#20382c', '#ffcf3f'], 'SECOND COAT': ['#117f86', '#fff4d8'],
  'CINDRA SAVINGS': ['#d9ceb4', '#23313a'], CONSTABULARY: ['#e9edf0', '#1d3f8a'], 'ST. ELMO HOSPITAL': ['#f3f7f7', '#1f7f9d'], 'QUILL & SONS': ['#e0a526', '#1a1c1e'], TOWING: ['#1a1c1e', '#e0a526'],
  'FERRY TERMINAL': ['#1c4f6b', '#ffffff'], 'GANNET FIELD': ['#20262a', '#f2ede2'], 'THORNE GEOTHERMAL': ['#0f1a1c', '#ff7a3a'], 'CINDRA OBSERVATORY': ['#23313a', '#e9edf0'],
  'HOTEL AMARANTA': ['#3a0f22', '#ff6f91'], 'THE TRADE WIND': ['#0b2f3a', '#66f0e0'], 'SEA GLASS': ['#0e3b3a', '#9dffd6'], 'PELICAN COURT': ['#3a2410', '#ffc46b'], 'LOW TIDE INN': ['#101d3a', '#8fb7ff'], 'CORMORANT': ['#1c1230', '#d79bff'], 'THE CALDERA': ['#3a120a', '#ff8a4a'], 'PALM COURT': ['#14301c', '#b8ff8a'],
  'CINDER PIER': ['#d8402a', '#fff1d6'], PARKING: ['#1f5f9d', '#ffffff'], 'GANTRY COLD STORE': ['#3c5b66', '#e9edf0'], 'KANE SHIPPING': ['#7a2620', '#f2ede2'], 'EEL & SONS': ['#1f5f5a', '#f2e3c6'],
};
const ADS = [
  ['THORNE GEOTHERMAL', "We're only drilling a little.", '#0f1a1c', '#ff7a3a', 'heat'], ['SINKHOLE INSURANCE', "You'll fall for it.", '#f2c230', '#1a1c1e', 'hole'],
  ['EEL-O', "The canned eel that's mostly eel.", '#17756f', '#ffe9a8', 'eel'], ['MOUNT CINDRA TOURS', 'Now 40% less active!', '#2a5da0', '#ffffff', 'cone'],
  ['HALOGEN 98', 'All glow. No static.', '#1b0f33', '#7df9ff', 'wave'], ['SECOND COAT', 'New colour. No questions.', '#117f86', '#fff4d8', 'drip'],
  ['DR. PELL, DENTIST', 'Open wide, Port Cinder.', '#f4f1ea', '#c8321e', 'tooth'], ['FERRY & FRIES', 'Leave with everything. Return with less.', '#c8321e', '#fff1d6', 'boat'],
];
const slots = new Map(), W = 2048, SW = 512, SH = 96, COL = 4;
const slotOf = (t) => { if (!slots.has(t)) slots.set(t, slots.size); return slots.get(t); };
const geo = new Geo({ uv: 2, aG: 1 }), bill = new Geo({ uv: 2, aG: 1 });

/** A sign facing local +z. Vertical signs read top to bottom. */
export function addSign(text, x, y, z, yaw, w, h, glow = 1.6, vertical = false) {
  const s = slotOf(text), c = s % COL, r = Math.floor(s / COL), u0 = (c * SW + 3) / W, u1 = ((c + 1) * SW - 3) / W, v1 = 1 - (r * SH + 3) / W, v0 = 1 - ((r + 1) * SH - 3) / W;
  const uv = vertical ? [[u1, v0], [u1, v1], [u0, v1], [u0, v0]] : [[u0, v0], [u1, v0], [u1, v1], [u0, v1]];
  geo.at(x, y, z, yaw); geo.set('aG', glow);
  geo.quad([-w / 2, 0, 0], [w / 2, 0, 0], [w / 2, h, 0], [-w / 2, h, 0], [1, 1, 1], uv.map((q) => ({ uv: q }))); geo.pop();
}
export function addBillboard(i, x, y, z, yaw, w = 12, h = 6) {
  i %= ADS.length; const c = i % 4, r = Math.floor(i / 4), u0 = c / 4 + 0.001, u1 = (c + 1) / 4 - 0.001, v1 = 1 - r / 2 - 0.002, v0 = 1 - (r + 1) / 2 + 0.002;
  bill.at(x, y, z, yaw); bill.set('aG', 0.9);
  bill.quad([-w / 2, 0, 0], [w / 2, 0, 0], [w / 2, h, 0], [-w / 2, h, 0], [1, 1, 1], [[u0, v0], [u1, v0], [u1, v1], [u0, v1]].map((q) => ({ uv: q }))); bill.pop();
}
const styleOf = (t) => KEY[t] || (SHOPS.find((s) => s[0] === t) || [0, '#20262a', '#ffffff']).slice(-2);
export const signColor = (t) => rgb(styleOf(t)[1]);

function fit(x, text, px, max, weight = 900) { let s = px; do { x.font = `${weight} ${s}px "Big Shoulders", "Arial Narrow", Impact, sans-serif`; s -= 2; } while (x.measureText(text).width > max && s > 12); }

export function buildSigns(scene) {
  const c = document.createElement('canvas'); c.width = c.height = W; const x = c.getContext('2d'); x.textAlign = 'center'; x.textBaseline = 'middle';
  for (const [t, s] of slots) {
    const [bg, fg] = styleOf(t), px = (s % COL) * SW, py = Math.floor(s / COL) * SH;
    x.fillStyle = bg; x.fillRect(px, py, SW, SH); x.strokeStyle = fg; x.globalAlpha = 0.55; x.lineWidth = 3; x.strokeRect(px + 9, py + 9, SW - 18, SH - 18); x.globalAlpha = 1;
    x.fillStyle = fg; fit(x, t, 66, SW - 56); x.fillText(t, px + SW / 2, py + SH / 2 + 4);
  }
  const b = document.createElement('canvas'); b.width = 2048; b.height = 1024; const y = b.getContext('2d'); y.textBaseline = 'middle';
  ADS.forEach(([t, sub, bg, fg, art], i) => {
    const px = (i % 4) * 512, py = Math.floor(i / 4) * 512; y.save(); y.translate(px, py); y.beginPath(); y.rect(0, 0, 512, 512); y.clip(); y.scale(1, 2);
    y.fillStyle = bg; y.fillRect(0, 0, 512, 256); y.fillStyle = fg; y.strokeStyle = fg; y.lineWidth = 7; y.lineCap = 'round';
    y.globalAlpha = 0.9; y.save(); y.translate(410, 118);
    if (art === 'heat') for (let k = -1; k < 2; k++) { y.beginPath(); for (let q = 0; q <= 20; q++) y.lineTo(k * 38 + Math.sin(q * 0.6) * 12, 60 - q * 6); y.stroke(); }
    if (art === 'hole') { y.beginPath(); y.ellipse(0, 40, 82, 22, 0, 0, 7); y.fill(); y.fillRect(-6, -60, 12, 60); y.beginPath(); y.arc(0, -70, 16, 0, 7); y.fill(); }
    if (art === 'eel') { y.lineWidth = 26; y.beginPath(); for (let q = 0; q <= 30; q++) y.lineTo(-78 + q * 5, Math.sin(q * 0.42) * 34); y.stroke(); y.fillStyle = bg; y.beginPath(); y.arc(66, Math.sin(28 * 0.42) * 34 - 4, 5, 0, 7); y.fill(); }
    if (art === 'cone') { y.beginPath(); y.moveTo(-90, 66); y.lineTo(-24, -44); y.lineTo(24, -44); y.lineTo(90, 66); y.fill(); y.beginPath(); y.arc(0, -78, 16, 0, 7); y.arc(24, -96, 12, 0, 7); y.fill(); }
    if (art === 'wave') { for (let k = 0; k < 3; k++) { y.globalAlpha = 0.9 - k * 0.25; y.beginPath(); for (let q = 0; q <= 40; q++) y.lineTo(-90 + q * 4.5, Math.sin(q * 0.5 + k) * (46 - k * 12)); y.stroke(); } }
    if (art === 'drip') { y.fillRect(-80, -70, 160, 44); for (const [k, l] of [[-66, 60], [-30, 26], [4, 84], [44, 40], [70, 64]]) { y.fillRect(k - 9, -30, 18, l); y.beginPath(); y.arc(k, -30 + l, 9, 0, 7); y.fill(); } }
    if (art === 'tooth') { y.beginPath(); y.moveTo(-50, -50); y.bezierCurveTo(-90, 10, -40, 70, -26, 66); y.bezierCurveTo(-14, 60, -14, 20, 0, 20); y.bezierCurveTo(14, 20, 14, 60, 26, 66); y.bezierCurveTo(40, 70, 90, 10, 50, -50); y.bezierCurveTo(20, -70, -20, -70, -50, -50); y.fill(); }
    if (art === 'boat') { y.beginPath(); y.moveTo(-86, 20); y.lineTo(86, 20); y.lineTo(60, 60); y.lineTo(-64, 60); y.fill(); y.fillRect(-40, -20, 70, 34); y.fillRect(4, -58, 14, 34); }
    y.restore(); y.globalAlpha = 1; y.textAlign = 'left'; fit(y, t, 74, 296); y.fillText(t, 26, 104); fit(y, sub, 34, 310, 700); y.fillText(sub, 26, 176); y.restore();
  });
  const mk = (cv, key) => {
    const tex = drawnOnce(new THREE.CanvasTexture(cv)); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
    return patch(new THREE.MeshStandardMaterial({ map: tex, roughness: 0.55 }), { key, vPars: 'attribute float aG; varying float vG;', vMain: 'vG = aG;', fPars: 'varying float vG;', fColor: 'sfE = diffuseColor.rgb * vG * ( 0.04 + uNight );' });
  };
  for (const [q, cv] of [[geo, c], [bill, b]]) { const m = new THREE.Mesh(q.build(), mk(cv, 'sign')); m.receiveShadow = true; m.matrixAutoUpdate = false; scene.add(m); }
}
