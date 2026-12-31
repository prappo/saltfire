/**
 * Runs a generator as a little screenplay. Yield a number to wait that many
 * seconds, a function to wait until it returns something truthy, or nothing to
 * wait for the next frame.
 */
export class Script {
  constructor(gen) { this.g = gen; this.left = 0; this.until = null; this.done = false; }
  update(dt) {
    for (let guard = 0; guard < 50 && !this.done; guard++) {
      if (this.left > 0) { this.left -= dt; if (this.left > 0) return; dt = 0; } if (this.until) { const v = this.until(dt); if (!v) return; this.until = null; this.got = v; }
      const r = this.g.next(this.got); this.got = undefined; if (r.done) { this.done = true; return; }
      if (typeof r.value === 'number') this.left = r.value; else if (typeof r.value === 'function') this.until = r.value; else return; if (this.left <= 0 && !this.until) return;
    }
  }
  stop() { if (this.done) return; this.done = true; try { this.g.return(); } catch { /* already unwinding */ } }
}
