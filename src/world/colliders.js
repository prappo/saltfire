import { groundAt, heightAt } from './terrain.js';

/**
 * Static collision world: oriented boxes, cylinders and ramps in a uniform grid.
 * Boxes block sideways and can be stood on, so quays, roofs, containers and the
 * bridge deck all work without special cases.
 */
const CS = 16, OFF = 1120, W = Math.ceil((OFF * 2) / CS);
const cells = new Array(W * W);
let stamp = 0;

const cellRange = (x, z, r) => [
  Math.max(0, ((x - r + OFF) / CS) | 0), Math.min(W - 1, ((x + r + OFF) / CS) | 0),
  Math.max(0, ((z - r + OFF) / CS) | 0), Math.min(W - 1, ((z + r + OFF) / CS) | 0),
];

/**
 * { x, z, hx, hz, yaw, y0, y1 } for a box, { x, z, r, y0, y1 } for a cylinder.
 * `ya`/`yb` give a sloped top running from local -z to +z.
 */
export function addCollider(c) {
  c.mark = 0; c.yaw = c.yaw || 0; c.cs = Math.cos(c.yaw); c.sn = Math.sin(c.yaw);
  c.ext = c.r ? c.r : Math.hypot(c.hx, c.hz);
  const ex = c.r ? c.r : Math.abs(c.hx * c.cs) + Math.abs(c.hz * c.sn), ez = c.r ? c.r : Math.abs(c.hx * c.sn) + Math.abs(c.hz * c.cs);
  const i0 = Math.max(0, ((c.x - ex + OFF) / CS) | 0), i1 = Math.min(W - 1, ((c.x + ex + OFF) / CS) | 0);
  const j0 = Math.max(0, ((c.z - ez + OFF) / CS) | 0), j1 = Math.min(W - 1, ((c.z + ez + OFF) / CS) | 0);
  c.cells = [];
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const k = j * W + i; (cells[k] ||= []).push(c); c.cells.push(k); }
  return c;
}
export function removeCollider(c) {
  for (const k of c.cells) { const a = cells[k], i = a.indexOf(c); if (i >= 0) a.splice(i, 1); }
  c.cells = [];
}
export const addBox = (x, z, w, d, y0, y1, yaw = 0, extra) => addCollider({ x, z, hx: w / 2, hz: d / 2, y0, y1, yaw, ...extra });

export function queryColliders(x, z, r, out) {
  out.length = 0; stamp++;
  const [i0, i1, j0, j1] = cellRange(x, z, r);
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
    const a = cells[j * W + i]; if (!a) continue;
    for (let k = 0; k < a.length; k++) { const c = a[k]; if (c.mark !== stamp) { c.mark = stamp; const dx = c.x - x, dz = c.z - z, R = r + c.ext; if (dx * dx + dz * dz < R * R) out.push(c); } }
  }
  return out;
}

export const topAt = (c, lz) => (c.ya !== undefined ? c.ya + (c.yb - c.ya) * Math.min(1, Math.max(0, (lz + c.hz) / (2 * c.hz))) : c.y1);

/** Underside at the same place; `thick` lets things pass beneath a sloped deck. */
export const botAt = (c, lz) => (c.thick ? topAt(c, lz) - c.thick : c.y0);

export const hit = { col: null, slope: 0, sx: 0, sz: 0 };
/** Highest surface under (x, z) that something at height y could be resting on. `climb` is extra reach for solid slopes, so fast wheels are not swallowed by a ramp. */
export function floorAt(x, z, y, step = 0.55, climb = 0) {
  let best = groundAt(x, z); hit.col = null; hit.slope = 0;
  const i = ((x + OFF) / CS) | 0, j = ((z + OFF) / CS) | 0;
  if (i < 0 || j < 0 || i >= W || j >= W) return best;
  const a = cells[j * W + i]; if (!a) return best;
  for (let k = 0; k < a.length; k++) {
    const c = a[k]; if (c.noStand) continue;
    const dx = x - c.x, dz = z - c.z; let top;
    if (c.r) { if (dx * dx + dz * dz > c.r * c.r) continue; top = c.y1; }
    else {
      const lx = dx * c.cs - dz * c.sn, lz = dx * c.sn + dz * c.cs;
      if (lx > c.hx || lx < -c.hx || lz > c.hz || lz < -c.hz) continue;
      top = topAt(c, lz);
    }
    if (top > best && top <= y + step + (climb && c.ya !== undefined && !c.thick ? climb : 0)) {
      best = top; hit.col = c;
      if (c.ya !== undefined) { hit.slope = (c.yb - c.ya) / (2 * c.hz); hit.sx = c.sn * hit.slope; hit.sz = c.cs * hit.slope; } else { hit.slope = 0; hit.sx = hit.sz = 0; }
    }
  }
  return best;
}

