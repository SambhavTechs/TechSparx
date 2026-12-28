// The scanned actor: a real human head (public/models/actor_head.glb, built by scripts/build_actor_glb.py from
// Light Stage scans) and the shaders that make it read as skin, wet eyes, lashes and cloth.
//
// Every point of the face comes from the scan file. Nothing in here makes or changes geometry; it only blends the
// 53 scanned expressions, turns the scanned eyeballs and shades what is there.
//
//   const actor = await loadActor(renderer);
//   scene.add(actor.root);
//   actor.set('jawOpen', 0.4);  actor.look(0.3, 0);
//   every frame:  actor.update(camera, heightInPixels);
//   when done:    actor.dispose();

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

const FILE = new URL('./public/models/actor_head.glb', import.meta.url).href;
const BASIS = 'https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/libs/basis/';
const GROUPS = ['raise', 'furrow', 'squint', 'frown'];            // the order of the four numbers in _tension
const HEAD = 0.335;                                               // metres from collar to crown
const LEVEL_AT = [420, 170];                                      // drawn at least this many pixels tall: full detail, middle detail

/* ------------------------------------------------------------- patching shaders */

// Replaces one piece of a shader. A piece that is not there means Three.js changed: say so instead of drawing something wrong.
function swap(source, from, to) {
  if (!source.includes(from)) throw new Error(`actor.js: this Three.js has no "${from.slice(0, 60)}"`);
  return source.replace(from, () => to);
}
const include = (name) => `#include <${name}>`;

/* --------------------------------------------------- light that travels inside skin */

// How bright skin is for each angle to the light (across) and each curvature (up), worked out once at the start.
// Light spreads sideways under the skin by the sum of six bell curves (squared width in mm, then red, green, blue),
// so on a tight curve like the nose it creeps round into the shade, red furthest.
const BELLS = [
  [0.0064, 0.233, 0.455, 0.649], [0.0484, 0.100, 0.336, 0.344], [0.187, 0.118, 0.198, 0],
  [0.567, 0.113, 0.007, 0.007], [1.99, 0.358, 0.004, 0], [7.41, 0.078, 0, 0],
];
export function scatterTable(width = 128, height = 32) {
  const data = new Uint16Array(width * height * 4), total = [1, 2, 3].map((c) => BELLS.reduce((sum, b) => sum + b[c], 0));
  for (let y = 0; y < height; y++) {
    const radius = 10 / Math.max(1.5 * y / (height - 1), 0.02);   // mm; the scan stores up to 1.5 per cm
    for (let x = 0; x < width; x++) {
      const angle = Math.acos(x / (width - 1) * 2 - 1), sum = [0, 0, 0];
      for (const [spread, ...tint] of BELLS) {
        const reach = Math.min(3.2 * Math.sqrt(spread), Math.PI * radius);
        let light = 0, weight = 0;
        for (let i = -12; i <= 12; i++) {
          const s = i / 12 * reach, w = Math.exp(-s * s / (2 * spread));
          light += w * Math.max(0, Math.cos(angle + s / radius));
          weight += w;
        }
        for (let c = 0; c < 3; c++) sum[c] += tint[c] * light / weight / total[c];
      }
      const at = (y * width + x) * 4;
      for (let c = 0; c < 3; c++) data[at + c] = THREE.DataUtils.toHalfFloat(sum[c]);
      data[at + 3] = THREE.DataUtils.toHalfFloat(1);
    }
  }
  const table = new THREE.DataTexture(data, width, height, THREE.RGBAFormat, THREE.HalfFloatType);
  table.minFilter = table.magFilter = THREE.LinearFilter;
  table.needsUpdate = true;
  return table;
}

/* ------------------------------------------------------------------------- skin */

