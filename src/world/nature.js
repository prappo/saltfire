import { Rng, TAU, fbm } from '../core/util.js';
import { HALF, VOLCANO, coast } from './layout.js';
import { heightAt, slopeAt, roadDist, isTown } from './terrain.js';
import { place as put } from './props.js';
import { clearings } from './wonders.js';
import { footprints, jumps } from './city.js';

/** Scatter plants and rocks over the wild half of the island by height, slope and rainfall noise. */
export function plantWilds() {
  const place = (k, x, y, z, a, s) => { if (!clearings.some((c) => Math.hypot(c[0] - x, c[1] - z) < c[2])) put(k, x, y, z, a, s); }; // the dice are rolled either way, so nothing else moves
  const r = new Rng(1234), near = new Map(), K = 32;
  for (const f of footprints) { const R = Math.hypot(f[2], f[3]) / 2 + 3; for (let x = Math.floor((f[0] - R) / K); x <= (f[0] + R) / K; x++) for (let z = Math.floor((f[1] - R) / K); z <= (f[1] + R) / K; z++) { const k = x * 1000 + z; if (!near.has(k)) near.set(k, []); near.get(k).push([f[0], f[1], R]); } }
  const built = (x, z) => (near.get(Math.floor(x / K) * 1000 + Math.floor(z / K)) || []).some((f) => Math.hypot(f[0] - x, f[1] - z) < f[2]);
  // keep run-ups and flight paths free of trees
  const launch = (x, z) => jumps.some((j) => { const dx = x - j.x, dz = z - j.z, s = Math.sin(j.yaw), c = Math.cos(j.yaw), f = dx * s + dz * c, a = Math.abs(dx * c - dz * s); return f > -34 && f < 74 && a < 6.5 + Math.max(0, f) * 0.05; });
  const step = 11; let n = 0;
  for (let gx = -HALF + 20; gx < HALF - 20; gx += step) for (let gz = -HALF + 20; gz < HALF - 20; gz += step) {
    const x = gx + r.range(-5, 5), z = gz + r.range(-5, 5), c = -coast(x, z); if (c < 6 || isTown(x, z, 6)) continue;
    const h = heightAt(x, z), sl = slopeAt(x, z), rd = roadDist(x, z), v = Math.hypot(x - VOLCANO.x, z - VOLCANO.z), dens = fbm(x * 0.009 + 7, z * 0.009, 3), roll = r.r(); if (rd < 3.5 || h < 1.2 || built(x, z) || launch(x, z)) continue;
    if (x > 640) { if (x > 804 && x < 930 && z > -190 && z < 490) continue; if (roll < 0.3) place(r.pick(['palm', 'palm2', 'bush']), x, h - 0.1, z, r.r() * TAU, r.range(0.8, 1.2)); continue; }
    if (Math.hypot(x - 372, z + 372) < 72) continue;
    if (z > 524 && x < 250) { if (z > 534 && z < 600 && roll < 0.14 && Math.abs(x + 60) > 14) place('parasol', x, h - 0.05, z, r.range(-0.3, 0.3)); else if (z < 548 && roll > 0.93) place('palm', x, h - 0.1, z, roll * 90, r.range(0.8, 1.1)); continue; }
    if (sl > 0.95) { if (roll < 0.1) place('rock', x, h - 0.2, z, r.r() * TAU, r.range(0.9, 2.4)); continue; }
    const ash = v < 190, dry = v < 290;
    if (ash) { if (roll < 0.1) place('rock', x, h - 0.2, z, r.r() * TAU, r.range(0.6, 2)); else if (roll < 0.13 && v > 130) place('snag', x, h - 0.2, z, roll * 99, r.range(0.7, 1.2)); continue; }
    const p = (dens - 0.34) * (dry ? 0.8 : 1.9); if (roll > p) { if (r.chance(0.16)) place(r.pick(['bush', 'fern', 'rock']), x, h - 0.1, z, r.r() * TAU, r.range(0.7, 1.5)); continue; } n++;
    const low = h < 14; place(h > 46 || (z < -640 && r.chance(0.7)) ? 'pine' : low && r.chance(0.4) ? 'palm' : r.pick(['tree', 'tree', 'tree', 'pine', 'pine', 'flame']), x, h - 0.15, z, r.r() * TAU, r.range(0.85, 1.45)); if (r.chance(0.5)) place('fern', x + r.range(-3, 3), heightAt(x, z) - 0.1, z + r.range(-3, 3), r.r() * TAU, r.range(0.8, 1.6));
  }
  return n;
}
