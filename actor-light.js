// The photo studio around a face: four lighting set-ups, three lenses, soft contact shadows in the creases, and a slow,
// clean photo mode. Everything is drawn once in full brightness range and turned into screen colours at the end.

import * as THREE from 'three';

/* ------------------------------------------------------------------ set-ups */

// panels: brightness, tint, place, size. key and rim: tint, strength, direction in degrees (0 is the camera) and height.
export const RIGS = {
  Portrait: {
    tip: 'A big soft window beside the camera', back: 0x24272d, surround: 0.6, exposure: 1.05, room: [0.10, 0xaeb6c4],
    key: [0xfff0e0, 2.4, -42, 0.5], rim: [0xdbe8ff, 1.6, 138, 0.5],
    panels: [[9, 0xfff1e2, [-3.4, 2.6, 3.6], [2.4, 3.2]], [2.2, 0xdfeaff, [4.6, 0.8, 2.4], [1.6, 3.4]], [7, 0xeaf2ff, [3.0, 2.4, -4.2], [0.9, 3.4]], [5, 0xfff3e6, [-3.6, 1.8, -4.0], [0.7, 3.0]], [1.6, 0xffffff, [0, 3.9, 0.5], [4, 3]], [0.5, 0xffd9c4, [0, -3.6, 2.0], [4, 3]]],
  },
  'Cold rim': {
    tip: 'Dark and dramatic, with an icy edge of light', back: 0x0d1116, surround: 0.5, exposure: 1.1, room: [0.025, 0x8fa6c4],
    key: [0xcfe0ff, 1.5, -78, 0.35], rim: [0xbcd6ff, 5.2, 152, 0.45],
    panels: [[3.2, 0xc8dcff, [-4.6, 2.0, 0.8], [1.2, 3.4]], [15, 0xcfe2ff, [3.2, 2.2, -4.0], [0.8, 3.8]], [10, 0xc4dcff, [-3.4, 2.4, -4.2], [0.6, 3.6]], [0.35, 0xffd0a8, [2.5, -2.4, 3.6], [2.4, 1.6]]],
  },
  'Golden hour': {
    tip: 'Low sun behind, glowing through the ears', back: 0x3a2618, surround: 0.75, exposure: 1.0, room: [0.16, 0xd79a6a],
    key: [0xffb469, 4.6, 146, 0.24], rim: [0xffd9ac, 1.5, -34, 0.35],
    panels: [[16, 0xffa85a, [3.0, 0.9, -4.2], [1.8, 1.8]], [3.2, 0xffd2a0, [-3.6, 1.6, 3.4], [3.0, 2.6]], [1.0, 0x9db8e6, [0, 3.9, 0.8], [5, 4]], [0.9, 0xd88a50, [0, -3.4, 1.4], [5, 4]]],
  },
  Neutral: {
    tip: 'Even white light from all round, for judging skin colour', back: 0x4a4a4a, surround: 1.0, exposure: 1.0, room: [0.42, 0xffffff],
    key: [0xffffff, 0.9, -20, 0.5], rim: [0xffffff, 0.35, 160, 0.4],
    panels: [[1.5, 0xffffff, [-3.6, 1.6, 3.2], [3, 4]], [1.5, 0xffffff, [3.6, 1.6, 3.2], [3, 4]], [1.3, 0xffffff, [0, 3.9, 0], [5, 5]], [1.0, 0xffffff, [0, 0.6, -4.6], [5, 4]]],
  },
};
// Focal lengths on a 36 x 24 mm picture: the angle from top to bottom.
export const LENSES = [35, 50, 85];
export const lensAngle = (mm) => 2 * Math.atan(12 / mm) * 180 / Math.PI;

function surround(renderer, rig) {                                // glowing panels, photographed from the middle
  const room = new THREE.Scene(), box = new THREE.BoxGeometry(), used = [];
  const panel = ([bright, tint, at, size], side = THREE.FrontSide) => { const m = new THREE.MeshBasicMaterial({ color: new THREE.Color(tint).multiplyScalar(bright), side, toneMapped: false }), mesh = new THREE.Mesh(box, m); mesh.position.set(...at); mesh.scale.set(size[0], size[1], size[2] ?? 0.05); if (side === THREE.FrontSide) mesh.lookAt(0, 0, 0); used.push(m); room.add(mesh); };
  panel([...rig.room, [0, 0, 0], [12, 8, 12]], THREE.BackSide); rig.panels.forEach((p) => panel(p));
  const cube = new THREE.WebGLCubeRenderTarget(512, { type: THREE.HalfFloatType }); new THREE.CubeCamera(0.1, 30, cube).update(renderer, room);
  const maker = new THREE.PMREMGenerator(renderer), soft = maker.fromCubemap(cube.texture); maker.dispose(); cube.dispose(); box.dispose(); used.forEach((m) => m.dispose());
  return soft;
}