export function skinShader(shader, uniforms) {
  Object.assign(shader.uniforms, uniforms);
  let v = shader.vertexShader, f = shader.fragmentShader;
  v = swap(v, include('common'), `#include <common>
attribute vec4 color;        // squeeze, stretch, occlusion, curvature
attribute vec4 _tension;     // squeeze when raising, furrowing, squinting, frowning
uniform vec4 uFoldLeft;
uniform vec4 uFoldRight;
varying vec4 vBake;
varying vec4 vFold;`);
  v = swap(v, include('begin_vertex'), `#include <begin_vertex>
  vBake = color;
  vFold = clamp( _tension * mix( uFoldRight, uFoldLeft, smoothstep( -0.06, 0.06, position.x ) ) * 1.5, 0.0, 1.0 );`);

  f = swap(f, include('common'), `#include <common>
uniform sampler2D uScatter;
uniform sampler2D uPores;
uniform sampler2D uFolds;
uniform float uWork;
varying vec4 vBake;
varying vec4 vFold;
vec3 actorSmooth = vec3( 0.0, 0.0, 1.0 );
float actorShade = 1.0;
float actorThin = 0.0;
float actorCavity = 1.0;
float actorCrease = 0.0;`);

  // fine relief: the skin's own map, tiled pores, and folds that only show where this expression squeezes the skin
  f = swap(f, include('normal_fragment_maps'), `
  actorSmooth = nonPerturbedNormal;
  vec3 mapN = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;
  vec3 pore = texture2D( uPores, vNormalMapUv * vec2( 15.0, 13.0 ) ).xyz;
  vec4 folds = texture2D( uFolds, vNormalMapUv ) * 2.0 - 1.0;
  vec2 crease = folds.xy * max( vFold.x, vFold.z ) + folds.zw * max( vFold.y, vFold.w );
  float squeezed = vBake.r * uWork, stretched = vBake.g * uWork;
  mapN.xy += ( pore.xy * 2.0 - 1.0 ) * 0.42 * ( 1.0 - 0.6 * stretched ) + crease * 1.7;
  mapN.xy *= normalScale;
  normal = normalize( tbn * vec3( mapN.xy, max( mapN.z, 0.35 ) ) );
  actorCrease = clamp( length( crease ) * 1.5 + 0.12 * squeezed, 0.0, 1.0 );
  actorCavity = vBake.b * mix( 0.45, 1.0, pore.z ) * ( 1.0 - 0.6 * actorCrease );
  diffuseColor.rgb *= mix( vec3( 1.0 ), vec3( 0.80, 0.62, 0.58 ), actorCrease );
  diffuseColor.rgb *= mix( vec3( 0.93, 0.89, 0.88 ), vec3( 1.0 ), pore.z );`);
  f = swap(f, include('clearcoat_normal_fragment_begin'), 'vec3 clearcoatNormal = normal;');

  // two highlights: a broad one from the skin and a sharp one from the oil on it, both weaker inside pores and folds
  f = swap(f, include('lights_physical_fragment'), `#include <lights_physical_fragment>
  material.specularColor *= actorCavity;
  material.clearcoat *= actorCavity;
  actorThin = texture2D( aoMap, vAoMapUv ).b;`);

  let physical = THREE.ShaderChunk.lights_physical_pars_fragment;
  physical = swap(physical, 'vec3 irradiance = dotNL * directLight.color;', 'vec3 irradiance = dotNL * directLight.color * actorShade;');
  physical = swap(physical, 'vec3 ccIrradiance = dotNLcc * directLight.color;', 'vec3 ccIrradiance = dotNLcc * directLight.color * actorShade;');
  physical = swap(physical, 'reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );', `
  float facing = dot( actorSmooth, directLight.direction );
  vec3 bent = vec3(
    dot( normalize( mix( geometryNormal, actorSmooth, 0.8 ) ), directLight.direction ),
    dot( normalize( mix( geometryNormal, actorSmooth, 0.45 ) ), directLight.direction ),
    dot( normalize( mix( geometryNormal, actorSmooth, 0.25 ) ), directLight.direction ) ) * 0.5 + 0.5;
  vec3 spread = vec3( texture2D( uScatter, vec2( bent.r, vBake.a ) ).r, texture2D( uScatter, vec2( bent.g, vBake.a ) ).g, texture2D( uScatter, vec2( bent.b, vBake.a ) ).b );
  float shade = mix( 1.0, actorShade, smoothstep( -0.1, 0.3, facing ) );      // where the face turns away, the table already does the shading
  vec3 softShade = pow( vec3( shade + 0.0001 ), vec3( 0.55, 0.88, 1.0 ) );    // shadow edges glow warm
  reflectedLight.directDiffuse += directLight.color * spread * softShade * BRDF_Lambert( material.diffuseColor );
  float through = saturate( dot( geometryViewDir, - normalize( directLight.direction + actorSmooth * 0.35 ) ) );
  reflectedLight.directDiffuse += directLight.color * actorThin * through * through * saturate( 0.4 - facing ) * vec3( 0.20, 0.035, 0.015 );`);
  f = swap(f, include('lights_physical_pars_fragment'), physical);

  // the shadow is kept apart from the light's colour so highlights and scattered light can use it differently
  let lights = THREE.ShaderChunk.lights_fragment_begin;
  lights = swap(lights, 'getDirectionalLightInfo( directionalLight, directLight );', 'getDirectionalLightInfo( directionalLight, directLight );\n\t\tactorShade = 1.0;');
  lights = swap(lights, 'directLight.color *= ( directLight.visible && receiveShadow ) ? getShadow( directionalShadowMap[ i ]', 'actorShade = ( directLight.visible && receiveShadow ) ? getShadow( directionalShadowMap[ i ]');
  f = swap(f, include('lights_fragment_begin'), lights);

  // light from all round: hollows darken, and turn warmer as they do
  f = swap(f, include('aomap_fragment'), `
  float ambientOcclusion = texture2D( aoMap, vAoMapUv ).r * ( 1.0 - 0.45 * actorCrease );
  reflectedLight.indirectDiffuse *= pow( vec3( ambientOcclusion + 0.0001 ), vec3( 0.6, 0.95, 1.1 ) );
  float openness = computeSpecularOcclusion( saturate( dot( geometryNormal, geometryViewDir ) ), ambientOcclusion, material.roughness );
  reflectedLight.indirectSpecular *= openness;
  clearcoatSpecularIndirect *= openness;`);
  shader.vertexShader = v;
  shader.fragmentShader = f;
}

