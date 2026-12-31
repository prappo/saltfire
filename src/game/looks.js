import { pick } from '../core/util.js';

/**
 * Wardrobe. A look is [ outfit, palette ]; the palette slots are
 * skin, hair, top, legs, shoes, accent, lips, white. Outfits are few so their
 * geometry can be shared, palettes are endless.
 */
const SKIN = [['#f0c8a8', '#c4706a'], ['#e0b08c', '#b04a44'], ['#d6a585', '#a5604c'], ['#c98f68', '#a5604c'], ['#a9714b', '#8f4a3c'], ['#8a5a3c', '#7a3a34'], ['#6e452e', '#5e2f2a'], ['#4d3022', '#4a2622']];
const HAIR = ['#120f0e', '#1d1512', '#2b1c14', '#3a2418', '#6b4022', '#8f6a3c', '#a8885a', '#6d6a66', '#8b2f1c'];
const TOPS = ['#2f7f7a', '#b8483c', '#e9e5da', '#c8922a', '#3d5a80', '#5d7f95', '#7d5a80', '#d06a3b', '#3c4a34', '#9bb36a', '#22272d', '#c9b184', '#e07a5f', '#81b29a', '#f2cc8f', '#6d597a'];
const LEGS = ['#22272d', '#2c2f33', '#3d5a80', '#33475a', '#c9b184', '#4a4136', '#1c2830', '#5d6d7e', '#7a6a54'];
const SHOES = ['#e9e5da', '#1a1412', '#2b2320', '#6b4a32', '#c4402c'], ACC = ['#d06a3b', '#d8a62e', '#e8e4d8', '#12857f', '#8f2b22', '#22272d'];

const CIV = [
  { top: 'tee', legs: 'shorts', hair: 'short' }, { fem: true, top: 'dress', hair: 'long' }, { top: 'suit', legs: 'trousers', hair: 'quiff' }, { top: 'hoodie', legs: 'trousers', hair: 'cap', bag: 'pack' },
  { fem: true, top: 'shirt', legs: 'skirt', hair: 'bob', bag: 'tote' }, { fem: true, top: 'tee', legs: 'trousers', hair: 'afro' }, { top: 'shirt', legs: 'trousers', hair: 'crop', beard: 1 }, { fem: true, top: 'jacket', legs: 'trousers', hair: 'bun' },
  { top: 'jacket', legs: 'trousers', hair: 'afro' }, { fem: true, top: 'tee', legs: 'shorts', hair: 'pony', shades: 1 }, { top: 'shirt', legs: 'shorts', hair: 'bald', build: 1.15 }, { fem: true, top: 'suit', legs: 'trousers', hair: 'long', slim: 1 },
  { top: 'tee', legs: 'trousers', hair: 'crop', build: 1.12 }, { fem: true, top: 'hoodie', legs: 'trousers', hair: 'beanie' }, { top: 'coat', legs: 'trousers', hair: 'short', beard: 1 }, { fem: true, top: 'coat', legs: 'trousers', hair: 'bob' },
];
export function civilian(i = (Math.random() * CIV.length) | 0) { const s = pick(SKIN), o = CIV[i % CIV.length], suit = o.top === 'suit', c = suit ? pick(['#2a3240', '#22272d', '#3a3431', '#4a5058']) : pick(TOPS); return [o, [s[0], pick(HAIR), c, suit ? c : pick(LEGS), suit ? '#1a1412' : pick(SHOES), pick(ACC), s[1], '#efece2']]; }

