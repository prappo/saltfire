import INDEX from '../assets/sounds/index.json';

/**
 * The recordings. Each is a small MP3 that the build writes into the page
 * itself, so all of them are there without the internet. They are unpacked one
 * after the other in the background, in the order of the list: most needed first.
 */
const FILES = import.meta.glob('../assets/sounds/*.mp3', { eager: true, query: '?inline', import: 'default' });
const bytes = (uri) => {
  const s = uri.slice(uri.indexOf(',') + 1); if (Uint8Array.fromBase64) return Uint8Array.fromBase64(s).buffer;
  const b = atob(s), n = b.length, a = new Uint8Array(n); for (let i = 0; i < n; i++) a[i] = b.charCodeAt(i); return a.buffer;
};
/** Older Safari only knows the version with callbacks. */
const decode = (x, data) => new Promise((ok, no) => { const p = x.decodeAudioData(data, ok, no); p?.then?.(ok, no); });

export class Bank {
  constructor(ctx) { this.x = ctx; this.clips = new Map(); this.missing = []; this.done = false; this.ready = this.fill(); }
  /** { buf, from, len, loop: [start, end] | null, rpm } or null while it is not there yet. */
  get(name) { return this.clips.get(name) || null; }
  async fill() {
    for (const name in INDEX) {
      const u = FILES[`../assets/sounds/${name}.mp3`]; try { if (!u) throw new Error('no file'); this.clips.set(name, this.clip(INDEX[name], await decode(this.x, bytes(u)))); } catch (e) { this.missing.push(name); console.warn('sound', name, e?.message || e); }
    }
    this.done = true;
  }
  clip(q, buf) {
    const c = { buf, from: 0, len: q.sec, loop: q.loop || null, rpm: q.rpm || 0 }; if (c.loop) { c.from = c.loop[0]; return c; }
    // decoders put a little silence in front, each its own amount: skip it, or every hit would come late
    const d = buf.getChannelData(0), n = Math.min(d.length, buf.sampleRate * 0.12); let i = 0; while (i < n && Math.abs(d[i]) < 0.006) i++; c.from = Math.max(0, i / buf.sampleRate - 0.002); return c;
  }
}
