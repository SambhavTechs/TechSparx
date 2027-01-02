// Studio Ray Trace. The path tracer is made for three.js's older WebGL renderer, so it gets one of its own,
// on a second canvas over the first, and a plain copy of what stands in the Workshop. index.html's import map
// gives the tracer, and only the tracer, that older three.js.
const CLASSIC = 'https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js', TRACER = 'https://cdn.jsdelivr.net/npm/three-gpu-pathtracer@0.0.23/build/index.module.js';
const PANELS = [[[14, 16, 12], 0.27, 0xfff0e0, 5.5], [[0, 30, 0], 0.27, 0xf2f5ff, 1.15], [[-22, 9, -6], 0.17, 0xdbe7ff, 4.5], [[20, 8, -18], 0.14, 0xfff6ec, 2.2], [[0, -2, 28], 0.19, 0xffffff, 0.9]], MOST = 400;

export async function startTracer(engine) {
  const [C, lib] = await Promise.all([import(CLASSIC), import(TRACER)]), renderer = new C.WebGLRenderer({ antialias: false, preserveDrawingBuffer: true }), canvas = renderer.domElement, tracer = new lib.WebGLPathTracer(renderer);
  Object.assign(renderer, { toneMapping: C.ACESFilmicToneMapping, outputColorSpace: C.SRGBColorSpace }); canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none'; canvas.hidden = true; canvas.setAttribute('aria-hidden', 'true'); engine.container.append(canvas);
  Object.assign(tracer, { minSamples: 1, renderDelay: 0, fadeDuration: 0, dynamicLowRes: false, rasterizeScene: false, filterGlossyFactor: 0.5, bounces: 6, transmissiveBounces: 8 }); tracer.tiles.set(2, 2);
  const eye = new C.PerspectiveCamera(), env = new lib.ProceduralEquirectTexture(512, 256), pictures = new Map(); let made = [], scene = null;
  {                                                              // the studio's walls and softboxes, as the tracer's surroundings
    const top = new C.Color(0x8a909c), middle = new C.Color(0x4a4f5a), bottom = new C.Color(0x1d2026), dir = new C.Vector3(), panels = PANELS.map(([d, r, c, s]) => ({ dir: new C.Vector3(...d).normalize(), r, color: new C.Color(c).multiplyScalar(s) }));
    env.generationCallback = (polar, uv, at, color) => { dir.setFromSpherical(polar); color.copy(middle).lerp(dir.y > 0 ? top : bottom, Math.min(1, dir.y > 0 ? dir.y : -dir.y * 2)); for (const p of panels) { const a = dir.angleTo(p.dir); if (a < p.r) { const k = 1 - C.MathUtils.smoothstep(a, p.r * 0.75, p.r); color.r += p.color.r * k; color.g += p.color.g * k; color.b += p.color.b * k; } } }; env.update();
  }
  const pictureOf = (t) => { if (!t?.image || t.isCompressedTexture || t.isDataTexture) return null; if (!pictures.has(t)) { const c = new C.Texture(t.image); c.flipY = t.flipY; c.colorSpace = t.colorSpace; c.wrapS = t.wrapS; c.wrapT = t.wrapT; c.needsUpdate = true; pictures.set(t, c); } return pictures.get(t); };
  /** One shape as it stands now: bent, turned and coloured, in the older three.js's own objects. */
  function copy(o, matrix) {
    const g = o.geometry, m = [o.material].flat()[0], from = g?.attributes?.position; if (!from?.count) return; const n = from.count, p = new Float32Array(n * 3), v = o.position.clone(), d = m.userData, map = pictureOf(d.map ?? m.map), paint = new C.Color(m.color?.getHex?.() ?? 0xffffff); if (d.paint) paint.set(d.paint);
    for (let i = 0; i < n; i++) { if (o.isSkinnedMesh) o.getVertexPosition(i, v); else v.fromBufferAttribute(from, i); v.applyMatrix4(matrix).toArray(p, i * 3); }
    const out = new C.BufferGeometry(), c = new Float32Array(n * 4).fill(1), own = g.attributes.color, use = own && (m.vertexColors || d.nodes); if (use) for (let i = 0; i < n; i++) { c[i * 4] = own.getX(i); c[i * 4 + 1] = own.getY(i); c[i * 4 + 2] = own.getZ(i); }
    out.setAttribute('position', new C.BufferAttribute(p, 3)); out.setAttribute('color', new C.BufferAttribute(c, 4)); const uv = g.attributes.uv, q = new Float32Array(n * 2); if (uv) for (let i = 0; i < n; i++) { q[i * 2] = uv.getX(i); q[i * 2 + 1] = uv.getY(i); } out.setAttribute('uv', new C.BufferAttribute(q, 2));
    if (g.index) out.setIndex(new C.BufferAttribute(Uint32Array.from(g.index.array), 1)); const normal = g.attributes.normal;
    if (normal && !o.isSkinnedMesh) { const r = new Float32Array(n * 3), turn = new C.Matrix3().getNormalMatrix(new C.Matrix4().fromArray(matrix.elements)), w = new C.Vector3(); for (let i = 0; i < n; i++) w.set(normal.getX(i), normal.getY(i), normal.getZ(i)).applyMatrix3(turn).normalize().toArray(r, i * 3); out.setAttribute('normal', new C.BufferAttribute(r, 3)); } else out.computeVertexNormals();
    const clear = m.transparent && m.opacity < 0.99, look = new C.MeshPhysicalMaterial({ color: paint, vertexColors: true, map, roughness: d.person ? 0.55 : m.roughness ?? 0.8, metalness: d.person ? 0 : m.metalness ?? 0, clearcoat: m.clearcoat ?? 0, clearcoatRoughness: m.clearcoatRoughness ?? 0, side: C.DoubleSide, transmission: clear ? 1 : m.transmission ?? 0, ior: 1.5, alphaTest: d.cut || m.alphaTest || 0 });
    if (m.emissive && m.emissiveIntensity) { look.emissive.set(m.emissive.getHex()); look.emissiveIntensity = m.emissiveIntensity; } if (m.isMeshBasicMaterial || m.isMeshBasicNodeMaterial) { look.emissive.copy(paint); look.emissiveIntensity = 1; } made.push(out, look); scene.add(new C.Mesh(out, look));
  }
  const api = {
    canvas, get samples() { return Math.floor(tracer.samples); }, hide() { canvas.hidden = true; },
    /** Copies what can be seen. `skip` holds the grid, handles and other helpers. */
    build({ root, skip, camera, room, rig, exposure }) {
      made.forEach((x) => x.dispose()); made = []; scene = new C.Scene(); scene.environment = env; scene.environmentIntensity = rig.env; scene.background = new C.Color(0x15171c); const at = root.matrixWorld.clone();
      const walk = (o) => { if (!o.visible || skip.has(o)) return; if (o.isMesh && o.material?.visible !== false && ![o.material].flat()[0]?.isSpriteNodeMaterial) { if (o.isInstancedMesh) for (let i = 0; i < Math.min(o.count, MOST); i++) { o.getMatrixAt(i, at); copy(o, at.premultiply(o.matrixWorld)); } else copy(o, o.matrixWorld); } o.children.forEach(walk); }; walk(root);
      const floor = new C.Mesh(new C.CircleGeometry(60, 64).rotateX(-Math.PI / 2), new C.MeshPhysicalMaterial({ color: 0x23262d, roughness: 0.42 })); floor.geometry.setAttribute('color', new C.BufferAttribute(new Float32Array(floor.geometry.attributes.position.count * 4).fill(1), 4)); made.push(floor.geometry, floor.material); scene.add(floor);
      if (room) { const key = room.key, size = 6, far = 14, to = new C.Vector3(...key.target.position.toArray()), from = new C.Vector3(...key.position.toArray()).sub(to).normalize(), area = new lib.ShapedAreaLight(key.color.getHex(), key.intensity * (far * far) / (size * size) * 1.1, size, size); area.position.copy(to).addScaledVector(from, far); area.lookAt(to); scene.add(area); }
      renderer.toneMappingExposure = exposure; const { x, y } = engine.size; renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.25)); renderer.setSize(x, y, false); Object.assign(eye, { fov: camera.fov, aspect: camera.aspect, near: camera.near, far: camera.far }); eye.position.set(...camera.position.toArray()); eye.quaternion.set(...camera.quaternion.toArray()); eye.updateProjectionMatrix(); eye.updateMatrixWorld(); scene.updateMatrixWorld(true); tracer.setScene(scene, eye);
    },
    /** One more round of rays. Returns how many there are; 0 while the graphics card is still getting ready. */
    sample(most) { if (tracer.samples < most) tracer.renderSample(); const n = tracer.isCompiling ? 0 : tracer.samples; canvas.hidden = n < 1; return n; },
  };
  return api;
}