export function studioLights(renderer, scene) {
  const key = new THREE.DirectionalLight(), rim = new THREE.DirectionalLight(), back = new THREE.Color(), made = new Map(), centre = new THREE.Vector3(), offset = new THREE.Vector3();
  key.castShadow = true; key.shadow.mapSize.set(2048, 2048); key.shadow.bias = -0.0004; key.shadow.normalBias = 0.0015; key.shadow.radius = 3;
  scene.background = back; scene.add(key, key.target, rim, rim.target);
  const from = (light, degrees, high) => { const a = degrees * Math.PI / 180; light.position.set(Math.sin(a) * 0.85, high, Math.cos(a) * 0.85).add(centre); };
  const lights = {
    key, name: '', turn: 0,
    set(name) {
      const rig = RIGS[name] ?? RIGS.Portrait; lights.name = name; if (!made.has(name)) made.set(name, surround(renderer, rig));
      scene.environment = made.get(name).texture; scene.environmentIntensity = rig.surround; back.set(rig.back); renderer.toneMappingExposure = rig.exposure;
      key.color.set(rig.key[0]); key.intensity = rig.key[1]; rim.color.set(rig.rim[0]); rim.intensity = rig.rim[1]; lights.turn = rig.key[2]; lights.place();
    },
    aim(middle, body) {                                           // the shadow picture covers the head, or the whole figure
      centre.copy(middle); const r = body ? 1.0 : 0.21; Object.assign(key.shadow.camera, { left: -r, right: r, top: body ? 0.35 : r, bottom: body ? -1.7 : -r, near: 0.2, far: 2.4 }); key.shadow.camera.updateProjectionMatrix();
      key.target.position.copy(middle); rim.target.position.copy(middle); lights.place();
    },
    place(x = 0, y = 0) {                                         // x, y: a point on a round lamp, for the soft shadows of a photo
      const rig = RIGS[lights.name] ?? RIGS.Portrait; from(key, lights.turn, rig.key[3]); from(rim, rig.rim[2], rig.rim[3]);
      if (x || y) { offset.set(Math.cos(lights.turn * Math.PI / 180), 0, -Math.sin(lights.turn * Math.PI / 180)).multiplyScalar(x); offset.y = y; key.position.add(offset); }
    },
    dispose() { for (const t of made.values()) t.dispose(); key.dispose(); rim.dispose(); },
  };
  return lights;
}

/* ------------------------------------------------------------------ the picture */

const FLAT = 'varying vec2 vAt; void main() { vAt = uv; gl_Position = vec4( position.xy, 0.0, 1.0 ); }';
// How much of the room each point can see, from the depth of the picture: twelve looks within a centimetre.
export const SHADE = `uniform sampler2D tDepth; uniform mat4 uBack; uniform vec2 uPixel; uniform float uReach; uniform float uZoom; varying vec2 vAt;
  vec3 spot( vec2 at ) { vec4 p = uBack * vec4( vec3( at, texture2D( tDepth, at ).r ) * 2.0 - 1.0, 1.0 ); return p.xyz / p.w; }
  void main() {
    float depth = texture2D( tDepth, vAt ).r; if ( depth >= 1.0 ) { gl_FragColor = vec4( 1.0 ); return; }
    vec3 p = spot( vAt ), r = spot( vAt + vec2( uPixel.x, 0.0 ) ), l = spot( vAt - vec2( uPixel.x, 0.0 ) ), u = spot( vAt + vec2( 0.0, uPixel.y ) ), d = spot( vAt - vec2( 0.0, uPixel.y ) );
    vec3 across = abs( r.z - p.z ) < abs( p.z - l.z ) ? r - p : p - l, upward = abs( u.z - p.z ) < abs( p.z - d.z ) ? u - p : p - d;
    vec3 n = normalize( cross( across, upward ) );
    float spin = fract( 52.9829189 * fract( dot( floor( gl_FragCoord.xy ), vec2( 0.06711056, 0.00583715 ) ) ) ) * 6.2831853, hidden = 0.0;
    vec2 wide = uReach * uZoom / max( - p.z, 0.01 ) * vec2( uPixel.x / uPixel.y, 1.0 ) * 0.5;
    for ( int i = 0; i < 12; i ++ ) {
      float k = ( float( i ) + 0.5 ) / 12.0, a = spin + float( i ) * 2.3999632;
      vec3 v = spot( vAt + vec2( cos( a ), sin( a ) ) * k * wide ) - p; float far = dot( v, v ) / ( uReach * uReach );
      hidden += max( 0.0, dot( v, n ) / sqrt( dot( v, v ) + 1e-9 ) - 0.12 ) * max( 0.0, 1.0 - far );
    }
    gl_FragColor = vec4( vec3( clamp( 1.0 - hidden / 12.0 * 2.2, 0.0, 1.0 ) ), 1.0 );
  }`;
