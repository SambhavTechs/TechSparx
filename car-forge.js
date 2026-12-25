// Car Forge: cars built the way a surface modeller builds them, not from boxes.
//   Body shell      a lofted skin: dozens of cross-sections along the length, each one a smooth spline from sill to
//                   roof centre, so the hood, shoulder line, deck and tail flow as one curved surface.
//   Wheel arches    the lower edge of the skin lifts into a true circular arch around each wheel, with a flared lip,
//                   a wheel-house and a floor pan, so the wheels sit inside the body like on a real car.
//   Glass-house     a second loft above the shoulder: sloped windscreen, side glass with tumblehome, a separate
//                   roof panel, A/B/C pillars, belt trim, mirrors and door handles.
//   Panel lines     door, bonnet and boot shut lines run along the real surface; lamps, grille, splitter, exhausts.
//   Wheels          lathe-turned tyres with a rounded shoulder and sidewall, multi-spoke rims, brake disc and caliper.
// Everything is generic: shapes are original TechSparx designs and carry no maker's name or badge.
import * as THREE from 'three';

const PI = Math.PI;
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const lerp = (a, b, t) => a + (b - a) * t;
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// A smooth height curve through [position, value] keys (cardinal spline, so no kinks between keys).
function curve(keys) {
  const n = keys.length;
  const slope = keys.map((_, i) => { const a = keys[Math.max(0, i - 1)], b = keys[Math.min(n - 1, i + 1)]; return b[0] === a[0] ? 0 : (b[1] - a[1]) / (b[0] - a[0]); });
  return (t) => {
    if (t <= keys[0][0]) return keys[0][1];
    if (t >= keys[n - 1][0]) return keys[n - 1][1];
    let i = 0;
    while (keys[i + 1][0] < t) i++;
    const [t0, y0] = keys[i], [t1, y1] = keys[i + 1], h = t1 - t0, s = (t - t0) / h, s2 = s * s, s3 = s2 * s;
    return (2 * s3 - 3 * s2 + 1) * y0 + (s3 - 2 * s2 + s) * h * slope[i] + (-2 * s3 + 3 * s2) * y1 + (s3 - s2) * h * slope[i + 1];
  };
}