export const COP = () => { const s = pick(SKIN), f = Math.random() < 0.4; return [f ? { fem: true, top: 'vest', legs: 'trousers', hair: 'officer', badge: 1, belt: 1, boots: 1 } : { top: 'vest', legs: 'trousers', hair: 'officer', badge: 1, belt: 1, boots: 1 }, [s[0], pick(HAIR.slice(0, 4)), '#2b4a5c', '#1c2830', '#141516', '#18242c', s[1], '#efece2']]; };
/** Armoured response unit, called in when things get out of hand. */
export const RIOT = () => { const s = pick(SKIN); return [{ top: 'vest', legs: 'trousers', hair: 'helmet', belt: 1, boots: 1, gloves: 1, build: 1.12 }, [s[0], '#15191c', '#15191c', '#1a2126', '#0d0f10', '#2a3338', s[1], '#c9ced1']]; };
export const EEL = () => { const s = pick(SKIN), k = Math.random(); return [k < 0.35 ? { top: 'jacket', legs: 'trousers', hair: 'crop', beard: 1 } : k < 0.65 ? { top: 'jacket', legs: 'trousers', hair: 'beanie' } : k < 0.85 ? { fem: true, top: 'jacket', legs: 'trousers', hair: 'pony' } : { top: 'jacket', legs: 'trousers', hair: 'bald', build: 1.15 }, [s[0], pick(HAIR.slice(0, 5)), '#12857f', '#26292d', '#1a1412', '#d8a62e', s[1], '#22272d']]; };
export const GUARD = () => { const s = pick(SKIN); return [{ top: 'suit', legs: 'trousers', hair: 'crop', shades: 1, build: 1.1 }, [s[0], pick(HAIR.slice(0, 4)), '#1b1e22', '#1b1e22', '#0f0f10', '#d06a3b', s[1], '#efece2']]; };
export const MEDIC = () => { const s = pick(SKIN); return [{ top: 'shirt', legs: 'trousers', hair: 'short', bag: 'pack' }, [s[0], pick(HAIR), '#e9edef', '#1f5a52', '#22272d', '#c4402c', s[1], '#efece2']]; };
export const RIDER = () => [{ top: 'jacket', legs: 'trousers', hair: 'helmet', boots: 1, gloves: 1 }, ['#c98f68', pick(['#c4402c', '#e9e5da', '#12857f', '#22272d']), pick(['#22272d', '#8f2b22', '#3d5a80']), '#1c1f23', '#141516', '#e9e5da', '#a5604c', '#efece2']];
export const WORKER = () => { const s = pick(SKIN); return [{ top: 'vest', legs: 'trousers', hair: 'hard', boots: 1, gloves: 1 }, [s[0], pick(HAIR), '#d9692c', '#33475a', '#4a3a2c', '#e8b92e', s[1], '#efece2']]; };

export const CAST = {
  teo: { name: 'Teo Quill', look: [{ top: 'shirt', legs: 'trousers', hair: 'bald', beard: 1, build: 1.18, boots: 1, belt: 1 }, ['#a06a48', '#8d8a86', '#8f3b2e', '#33475a', '#3a2c22', '#d8a62e', '#8f4a3c', '#efece2']], voice: 92 },
  bats: { name: 'Bats Oyelaran', look: [{ top: 'jacket', legs: 'trousers', hair: 'afro', shades: 1, slim: 1 }, ['#5f3d2a', '#120f0e', '#6d3fa0', '#1d2024', '#e9e5da', '#e8662e', '#5a2f28', '#f2cc3f']], voice: 128 },
  crane: { name: 'Supt. Odile Crane', look: [{ fem: true, top: 'coat', legs: 'trousers', hair: 'officer', badge: 1, boots: 1, gloves: 1 }, ['#e6bfa0', '#8f8a84', '#1d2f3d', '#1a242c', '#0f0f10', '#c9a23c', '#a8323c', '#efece2']], voice: 176 },
  thorne: { name: 'Augustin Thorne', look: [{ top: 'suit', legs: 'trousers', hair: 'quiff', slim: 1 }, ['#efc9ad', '#c9c4bb', '#d9d2c2', '#d9d2c2', '#5a3a24', '#d06a3b', '#b06a5c', '#22272d']], voice: 112 },
  dolly: { name: 'Dolly Kane', look: [{ fem: true, top: 'suit', legs: 'trousers', hair: 'bob', build: 1.1 }, ['#d9a27c', '#b8b2a8', '#7a1f3a', '#22272d', '#15110f', '#d8a62e', '#a8323c', '#efece2']], voice: 158 },
  kai: { name: 'Kai', voice: 172 },
  osei: { name: 'Dr Imre Osei', voice: 118 }, // only ever a voice on the telephone
};
