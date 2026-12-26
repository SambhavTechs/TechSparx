// Strands of hair for the people you build: about a thousand small cards per head, all drawn in one go
// (InstancedMesh), rooted on the hair they already had and combed the way their style grows.
// Further away fewer, wider cards are drawn; far away none, and the smooth hair underneath is enough.

import * as THREE from 'three';
import { hairMaterial } from './surface-shaders.js';

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
// how each style grows. n: cards. stray: how untidy. long, wide: size in half head heights. lift: how far it stands off. curl: waves. comb: where it is brushed to
const STYLES = {
  short: { n: 2300, long: 0.4, wide: 0.075, lift: 0.13, curl: 0.05, stray: 0.2, comb: 'forward' },
  buzz: { n: 1300, long: 0.1, wide: 0.09, lift: 0.4, curl: 0, stray: 0.2, comb: 'forward' },
  long: { n: 2900, long: 0.62, wide: 0.075, lift: 0.03, curl: 0.05, stray: 0.1, comb: 'parting' },
  bob: { n: 2600, long: 0.5, wide: 0.075, lift: 0.04, curl: 0.05, stray: 0.1, comb: 'parting' },
  bun: { n: 2200, long: 0.42, wide: 0.07, lift: 0.0, curl: 0.02, stray: 0.07, comb: 'back' },
  ponytail: { n: 2200, long: 0.42, wide: 0.07, lift: 0.0, curl: 0.03, stray: 0.07, comb: 'back' },
  curly: { n: 3000, long: 0.36, wide: 0.075, lift: 0.6, curl: 0.6, stray: 0.3, comb: 'out' },
  afro: { n: 3400, long: 0.24, wide: 0.075, lift: 0.9, curl: 0.75, stray: 0.3, comb: 'out' },
  locs: { n: 1300, long: 0.32, wide: 0.07, lift: 0.04, curl: 0.06, stray: 0.1, comb: 'parting' },
};

