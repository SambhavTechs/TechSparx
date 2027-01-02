// The extra punch while a move plays: a ribbon of light behind the blade (or the fist, or the foot) and a small camera
// shake when a hit lands. Both follow the moves' own timing (fight-clips.js), so a hit-stop or a hold moves them too.
//
// Each ribbon is one ring of points made at the start and written over, round and round. Nothing is made or thrown away
// while a move plays, and the shake is taken off again after every frame, so the camera itself never drifts.

import * as THREE from 'three';

const SLOTS = 128, LIFE = 0.2;                       // points in the ring, seconds a point glows
const V3 = () => new THREE.Vector3();
const BONE = { handR: 7, handL: 4, footR: 13, footL: 10 }, PLACE = { handR: 'hand', handL: 'left' };

function curve(out, a, b, c, d, t) {                           // a smooth line through b and c
  const t2 = t * t, t3 = t2 * t, w0 = -0.5 * t3 + t2 - 0.5 * t, w1 = 1.5 * t3 - 2.5 * t2 + 1, w2 = -1.5 * t3 + 2 * t2 + 0.5 * t, w3 = 0.5 * t3 - 0.5 * t2;
  return out.set(a.x * w0 + b.x * w1 + c.x * w2 + d.x * w3, a.y * w0 + b.y * w1 + c.y * w2 + d.y * w3, a.z * w0 + b.z * w1 + c.z * w2 + d.z * w3);
}

