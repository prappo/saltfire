import { Geo } from '../core/util.js';
import { STATIC_ATTRS } from '../gfx/materials.js';

/**
 * dmg per hit, rate in seconds between shots, spread in radians, kick in radians.
 * hold picks the arm pose. len is the muzzle distance from the palm.
 */
export const GUNS = {
  fists: { name: 'Fists', melee: true, icon: 'M6 13V8a2 2 0 0 1 4 0V6a2 2 0 0 1 4 0v1a2 2 0 0 1 4 0v7c0 4-3 7-6.500 7S6 18 6 13z' },
  iron: { name: 'Tyre Iron', melee: true, hold: 'melee', price: 40, icon: 'M4 20 17 7m-2-3 6 6m-4-8 4 4' },
  pistol: { name: 'Dockhand 9', hold: 'pistol', dmg: 27, rate: 0.17, clip: 14, max: 210, reload: 1.15, spread: 0.009, range: 130, kick: 0.017, len: 0.2, price: 350, ammoPrice: 40, ammoPack: 42, loud: 60, icon: 'M3 8h17v5h-9l-1 2H8l-1 6H4l1-7H3z' },
  smg: { name: 'Wasp', hold: 'pistol', dmg: 17, rate: 0.072, clip: 32, max: 384, reload: 1.5, spread: 0.022, range: 100, kick: 0.0085, auto: true, len: 0.3, price: 900, ammoPrice: 70, ammoPack: 96, loud: 65, icon: 'M2 8h20v4h-7v2h-2v7h-3v-7H8l-1 4H4l1-6H2z' },
  shotgun: { name: 'Breakwater 12', hold: 'long', dmg: 12, pellets: 9, rate: 0.82, clip: 7, max: 84, reload: 2.1, spread: 0.05, range: 42, kick: 0.062, len: 0.68, price: 1400, ammoPrice: 60, ammoPack: 21, loud: 80, icon: 'M1 10h22v2h-9v2H9l-2 1-4 4-2-2 3-5H1z' },
  rifle: { name: 'Longshore', hold: 'long', dmg: 31, rate: 0.1, clip: 30, max: 360, reload: 1.8, spread: 0.008, range: 190, kick: 0.012, auto: true, len: 0.72, price: 2600, ammoPrice: 110, ammoPack: 90, loud: 85, icon: 'M1 9h22v3h-8l1 6h-3l-2-6H8l-4 4-3-1 2-4H1z' },
  launcher: { name: 'Signal Mortar', hold: 'tube', rocket: true, dmg: 0, rate: 1.1, clip: 1, max: 14, reload: 1.9, spread: 0.004, range: 260, kick: 0.05, len: 0.66, price: 7500, ammoPrice: 400, ammoPack: 3, loud: 90, icon: 'M1 8h20l2-2v9l-2-2H1zM8 13h3v6H8z' },
  can: { name: 'Blast Can', thrown: true, clip: 1, max: 20, price: 180, ammoPrice: 180, ammoPack: 3, loud: 0, icon: 'M7 8h10v12H7zM9 5h6v3H9zM11 2h2v3' },
};
export const GUN_IDS = Object.keys(GUNS);