const card = (() => {                                       // six bends long, one wide; x -0.5..0.5, y 0..1
  const p = [], uv = [], n = [], i = [];
  for (let r = 0; r <= 6; r++) for (const x of [-0.5, 0.5]) { p.push(x, r / 6, 0); n.push(0, 0, 1); uv.push(x + 0.5, r / 6); }
  for (let r = 0; r < 6; r++) { const a = r * 2; i.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  return { p: new THREE.Float32BufferAttribute(p, 3), uv: new THREE.Float32BufferAttribute(uv, 2), n: new THREE.Float32BufferAttribute(n, 3), i };
})();

// Finds the hair of a finished head by its color and plants cards all over it. y, r: middle and half height of the head.
function plant(g, color, S, count, y0, r, hanging, seed, grows, drapes) {
  const coil = hanging === 'bun';
  if (!g || count < 1) return null;
  const c = new THREE.Color(color), P = g.attributes.position.array, N = g.attributes.normal.array, C = g.attributes.color.array, I = g.index.array;
  let s = seed || 1; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const at = [], sum = []; let total = 0;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), d = new THREE.Vector3();
  for (let i = 0; i < I.length; i += 3) {
    const k = I[i] * 3, l = I[i + 1] * 3, m = I[i + 2] * 3;
    if (grows && Math.min(grows.on[I[i] - grows.at] ?? 0, grows.on[I[i + 1] - grows.at] ?? 0, grows.on[I[i + 2] - grows.at] ?? 0) < (S.comb === 'out' ? 0.15 : 0.5)) continue;      // skin starts here
    if (Math.abs(C[k] - c.r) + Math.abs(C[k + 1] - c.g) + Math.abs(C[k + 2] - c.b) > 1e-4) continue;
    a.fromArray(P, k); b.fromArray(P, l).sub(a); d.fromArray(P, m).sub(a); b.cross(d);
    const area = b.length(); if (area < 1e-10) continue;
    // only the outside: the underside of a cap and the inner face of long hair are never seen
    const x = (P[k] + P[l] + P[m]) / 3, y = (P[k + 1] + P[l + 1] + P[m + 1]) / 3 - y0, z = (P[k + 2] + P[l + 2] + P[m + 2]) / 3;
    const nx = N[k] + N[l] + N[m], ny = N[k + 1] + N[l + 1] + N[m + 1], nz = N[k + 2] + N[l + 2] + N[m + 2];
    if (hanging ? nx * x + nz * (z + 0.08 * r) < 0.45 * Math.hypot(nx, ny, nz) * Math.hypot(x, z + 0.08 * r) : nx * x + ny * y + nz * z < 0) continue;
    total += area; at.push(i); sum.push(total);
  }
  if (!at.length) return null;
  const matrices = new Float32Array(count * 16), strands = new Float32Array(count * 4), n = new THREE.Vector3(), p = new THREE.Vector3(), t = new THREE.Vector3(), w = new THREE.Vector3(), q = new THREE.Vector3();
  let made = 0;
  for (let tries = 0; made < count && tries < count * 2; tries++) {
    const want = rnd() * total; let lo = 0, hi = sum.length - 1; while (lo < hi) { const mid = (lo + hi) >> 1; if (sum[mid] < want) lo = mid + 1; else hi = mid; }
    const i = at[lo]; let u = rnd(), v = rnd(); if (u + v > 1) { u = 1 - u; v = 1 - v; }
    const k = I[i] * 3, l = I[i + 1] * 3, m = I[i + 2] * 3, o = 1 - u - v;
    p.set(P[k] * o + P[l] * u + P[m] * v, P[k + 1] * o + P[l + 1] * u + P[m + 1] * v, P[k + 2] * o + P[l + 2] * u + P[m + 2] * v);
    n.set(N[k] * o + N[l] * u + N[m] * v, N[k + 1] * o + N[l + 1] * u + N[m + 1] * v, N[k + 2] * o + N[l + 2] * u + N[m + 2] * v).normalize();
    const x = p.x / r, y = (p.y - y0) / r, z = p.z / r;
    // which way it is brushed
    if (coil) t.set(y - 0.62, -x, 0.3 * (rnd() - 0.5));                     // wound round
    else if (hanging) t.set(0, -1, 0);
    else if (S.comb === 'forward') t.set(x * 0.9 + 0.35 * smooth(0.2, 0.8, y), -0.35 - 0.5 * smooth(0.5, -0.2, y), 0.55 * smooth(-0.5, 0.2, z) - 0.5 * smooth(0.0, -0.8, z) + 0.12);
    else if (S.comb === 'parting') t.set(Math.sign(x - 0.18) * (0.9 * smooth(0.3, 0.9, y) + 0.1), -1, -0.35 * smooth(-0.1, 0.7, z));
    else if (S.comb === 'back') t.set(-x, 0.5 - y, -1.02 - z);
    else t.set(rnd() - 0.5, rnd() - 0.6, rnd() - 0.5);
    t.normalize(); t.x += (rnd() - 0.5) * S.stray; t.y += (rnd() - 0.5) * S.stray; t.z += (rnd() - 0.5) * S.stray;
    q.copy(t); t.addScaledVector(n, -t.dot(n)); if (t.lengthSq() < 0.05) continue; t.normalize();
    if (S.comb === 'parting' && !hanging) {                                                                       // near the ears it hangs down, and does not flare
      const h = Math.hypot(x, z) || 1, out = (t.x * x + t.z * z) / h, most = 0.12 + 0.6 * smooth(0.4, 0.8, y);
      if (out > most) { t.x -= ((out - most) * x) / h; t.z -= ((out - most) * z) / h; t.normalize(); }
    }
    if (S.comb !== 'out' && t.dot(q) < (S.comb === 'parting' ? 0.78 : 0.45)) continue;          // it would have to stick out sideways here
    const over = S.comb === 'parting' && !hanging && drapes ? smooth(0.65, 0.3, y) * smooth(0.55, 0.2, z) : 0;      // 1 where it falls over the join with the long part
    const lift = S.lift * (0.5 + rnd()) * (hanging ? 0.4 : 1);
    let long = (coil ? 0.3 : S.long) * r * (0.7 + rnd() * 0.6);
    if (S.comb === 'back' && !hanging) long = Math.min(long, Math.hypot(x, y - 0.5, z + 1.02) * r * 0.95);       // ends at the tie
    if (S.comb === 'forward' && z > 0.45) long *= 0.72;                                                           // a fringe clear of the eyes
    if (S.comb === 'parting' && !hanging && z > 0.3) long *= 0.6;
    long *= 1 + 0.5 * over;
    q.copy(t).addScaledVector(n, lift).normalize();           // y: along the strand
    w.crossVectors(q, n).normalize();                         // x: across it
    n.crossVectors(w, q);                                     // z: away from the head
    const wide = S.wide * r * (0.75 + rnd() * 0.5), e = made * 16;
    p.addScaledVector(n, (hanging ? 0.035 : 0.012) * r * (0.3 + rnd()));
    matrices.set([w.x * wide, w.y * wide, w.z * wide, 0, q.x * long, q.y * long, q.z * long, 0, n.x, n.y, n.z, 0, p.x, p.y, p.z, 1], e);
    // follows the round of the skull, a little less than exactly, so tips stand free
    const bow = coil ? 1.5 / r : hanging ? 0.04 / r : (S.comb === 'out' ? 0.6 : S.comb === 'back' ? 0.62 : (0.46 + lift * 0.9) * (1 - 0.8 * over)) / r;
    strands.set([bow, (rnd() - 0.5) * 0.35, rnd(), S.curl * (0.5 + rnd())], made * 4);
    made++;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', card.p.clone()); out.setAttribute('uv', card.uv.clone()); out.setAttribute('normal', card.n.clone()); out.setIndex(card.i);
  out.setAttribute('aStrand', new THREE.InstancedBufferAttribute(strands.slice(0, made * 4), 4));
  return { geometry: out, matrices: new THREE.InstancedBufferAttribute(matrices.slice(0, made * 16), 16), count: made };
}

// The strands of one kind of head, kept with it and shared by everyone who has it.
export function growHair({ head, tail, grows }, person, { y, r }, hat) {
  const S = STYLES[person.hair];
  if (!S || hat || person.paint) return null;
  const hanging = tail && person.hair !== 'locs', most = person.hair === 'long' ? 0.5 : person.hair === 'bob' ? 0.4 : 0.22;
  return { style: person.hair, cap: plant(head, person.hairColor, S, Math.round(S.n * (hanging ? 1 - most : 1)), y, r, false, 77, grows, !!hanging), fall: hanging ? plant(tail, person.hairColor, S, Math.round(S.n * most), y, r, person.hair === 'bun' ? 'bun' : true, 131) : null };
}
export const dropHair = (h) => { for (const p of [h?.cap, h?.fall]) { p?.geometry.dispose(); p?.last?.dispose(); } };

export function hairMesh(part, material) {
  const m = new THREE.InstancedMesh(part.geometry, material, 0);
  m.instanceMatrix = part.matrices;
  part.last = m;
  m.count = part.count;
  m.userData.most = part.count;
  m.receiveShadow = true; m.castShadow = false; m.frustumCulled = false; m.raycast = () => {};
  return m;
}
// How many cards to draw at this distance (in body heights), and how much wider so it stays as full.
export function thin(mesh, wide, far) {
  const share = far < 2.2 ? 1 : far < 4.5 ? 0.6 : far < 8 ? 0.32 : far < 14 ? 0.16 : 0;
  mesh.visible = share > 0;
  if (!share) return;
  mesh.count = Math.max(1, Math.round(mesh.userData.most * share));
  wide.value = share === 1 ? 1 : share > 0.5 ? 1.25 : share > 0.2 ? 1.65 : 2.2;
}
export { hairMaterial };