class Ribbon {
  constructor(clock, effects) {
    const g = this.geometry = new THREE.BufferGeometry(), index = [], side = new Float32Array(SLOTS * 2);
    this.at = new Float32Array(SLOTS * 6); this.born = new Float32Array(SLOTS * 2).fill(-10);
    for (let i = 0; i < SLOTS; i++) { const a = i * 2, b = ((i + 1) % SLOTS) * 2; index.push(a, a + 1, b, b, a + 1, b + 1); side[a + 1] = 1; }
    this.pos = new THREE.BufferAttribute(this.at, 3).setUsage(THREE.DynamicDrawUsage); this.age = new THREE.BufferAttribute(this.born, 1).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.pos); g.setAttribute('aBorn', this.age); g.setAttribute('aSide', new THREE.BufferAttribute(side, 1)); g.setIndex(index);
    this.color = new THREE.Color('#6fe9ff');
    this.mesh = new THREE.Mesh(g, effects ? effects.trail(clock, this.color, LIFE) : new THREE.ShaderMaterial({
      uniforms: { uNow: clock, uColor: { value: this.color } }, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, toneMapped: false,
      vertexShader: `attribute float aBorn, aSide; uniform float uNow; varying float vLife, vSide;
        void main() { vLife = clamp(1.0 - (uNow - aBorn) / ${LIFE.toFixed(2)}, 0.0, 1.0); vSide = aSide; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `uniform vec3 uColor; varying float vLife, vSide;
        void main() { float body = vLife * vLife * smoothstep(0.0, 0.55, vSide), edge = smoothstep(0.82, 1.0, vSide) * vLife; if (body < 0.004) discard;
          gl_FragColor = vec4(mix(uColor, vec3(1.0), edge * 0.75) * (0.55 + 1.1 * edge), body * 0.85); }`,
    }));
    Object.assign(this.mesh, { frustumCulled: false, visible: false, renderOrder: 12, raycast() {} });
    this.head = 0; this.count = 0; this.until = 0; this.owner = null;
    this.base = [V3(), V3(), V3(), V3()]; this.tip = [V3(), V3(), V3(), V3()]; this.b = V3(); this.t = V3();
  }
  put(base, tip, born) {
    const { at, born: ages } = this, h = this.head, i = h * 6;
    at[i] = base.x; at[i + 1] = base.y; at[i + 2] = base.z; at[i + 3] = tip.x; at[i + 4] = tip.y; at[i + 5] = tip.z; ages[h * 2] = ages[h * 2 + 1] = born;
    this.head = (h + 1) % SLOTS;
    // the next place in the ring sits on this one and is already dark, so the end never joins up with the start
    const n = this.head, j = n * 6; at.copyWithin(j, i, i + 6); ages[n * 2] = ages[n * 2 + 1] = -10;
  }
  add(base, tip, now, fine) {
    const B = this.base, T = this.tip;
    if (!this.count) { for (let i = 0; i < 4; i++) { B[i].copy(base); T[i].copy(tip); } this.put(base, tip, -10); this.put(base, tip, now); this.count = 1; return; }
    if (T[3].distanceToSquared(tip) < 1e-6 && B[3].distanceToSquared(base) < 1e-6) return;                 // a held drawing leaves no new trail
    const b0 = B[0], t0 = T[0]; B[0] = B[1]; B[1] = B[2]; B[2] = B[3]; B[3] = b0.copy(base); T[0] = T[1]; T[1] = T[2]; T[2] = T[3]; T[3] = t0.copy(tip);
    for (let i = 1; i <= fine; i++) { const k = i / fine; this.put(curve(this.b, B[0], B[1], B[2], B[3], k), curve(this.t, T[0], T[1], T[2], T[3], k), now); }
    this.count++;
  }
  end(now) { if (this.count) { this.put(this.base[3], this.tip[3], now); this.put(this.base[3], this.tip[3], -10); } this.count = 0; }
}

export function initJuice(app) {
  const { scene, camera, world } = app, clock = { value: 0 }, calm = matchMedia('(prefers-reduced-motion: reduce)');
  const ribbons = [0, 1, 2].map(() => new Ribbon(clock, app.effects));
  for (const r of ribbons) { scene.add(r.mesh); app.overlays.push(r.mesh); }
  const all = ribbons.map((r) => r.mesh); app.hiddenInPictures.push(() => all);

  const ends = new WeakMap(), low = V3(), high = V3(), far = V3();
  // The two ends of a held thing along its longest side, worked out once for each shape.
  function endsOf(o) {
    let e = ends.get(o.geometry);
    if (!e) {
      if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
      const b = o.geometry.boundingBox, c = b.getCenter(V3()), s = b.getSize(V3()), axis = s.y >= s.x && s.y >= s.z ? 'y' : s.x >= s.z ? 'x' : 'z';
      e = { a: c.clone(), b: c.clone() }; e.a[axis] = b.min[axis]; e.b[axis] = b.max[axis]; ends.set(o.geometry, e);
    }
    return e;
  }
  function heldIn(o, place) { const id = o.userData.id, list = world.children; for (let i = 0; i < list.length; i++) { const s = list[i].userData.socket; if (s && s.to === id && s.at === place) return list[i]; } return null; }
  function reach(o, end) {                                       // sets low and high, false when there is nothing to follow
    const place = PLACE[end], item = place && heldIn(o, place);
    if (item) {
      const e = endsOf(item); low.copy(e.a).applyMatrix4(item.matrixWorld); high.copy(e.b).applyMatrix4(item.matrixWorld);
      const bones = app.livingBody?.parts(o)?.bones; if (bones) { far.setFromMatrixPosition(bones[BONE[end]].matrixWorld); if (far.distanceToSquared(low) > far.distanceToSquared(high)) { far.copy(low); low.copy(high); high.copy(far); } }
      low.lerp(high, 0.28); return true;                         // from just above the grip to the tip
    }
    const bones = app.livingBody?.parts(o)?.bones; if (!bones) return false;
    high.setFromMatrixPosition(bones[BONE[end]].matrixWorld); low.setFromMatrixPosition(bones[BONE[end] - 1].matrixWorld);
    low.lerp(high, 0.72); far.copy(high).sub(low).multiplyScalar(0.35); high.add(far); return true;
  }
  const ribbonOf = (o, make) => { let spare = null; for (let i = 0; i < 3; i++) { const r = ribbons[i]; if (r.owner === o) return r; if (!r.count && (!spare || r.until < spare.until)) spare = r; } if (make && spare) spare.owner = o; return make ? spare : null; };

  const LOOK = { trail: true, shake: true, color: '#6fe9ff' };
  const lookOf = (o) => o.userData.person?.anim?.juice ?? LOOK;
  function follow(o, a) {
    const look = lookOf(o), { swings } = a.clip; let on = null;
    if (look.trail !== false && !a.paused) for (let i = 0; i < swings.length; i++) if (a.t >= swings[i].from && a.t <= swings[i].to) { on = swings[i]; break; }
    const r = ribbonOf(o, !!on);
    if (!r) return;
    if (!on) { if (r.count) r.end(clock.value); return; }
    if (!reach(o, on.end)) return;
    if (r.end_ !== on.end) { if (r.count) r.end(clock.value); r.end_ = on.end; }
    if (!r.count) r.color.set(look.color ?? LOOK.color);
    r.add(low, high, clock.value, fine); r.until = clock.value + LIFE;
  }
  let fine = 4;                                                  // points between two frames: fewer on a fast screen, so the ring never runs out
  app.frameHooks.push((dt) => {
    clock.value += dt; fine = dt < 0.01 ? 1 : 4;
    if (clock.value > 3600) { clock.value = 0; for (const r of ribbons) { r.born.fill(-10); r.until = 0; } }      // keeps the numbers small on the graphics card
    app.actions.each(follow);
    for (let i = 0; i < 3; i++) {
      const r = ribbons[i]; if (r.owner && !app.actions.busy(r.owner) && r.count) r.end(clock.value);
      const lit = r.until > clock.value; if (lit) r.pos.needsUpdate = r.age.needsUpdate = true; r.mesh.visible = lit;
    }
    shake.power *= Math.exp(-11 * dt); shake.t += dt; if (shake.power < 0.01) shake.power = 0;
  });

  /* ------------------------------------------------------------ the shake */

  const shake = { power: 0, t: 0 }, spot = V3(), side = V3(), up = V3(), inner = app.renderFrame;
  app.renderFrame = (picture = false) => {
    if (picture || !shake.power || app.shading?.mode === 'spark') { inner(picture); return; }
    const s = shake.power * Math.min(6, Math.max(1, app.possessed ? 1.6 : camera.position.distanceTo(app.controls.target))) * 0.0075;
    side.setFromMatrixColumn(camera.matrixWorld, 0); up.setFromMatrixColumn(camera.matrixWorld, 1); spot.copy(camera.position);
    camera.position.addScaledVector(side, Math.sin(shake.t * 97) * s).addScaledVector(up, Math.sin(shake.t * 121 + 1.3) * s); camera.updateMatrixWorld();
    try { inner(picture); } finally { camera.position.copy(spot); camera.updateMatrixWorld(); }
  };

  app.juice = { lookOf, reach: (o, end, a, b) => reach(o, end) && (a.copy(low), b.copy(high), true), heldIn, endsOf, impact(o, power = 1) { if (!calm.matches && lookOf(o).shake !== false) shake.power = Math.max(shake.power, power); } };
}