const near = [];
const out = { x: 0, z: 0, hit: null, nx: 0, nz: 0 };
/** Pushes an upright capsule out of walls. Returns the corrected position. */
export function pushCircle(x, z, r, y0, y1, step = 0.5) {
  out.hit = null;
  queryColliders(x, z, r + 0.2, near);
  for (let pass = 0; pass < 2; pass++) for (let k = 0; k < near.length; k++) {
    const c = near[k]; if (c.ghost || (!c.thick && c.y0 > y1)) continue;
    const dx = x - c.x, dz = z - c.z;
    if (c.r) {
      if (c.y1 <= y0 + step) continue;
      const R = r + c.r, d2 = dx * dx + dz * dz; if (d2 >= R * R) continue;
      const d = Math.sqrt(d2) || 1e-4; out.nx = dx / d; out.nz = dz / d; x = c.x + out.nx * R; z = c.z + out.nz * R; out.hit = c; continue;
    }
    const lx = dx * c.cs - dz * c.sn, lz = dx * c.sn + dz * c.cs;
    const qx = lx < -c.hx ? -c.hx : lx > c.hx ? c.hx : lx, qz = lz < -c.hz ? -c.hz : lz > c.hz ? c.hz : lz;
    if (topAt(c, qz) <= y0 + step || (c.thick && botAt(c, qz) > y1)) continue;
    let ex = lx - qx, ez = lz - qz; const d2 = ex * ex + ez * ez;
    let nx, nz, pen;
    if (d2 > 1e-8) { if (d2 >= r * r) continue; const d = Math.sqrt(d2); nx = ex / d; nz = ez / d; pen = r - d; }
    else { // centre is inside: leave through the nearest face
      const px = c.hx - Math.abs(lx), pz = c.hz - Math.abs(lz);
      if (px < pz) { nx = Math.sign(lx) || 1; nz = 0; pen = px + r; } else { nx = 0; nz = Math.sign(lz) || 1; pen = pz + r; }
    }
    out.nx = nx * c.cs + nz * c.sn; out.nz = -nx * c.sn + nz * c.cs;
    x += out.nx * pen; z += out.nz * pen; out.hit = c;
  }
  out.x = x; out.z = z; return out;
}

const ray = { t: 0, nx: 0, ny: 1, nz: 0, col: null, ground: false };
/** Nearest static hit along a normalised direction, or null. Includes the ground. */
export function castRay(ox, oy, oz, dx, dy, dz, max, skipGround = false, filter = null) {
  let best = max; ray.col = null; ray.ground = false; stamp++;
  // march the grid cells the ray crosses
  let i = Math.floor((ox + OFF) / CS), j = Math.floor((oz + OFF) / CS);
  const si = dx > 0 ? 1 : -1, sj = dz > 0 ? 1 : -1;
  const tdx = Math.abs(dx) > 1e-9 ? CS / Math.abs(dx) : Infinity, tdz = Math.abs(dz) > 1e-9 ? CS / Math.abs(dz) : Infinity;
  let tx = Math.abs(dx) > 1e-9 ? ((i + (si > 0 ? 1 : 0)) * CS - OFF - ox) / dx : Infinity, tz = Math.abs(dz) > 1e-9 ? ((j + (sj > 0 ? 1 : 0)) * CS - OFF - oz) / dz : Infinity, t = 0;
  while (t <= best) {
    if (i >= 0 && j >= 0 && i < W && j < W) {
      const a = cells[j * W + i];
      if (a) for (let k = 0; k < a.length; k++) {
        const c = a[k]; if (c.mark === stamp) continue; c.mark = stamp;
        if (c.ghost || (filter && !filter(c))) continue;
        const px = ox - c.x, pz = oz - c.z;
        if (c.r) {
          const A = dx * dx + dz * dz; if (A < 1e-9) continue;
          const B = px * dx + pz * dz, C = px * px + pz * pz - c.r * c.r, D = B * B - A * C; if (D < 0) continue;
          const h = (-B - Math.sqrt(D)) / A; if (h < 0 || h >= best) continue;
          const y = oy + dy * h; if (y < c.y0 || y > c.y1) continue;
          best = h; ray.col = c; ray.nx = (px + dx * h) / c.r; ray.ny = 0; ray.nz = (pz + dz * h) / c.r; continue;
        }
        const lx = px * c.cs - pz * c.sn, lz = px * c.sn + pz * c.cs, vx = dx * c.cs - dz * c.sn, vz = dx * c.sn + dz * c.cs;
        let t0 = 0, t1 = best, ax = -1, sg = 0;
        const slab = (o, v, lo, hi, axis) => {
          if (Math.abs(v) < 1e-9) return o >= lo && o <= hi;
          let a0 = (lo - o) / v, a1 = (hi - o) / v, s = -1; if (a0 > a1) { const q = a0; a0 = a1; a1 = q; s = 1; }
          if (a0 > t0) { t0 = a0; ax = axis; sg = s; } if (a1 < t1) t1 = a1; return t0 <= t1;
        };
        const y1 = c.ya !== undefined ? Math.max(c.ya, c.yb) : c.y1;
        if (!slab(lx, vx, -c.hx, c.hx, 0) || !slab(lz, vz, -c.hz, c.hz, 1) || !slab(oy, dy, c.y0, y1, 2) || ax < 0) continue;
        best = t0; ray.col = c;
        if (ax === 0) { ray.nx = sg * c.cs; ray.ny = 0; ray.nz = -sg * c.sn; } else if (ax === 1) { ray.nx = sg * c.sn; ray.ny = 0; ray.nz = sg * c.cs; } else { ray.nx = 0; ray.ny = sg; ray.nz = 0; }
      }
    }
    if (tx < tz) { t = tx; tx += tdx; i += si; } else { t = tz; tz += tdz; j += sj; }
    if (!isFinite(t)) break;
  }
  if (!skipGround) {
    const st = Math.max(0.8, best / 90); let prev = 0;
    for (let s = st; s < best + st; s += st) {
      const q = Math.min(s, best), g = groundAt(ox + dx * q, oz + dz * q);
      if (oy + dy * q < g) {
        let a = prev, b = q; for (let n = 0; n < 7; n++) { const m = (a + b) / 2; if (oy + dy * m < groundAt(ox + dx * m, oz + dz * m)) b = m; else a = m; }
        best = b; ray.col = null; ray.ground = true;
        const e = 0.6, gx = heightAt(ox + dx * b + e, oz + dz * b) - heightAt(ox + dx * b - e, oz + dz * b), gz = heightAt(ox + dx * b, oz + dz * b + e) - heightAt(ox + dx * b, oz + dz * b - e);
        const l = Math.hypot(gx, 2 * e, gz); ray.nx = -gx / l; ray.ny = (2 * e) / l; ray.nz = -gz / l; break;
      }
      prev = q; if (q >= best) break;
    }
  }
  if (best >= max) return null;
  ray.t = best; return ray;
}
/** True when nothing solid sits between two points. */
export function clearLine(ax, ay, az, bx, by, bz) {
  const dx = bx - ax, dy = by - ay, dz = bz - az, L = Math.hypot(dx, dy, dz); if (L < 0.01) return true;
  return !castRay(ax, ay, az, dx / L, dy / L, dz / L, L - 0.05, L > 160, (c) => !c.see);
}