const SMOOTH = `uniform sampler2D tShade; uniform sampler2D tDepth; uniform vec2 uPixel; uniform float uNear; uniform float uFar; varying vec2 vAt;
  float away( vec2 at ) { float z = texture2D( tDepth, at ).r * 2.0 - 1.0; return 2.0 * uNear * uFar / ( uFar + uNear - z * ( uFar - uNear ) ); }
  void main() { float here = away( vAt ), sum = 0.0, all = 0.0;
    for ( int y = -2; y <= 2; y ++ ) for ( int x = -2; x <= 2; x ++ ) { vec2 at = vAt + vec2( float( x ), float( y ) ) * uPixel; float w = exp( - abs( away( at ) - here ) / ( 0.004 * here + 0.0005 ) ); sum += texture2D( tShade, at ).r * w; all += w; }
    gl_FragColor = vec4( vec3( sum / all ), 1.0 ); }`;
const FINISH = `uniform sampler2D tScene; uniform sampler2D tShade; uniform float uShade; varying vec2 vAt;
  void main() { vec2 c = vAt - 0.5; vec3 light = texture2D( tScene, vAt ).rgb; float open = mix( 1.0, texture2D( tShade, vAt ).r, uShade );
    light *= pow( vec3( max( open, 0.0001 ) ), vec3( 0.75, 1.0, 1.08 ) );                       // creases in skin go warm, not grey
    gl_FragColor = vec4( light * ( 1.0 - 0.75 * smoothstep( 0.08, 0.62, dot( c, c ) ) ), 1.0 );
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

export function studioScreen(renderer) {
  const shape = new THREE.BufferGeometry(), eye = new THREE.Camera(), was = new THREE.Vector2();       // one triangle that covers the screen
  shape.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3)); shape.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));
  const pass = (fragmentShader, uniforms, more) => new THREE.ShaderMaterial({ vertexShader: FLAT, fragmentShader, uniforms, depthTest: false, depthWrite: false, ...more }), quad = new THREE.Mesh(shape); quad.frustumCulled = false;
  const surface = (w, h, samples) => { const t = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples }); t.depthTexture = new THREE.DepthTexture(w, h, THREE.UnsignedIntType); return t; };
  const target = surface(1, 1, 4), rough = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false }), smooth = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false });
  const shade = pass(SHADE, { tDepth: { value: target.depthTexture }, uBack: { value: new THREE.Matrix4() }, uPixel: { value: new THREE.Vector2() }, uReach: { value: 0.012 }, uZoom: { value: 1 } });
  const blur = pass(SMOOTH, { tShade: { value: rough.texture }, tDepth: { value: target.depthTexture }, uPixel: { value: new THREE.Vector2() }, uNear: { value: 0.05 }, uFar: { value: 10 } });
  const finish = pass(FINISH, { tScene: { value: target.texture }, tShade: { value: smooth.texture }, uShade: { value: 1 } });
  const add = pass('uniform sampler2D tScene; uniform sampler2D tShade; uniform float uPart; varying vec2 vAt; void main() { float open = texture2D( tShade, vAt ).r; gl_FragColor = vec4( texture2D( tScene, vAt ).rgb * pow( vec3( max( open, 0.0001 ) ), vec3( 0.75, 1.0, 1.08 ) ) * uPart, 1.0 ); }',
    { tScene: { value: null }, tShade: { value: null }, uPart: { value: 1 } }, { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, toneMapped: false });
  const run = (material, to) => { quad.material = material; renderer.setRenderTarget(to); renderer.render(quad, eye); };
  function creases(camera, from, a, b) {
    shade.uniforms.tDepth.value = blur.uniforms.tDepth.value = from.depthTexture; shade.uniforms.uBack.value.copy(camera.projectionMatrixInverse); shade.uniforms.uZoom.value = camera.projectionMatrix.elements[5]; shade.uniforms.uPixel.value.set(1 / from.width, 1 / from.height);
    blur.uniforms.tShade.value = a.texture; blur.uniforms.uPixel.value.set(1 / a.width, 1 / a.height); blur.uniforms.uNear.value = camera.near; blur.uniforms.uFar.value = camera.far; run(shade, a); run(blur, b);
  }
  return {
    target, creases: true,
    size(w, h) { target.setSize(w, h); const a = Math.max(1, Math.ceil(w / 2)), b = Math.max(1, Math.ceil(h / 2)); rough.setSize(a, b); smooth.setSize(a, b); },
    draw(scene, camera) {
      renderer.setRenderTarget(target); renderer.render(scene, camera); if (this.creases) creases(camera, target, rough, smooth);
      finish.uniforms.tScene.value = target.texture; finish.uniforms.uShade.value = this.creases ? 1 : 0; run(finish, null);
    },
    // Many pictures added together: each a hair to one side, each with the lamp at another spot, so edges are clean and
    // shadows soften with distance as they do from a real lamp. Gives back a PNG.
    async photo(scene, camera, lights, { passes = 64, largest = 4096, step = () => {}, stopped = () => false } = {}) {
      renderer.getDrawingBufferSize(was); const ratio = renderer.getPixelRatio(), k = Math.min(2, largest / Math.max(was.x, was.y), renderer.capabilities.maxTextureSize / Math.max(was.x, was.y)), w = Math.round(was.x * k), h = Math.round(was.y * k), W = Math.ceil(w / 2), H = Math.ceil(h / 2);
      const one = surface(w, h, 0), sum = new THREE.WebGLRenderTarget(w, h, { type: renderer.extensions.has('EXT_float_blend') ? THREE.FloatType : THREE.HalfFloatType, depthBuffer: false }), a = new THREE.WebGLRenderTarget(W, H, { depthBuffer: false }), b = new THREE.WebGLRenderTarget(W, H, { depthBuffer: false }), clear = renderer.autoClear, tint = renderer.getClearColor(new THREE.Color()), see = renderer.getClearAlpha();
      try {
        renderer.setRenderTarget(sum); renderer.setClearColor(0, 0); renderer.clear(); renderer.setClearColor(tint, see); add.uniforms.uPart.value = 1 / passes;
        for (let i = 0; i < passes; i++) {
          if (stopped()) return null;
          const turn = i * 2.3999632, out = Math.sqrt((i + 0.5) / passes) * 0.09; lights.place(Math.cos(turn) * out, Math.sin(turn) * out);
          camera.setViewOffset(w, h, ((i * 0.7548776662) % 1) - 0.5, ((i * 0.5698402909) % 1) - 0.5, w, h); renderer.setRenderTarget(one); renderer.render(scene, camera); creases(camera, one, a, b);
          add.uniforms.tScene.value = one.texture; add.uniforms.tShade.value = b.texture; renderer.autoClear = false; run(add, sum); renderer.autoClear = clear;
          if (i % 4 === 3) { step((i + 1) / passes); await new Promise((r) => setTimeout(r)); }
        }
        camera.clearViewOffset(); renderer.setPixelRatio(1); renderer.setSize(w, h, false); finish.uniforms.tScene.value = sum.texture; finish.uniforms.uShade.value = 0; run(finish, null);
        const saved = new Promise((yes, no) => renderer.domElement.toBlob((f) => (f ? yes(f) : no(new Error('The photo could not be saved.'))), 'image/png'));        // taken now, before the canvas changes
        return await saved;
      } finally {
        renderer.autoClear = clear; camera.clearViewOffset(); lights.place(); renderer.setRenderTarget(null); renderer.setPixelRatio(ratio); renderer.setSize(was.x / ratio, was.y / ratio, false); one.depthTexture.dispose(); for (const t of [one, sum, a, b]) t.dispose();
      }
    },
    dispose() { target.depthTexture.dispose(); for (const t of [target, rough, smooth]) t.dispose(); for (const m of [shade, blur, finish, add]) m.dispose(); shape.dispose(); },
  };
}