/* ------------------------------------------------------------------------- eyes */

// Both eyes share a mesh. Each turns about its own scanned centre.
const EYE_VERTEX = `#include <common>
uniform mat3 uTurn[ 2 ];
uniform vec3 uCentre[ 2 ];
varying vec3 vEyeX;
varying vec3 vEyeY;`;
function turnEyes(v) {
  v = swap(v, include('common'), EYE_VERTEX);
  v = swap(v, include('beginnormal_vertex'), `#include <beginnormal_vertex>
  mat3 eyeTurn = position.x > 0.0 ? uTurn[ 0 ] : uTurn[ 1 ];
  objectNormal = eyeTurn * objectNormal;
  vEyeX = normalize( normalMatrix * ( eyeTurn * vec3( 1.0, 0.0, 0.0 ) ) );
  vEyeY = normalize( normalMatrix * ( eyeTurn * vec3( 0.0, 1.0, 0.0 ) ) );`);
  return swap(v, include('begin_vertex'), `#include <begin_vertex>
  vec3 eyeCentre = position.x > 0.0 ? uCentre[ 0 ] : uCentre[ 1 ];
  transformed = eyeTurn * ( transformed - eyeCentre ) + eyeCentre;`);
}

// The iris lies behind the clear cornea, so what you see of it is bent by the water in between.
export function irisShader(shader, uniforms) {
  Object.assign(shader.uniforms, uniforms);
  shader.vertexShader = turnEyes(shader.vertexShader);
  let f = swap(shader.fragmentShader, include('common'), `#include <common>
uniform float uPupil;
varying vec3 vEyeX;
varying vec3 vEyeY;`);
  f = swap(f, include('map_fragment'), `
  vec3 toViewer = normalize( vViewPosition );
  vec3 eyeOut = normalize( vNormal );
  vec3 bentRay = refract( - toViewer, eyeOut, 1.0 / 1.376 );
  vec3 slide = 0.0022 * ( toViewer / max( dot( toViewer, eyeOut ), 0.3 ) + bentRay / max( - dot( bentRay, eyeOut ), 0.3 ) );
  vec2 fromMiddle = vMapUv - 0.5 + vec2( dot( slide, vEyeX ), - dot( slide, vEyeY ) ) * 33.7;
  float far = length( fromMiddle );
  const float PUPIL = 0.0567;
  const float EDGE = 0.187;
  float opening = PUPIL * uPupil;
  float source = far < opening ? far * PUPIL / opening : ( far < EDGE ? mix( PUPIL, EDGE, ( far - opening ) / ( EDGE - opening ) ) : far );
  vec2 outward = fromMiddle / max( far, 0.0001 );
  diffuseColor *= texture2D( map, 0.5 + outward * source );
  #if NUM_DIR_LIGHTS > 0
    vec3 toKey = directionalLights[ 0 ].direction;                            // the cornea gathers light onto the far side of the iris
    float gathered = saturate( - dot( outward, vec2( dot( toKey, vEyeX ), - dot( toKey, vEyeY ) ) ) );
    diffuseColor.rgb *= 1.0 + 1.1 * gathered * smoothstep( 0.04, 0.15, far );
  #endif`);
  shader.fragmentShader = f;
}