/* ------------------------------------------------------------------ box vs box */

export const sat = { nx: 0, nz: 0, depth: 0, px: 0, pz: 0 };
/** Separating-axis test in plan. a/b need x, z, hx, hz, cs, sn. The normal points from b to a. */
export function boxOverlap(a, b) {
  const dx = a.x - b.x, dz = a.z - b.z;
  let best = Infinity, nx = 0, nz = 0;
  const axes = [[a.cs, -a.sn], [a.sn, a.cs], [b.cs, -b.sn], [b.sn, b.cs]];
  for (let k = 0; k < 4; k++) {
    const ax = axes[k][0], az = axes[k][1];
    const ra = a.hx * Math.abs(ax * a.cs - az * a.sn) + a.hz * Math.abs(ax * a.sn + az * a.cs);
    const rb = b.hx * Math.abs(ax * b.cs - az * b.sn) + b.hz * Math.abs(ax * b.sn + az * b.cs);
    const d = dx * ax + dz * az, o = ra + rb - Math.abs(d); if (o <= 0) return false;
    if (o < best) { best = o; const s = d < 0 ? -1 : 1; nx = ax * s; nz = az * s; }
  }
  // contact: mean of the corners that sit inside the other box
  let n = 0, px = 0, pz = 0;
  const gather = (p, q) => {
    for (let k = 0; k < 4; k++) {
      const lx = k & 1 ? p.hx : -p.hx, lz = k & 2 ? p.hz : -p.hz, wx = p.x + lx * p.cs + lz * p.sn, wz = p.z - lx * p.sn + lz * p.cs;
      const ex = wx - q.x, ez = wz - q.z;
      if (Math.abs(ex * q.cs - ez * q.sn) <= q.hx + 0.03 && Math.abs(ex * q.sn + ez * q.cs) <= q.hz + 0.03) { px += wx; pz += wz; n++; }
    }
  };
  gather(a, b); gather(b, a);
  if (n) { px /= n; pz /= n; } else { px = (a.x + b.x) / 2; pz = (a.z + b.z) / 2; }
  sat.nx = nx; sat.nz = nz; sat.depth = best; sat.px = px; sat.pz = pz; return true;
}
export function boxCircle(a, cx, cz, r) {
  const dx = cx - a.x, dz = cz - a.z, lx = dx * a.cs - dz * a.sn, lz = dx * a.sn + dz * a.cs;
  const qx = Math.max(-a.hx, Math.min(a.hx, lx)), qz = Math.max(-a.hz, Math.min(a.hz, lz)); let ex = qx - lx, ez = qz - lz, d = Math.hypot(ex, ez);
  if (d >= r) return false;
  if (d < 1e-4) { const px = a.hx - Math.abs(lx), pz = a.hz - Math.abs(lz); if (px < pz) { ex = -Math.sign(lx || 1); ez = 0; d = -px; } else { ex = 0; ez = -Math.sign(lz || 1); d = -pz; } } else { ex /= d; ez /= d; }
  sat.nx = ex * a.cs + ez * a.sn; sat.nz = -ex * a.sn + ez * a.cs; sat.depth = r - d;
  sat.px = a.x + qx * a.cs + qz * a.sn; sat.pz = a.z - qx * a.sn + qz * a.cs; return true;
}
