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
//
// Characters opened from a file (human-import.js) wear the same skin, eyes and hair and move with the same rig.

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

const FILE = new URL('./public/models/actor_head.glb', import.meta.url).href;
const BASIS = 'https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/libs/basis/';
export const GROUPS = ['raise', 'furrow', 'squint', 'frown'];            // the order of the four numbers in _tension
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
uniform float uAge;
uniform mat4 uToFace;        // from this mesh's numbers to metres in the scanned head
uniform vec3 uMarks[ 9 ];    // nose tip, nose bridge, between the brows, lips, cheeks, ears, chin
varying vec4 vBake;
varying vec4 vFold;
varying vec3 vFace;
varying vec3 vZone;          // how oily, how sweaty and how easily flushed the skin is here
float around( vec3 p, vec3 middle, vec3 size ) { vec3 d = ( p - middle ) / size; return exp( - dot( d, d ) ); }`);
  v = swap(v, include('begin_vertex'), `#include <begin_vertex>
  vBake = color;
  vFace = ( uToFace * vec4( position, 1.0 ) ).xyz;
  vFold = clamp( _tension * max( mix( uFoldRight, uFoldLeft, smoothstep( -0.01, 0.01, vFace.x ) ), vec4( 0.42, 0.34, 0.55, 0.5 ) * uAge ) * 1.5, 0.0, 1.0 );
  float nose = around( vFace, uMarks[ 0 ], vec3( 0.017 ) ), brow = around( vFace, uMarks[ 2 ] + vec3( 0.0, 0.022, 0.0 ), vec3( 0.055, 0.026, 0.05 ) );
  float lips = around( vFace, uMarks[ 3 ], vec3( 0.030, 0.012, 0.03 ) ), below = smoothstep( uMarks[ 8 ].y - 0.015, uMarks[ 8 ].y - 0.055, vFace.y );
  vec3 side = vec3( sign( vFace.x ), 1.0, 1.0 );
  vZone.x = clamp( max( max( nose, around( vFace, uMarks[ 1 ], vec3( 0.011, 0.024, 0.03 ) ) ), max( brow * 0.9, lips ) ), 0.0, 1.0 );
  vZone.y = clamp( max( max( brow, around( vFace, uMarks[ 2 ] + side * vec3( 0.058, 0.012, -0.03 ), vec3( 0.022, 0.034, 0.04 ) ) ), max( max( nose * 0.7, below * 0.75 ), around( vFace, uMarks[ 3 ] + vec3( 0.0, 0.013, 0.0 ), vec3( 0.026, 0.008, 0.03 ) ) ) ), 0.0, 1.0 );
  float cheeks = max( around( vFace, uMarks[ 4 ], vec3( 0.024 ) ), around( vFace, uMarks[ 5 ], vec3( 0.024 ) ) ), ears = max( around( vFace, uMarks[ 6 ], vec3( 0.022, 0.036, 0.03 ) ), around( vFace, uMarks[ 7 ], vec3( 0.022, 0.036, 0.03 ) ) );
  vZone.z = clamp( max( max( cheeks, ears ), max( nose * 0.85, below * 0.35 ) ) + 0.12, 0.0, 1.0 );`);

  f = swap(f, include('common'), `#include <common>