// The outer eye: clear over the iris, white around it, and one wet highlight over both.
export function corneaShader(shader, uniforms) {
  Object.assign(shader.uniforms, uniforms);
  shader.vertexShader = turnEyes(shader.vertexShader);
  let f = swap(shader.fragmentShader, include('common'), `#include <common>
float actorWhite = 1.0;`);
  f = swap(f, include('map_fragment'), `#include <map_fragment>
  actorWhite = smoothstep( 0.171, 0.1875, length( vMapUv - 0.5 ) );`);
  shader.fragmentShader = clearOver(f, 'actorWhite', 'actorWhite');
}

// See-through things keep their whole highlight: only the matt part fades with the alpha.
function clearOver(f, matt, alpha) {
  f = swap(f, 'vec3 totalDiffuse = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse;', `vec3 totalDiffuse = ( reflectedLight.directDiffuse + reflectedLight.indirectDiffuse ) * ${matt};`);
  f = swap(f, include('opaque_fragment'), `gl_FragColor = vec4( outgoingLight, ${alpha} );`);
  return swap(f, include('premultiplied_alpha_fragment'), '');
}

const FADE_VERTEX = `#include <common>
attribute vec4 color;
varying float vFade;`;

export function tearShader(shader) {
  let v = swap(shader.vertexShader, include('common'), FADE_VERTEX);
  shader.vertexShader = swap(v, include('begin_vertex'), '#include <begin_vertex>\n  vFade = color.r;');
  let f = swap(shader.fragmentShader, include('common'), '#include <common>\nvarying float vFade;');
  f = clearOver(f, '0.05', '0.05 * vFade');
  shader.fragmentShader = swap(f, 'gl_FragColor = vec4( outgoingLight,', 'gl_FragColor = vec4( outgoingLight * vFade,');
}

export function lidShadowShader(shader) {
  const v = swap(shader.vertexShader, include('common'), FADE_VERTEX);
  shader.vertexShader = swap(v, include('begin_vertex'), '#include <begin_vertex>\n  vFade = color.r;');
  const f = swap(shader.fragmentShader, include('common'), '#include <common>\nvarying float vFade;');
  shader.fragmentShader = swap(f, include('map_fragment'), 'diffuseColor.a *= vFade;');
}

// Inside the mouth and eye sockets little of the studio is in view: the deeper (darker) the point, the weaker its reflections.
export function hollowShader(shader) {
  shader.fragmentShader = swap(shader.fragmentShader, include('aomap_fragment'), `
  float openness = 0.5 * saturate( vColor.r * 1.6 );
  reflectedLight.indirectSpecular *= openness;
  clearcoatSpecularIndirect *= openness;`);
}

/* -------------------------------------------------------------- lashes and cloth */

const UV_VERTEX = '#include <common>\nvarying vec2 vActorUv;';
const UV_SET = '#include <begin_vertex>\n  vActorUv = uv;';

