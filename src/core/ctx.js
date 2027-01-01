/**
 * Shared game context. Systems register themselves here so they can reach each
 * other without import cycles; nothing in this file knows about any system.
 */
export const G = {
  scene: null, camera: null, renderer: null,
  dt: 0, time: 0, frame: 0,
  paused: true, started: false, cutscene: false,
  timeScale: 1,
  settings: { quality: 'high', volume: 0.8, music: 0.6, sens: 1, invertY: false, shake: true, autoRes: true, gentle: true, noScore: false, saver: false, rev: 0 },
  stats: { money: 0, kills: 0, carsStolen: 0, distance: 0, topSpeed: 0, busted: 0, wiped: 0, floats: 0, jumps: 0, bestJump: 0, races: 0, fares: 0, tows: 0, sprays: 0, maxHeat: 0 },
  playTime: 0,
};

/** One value for Easy, another for Standard. Easy is where everybody starts. */
export const ease = (soft, hard = 1) => (G.settings.gentle ? soft : hard);

const handlers = new Map();
export const bus = {
  on(type, fn) { if (!handlers.has(type)) handlers.set(type, new Set()); handlers.get(type).add(fn); return () => handlers.get(type).delete(fn); },
  emit(type, data) { const h = handlers.get(type); if (h) for (const fn of [...h]) fn(data); },
};
