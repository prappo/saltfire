import { G } from './ctx.js';

/** Progress lives in localStorage. Private windows and sandboxed frames may refuse it, so every call is guarded. */
const KEY = 'saltfire.save', OPT = 'saltfire.settings';
let memory = null; // survives a refusal for as long as the page is open
const get = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }, put = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } };

export const Save = {
  read() { const d = get(KEY) || memory; return d && d.v === 1 ? d : null; },
  write(d) { memory = { v: 1, when: Date.now(), ...d }; return put(KEY, memory); },
  clear() { memory = null; try { localStorage.removeItem(KEY); } catch { /* nothing stored */ } },
  loadSettings() { const s = get(OPT); if (s) for (const k in G.settings) if (typeof s[k] === typeof G.settings[k]) G.settings[k] = s[k]; return !!s; },
  saveSettings() { put(OPT, G.settings); },
};