// The scan has lashes as twelve strips; each strip is cut into single tapering hairs of different lengths.
export function lashShader(shader) {
  shader.vertexShader = swap(swap(shader.vertexShader, include('common'), UV_VERTEX), include('begin_vertex'), UV_SET);
  const f = swap(shader.fragmentShader, include('common'), '#include <common>\nvarying vec2 vActorUv;');
  shader.fragmentShader = swap(f, include('map_fragment'), `
  float along = vActorUv.y;
  float across = vActorUv.x * 12.0 * 24.0;
  float blur = max( fwidth( across ), 0.02 );
  float which = floor( across );
  float luck = rand( vec2( which, 3.7 ) );
  float middle = 0.5 + ( rand( vec2( which, 9.1 ) ) - 0.5 ) * 0.45 * along;
  float half_width = mix( 0.24, 0.05, along );
  float hair = clamp( ( half_width - abs( across - which - middle ) ) / blur + 0.5, 0.0, 1.0 );
  hair = mix( hair, 2.0 * half_width, smoothstep( 0.6, 1.6, blur ) );
  float reach = 0.62 + 0.38 * luck;
  diffuseColor.a *= hair * ( 1.0 - smoothstep( reach - 0.12, reach, along ) );`);
}

export function clothShader(shader) {
  shader.vertexShader = swap(swap(shader.vertexShader, include('common'), UV_VERTEX), include('begin_vertex'), UV_SET);
  const f = swap(shader.fragmentShader, include('common'), '#include <common>\nvarying vec2 vActorUv;');
  shader.fragmentShader = swap(f, include('map_fragment'), `
  if ( vActorUv.y < 0.1 ) discard;                                            // above the neckline
  float collar = 1.0 - smoothstep( 0.225, 0.235, vActorUv.y );
  float rib = 0.5 + 0.5 * sin( vActorUv.x * 1500.0 );
  float seam = smoothstep( 0.0, 0.008, abs( vActorUv.y - 0.23 ) );
  diffuseColor.rgb *= mix( 1.0, 0.62 + 0.5 * rib, collar * ( 1.0 - smoothstep( 0.3, 1.2, fwidth( vActorUv.x * 1500.0 ) ) ) ) * mix( 0.45, 1.0, seam );`);
}

/* ------------------------------------------------------------------------ loading */

async function openFile(renderer, url) {
  const pictures = new KTX2Loader().setTranscoderPath(BASIS).detectSupport(renderer);
  try {
    const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).setKTX2Loader(pictures).loadAsync(url);
    const facts = gltf.scene.userData, need = (kind, i) => gltf.parser.getDependency(kind, i);
    const [folds, pores] = await Promise.all([need('texture', facts.wrinkleTexture), need('texture', facts.poreTexture)]);
    if (!folds || !pores) throw new Error('The fold and pore pictures could not be read.');
    const meshes = {};
    gltf.scene.traverse((o) => { if (o.isMesh) meshes[o.name] = o; });
    // all three levels of detail sit in one list of triangles, over the same points; drawing picks its part of the list
    await Promise.all(Object.values(meshes).map(async (mesh) => {
      const g = mesh.geometry, lists = [g.index, ...await Promise.all((mesh.userData.lods ?? []).map((i) => need('accessor', i)))];
      const all = new Uint16Array(lists.reduce((n, l) => n + l.count, 0));
      let at = 0;
      mesh.userData.ranges = lists.map((l) => { all.set(l.array.subarray(0, l.count), at); at += l.count; return [at - l.count, l.count]; });
      g.setIndex(new THREE.BufferAttribute(all, 1));
    }));
    return { root: gltf.scene, facts, meshes, folds, pores };
  } finally { pictures.dispose(); }                                // its worker threads are not needed again
}