const steel = '#22262a', dark = '#121517', wood = '#6b4527';
/** Weapon models. Origin at the grip, barrel along +z, +y up. */
export function gunGeo(id) {
  const g = new Geo(STATIC_ATTRS), m = (r, k) => g.set('aS', 0, 0, r, k); m(0.38, 0.75);
  if (id === 'iron') { m(0.4, 0.8); g.bar([0, 0, -0.12], [0, 0, 0.42], 0.013, 6, '#7d868b'); g.bar([0, 0, 0.42], [0, 0.075, 0.5], 0.014, 6, '#7d868b'); g.cyl(0, 0, -0.14, 0.02, 0.02, 0.04, 6, '#7d868b'); m(0.7, 0); g.bar([0, 0, -0.1], [0, 0, 0.06], 0.019, 6, '#c4402c'); }
  if (id === 'pistol') { g.box(0, 0.035, 0.07, 0.028, 0.042, 0.21, steel); g.box(0, 0.01, 0.08, 0.024, 0.03, 0.16, dark); g.beam([0, 0.03, -0.01], [0, -0.09, -0.045], 0.028, 0.05, dark); g.box(0, 0.075, -0.02, 0.01, 0.012, 0.014, dark); g.box(0, 0.075, 0.16, 0.008, 0.012, 0.01, '#d8a62e'); m(0.6, 0.2); g.box(0, -0.025, 0.045, 0.01, 0.03, 0.05, dark); }
  if (id === 'smg') { g.box(0, 0.02, 0.06, 0.04, 0.07, 0.3, steel); g.cyl(0, 0, 0, 0.001, 0.001, 0.001, 3, steel); g.bar([0, 0.055, 0.2], [0, 0.055, 0.32], 0.012, 8, dark); g.beam([0, 0.02, -0.01], [0, -0.09, -0.04], 0.03, 0.048, dark); g.box(0, -0.19, 0.1, 0.026, 0.21, 0.045, dark); g.box(0, 0.09, 0.04, 0.014, 0.018, 0.12, dark); g.beam([0, 0.05, -0.09], [0, 0.03, -0.24], 0.016, 0.016, steel); g.box(0, -0.02, -0.24, 0.016, 0.09, 0.016, steel); }
  if (id === 'shotgun') { m(0.6, 0.05); g.beam([0, 0.0, -0.04], [0, -0.05, -0.32], 0.036, 0.085, wood); g.beam([0, 0.02, 0.3], [0, 0.02, 0.5], 0.044, 0.05, wood); m(0.35, 0.8); g.box(0, 0.0, 0.08, 0.04, 0.07, 0.24, steel); g.bar([0, 0.05, 0.18], [0, 0.05, 0.7], 0.014, 8, dark); g.bar([0, 0.02, 0.18], [0, 0.02, 0.62], 0.012, 8, dark); g.beam([0, 0, -0.01], [0, -0.07, -0.05], 0.03, 0.045, wood); }
  if (id === 'rifle') { g.box(0, 0.0, 0.1, 0.042, 0.075, 0.34, steel); m(0.7, 0.1); g.box(0, 0.01, 0.36, 0.044, 0.05, 0.2, '#3f4a42'); g.beam([0, 0.02, -0.06], [0, -0.01, -0.32], 0.038, 0.09, '#3f4a42'); g.beam([0, 0, -0.01], [0, -0.09, -0.04], 0.03, 0.045, dark); m(0.35, 0.8); g.bar([0, 0.035, 0.44], [0, 0.035, 0.74], 0.011, 8, dark); g.beam([0, -0.02, 0.13], [0, -0.18, 0.18], 0.026, 0.06, dark); g.box(0, 0.085, 0.1, 0.03, 0.035, 0.13, dark); g.box(0, 0.08, 0.5, 0.008, 0.03, 0.01, dark); }
  if (id === 'launcher') { m(0.5, 0.4); g.bar([0, 0.05, -0.5], [0, 0.05, 0.62], 0.062, 14, '#c4402c'); g.bar([0, 0.05, 0.62], [0, 0.05, 0.7], 0.075, 14, dark, { r1: 0.08 }); g.bar([0, 0.05, -0.6], [0, 0.05, -0.5], 0.085, 14, dark, { r1: 0.064 }); g.bar([0, 0.05, 0.1], [0, 0.05, 0.2], 0.065, 14, '#efe6d0', { cap: false }); g.beam([0, 0, 0], [0, -0.1, -0.03], 0.03, 0.045, dark); g.beam([0, 0, 0.24], [0, -0.09, 0.24], 0.03, 0.04, dark); g.box(0.075, 0.09, 0.05, 0.02, 0.06, 0.1, dark); }
  if (id === 'can') { m(0.45, 0.5); g.cyl(0, -0.08, 0.02, 0.045, 0.045, 0.15, 10, '#c4402c'); g.cyl(0, -0.03, 0.02, 0.0465, 0.0465, 0.04, 10, '#efe6d0', { cap: false }); g.cyl(0, 0.07, 0.02, 0.02, 0.02, 0.03, 8, steel); }
  if (id === 'rocket') { m(0.4, 0.4); g.bar([0, 0, -0.18], [0, 0, 0.16], 0.04, 10, '#efe6d0'); g.bar([0, 0, 0.16], [0, 0, 0.3], 0.04, 10, '#c4402c', { r1: 0.005 }); for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2; g.beam([Math.cos(a) * 0.04, Math.sin(a) * 0.04, -0.18], [Math.cos(a) * 0.09, Math.sin(a) * 0.09, -0.24], 0.01, 0.06, '#c4402c'); } }
  if (id === 'phone') { m(0.3, 0.3); g.box(0, -0.01, 0.0, 0.07, 0.14, 0.01, dark); }
  return g.build();
}
