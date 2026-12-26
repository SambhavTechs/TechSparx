// Turns the parts of a loaded model into the one flat, painted, softly shaded shape the editor works with.
// It runs in its own thread (asset-pipeline.js), so a heavy model never freezes the view; the same function
// can be called directly where threads are not allowed. No 3D library in here: plain numbers in, plain numbers out.

const toLinear = (c) => (c < 0.04045 ? c * 0.0773993808 : (c * 0.9478672986 + 0.0521327014) ** 2.4);
const LINEAR = Float64Array.from({ length: 256 }, (_, i) => toLinear(i / 255));
const wrap = (x) => ((x % 1) + 1) % 1;

// parts: { position, index?, color?, colorSize, matrix (16), flipped, groups: [{ start, count, tint: [r, g, b], pixels, uv?, uvMatrix?, flipY }] }
// textures: [{ width, height, data }]
export function bakeArrays({ parts, textures, height, span, crease }) {
  let corners = 0;
  for (const p of parts) for (const g of p.groups) corners += Math.max(0, Math.floor((Math.min(g.start + g.count, p.total) - g.start) / 3)) * 3;
  if (!corners) return null;
  const at = new Float32Array(corners * 3), paint = new Float32Array(corners * 3);
  let w = 0;
  for (const p of parts) {
    const m = p.matrix, pos = p.position, idx = p.index, order = p.flipped ? [0, 2, 1] : [0, 1, 2];
    for (const g of p.groups) {
      const end = Math.min(g.start + g.count, p.total), tex = g.pixels >= 0 ? textures[g.pixels] : null, uv = tex ? g.uv : null, u = g.uvMatrix;
      for (let i = g.start; i + 2 < end; i += 3) for (let k = 0; k < 3; k++) {
        const c = idx ? idx[i + order[k]] : i + order[k], x = pos[c * 3], y = pos[c * 3 + 1], z = pos[c * 3 + 2];
        const f = 1 / (m[3] * x + m[7] * y + m[11] * z + m[15]);
        at[w] = (m[0] * x + m[4] * y + m[8] * z + m[12]) * f;
        at[w + 1] = (m[1] * x + m[5] * y + m[9] * z + m[13]) * f;
        at[w + 2] = (m[2] * x + m[6] * y + m[10] * z + m[14]) * f;
        let r = g.tint[0], gr = g.tint[1], b = g.tint[2];
        if (uv) {
          const s = uv[c * 2], t = uv[c * 2 + 1], U = u[0] * s + u[3] * t + u[6], V = u[1] * s + u[4] * t + u[7];
          const px = Math.min(tex.width - 1, Math.floor(wrap(U) * tex.width)), py = Math.min(tex.height - 1, Math.floor(wrap(g.flipY ? 1 - V : V) * tex.height)), o = (py * tex.width + px) * 4;
          r *= LINEAR[tex.data[o]]; gr *= LINEAR[tex.data[o + 1]]; b *= LINEAR[tex.data[o + 2]];
        }
        if (p.color) { const o = c * p.colorSize; r *= p.color[o]; gr *= p.color[o + 1]; b *= p.color[o + 2]; }
        paint[w] = r; paint[w + 1] = gr; paint[w + 2] = b;
        w += 3;
      }
    }
  }
  // a standard height, without letting flat models get enormous
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < at.length; i++) { const k = i % 3; if (at[i] < lo[k]) lo[k] = at[i]; if (at[i] > hi[k]) hi[k] = at[i]; }
  let scale = height / ((hi[1] - lo[1]) || 1);
  const wide = Math.max(hi[0] - lo[0], hi[2] - lo[2]) * scale;
  if (wide > span) scale *= span / wide;
  for (let i = 0; i < at.length; i++) at[i] *= scale;
  return { position: at, color: paint, normal: creased(at, Math.cos(crease)) };
}

// Smooth shading across small facets, crisp at real corners. Corners that share a spot are found through a table of whole numbers.
function creased(at, limit) {
  const corners = at.length / 3, faces = corners / 3, face = new Float64Array(corners), grid = 100 * (1 + 1e-10);
  for (let f = 0; f < faces; f++) {
    const o = f * 9, bx = at[o + 3], by = at[o + 4], bz = at[o + 5], ux = at[o + 6] - bx, uy = at[o + 7] - by, uz = at[o + 8] - bz, vx = at[o] - bx, vy = at[o + 1] - by, vz = at[o + 2] - bz;
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx, l = Math.sqrt(x * x + y * y + z * z) || 1;
    face[f * 3] = x / l; face[f * 3 + 1] = y / l; face[f * 3 + 2] = z / l;
  }
  let size = 16; while (size < corners * 2) size *= 2;
  const slots = new Int32Array(size).fill(-1), spot = new Int32Array(corners), kx = new Int32Array(corners), ky = new Int32Array(corners), kz = new Int32Array(corners);
  let spots = 0;
  for (let c = 0; c < corners; c++) {
    const x = ~~(at[c * 3] * grid), y = ~~(at[c * 3 + 1] * grid), z = ~~(at[c * 3 + 2] * grid);
    let h = (Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791)) >>> 0;
    h = (h ^ (h >>> 15)) & (size - 1);
    for (;;) {
      const s = slots[h];
      if (s < 0) { slots[h] = spots; kx[spots] = x; ky[spots] = y; kz[spots] = z; spot[c] = spots++; break; }
      if (kx[s] === x && ky[s] === y && kz[s] === z) { spot[c] = s; break; }
      h = (h + 1) & (size - 1);
    }
  }
  const from = new Int32Array(spots + 1), list = new Int32Array(corners);
  for (let c = 0; c < corners; c++) from[spot[c] + 1]++;
  for (let s = 0; s < spots; s++) from[s + 1] += from[s];
  const fill = from.slice();
  for (let c = 0; c < corners; c++) list[fill[spot[c]]++] = (c / 3) | 0;
  const out = new Float32Array(corners * 3);
  for (let c = 0; c < corners; c++) {
    const f = ((c / 3) | 0) * 3, nx = face[f], ny = face[f + 1], nz = face[f + 2];
    let x = 0, y = 0, z = 0;
    for (let k = from[spot[c]]; k < from[spot[c] + 1]; k++) {
      const o = list[k] * 3;
      if (nx * face[o] + ny * face[o + 1] + nz * face[o + 2] > limit) { x += face[o]; y += face[o + 1]; z += face[o + 2]; }
    }
    const l = Math.sqrt(x * x + y * y + z * z) || 1;
    out[c * 3] = x / l; out[c * 3 + 1] = y / l; out[c * 3 + 2] = z / l;
  }
  return out;
}

if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope) {
  self.onmessage = ({ data: { id, job } }) => {
    try {
      const done = bakeArrays(job);
      self.postMessage({ id, done }, done ? [done.position.buffer, done.color.buffer, done.normal.buffer] : []);
    } catch (error) { self.postMessage({ id, error: String(error?.message ?? error) }); }
  };
}