// t runs from the tail (0) to the nose (1). Heights are in metres above the ground.
export const CARS = {
  sports_coupe: { L: 4.5, W: 1.88, wr: 0.34, sill: 0.15, wheels: [0.19, 0.8], hex: 0xc8283a, tumble: 0.68, crown: 0.03, doors: [0.36, 0.62], hood: 0.7, trunk: 0.2, kind: 'coupe',
    belt: [[0, 0.84], [0.1, 0.9], [0.3, 0.93], [0.52, 0.92], [0.7, 0.9], [0.86, 0.8], [0.96, 0.66], [1, 0.55]],
    roof: [[0, 0.5], [0.12, 0.9], [0.22, 1.12], [0.3, 1.24], [0.42, 1.29], [0.5, 1.27], [0.58, 1.19], [0.66, 1.02], [0.7, 0.92], [1, 0.5]] },
  supercar: { L: 4.5, W: 2.0, wr: 0.35, sill: 0.12, wheels: [0.18, 0.8], hex: 0xf0c419, tumble: 0.62, crown: 0.025, doors: [0.42, 0.64], hood: 0.78, kind: 'super',
    belt: [[0, 0.78], [0.1, 0.86], [0.3, 0.9], [0.5, 0.86], [0.7, 0.8], [0.9, 0.68], [1, 0.5]],
    roof: [[0, 0.4], [0.2, 0.85], [0.3, 1.05], [0.45, 1.12], [0.55, 1.1], [0.66, 0.98], [0.78, 0.82], [1, 0.5]] },
  family_sedan: { L: 4.75, W: 1.84, wr: 0.34, sill: 0.17, wheels: [0.2, 0.8], hex: 0x2a5fd0, tumble: 0.72, crown: 0.025, doors: [0.28, 0.45, 0.62], bpil: 0.45, hood: 0.76, trunk: 0.17, kind: 'sedan',
    belt: [[0, 0.98], [0.1, 1.0], [0.3, 1.02], [0.5, 1.04], [0.68, 1.0], [0.85, 0.93], [0.96, 0.8], [1, 0.62]],
    roof: [[0, 0.6], [0.16, 1.0], [0.24, 1.3], [0.34, 1.46], [0.5, 1.48], [0.6, 1.44], [0.68, 1.26], [0.74, 1.06], [1, 0.6]] },
  compact_hatchback: { L: 3.95, W: 1.74, wr: 0.3, sill: 0.16, wheels: [0.2, 0.79], hex: 0xe8731c, tumble: 0.74, crown: 0.025, doors: [0.3, 0.47, 0.64], bpil: 0.47, hood: 0.8, kind: 'hatch',
    belt: [[0, 0.96], [0.2, 1.0], [0.5, 1.0], [0.7, 0.97], [0.88, 0.88], [0.97, 0.74], [1, 0.62]],
    roof: [[0, 0.9], [0.06, 1.0], [0.14, 1.3], [0.3, 1.46], [0.5, 1.47], [0.62, 1.4], [0.72, 1.18], [0.8, 0.98], [1, 0.6]] },
  suv: { L: 4.65, W: 1.95, wr: 0.42, sill: 0.26, wheels: [0.2, 0.8], hex: 0x3a4a3a, tumble: 0.82, crown: 0.02, doors: [0.3, 0.47, 0.64], bpil: 0.47, hood: 0.78, kind: 'suv',
    belt: [[0, 1.2], [0.2, 1.22], [0.5, 1.24], [0.72, 1.2], [0.88, 1.12], [0.97, 0.98], [1, 0.85]],
    roof: [[0, 1.0], [0.03, 1.3], [0.1, 1.78], [0.3, 1.84], [0.55, 1.84], [0.66, 1.75], [0.76, 1.45], [0.82, 1.28], [1, 0.9]] },
  delivery_van: { L: 4.95, W: 2.0, wr: 0.4, sill: 0.25, wheels: [0.2, 0.8], hex: 0xf1f2f5, tumble: 0.95, crown: 0.015, doors: [0.62, 0.78], hood: 0.84, glass: [0.56, 0.88], kind: 'van',
    belt: [[0, 1.12], [0.5, 1.12], [0.7, 1.1], [0.88, 1.02], [0.97, 0.9], [1, 0.8]],
    roof: [[0, 2.12], [0.5, 2.12], [0.56, 2.0], [0.72, 1.94], [0.8, 1.84], [0.88, 1.4], [0.93, 1.1], [1, 0.8]] },
  pickup_truck: { L: 5.3, W: 2.0, wr: 0.43, sill: 0.28, wheels: [0.17, 0.78], range: [0.4, 1], hex: 0xe8731c, tumble: 0.8, crown: 0.02, doors: [0.5, 0.68], hood: 0.8, kind: 'pickup',
    belt: [[0.4, 1.2], [0.55, 1.22], [0.75, 1.18], [0.9, 1.1], [0.97, 0.98], [1, 0.85]],
    roof: [[0.4, 1.55], [0.45, 1.88], [0.6, 1.9], [0.7, 1.84], [0.78, 1.5], [0.85, 1.2], [1, 0.9]] },
};