export async function loadActor(renderer, url = FILE) {
  const { root, facts, meshes, folds, pores } = await openFile(renderer, url);
  const scatter = scatterTable(), sharpest = renderer.capabilities.getMaxAnisotropy();
  const shared = {
    uFoldLeft: { value: new THREE.Vector4() }, uFoldRight: { value: new THREE.Vector4() }, uWork: { value: 0 },
    uScatter: { value: scatter }, uPores: { value: pores }, uFolds: { value: folds },
    uTurn: { value: [new THREE.Matrix3(), new THREE.Matrix3()] }, uPupil: { value: 1 },
  };
  const textures = new Set([scatter, pores, folds]), materials = [];
  const { Skin, Cavity, Mouth, Iris, Cornea, Tearline, EyeShadow, Shirt, Lashes } = meshes;
  const skinMap = Skin.material, eyeMap = Iris.material.map;
  for (const t of [skinMap.map, skinMap.normalMap, skinMap.aoMap, skinMap.roughnessMap, eyeMap, Cornea.material.map]) if (t) textures.add(t);
  for (const t of textures) if (t !== scatter) t.anisotropy = Math.min(8, sharpest);

  const wear = (mesh, material, patch, key) => {
    mesh.material.dispose();
    if (patch) { material.onBeforeCompile = patch; material.customProgramCacheKey = () => `actor-${key}`; }
    material.name = mesh.name;
    mesh.material = material;
    materials.push(material);
  };
  const eyeUniforms = (mesh) => ({ uTurn: shared.uTurn, uPupil: shared.uPupil, uCentre: { value: facts.eyeCentres.map((c) => new THREE.Vector3(...c).divideScalar(mesh.scale.x)) } });
  const glass = { transparent: true, premultipliedAlpha: true, depthWrite: false };

  wear(Skin, new THREE.MeshPhysicalMaterial({
    map: skinMap.map, normalMap: skinMap.normalMap, aoMap: skinMap.aoMap, roughnessMap: skinMap.roughnessMap, normalScale: new THREE.Vector2(1, -1),
    roughness: 0.95, metalness: 0, ior: 1.4, clearcoat: 0.42, clearcoatRoughness: 0.35,
  }), (s) => skinShader(s, shared), 'skin');
  wear(Cavity, new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.45, clearcoat: 0.4, clearcoatRoughness: 0.15, side: THREE.DoubleSide }), hollowShader, 'hollow');
  wear(Mouth, new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.4, clearcoat: 0.7, clearcoatRoughness: 0.08 }), hollowShader, 'hollow');
  const irisUniforms = eyeUniforms(Iris), corneaUniforms = eyeUniforms(Cornea);
  wear(Iris, new THREE.MeshPhysicalMaterial({ map: eyeMap, roughness: 0.6, specularIntensity: 0.2 }), (s) => irisShader(s, irisUniforms), 'iris');
  wear(Cornea, new THREE.MeshPhysicalMaterial({ ...glass, map: Cornea.material.map, roughness: 0.02, ior: 1.376, specularIntensity: 0.3, clearcoat: 1, clearcoatRoughness: 0.02 }), (s) => corneaShader(s, corneaUniforms), 'cornea');
  wear(Tearline, new THREE.MeshPhysicalMaterial({ ...glass, roughness: 0.02, ior: 1.376, clearcoat: 1, clearcoatRoughness: 0.02, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), tearShader, 'tear');
  wear(EyeShadow, new THREE.MeshBasicMaterial({ color: new THREE.Color(0.09, 0.03, 0.022), transparent: true, opacity: 0.55, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }), lidShadowShader, 'lid');
  wear(Lashes, new THREE.MeshStandardMaterial({ color: new THREE.Color(0.022, 0.015, 0.012), roughness: 0.55, alphaHash: true, side: THREE.DoubleSide }), lashShader, 'lash');
  wear(Shirt, new THREE.MeshPhysicalMaterial({ color: new THREE.Color(0.030, 0.034, 0.042), roughness: 0.95, sheen: 1, sheenRoughness: 0.45, sheenColor: new THREE.Color(0.10, 0.11, 0.13), side: THREE.DoubleSide }), clothShader, 'cloth');
  [Iris, Cornea, EyeShadow, Tearline].forEach((m, i) => { m.renderOrder = i; });
  for (const m of Object.values(meshes)) { m.receiveShadow = m !== EyeShadow; m.castShadow = m === Skin; }

  /* ---- expressions */

  const names = facts.expressions, values = Object.fromEntries(names.map((n) => [n, 0])), given = { ...values };
  const links = Object.fromEntries(names.map((n) => [n, Object.values(meshes).filter((m) => m.morphTargetDictionary?.[n] !== undefined).map((m) => [m.morphTargetInfluences, m.morphTargetDictionary[n]])]));
  const spin = new THREE.Matrix4(), angles = new THREE.Euler(0, 0, 0, 'YXZ'), RAD = Math.PI / 180;
  let changed = true, level = 0, fixed = null, gone = false;

  function apply() {
    changed = false;
    Object.assign(values, given);
    for (const s of ['_L', '_R']) values[`eyeBlink${s}`] *= 1 - 0.45 * values[`eyeLookDown${s}`];          // the lid is already part of the way down
    for (const n of names) for (const [list, i] of links[n]) list[i] = values[n];
    // folds follow the expressions that make them, each side of the face for itself
    let most = 0;
    GROUPS.forEach((group, i) => {
      const side = (mine, other) => Math.min(1, Math.max(0, ...facts.wrinkles[group].filter((n) => !n.endsWith(other)).map((n) => values[n])));
      const left = side('_L', '_R'), right = side('_R', '_L');
      shared.uFoldLeft.value.setComponent(i, left);
      shared.uFoldRight.value.setComponent(i, right);
      most = Math.max(most, left, right);
    });
    shared.uWork.value = most;
    // the scans move only the lids, so the eyeballs are turned to match
    [['_L', 1], ['_R', -1]].forEach(([s, out], i) => {
      angles.set((values[`eyeLookDown${s}`] - values[`eyeLookUp${s}`]) * 25 * RAD, (values[`eyeLookOut${s}`] - values[`eyeLookIn${s}`]) * 30 * RAD * out, 0);
      shared.uTurn.value[i].setFromMatrix4(spin.makeRotationFromEuler(angles));
    });
  }

  function show(n) {
    level = n;
    for (const mesh of Object.values(meshes)) {
      const range = mesh.userData.ranges[n];
      mesh.visible = !!range?.[1];
      if (range) mesh.geometry.setDrawRange(...range);
    }
  }
  show(0);

  const size = new THREE.Vector3(), at = new THREE.Vector3();
  const actor = {
    root, expressions: names, scanned: facts.scannedTextures ?? [],
    get level() { return level; },
    get triangles() { return Object.values(meshes).reduce((n, m) => n + (m.userData.ranges[level]?.[1] ?? 0) / 3, 0); },
    get(name) { return given[name]; },
    set(name, value) {
      if (!(name in given)) return;
      const v = Math.min(1, Math.max(0, value));
      if (given[name] !== v) { given[name] = v; changed = true; }
    },
    // where both eyes look: x to the right of the picture, y up, each from -1 to 1
    look(x, y) {
      actor.set('eyeLookOut_L', x); actor.set('eyeLookIn_L', -x); actor.set('eyeLookIn_R', x); actor.set('eyeLookOut_R', -x);
      for (const s of ['_L', '_R']) { actor.set(`eyeLookUp${s}`, y); actor.set(`eyeLookDown${s}`, -y); }
    },
    set pupil(v) { shared.uPupil.value = Math.min(1.7, Math.max(0.6, v)); },
    get pupil() { return shared.uPupil.value; },
    // 0, 1 or 2 keeps that level of detail; null lets the size on screen decide
    keepLevel(n) { fixed = n; if (n !== null) show(n); },
    update(camera, height) {
      if (gone) return;
      if (changed) apply();
      if (fixed !== null) return;
      root.getWorldPosition(at);
      const away = Math.max(camera.getWorldPosition(size).distanceTo(at), 0.01);
      const tall = HEAD * root.scale.y * height * camera.projectionMatrix.elements[5] / 2 / away;
      const wanted = tall >= LEVEL_AT[0] ? 0 : tall >= LEVEL_AT[1] ? 1 : 2;
      // a little slack, so a head at the border does not flicker between two levels
      if (wanted > level ? tall < LEVEL_AT[wanted - 1] * 0.9 : wanted < level && tall > LEVEL_AT[wanted] * 1.1) show(wanted);
    },
    // gives back everything on the graphics card: shapes, expressions, materials and packed pictures
    dispose() {
      if (gone) return;
      gone = true;
      root.removeFromParent();
      for (const mesh of Object.values(meshes)) mesh.geometry.dispose();
      for (const material of materials) material.dispose();
      for (const texture of textures) texture.dispose();
      textures.clear();
      materials.length = 0;
    },
  };
  return actor;
}