uniform sampler2D uScatter;
uniform sampler2D uPores;
uniform sampler2D uFolds;
uniform float uWork;
uniform float uLines;        // 1 for characters without a fold picture: plain lines take its place
uniform float uSweat;
uniform float uFlush;
uniform float uGrime;
uniform float uOil;
uniform float uNeck;
uniform float uClock;
uniform vec2 uPoreTile;
uniform vec3 uMarks[ 9 ];
varying vec4 vBake;
varying vec4 vFold;
varying vec3 vFace;
varying vec3 vZone;
float actorWet = 0.0;
float actorDirt = 0.0;
float actorHash( vec3 p ) { p = fract( p * vec3( 0.1031, 0.1030, 0.0973 ) ); p += dot( p, p.yxz + 33.33 ); return fract( ( p.x + p.y ) * p.z ); }
float actorNoise( vec3 p ) {
  vec3 i = floor( p ), w = p - i; w = w * w * ( 3.0 - 2.0 * w );
  return mix( mix( mix( actorHash( i ), actorHash( i + vec3( 1, 0, 0 ) ), w.x ), mix( actorHash( i + vec3( 0, 1, 0 ) ), actorHash( i + vec3( 1, 1, 0 ) ), w.x ), w.y ),
    mix( mix( actorHash( i + vec3( 0, 0, 1 ) ), actorHash( i + vec3( 1, 0, 1 ) ), w.x ), mix( actorHash( i + vec3( 0, 1, 1 ) ), actorHash( i + vec3( 1, 1, 1 ) ), w.x ), w.y ), w.z );
}
// Beads of sweat, and a few that run. Gives a height in metres. cells: how many beads fit across a metre of picture.
float actorBeads( vec2 at, float amount ) {
  vec2 cell = floor( at ), q = at - cell; float luck = actorHash( vec3( cell, 3.0 ) );
  vec2 middle = 0.3 + 0.4 * vec2( actorHash( vec3( cell, 5.0 ) ), actorHash( vec3( cell, 8.0 ) ) ); float size = mix( 0.10, 0.27, actorHash( vec3( cell, 13.0 ) ) );
  return step( luck, amount ) * sqrt( max( 0.0, 1.0 - dot( q - middle, q - middle ) / ( size * size ) ) ) * size;
}
// Tilts the normal by a height given in metres.
vec3 actorRaise( vec3 n, float height, float facing ) {
  vec3 px = dFdx( - vViewPosition ), py = dFdy( - vViewPosition );
  vec3 a = cross( py, n ), b = cross( n, px ); float d = dot( px, a ) * facing;
  return normalize( abs( d ) * n - sign( d ) * ( dFdx( height ) * a + dFdy( height ) * b ) );
}
vec3 actorSmooth = vec3( 0.0, 0.0, 1.0 );
float actorShade = 1.0;
float actorThin = 0.0;
float actorCavity = 1.0;
float actorCrease = 0.0;`);

  // fine relief: the skin's own map, tiled pores, and folds that only show where this expression squeezes the skin
  f = swap(f, include('normal_fragment_maps'), `
  actorSmooth = nonPerturbedNormal;
  vec3 mapN = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;
  vec3 pore = texture2D( uPores, vNormalMapUv * uPoreTile ).xyz;
  // a second, finer layer that is only there up close, and gone before it could shimmer
  vec2 fineUv = mat2( 0.80, 0.60, -0.60, 0.80 ) * vNormalMapUv * uPoreTile * 2.4;
  float upClose = 1.0 - smoothstep( 0.8, 2.6, max( length( dFdx( fineUv ) ), length( dFdy( fineUv ) ) ) * 512.0 );
  vec3 fine = texture2D( uPores, fineUv ).xyz;
  vec4 folds = texture2D( uFolds, vNormalMapUv ) * 2.0 - 1.0;
  vec2 crease = folds.xy * max( vFold.x, vFold.z ) + folds.zw * max( vFold.y, vFold.w );
  float squeezed = vBake.r * uWork, stretched = vBake.g * uWork;
  mapN.xy += ( pore.xy * 2.0 - 1.0 ) * 0.42 * ( 1.0 - 0.6 * stretched ) + ( fine.xy * 2.0 - 1.0 ) * 0.30 * upClose * ( 1.0 - 0.5 * stretched ) + crease * 1.7;
  mapN.xy *= normalScale;
  normal = normalize( tbn * vec3( mapN.xy, max( mapN.z, 0.35 ) ) );
  actorCrease = clamp( length( crease ) * 1.5 + 0.12 * squeezed, 0.0, 1.0 );
  actorCavity = vBake.b * mix( 0.45, 1.0, pore.z ) * mix( 1.0, mix( 0.7, 1.0, fine.z ), upClose ) * ( 1.0 - 0.6 * actorCrease );
  diffuseColor.rgb *= mix( vec3( 1.0 ), vec3( 0.80, 0.62, 0.58 ), actorCrease );
  diffuseColor.rgb *= mix( vec3( 0.93, 0.89, 0.88 ), vec3( 1.0 ), pore.z );

  // blood near the surface
  diffuseColor.rgb *= mix( vec3( 1.0 ), vec3( 1.06, 0.66, 0.64 ), uFlush * vZone.z );

  float height = 0.0;
  if ( uNeck > 0.001 ) {                                                       // two cords from behind the jaw to the collarbones
    float down = ( uMarks[ 8 ].y - 0.004 - vFace.y ) / 0.10;
    float line = mix( abs( uMarks[ 6 ].x ) * 0.72, 0.016, clamp( down, 0.0, 1.0 ) );
    float off = ( abs( vFace.x ) - line ) / 0.0065;
    height += 0.0016 * uNeck * exp( - off * off ) * smoothstep( 0.0, 0.3, down ) * smoothstep( -0.045, 0.0, vFace.z - uMarks[ 6 ].z );
  }
  if ( uLines > 0.5 ) {
    float across = fract( ( vFace.y + 0.0012 * sin( vFace.x * 90.0 ) ) / 0.0075 ) - 0.5, upright = fract( vFace.x / 0.009 ) - 0.5;
    float lined = vFold.x * exp( - across * across * 50.0 ) + vFold.y * exp( - upright * upright * 50.0 );
    height -= 0.00035 * lined; actorCrease = max( actorCrease, 0.6 * lined );
  }
  float damp = uSweat * vZone.y;
  if ( damp > 0.01 ) {
    vec2 at = vNormalMapUv * uPoreTile * 11.0, run = vNormalMapUv * uPoreTile * vec2( 6.0, 2.2 );
    float lane = actorHash( vec3( floor( run.x ), 1.0, 2.0 ) ); run.y -= uClock * ( 0.05 + 0.13 * lane );
    float clear = 1.0 - smoothstep( 0.25, 0.7, max( length( dFdx( at ) ), length( dFdy( at ) ) ) );
    float bead = actorBeads( at, damp * 0.55 ) * 0.00085, runner = actorBeads( run, damp * 0.16 ) * 0.0016;
    height += ( bead + runner ) * clear; actorWet = clamp( damp + step( 0.00002, bead + runner ) * clear, 0.0, 1.0 );
    diffuseColor.rgb *= 1.0 - 0.10 * damp;
  }
  normal = actorRaise( normal, height, faceDirection );
  if ( uGrime > 0.001 ) {
    float blot = actorNoise( vFace * 45.0 ) * 0.5 + actorNoise( vFace * 130.0 ) * 0.3 + actorNoise( vFace * 420.0 ) * 0.2;
    actorDirt = uGrime * clamp( smoothstep( 0.62 - 0.25 * uGrime, 0.80, blot ) + 0.55 * ( 1.0 - actorCavity ) + 0.4 * actorCrease, 0.0, 1.0 ) * ( 1.0 - 0.6 * step( 0.9, actorWet ) );
    diffuseColor.rgb = mix( diffuseColor.rgb, diffuseColor.rgb * vec3( 0.30, 0.27, 0.24 ) + vec3( 0.012, 0.010, 0.008 ), actorDirt * 0.8 );
  }`);
  f = swap(f, include('clearcoat_normal_fragment_begin'), 'vec3 clearcoatNormal = normal;');

  // two highlights: a broad one from the skin and a sharp one from the oil on it, both weaker inside pores and folds
  f = swap(f, include('lights_physical_fragment'), `#include <lights_physical_fragment>
  // matt skin on the cheeks; an oilier, sharper shine on the forehead, nose and lips; sweat sharpest of all
  float oily = vZone.x * uOil;
  material.roughness = clamp( mix( material.roughness * mix( 1.0, 0.86, oily ), material.roughness * 0.6, actorWet * 0.8 ) + 0.35 * actorDirt, 0.0525, 1.0 );
  material.clearcoat = clamp( material.clearcoat * mix( 0.75, 1.9, oily ) + 0.75 * actorWet, 0.0, 1.0 ) * ( 1.0 - 0.75 * actorDirt );
  material.clearcoatRoughness = clamp( mix( mix( material.clearcoatRoughness, 0.22, oily ), 0.08, actorWet ), 0.0525, 1.0 );
  material.specularColor *= actorCavity;
  material.clearcoat *= actorCavity;
  actorThin = mix( texture2D( aoMap, vAoMapUv ).b, 0.8 * smoothstep( 0.35, 1.0, vBake.a ), uLines ) * ( 1.0 + 0.6 * uFlush );`);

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

// Hair and beard strips. A strand is a thin cylinder, so its shine is a band across the hair, not a spot: a white one
// from the surface, and a second one lower down that has been through the hair and taken its colour.
export function hairShader(shader) {
  shader.vertexShader = swap(swap(shader.vertexShader, include('common'), UV_VERTEX), include('begin_vertex'), UV_SET);
  let f = swap(shader.fragmentShader, include('common'), '#include <common>\nvarying vec2 vActorUv;\nvec3 actorStrand = vec3( 0.0, 1.0, 0.0 );\nfloat actorJitter = 0.0;');
  f = swap(f, include('normal_fragment_maps'), `#include <normal_fragment_maps>
  vec3 alongX = dFdx( - vViewPosition ), alongY = dFdy( - vViewPosition ); vec2 uvX = dFdx( vActorUv ), uvY = dFdy( vActorUv );
  vec3 strand = ( alongY * uvX.x - alongX * uvY.x ) * sign( uvX.x * uvY.y - uvY.x * uvX.y + 1e-12 );
  strand -= normal * dot( normal, strand );
  if ( dot( strand, strand ) > 1e-16 ) actorStrand = normalize( strand );
  actorJitter = rand( vec2( floor( vActorUv.x * 220.0 ), 4.0 ) ) - 0.5;
  diffuseColor.rgb *= mix( 0.72, 1.12, clamp( vActorUv.y, 0.0, 1.0 ) ) * ( 1.0 + 0.22 * actorJitter );`);
  const physical = swap(swap(THREE.ShaderChunk.lights_physical_pars_fragment, 'reflectedLight.directSpecular += irradiance * BRDF_GGX( directLight.direction, geometryViewDir, geometryNormal, material );', `
  vec3 between = normalize( directLight.direction + geometryViewDir );
  float first = dot( normalize( actorStrand + geometryNormal * ( -0.10 + 0.16 * actorJitter ) ), between ), second = dot( normalize( actorStrand + geometryNormal * ( 0.14 + 0.16 * actorJitter ) ), between );
  float lit = saturate( dot( geometryNormal, directLight.direction ) * 0.75 + 0.25 );
  reflectedLight.directSpecular += directLight.color * lit * ( smoothstep( -1.0, 0.0, first ) * pow( max( 0.0, 1.0 - first * first ), 70.0 ) * 0.10 + smoothstep( -1.0, 0.0, second ) * pow( max( 0.0, 1.0 - second * second ), 14.0 ) * 0.55 * material.diffuseColor );`),
    'reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );', 'reflectedLight.directDiffuse += directLight.color * saturate( dot( geometryNormal, directLight.direction ) * 0.7 + 0.3 ) * BRDF_Lambert( material.diffuseColor );');
  f = swap(f, include('lights_physical_pars_fragment'), physical);
  shader.fragmentShader = swap(f, include('aomap_fragment'), '#include <aomap_fragment>\n  reflectedLight.indirectSpecular *= 0.35;');
}

/* ------------------------------------------------------------- skin you can turn up */

const SKIN = { sweat: ['uSweat', 0], flush: ['uFlush', 0.12], grime: ['uGrime', 0], age: ['uAge', 0], oil: ['uOil', 1] };
export const SKIN_START = Object.fromEntries(Object.entries(SKIN).map(([k, [, v]]) => [k, v]));

// The places on the face that shine, sweat and blush, taken from the scan's 68 landmarks.
export function faceMarks(points) {
  const at = (...list) => { const v = new THREE.Vector3(); for (const [i, w] of list) v.addScaledVector(new THREE.Vector3(...points[i]), w); return v; };
  return [at([30, 1]), at([28, 1]), at([21, 0.5], [22, 0.5]), at([62, 1]), at([46, 0.4], [54, 0.3], [14, 0.3]), at([41, 0.4], [48, 0.3], [2, 0.3]), at([16, 1]), at([0, 1]), at([8, 1])];
}
export function skinSettings({ pores, folds, marks, lines = false }) {
  const u = {
    uFoldLeft: { value: new THREE.Vector4() }, uFoldRight: { value: new THREE.Vector4() }, uWork: { value: 0 }, uNeck: { value: 0 }, uClock: { value: 0 }, uLines: { value: lines ? 1 : 0 },
    uScatter: { value: scatterTable() }, uPores: { value: pores }, uFolds: { value: folds }, uMarks: { value: marks },
  };
  for (const [name, start] of Object.values(SKIN)) u[name] = { value: start };
  return u;
}
export const newSkin = (maps) => new THREE.MeshPhysicalMaterial({ roughness: 0.95, metalness: 0, ior: 1.4, clearcoat: 0.42, clearcoatRoughness: 0.35, ...maps });
export function skinControl(settings) {
  return { set(name, value) { if (SKIN[name]) settings[SKIN[name][0]].value = Math.min(1, Math.max(0, value)); }, get: (name) => settings[SKIN[name][0]].value };
}

/* ------------------------------------------------------------------ moving the face */

// Blends expressions and face shapes on every mesh that has them (the graphics card adds them up), turns the eyes and
// tells the skin where to fold. Everything it needs is set aside here once; moving the face makes nothing new.
export function faceRig({ names, shapes = [], meshes, settings, wrinkles, turnEye = null }) {
  const all = [...names, ...shapes.map((n) => `shape_${n}`)], count = names.length, place = new Map(all.map((n, i) => [n, i]));
  const given = new Float32Array(all.length), values = new Float32Array(all.length), lists = [], slots = [], owners = [], shares = [];
  for (const m of meshes) all.forEach((n, i) => { const k = m.morphTargetDictionary?.[n]; if (k !== undefined) { lists.push(m.morphTargetInfluences); slots.push(k); owners.push(i); } });
  // many files have one shape for both sides, such as the brow: then each side gives half
  slots.forEach((k, i) => { let n = 0; for (let j = 0; j < slots.length; j++) if (slots[j] === k && lists[j] === lists[i]) n++; shares.push(1 / n); });
  const at = (n) => place.get(n) ?? -1, val = (i) => (i < 0 ? 0 : values[i]);
  const left = GROUPS.map((g) => wrinkles[g].filter((n) => !n.endsWith('_R')).map(at)), right = GROUPS.map((g) => wrinkles[g].filter((n) => !n.endsWith('_L')).map(at));
  const blink = [at('eyeBlink_L'), at('eyeBlink_R')], down = [at('eyeLookDown_L'), at('eyeLookDown_R')], up = [at('eyeLookUp_L'), at('eyeLookUp_R')], out = [at('eyeLookOut_L'), at('eyeLookOut_R')], inn = [at('eyeLookIn_L'), at('eyeLookIn_R')];
  const strain = [['mouthStretch_L', 0.8], ['mouthStretch_R', 0.8], ['jawOpen', 0.45], ['noseSneer_L', 0.35], ['noseSneer_R', 0.35], ['mouthFrown_L', 0.3], ['mouthFrown_R', 0.3], ['mouthLowerDown_L', 0.4], ['mouthLowerDown_R', 0.4]].map(([n, w]) => [at(n), w]);
  const strongest = (list) => { let v = 0; for (let i = 0; i < list.length; i++) v = Math.max(v, val(list[i])); return Math.min(1, v); };
  let changed = true;
  const rig = {
    names, shapes,
    has: (name) => place.has(name),
    get: (name) => (place.has(name) ? given[place.get(name)] : 0),
    set(name, value) { const i = place.get(name); if (i !== undefined) rig.put(i, value); },
    put(i, value) {                                                // the same by number, for things that run every frame
      const v = Math.min(1, Math.max(i < count ? 0 : -1, value)) || 0;
      if (Math.abs(given[i] - v) > 1e-5) { given[i] = v; changed = true; }
    },
    // where both eyes look: x to the right of the picture, y up, each from -1 to 1
    look(x, y) {
      for (let s = 0; s < 2; s++) {
        const side = s ? -x : x;
        if (out[s] >= 0) rig.put(out[s], side); if (inn[s] >= 0) rig.put(inn[s], -side); if (up[s] >= 0) rig.put(up[s], y); if (down[s] >= 0) rig.put(down[s], -y);
      }
    },
    apply() {
      if (!changed) return;
      changed = false;
      values.set(given);
      for (let s = 0; s < 2; s++) if (blink[s] >= 0) values[blink[s]] *= 1 - 0.45 * val(down[s]);         // the lid is already part of the way down
      for (let i = 0; i < lists.length; i++) lists[i][slots[i]] = 0;
      for (let i = 0; i < lists.length; i++) lists[i][slots[i]] += values[owners[i]] * shares[i];
      // folds follow the expressions that make them, each side of the face for itself
      let most = 0, pull = 0;
      for (let g = 0; g < 4; g++) {
        const l = strongest(left[g]), r = strongest(right[g]);
        settings.uFoldLeft.value.setComponent(g, l); settings.uFoldRight.value.setComponent(g, r);
        most = Math.max(most, l, r);
      }
      for (let i = 0; i < strain.length; i++) pull += val(strain[i][0]) * strain[i][1];
      settings.uWork.value = most;
      settings.uNeck.value = Math.min(1, Math.max(0, pull - 0.35));
      if (turnEye) for (let s = 0; s < 2; s++) turnEye(s, val(up[s]) - val(down[s]), (val(out[s]) - val(inn[s])) * (s ? -1 : 1));
    },
  };
  return rig;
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
  const sharpest = renderer.capabilities.getMaxAnisotropy(), settings = skinSettings({ pores, folds, marks: faceMarks(facts.landmarks) }), scatter = settings.uScatter.value;
  const shared = {
    ...settings, uPoreTile: { value: new THREE.Vector2(15, 13) }, uToFace: { value: new THREE.Matrix4().makeScale(meshes.Skin.scale.x, meshes.Skin.scale.y, meshes.Skin.scale.z) },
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

  wear(Skin, newSkin({ map: skinMap.map, normalMap: skinMap.normalMap, aoMap: skinMap.aoMap, roughnessMap: skinMap.roughnessMap, normalScale: new THREE.Vector2(1, -1) }), (s) => skinShader(s, shared), 'skin');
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

  const spin = new THREE.Matrix4(), angles = new THREE.Euler(0, 0, 0, 'YXZ'), RAD = Math.PI / 180;
  const rig = faceRig({
    names: facts.expressions, shapes: facts.shapes, meshes: Object.values(meshes), settings, wrinkles: facts.wrinkles,
    turnEye(i, up, across) { angles.set(-up * 25 * RAD, across * 30 * RAD, 0); shared.uTurn.value[i].setFromMatrix4(spin.makeRotationFromEuler(angles)); },      // the scans move only the lids
  });
  const parts = Object.values(meshes);
  const shirtSize = Shirt.scale.x;
  let level = 0, fixed = null, gone = false;

  function show(n) {
    level = n;
    for (const mesh of parts) {
      const range = mesh.userData.ranges[n];
      mesh.visible = !!range?.[1];
      if (range) mesh.geometry.setDrawRange(...range);
    }
  }
  show(0);

  const size = new THREE.Vector3(), at = new THREE.Vector3();
  const actor = {
    root, rig, meshes, facts, pores, expressions: facts.expressions, shapes: facts.shapes, scanned: facts.scannedTextures ?? [], skin: skinControl(settings),
    middle: new THREE.Vector3(0, -0.012, 0.02), tall: HEAD,
    get level() { return level; },
    get triangles() { return parts.reduce((n, m) => n + (m.userData.ranges[level]?.[1] ?? 0) / 3, 0); },
    get: rig.get, set: rig.set, look: rig.look,
    set pupil(v) { shared.uPupil.value = Math.min(1.7, Math.max(0.6, v)); },
    get pupil() { return shared.uPupil.value; },
    // 0, 1 or 2 keeps that level of detail; null lets the size on screen decide
    keepLevel(n) { fixed = n; if (n !== null) show(n); },
    // breath: -1 all out to 1 all in; seconds: a clock for running sweat
    update(camera, height, seconds = 0, breath = 0) {
      if (gone) return;
      rig.apply();
      settings.uClock.value = seconds;
      Shirt.scale.setScalar(shirtSize * (1 + 0.006 * breath)); Shirt.position.y = 0.0012 * breath;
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
