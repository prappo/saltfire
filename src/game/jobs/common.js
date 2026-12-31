import { poi } from '../../world/city.js';

/** Compass directions as yaw angles. */
export const N = Math.PI, S = 0, E = Math.PI / 2, W = -Math.PI / 2;
export const em = (t) => `<em>${t}</em>`;

/** Where people usually stand. */
export const TEO = { x: 259.4, z: 436.6, yaw: -1.2 };
// the city fills in its places after these files have loaded, so look them up late
export const LOT = { get x() { return poi.yardLot.x; }, get z() { return poi.yardLot.z; }, get yaw() { return poi.yardLot.yaw; } };