// Parts anyone can swap in the Panel Workshop (workshop-lab.js). Missing values mean the car as designed.
export const CAR_PARTS = {
  bumper: { stock: 'As designed', sport: 'Sport splitter', wide: 'Wide race lip', guard: 'Bull guard' },
  hood: { stock: 'As designed', vented: 'Twin vents', scoop: 'Air scoop', stripes: 'Racing stripes' },
  roof: { stock: 'As designed', panorama: 'Glass roof', dark: 'Dark roof', rack: 'Roof rack' },
  spoiler: { stock: 'As designed', none: 'None', lip: 'Lip', wing: 'Wing', tall: 'Tall race wing' },
  rims: { stock: 'As designed', five: 'Five spoke', mesh: 'Fine mesh', disc: 'Closed disc', star: 'Star' },
};
export function forgeCar(id, kit, tune = {}) {
  const s = CARS[id], { M, group, part, rb, cyl } = kit;
  const { L, W, wr } = s, belt = curve(s.belt), roof = curve(s.roof);
  const [t0, t1] = s.range ?? [0, 1];
  const X = (t) => (t - 0.5) * L;
  const wheelX = s.wheels.map(X), ra = wr + 0.07, crown = s.crown;
  const paint = M('paint', tune.paint ? new THREE.Color(tune.paint).getHex() : s.hex), glass = M('glass', 0x1a2330), dark = M('plastic', 0x0c0d0f), chrome = M('chrome', 0xe0e4ea), metal = M('metal', 0x2a2d33);
  const kids = [];
  const halfW = (t) => (W / 2) * Math.sqrt(sstep(0, 0.06, t)) * Math.sqrt(sstep(0, 0.1, 1 - t));
  const bottom = (t) => {                                       // the lower edge lifts into a circular arch round each wheel
    let b = s.sill;
    for (const wx of wheelX) { const d = Math.abs(X(t) - wx); if (d < ra) b = Math.max(b, wr + Math.sqrt(ra * ra - d * d) * 0.98); }
    return Math.min(b, belt(t) - 0.16);
  };
  const half = (t) => {                                         // one side of the body cross-section, sill to roof centre
    const w = halfW(t), b = bottom(t), bt = belt(t);
    return new THREE.SplineCurve([[w * 0.9, b], [w * 0.985, b + 0.09], [w, (b + bt) / 2], [w * 0.975, bt - 0.08], [w * 0.87, bt - 0.004], [w * 0.5, bt + crown * 0.8], [0, bt + crown]].map(([z, y]) => new THREE.Vector2(z, y)));
  };
  const hh = (t) => Math.max(0, roof(t) - belt(t));             // height of the glass-house above the shoulder
  const house = (t) => {
    const w = halfW(t), bt = belt(t), h = hh(t), rw = w * s.tumble;
    return new THREE.SplineCurve([[w * 0.87, bt], [lerp(w * 0.87, rw, 0.4), bt + h * 0.5], [rw + 0.04 * Math.min(1, h * 8), bt + h * 0.93], [rw, bt + h], [rw * 0.5, bt + h + 0.012], [0, bt + h + 0.02]].map(([z, y]) => new THREE.Vector2(z, y)));
  };
  const roofPanel = (t) => { const w = halfW(t), bt = belt(t), h = hh(t), rw = w * s.tumble; return new THREE.SplineCurve([[rw * 0.98, bt + h + 0.004], [rw * 0.5, bt + h + 0.017], [0, bt + h + 0.025]].map(([z, y]) => new THREE.Vector2(z, y))); };

  function loft(from, to, section, samples) {                    // a skin through the cross-sections between two stations
    const N = Math.max(2, Math.round((to - from) * L * 38)), rings = [];
    for (let i = 0; i <= N; i++) {
      const t = lerp(from, to, i / N), x = X(t), pts = section(t).getPoints(samples);
      rings.push([...pts.map((p) => new THREE.Vector3(x, p.y, p.x)), ...pts.slice(0, -1).reverse().map((p) => new THREE.Vector3(x, p.y, -p.x))]);
    }
    const n = rings[0].length, pos = new Float32Array(rings.length * n * 3), index = [];
    rings.forEach((r, i) => r.forEach((p, j) => p.toArray(pos, (i * n + j) * 3)));
    for (let i = 0; i < N; i++) for (let j = 0; j < n - 1; j++) { const a = i * n + j, b = a + n, c = a + 1, d = b + 1; index.push(a, b, c, b, d, c); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setIndex(index);
    g.computeVertexNormals();
    return part(g, null);
  }
  const skin = (from, to, section, samples, mat) => { const m = loft(from, to, section, samples); m.material = mat; kids.push(m); };
  const tube = (pts, r, mat, seg = 40) => kids.push(part(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), seg, r, 6), mat));
  const onBody = (t, u, side) => { const p = half(t).getPoint(u); return new THREE.Vector3(X(t), p.y, side * p.x * 1.004); };

  /* ---- the body skin, the glass-house and the roof panel ---- */
  skin(t0, t1, half, 26, paint);
  const [ga, gb] = s.glass ?? [0, 1];
  if (ga > t0) skin(t0, ga, house, 14, paint);
  skin(Math.max(t0, ga), Math.min(t1, gb), house, 14, glass);
  if (gb < t1) skin(gb, t1, house, 14, paint);
  const cab = [];
  for (let i = 0; i <= 240; i++) { const t = lerp(t0, t1, i / 240); if (hh(t) > 0.02 && t >= ga && t <= gb) cab.push(t); }
  if (cab.length > 3) {
    const peak = Math.max(...cab.map(hh)), flat = cab.filter((t) => hh(t) >= peak - 0.05);
    if (s.glass === undefined && flat.length > 3) skin(flat[0], flat.at(-1), roofPanel, 8, tune.roof === 'panorama' ? glass : tune.roof === 'dark' ? dark : paint);
    for (const side of [-1, 1]) {
      tube(cab.filter((_, i) => i % 6 === 0).map((t) => new THREE.Vector3(X(t), belt(t) + hh(t) + 0.006, side * halfW(t) * s.tumble * 0.99)), 0.022, paint, 60);   // roof rail with the A and C pillars
      tube(cab.filter((_, i) => i % 6 === 0).map((t) => new THREE.Vector3(X(t), belt(t) + 0.006, side * halfW(t) * 0.875)), 0.011, chrome, 60);                      // window trim along the shoulder
      if (s.bpil) { const t = s.bpil, w = halfW(t); tube([new THREE.Vector3(X(t), belt(t), side * w * 0.87), new THREE.Vector3(X(t), belt(t) + hh(t), side * w * s.tumble)], 0.032, dark, 4); }
    }
  }

  /* ---- shut lines on the real surface, arch lips, wheels and the floor pan ---- */
  for (const side of [-1, 1]) {
    for (const t of s.doors) tube(Array.from({ length: 9 }, (_, i) => onBody(t, lerp(0.2, 0.7, i / 8), side)), 0.0045, dark, 12);
    tube([onBody(s.doors[0] - 0.03, 0.07, side), onBody(s.doors.at(-1) + 0.03, 0.07, side)], 0.02, dark, 6);              // rocker panel
    if (s.hood) {
      tube(Array.from({ length: 6 }, (_, i) => onBody(s.hood, lerp(1, 0.62, i / 5), side)), 0.0045, dark, 12);                 // bonnet cut
      tube(Array.from({ length: 6 }, (_, i) => onBody(lerp(s.hood, 0.94, i / 5), 0.62, side)), 0.0045, dark, 12);
    }
    if (s.trunk) {
      tube(Array.from({ length: 6 }, (_, i) => onBody(s.trunk, lerp(1, 0.62, i / 5), side)), 0.0045, dark, 12);                // boot cut
      tube(Array.from({ length: 6 }, (_, i) => onBody(lerp(s.trunk, 0.06, i / 5), 0.62, side)), 0.0045, dark, 12);
    }
    const ht = s.doors[0] + 0.045;
    kids.push(part(rb(0.14, 0.018, 0.014, 0.006), chrome, X(ht), belt(ht) - 0.09, side * halfW(ht) * 1.003));   // door handle
    const mt = s.hood - 0.06, mp = onBody(mt, 0.8, side);
    const mirror = part(new THREE.SphereGeometry(1, 16, 12), paint, mp.x, mp.y + 0.1, side * (halfW(mt) + 0.08));
    mirror.scale.set(0.1, 0.065, 0.14);
    kids.push(mirror, part(rb(0.05, 0.03, 0.1, 0.01), dark, mp.x, mp.y + 0.03, side * (halfW(mt) + 0.02)));                  // mirror
    const wheelZ = side * (W / 2 - 0.15);
    wheelX.forEach((wx) => {
      const lip = Array.from({ length: 24 }, (_, i) => { const a = (i / 23) * PI; return new THREE.Vector3(wx + Math.cos(a) * ra * 0.985, wr + Math.sin(a) * ra * 0.985, side * halfW((wx / L) + 0.5) * 0.997); });
      tube(lip, 0.014, dark, 30);
      const well = new THREE.CylinderGeometry(ra * 0.97, ra * 0.97, 0.5, 24, 1, true, PI / 2, PI);
      const ix = well.index.array; for (let i = 0; i < ix.length; i += 3) { const k = ix[i + 1]; ix[i + 1] = ix[i + 2]; ix[i + 2] = k; }                                  // faces turned inwards
      kids.push(part(well, dark, wx, wr, side * (W / 2 - 0.36), PI / 2, 0, 0));
      kids.push(wheel(wx, wr, wheelZ, side));
    });
  }
  const f0 = Math.max(t0, 0.04);
  kids.push(part(rb(L * (0.96 - f0), 0.04, W * 0.84, 0.01), dark, (X(f0) + X(0.96)) / 2, s.sill + 0.015, 0));

  function wheel(x, r, z, side) {                                // lathe tyre, multi-spoke rim, brake disc and caliper
    const tw = s.kind === 'super' ? 0.3 : s.kind === 'pickup' || s.kind === 'suv' ? 0.27 : 0.23, rr = r * (s.kind === 'suv' || s.kind === 'pickup' ? 0.6 : 0.68), g = [];
    const prof = [[rr * 0.98, -tw * 0.42], [rr + (r - rr) * 0.3, -tw * 0.5], [r * 0.965, -tw * 0.47], [r, -tw * 0.3], [r, tw * 0.3], [r * 0.965, tw * 0.47], [rr + (r - rr) * 0.3, tw * 0.5], [rr * 0.98, tw * 0.42]].map(([a, b]) => new THREE.Vector2(a, b));
    g.push(part(new THREE.LatheGeometry(prof, 40), M('rubber', 0x1b1c1f), 0, 0, 0, PI / 2, 0, 0));
    g.push(part(new THREE.TorusGeometry(rr * 0.97, 0.016, 8, 40), M('chrome', 0xdde1e8), 0, 0, tw * 0.44));
    g.push(part(cyl(rr * 0.96, rr * 0.96, 0.03, 32), dark, 0, 0, tw * 0.3, PI / 2, 0, 0));
    const rims = tune.rims ?? 'stock', spokes = { five: 5, mesh: 20, disc: 0, star: 6 }[rims] ?? (s.kind === 'super' ? 5 : 10);
    if (rims === 'disc') g.push(part(cyl(rr * 0.9, rr * 0.93, 0.03, 40), M('chrome', 0xdde1e8), 0, 0, tw * 0.4, PI / 2, 0, 0));
    if (rims === 'star') for (let i = 0; i < 6; i++) { const a = (i / 6) * PI * 2 + 0.2; for (const d of [-0.16, 0.16]) g.push(part(rb(rr * 0.8, 0.026, 0.024, 0.008), M('chrome', 0xdde1e8), Math.cos(a + d * 0.7) * rr * 0.47, Math.sin(a + d * 0.7) * rr * 0.47, tw * 0.41, 0, 0, a - d)); }
    else for (let i = 0; i < spokes; i++) { const a = (i / spokes) * PI * 2 + 0.2; g.push(part(rb(rr * 0.82, spokes === 5 ? 0.075 : 0.036, 0.024, 0.008), M('chrome', 0xdde1e8), Math.cos(a) * rr * 0.46, Math.sin(a) * rr * 0.46, tw * 0.4, 0, 0, a)); }
    g.push(part(cyl(rr * 0.17, rr * 0.17, 0.05, 20), M('chrome', 0xdde1e8), 0, 0, tw * 0.42, PI / 2, 0, 0));
    g.push(part(cyl(rr * 0.78, rr * 0.78, 0.025, 36), M('metal', 0x8f949c), 0, 0, tw * 0.1, PI / 2, 0, 0), part(rb(rr * 0.34, rr * 0.4, 0.07, 0.02), M('paint', 0xc8283a), rr * 0.5, rr * 0.2, tw * 0.1));
    const w = group(g);
    w.position.set(x, r, z);
    if (side < 0) w.rotation.y = PI;
    w.rotation.order = 'YXZ'; w.rotation.x = (tune.camber ?? 0) * PI / 180;        // the top leans in, like a race car
    w.userData.wheel = true;
    return w;
  }

  /* ---- lamps, grille, bumpers, exhausts and the details that make each type ---- */
  const nose = 0.945, tail = 0.05, headlamp = M('plastic', 0xfff3c4), taillamp = M('plastic', 0xcc1f1f);
  for (const side of [-1, 1]) {
    const hp = onBody(nose, 0.68, side), tp = onBody(Math.max(tail, t0 + 0.01), 0.68, side);
    const lamp = (mesh, sx, sy, sz, ry) => { mesh.scale.set(sx, sy, sz); mesh.rotation.y = ry; kids.push(mesh); };
    lamp(part(new THREE.SphereGeometry(1, 20, 12), headlamp, hp.x, hp.y, hp.z * 0.98), 0.06, 0.045, s.kind === 'super' ? 0.2 : 0.17, side * 0.5);
    if (t0 < 0.1) lamp(part(new THREE.SphereGeometry(1, 20, 12), taillamp, tp.x, tp.y, tp.z * 0.98), 0.05, 0.05, s.kind === 'super' ? 0.22 : 0.15, -side * 0.4);
    if (t0 < 0.1) kids.push(part(cyl(0.04, 0.035, 0.22, 16), chrome, -L / 2 + 0.05, s.sill + 0.05, side * W * 0.18, 0, 0, PI / 2));     // exhaust tip
  }
  const nz = belt(0.985), grilleY = (s.sill + nz) / 2 - 0.03;
  kids.push(part(rb(0.05, nz - s.sill - 0.17, W * 0.34, 0.02), dark, X(0.985), grilleY, 0), part(rb(0.1, 0.05, W * 0.7, 0.02), dark, X(0.99), s.sill + 0.03, 0));
  for (let i = 0; i < 4; i++) kids.push(part(rb(0.03, 0.012, W * 0.3, 0.004), chrome, X(0.99), grilleY - 0.06 + i * 0.05, 0));
  const spoiler = tune.spoiler ?? 'stock';
  if (s.kind === 'coupe' && spoiler === 'stock') kids.push(part(rb(0.4, 0.04, W * 0.88, 0.015), paint, -L / 2 + 0.2, s.belt[1][1] + 0.1, 0));
  if (s.kind === 'coupe') kids.push(part(rb(0.8, 0.02, 0.5, 0.01), dark, X(0.8), belt(0.8) + crown + 0.004, 0));                          // ducktail and bonnet vent
  if (s.kind === 'super') {
    for (const side of [-1, 1]) kids.push(part(rb(0.8, 0.22, 0.12, 0.04), dark, X(0.3), 0.55, side * (W / 2 - 0.02)), ...(spoiler === 'stock' ? [part(rb(0.04, 0.3, 0.014, 0.004), dark, -L / 2 + 0.2, 1.12, side * W * 0.42), part(rb(0.04, 0.3, 0.014, 0.004), paint, -L / 2 + 0.2, 1.12, side * W * 0.46)] : []));       // side intakes and wing end plates
    if (spoiler === 'stock') kids.push(part(rb(0.46, 0.035, W * 0.92, 0.012), paint, -L / 2 + 0.18, 1.2, 0), part(rb(0.1, 0.3, 0.08, 0.02), dark, -L / 2 + 0.2, 1.0, 0));
    kids.push(part(rb(0.5, 0.05, W * 0.6, 0.02), dark, -L / 2 + 0.2, s.sill + 0.04, 0));
  }
  if (s.kind === 'suv') for (const side of [-1, 1]) { tube([new THREE.Vector3(X(0.1), belt(0.1) + hh(0.1) + 0.04, side * halfW(0.1) * 0.85), new THREE.Vector3(X(0.62), belt(0.62) + hh(0.62) + 0.04, side * halfW(0.62) * 0.85)], 0.016, chrome, 8); kids.push(part(rb(2.4, 0.06, 0.12, 0.02), dark, 0, s.sill + 0.06, side * (W / 2 + 0.02))); }
  if (s.kind === 'van') kids.push(part(rb(0.4, 0.1, 0.5, 0.03), dark, -0.5, 2.18, 0), part(rb(0.04, 0.9, W * 0.7, 0.01), dark, -L / 2 - 0.005, 1.1, 0));
  if (s.kind === 'pickup') {                                     // open bed: arched side panels, floor, bulkhead and tailgate
    const bx0 = -L / 2, bx1 = X(t0) - 0.02, top = 1.2, side = new THREE.Shape();
    side.moveTo(bx0, s.sill); side.lineTo(wheelX[0] - ra, s.sill); side.absarc(wheelX[0], wr, ra, PI, 0, true); side.lineTo(bx1, s.sill); side.lineTo(bx1, top); side.lineTo(bx0, top);
    for (const sd of [-1, 1]) {
      const g = new THREE.ExtrudeGeometry(side, { depth: 0.07, bevelEnabled: false }); g.translate(0, 0, -0.035);
      kids.push(part(g, paint, 0, 0, sd * (W / 2 - 0.04)), part(rb(bx1 - bx0, 0.05, 0.12, 0.02), chrome, (bx0 + bx1) / 2, top + 0.01, sd * (W / 2 - 0.04)));
    }
    kids.push(part(rb(bx1 - bx0, 0.05, W - 0.1, 0.01), dark, (bx0 + bx1) / 2, s.sill + 0.6, 0), part(rb(0.06, top - s.sill - 0.4, W - 0.1, 0.02), paint, bx0 + 0.03, (top + s.sill + 0.4) / 2, 0),
      part(rb(0.05, 0.7, W - 0.12, 0.02), paint, bx1 - 0.02, 1.2, 0), part(rb(0.04, 0.7, W * 0.7, 0.01), glass, bx1 + 0.01, 1.55, 0));
  }

  /* ---- swapped parts from the Panel Workshop ---- */
  const deck = Math.max(t0, 0.06), deckY = Math.max(belt(deck), hh(deck) > 0.3 ? belt(deck) + hh(deck) : 0) + crown, tailX = X(t0);
  if (spoiler === 'lip') kids.push(part(rb(0.16, 0.035, W * 0.8, 0.014), paint, tailX + 0.14, deckY + 0.03, 0, 0, 0, -0.18));
  if (spoiler === 'wing' || spoiler === 'tall') {
    const up = spoiler === 'tall' ? 0.42 : 0.22, deep = spoiler === 'tall' ? 0.42 : 0.3;
    kids.push(part(rb(deep, 0.035, W * 0.94, 0.014), paint, tailX + 0.2, deckY + up, 0, 0, 0, -0.1));
    if (spoiler === 'tall') kids.push(part(rb(deep * 0.5, 0.026, W * 0.94, 0.01), dark, tailX + 0.08, deckY + up + 0.08, 0, 0, 0, -0.35));
    for (const sd of [-1, 1]) kids.push(part(rb(0.09, up + 0.05, 0.03, 0.01), dark, tailX + 0.22, deckY + up / 2 - 0.02, sd * W * 0.26), part(rb(deep + 0.06, 0.16, 0.018, 0.006), paint, tailX + 0.2, deckY + up, sd * W * 0.47));
  }
  const bumper = tune.bumper ?? 'stock', frontX = X(0.985), hoodT = (s.hood ?? 0.76) + 0.07;
  if (bumper === 'sport' || bumper === 'wide') {
    const w = bumper === 'wide' ? 1.04 : 0.92;
    kids.push(part(rb(0.34, 0.03, W * w, 0.012), dark, frontX - 0.02, s.sill - 0.005, 0));
    for (const sd of [-1, 1]) kids.push(part(rb(0.26, 0.12, 0.02, 0.006), dark, frontX - 0.05, s.sill + 0.06, sd * W * w * 0.49), part(rb(0.06, 0.13, W * 0.16, 0.02), dark, X(0.965), s.sill + 0.2, sd * W * 0.32));
    if (bumper === 'wide') for (const sd of [-1, 1]) kids.push(part(rb(0.2, 0.02, 0.16, 0.006), paint, X(0.95), s.sill + 0.28, sd * W * 0.5, 0, 0, 0.3));
  }
  if (bumper === 'guard') {
    for (const y of [s.sill + 0.12, s.sill + 0.38, s.sill + 0.58]) tube([-1, -0.6, 0, 0.6, 1].map((k) => new THREE.Vector3(frontX + 0.16 - Math.abs(k) ** 3 * 0.16, y, k * W * 0.4)), 0.028, chrome, 20);
    for (const sd of [-1, 1]) tube([new THREE.Vector3(frontX + 0.13, s.sill + 0.05, sd * W * 0.2), new THREE.Vector3(frontX + 0.13, s.sill + 0.62, sd * W * 0.2)], 0.028, chrome, 6);
  }
  const hoodY = (t) => belt(t) + crown + 0.006;
  if (tune.hood === 'vented') for (const sd of [-1, 1]) for (let i = 0; i < 4; i++) kids.push(part(rb(0.05, 0.022, W * 0.17, 0.008), dark, X(hoodT) + i * 0.09, hoodY(hoodT + (i * 0.09) / L) + 0.004, sd * W * 0.2, 0, 0, 0.35));
  if (tune.hood === 'scoop') kids.push(part(rb(0.62, 0.13, 0.52, 0.055, 4), paint, X(hoodT) + 0.05, hoodY(hoodT) + 0.035, 0, 0, 0, -0.05), part(rb(0.03, 0.075, 0.42, 0.01), dark, X(hoodT) + 0.362, hoodY(hoodT + 0.07) + 0.05, 0));
  if (tune.hood === 'stripes') {                                  // two bands that follow the bonnet, the roof and the tail
    const white = M('paint', 0xf1f2f5), h = (t) => belt(t) + crown + (hh(t) > 0.02 ? hh(t) + 0.03 : 0.004);
    for (const [a, b] of [[s.hood ?? 0.76, 0.96], ...(cab.length > 3 && !s.glass ? [[cab.find((t) => hh(t) > Math.max(...cab.map(hh)) - 0.05), cab.filter((t) => hh(t) > Math.max(...cab.map(hh)) - 0.05).at(-1)]] : [])]) for (const sd of [-1, 1]) {
      const g = new THREE.PlaneGeometry(1, 0.2, 30, 1), p = g.attributes.position;
      for (let i = 0; i < p.count; i++) { const t = lerp(a, b, p.getX(i) + 0.5); p.setXYZ(i, X(t), h(t) + 0.004, sd * 0.17 + p.getY(i) * -1); }
      g.computeVertexNormals(); kids.push(part(g, white));
    }
  }
  if (tune.roof === 'rack' && cab.length > 3) {
    const top = Math.max(...cab.map((t) => belt(t) + hh(t))), at = cab.filter((t) => hh(t) > Math.max(...cab.map(hh)) - 0.06), a = X(at[0]), b = X(at.at(-1));
    for (const sd of [-1, 1]) kids.push(part(rb(b - a, 0.03, 0.04, 0.012), dark, (a + b) / 2, top + 0.1, sd * W * 0.3));
    for (let i = 0; i <= 4; i++) kids.push(part(rb(0.035, 0.022, W * 0.62, 0.008), dark, lerp(a, b, i / 4), top + 0.115, 0));
    for (const sd of [-1, 1]) for (const x of [a + 0.08, b - 0.08]) kids.push(part(cyl(0.014, 0.014, 0.1, 10), dark, x, top + 0.05, sd * W * 0.3));
  }
  // ride height: the wheels stay on the road, everything else goes up or down
  const lift = (tune.ride ?? 0) / 100;
  if (lift) for (const k of kids) if (!k.userData.wheel) k.position.y += lift;
  const all = group(kids);
  // where the headlights are, for their glow
  all.userData.lamps = [-1, 1].map((side) => { const p = onBody(nose, 0.68, side); return [p.x, p.y + lift, p.z * 0.98]; });
  return all;
}
