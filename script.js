// TechSparx: a no-code 3D modeling app for students.
// Sections: icons, scene, objects, gravity + snapping, glass fitting, undo,
// library, pointer tools, sculpting, knife, resize + rotate, wiggle,
// inspector, export, UI. Extra features plug in from their own files.

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { gltfLoader as sharedLoader, bake, bakeNow } from './asset-pipeline.js';
import { STLExporter } from 'three/addons/exporters/STLExporter.js';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import {
  UP, SUBTRACTION, SHAPE_GROUPS, PARAMETRIC, box, csg, tidy, standardize, paintGeometry, centerGeometry,
  weld, sealSeams, subdivide, writeNormals, connectivity, buildGeometry,
} from './geometry.js';
import { PARTS, makePart, defaultsFor } from './machine.js';
import { initCombine } from './combine.js';
import { initCadKeys } from './cadkeys.js';
import { initAlignPoints } from './alignpoints.js';
import './generators.js';
import { initLathe } from './lathe-tools.js';
import { dressUp } from './electronics-live.js';
import { initHiggsfield } from './higgsfield-bridge.js';
import { initExportPro } from './export-pro.js';
import { initGraphicsUltra } from './graphics-ultra.js';
import { initRaytracer } from './raytracer.js';
import { initProKeys } from './pro-keys.js';
import { initFaces } from './faces.js';
import { initNpcAI } from './npc-ai.js';
import { initActionPill } from './action-pill.js';
import { initSurfaceGlide } from './surface-glide.js';
import { initModifiers } from './modifiers.js';
import { initMeshEdit } from './meshedit.js';
import { initBuild } from './build.js';
import { initVision } from './vision.js';
import { initHouse } from './house.js';
import { initMotion } from './motion.js';
import { initCadStudio } from './cad-studio.js';
import { initPrecision } from './precision-tools.js';
import { initGlide } from './glide.js';
import { initWalk } from './walk.js';
import { initCircuit } from './circuit.js';
import { initNeonCircuit } from './neon-circuit.js';
import { initLook, giveFinish, microTexture } from './look.js';
import { PEOPLE, makePerson, photoOf, initPeople, isKind } from './people.js';
import * as people from './human-cast.js';
import { initSit } from './sit.js';
import { initAccounts, useKinds } from './accounts.js';
import { initCollab } from './collab.js';
import { initFriends } from './friends.js';
import { initProfile } from './profile.js';
import { initStudio } from './studio.js';
import { initScapes } from './scapes.js';
import { initMobile } from './mobile.js';
import { initViewSwitch } from './real-scapes.js';
import { initOwnWorld } from './own-world.js';
import { initPlayPhysics } from './play-physics.js';
import { initPlayRuntime } from './play-runtime.js';
import { initBlueprints } from './blueprints.js';
import { initExtras } from './studio-extras.js';
import { initFluid } from './fluid-ssfr.js';
import { initPlayKit } from './play-kit.js';
import { initWorkshopLab } from './workshop-lab.js';
import { initQuests } from './npc-quests.js';
import { CARS } from './car-forge.js';
import { detailUniform } from './detail.js';
import { skinTable, SKIN_GLSL } from './surface-shaders.js';
import { warmUp, startLoop } from './frame-loop.js';

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => [...document.querySelectorAll(sel)];

const MODEL_HEIGHT = 2;        // imported models are scaled to this height
const MODEL_MAX_SPAN = 6;      // ...unless that would make them wider than this
const FLOOR_SIZE = 24;
const GRID_SNAP = 0.25;
let snapStep = GRID_SNAP;          // the Snap Grid selector (lens.js) changes this; 0 means free
const snapTo = (v) => (snapStep > 0 ? Math.round(v / snapStep) * snapStep : v);
const MM_PER_UNIT = 10;        // one floor square prints as 1 cm
const COLORS = ['#ef476f', '#ff9f1c', '#ffd23f', '#19b87a', '#2ec4b6', '#5b7cfa', '#9b5de5', '#ff77c8', '#f4f4f6', '#3d405b', '#c68642', '#a8e6ff'];
const CLAY = ['pull', 'puff', 'dent', 'smudge', 'smooth', 'pinch'];
const KNIVES = ['slice', 'slot', 'window', 'free'];

/* ================================================================ icons */

const ICONS = {
  people: '<circle cx="9" cy="8" r="3.500"/><path d="M2.500 20c.800-4 3.300-6 6.500-6s5.700 2 6.500 6"/><circle cx="17" cy="9" r="2.800"/><path d="M16 14.200c3 0 5 1.800 5.600 5"/>',
  chat: '<path d="M4 5h16v11H9l-5 4z"/><path d="M8 9h8M8 12h5"/>',
  friends: '<circle cx="9" cy="8" r="3.500"/><path d="M2.500 20c.800-4 3.300-6 6.500-6s5.700 2 6.500 6"/><path d="M19 8v6M16 11h6"/>',
  shield: '<path d="M12 3 4 6v6c0 4.500 3.300 7.800 8 9 4.700-1.200 8-4.500 8-9V6z"/><path d="m9 12 2 2 4-4"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1-5 4-7 8-7s7 2 8 7"/>',
  undo: '<path d="M9 5 4 10l5 5"/><path d="M4 10h10a6 6 0 0 1 0 12h-3"/>',
  motion: '<circle cx="12" cy="12" r="9"/><path d="M10 8.500 16 12l-6 3.500z"/>',
  circuit: '<path d="M3 12h4l2-5 3 10 2-5h7"/>',
  dive: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  redo: '<path d="m15 5 5 5-5 5"/><path d="M20 10H10a6 6 0 0 0 0 12h3"/>',
  reset: '<path d="M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.7.4-1 .9-1 1.7M12 17h.01"/>',
  present: '<path d="M3 4h18v12H3zM12 16v4M8 20h8M10 8l5 2-5 2z"/>',
  camera: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
  slides: '<path d="M12 3 20 7.5v9L12 21l-8-4.500v-9zM4 7.500 12 12l8-4.500M12 12v9"/>',
  download: '<path d="M12 3v12M7 10l5 5 5-5M4 20h16"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.900 4.900 7 7M17 17l2.100 2.100M19.100 4.900 17 7M7 17l-2.100 2.100"/>',
  search: '<circle cx="11" cy="11" r="6"/><path d="m16 16 5 5"/>',
  move: '<path d="M12 2v20M2 12h20M9 5l3-3 3 3M9 19l3 3 3-3M5 9l-3 3 3 3M19 9l3 3-3 3"/>',
  resize: '<path d="M4 4h16v16H4zM9 15l6-6M10 9h5v5"/>',
  rotate: '<path d="M20 12a8 8 0 1 1-2.500-5.800M19 2v5h-5"/>',
  sculpt: '<path d="M14 3l7 7-9 9c-2 2-5 2-8 2 0-3 0-6 2-8zM11 6l7 7"/>',
  fluid: '<path d="M12 3c3.6 4.6 6 7.7 6 11a6 6 0 0 1-12 0c0-3.3 2.400-6.400 6-11z"/><path d="M9 14.500a3 3 0 0 0 3 3"/>',
  ground: '<path d="M2 19 8.500 8l4 6.500L15 11l7 8z"/><path d="M2 21.500h20"/>',
  hole: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4"/>',
  precise: '<path d="M3 17 12 21l9-4V9L12 5 3 9zM3 9l9 4 9-4M12 13v8"/><path d="M12 9V1.500M9.500 4 12 1.500 14.500 4"/>',
  pull: '<path d="M3 20c6 0 6-16 9-16s3 16 9 16"/>',
  puff: '<path d="M3 18h4c1-9 9-9 10 0h4M12 8V2M9 5l3-3 3 3"/>',
  dent: '<path d="M3 11h4c1 9 9 9 10 0h4M12 2v8M9 7l3 3 3-3"/>',
  smudge: '<path d="M3 15c4-8 7 5 11-2s5-5 7-3M16 7l5 3-3 4"/>',
  smooth: '<path d="M3 9c3-3 6 3 9 0s6 3 9 0M3 17h18"/>',
  pinch: '<path d="M3 12h6M15 12h6M6 9l3 3-3 3M18 9l-3 3 3 3M12 4v16"/>',
  slice: '<path d="M4 20 20 4M7 7H4v3M17 17h3v-3"/>',
  slot: '<path d="M4 17 17 4M7 20 20 7"/>',
  window: '<path d="M3 3h18v18H3z"/><path d="M8 8h8v8H8z" stroke-dasharray="3 2"/>',
  free: '<path d="M7 5c6-5 15 2 12 8s-5 2-8 6-9 1-7-5 0-6 3-9z" stroke-dasharray="3 2"/>',
  left: '<path d="M15 5l-7 7 7 7"/>',
  right: '<path d="M9 5l7 7-7 7"/>',
  up: '<path d="M5 15l7-7 7 7"/>',
  down: '<path d="M5 9l7 7 7-7"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  home: '<path d="M3 11 12 3l9 8M6 10v11h12V10"/>',
  top: '<path d="M4 21h16M8 17h8v-5H8zM12 9V2M9 5l3-3 3 3"/>',
  fit: '<path d="M4 4h5M4 4v5M20 4h-5M20 4v5M4 20h5M4 20v-5M20 20h-5M20 20v-5M9 9h6v6H9z"/>',
  copy: '<path d="M8 8h12v12H8zM16 8V4H4v12h4"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
  cursor: '<path d="M5 3l14 8-6 2-3 6z"/>',
  build: '<path d="M3 21h18M5 21V10h14v11M5 15h14M10 10v5M15 15v6M9 3l9 4H6z"/>',
  wall: '<path d="M3 6h18v12H3zM3 12h18M9 6v6M15 12v6"/>',
  room: '<path d="M3 8l9-5 9 5v9l-9 4-9-4zM3 8l9 4 9-4M12 12v9"/>',
  slab: '<path d="M2 13l10-5 10 5-10 5zM2 13v3l10 5 10-5v-3"/>',
  stick: '<path d="M4 4h9v16H4zM16 8h4v8h-4z"/>',
  glaze: '<path d="M4 4h16v16H4zM12 4v16M4 12h16M6 10l4-4M14 18l4-4"/>',
  plan: '<path d="M4 4h16v16H4zM4 11h9V4M13 15v5"/>',
  scan: '<path d="M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4M3 12h18"/>',
  hand: '<path d="M8 13V5a1.5 1.5 0 0 1 3 0v6-7a1.5 1.5 0 0 1 3 0v7-5a1.5 1.5 0 0 1 3 0v6-3a1.5 1.5 0 0 1 3 0v6c0 4-3 7-7 7s-5-2-8-8c-1-2 1-3 3-1z"/>',
  save: '<path d="M5 4h11l3 3v13H5zM8 4v5h7V4M8 20v-6h8v6"/>',
  folder: '<path d="M3 6h6l2 2h10v11H3z"/>',
  share: '<path d="M12 15V3M8 7l4-4 4 4M5 12v8h14v-8"/>',
  group: '<path d="M4 4h10v10H4zM10 10h10v10H10z"/>',
  ungroup: '<path d="M3 3h8v8H3zM13 13h8v8h-8z"/>',
  overlap: '<path d="M4 4h10v10H4zM10 10h10v10H10z"/><path d="M10 10h4v4h-4z" fill="currentColor"/>',
  solid: '<path d="M5 5h14v14H5z" fill="currentColor"/>',
  void: '<path d="M5 5h14v14H5z" stroke-dasharray="3 2.5"/>',
  multi: '<path d="M4 4h9v9H4zM11 17h6v-6M15 17l5 4"/>',
  repeat: '<path d="M3 9h5v5H3zM10 9h5v5h-5zM17 9h4v5h-4z"/>',
  roof: '<path d="M2 13 12 4l10 9M5 11v9h14v-9"/>',
  door: '<path d="M6 21V3h12v18M3 21h18M14 12h.01"/>',
  opening: '<path d="M4 4h16v16H4zM12 4v16M4 12h16"/>',
};

function icon(name) {
  return `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[name] ?? ''}</svg>`;
}
$$('[data-icon]').forEach((el) => { el.innerHTML = icon(el.dataset.icon); });

/* ================================================================ scene */

const stage = $('#stage');
const viewport = $('#viewport');
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
viewport.appendChild(renderer.domElement);

const scene = new THREE.Scene();
// About a 37 mm lens on a full-frame camera: natural, without the wide-angle stretch.
const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 500);
const HOME_CAMERA = new THREE.Vector3(11.4, 10, 15.2);
camera.position.copy(HOME_CAMERA);

const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(0, 1, 0);
controls.enableDamping = true;
controls.dampingFactor = 0.065;     // a soft glide after every orbit, pan and zoom
controls.rotateSpeed = 0.85;
controls.zoomSpeed = 0.9;
controls.minDistance = 3;
controls.maxDistance = 85;
controls.maxPolarAngle = Math.PI * 0.49;
controls.autoRotateSpeed = 1.6;
controls.update();

// Studio lighting: the reflections come from the studio environment (look.js);
// a warm key light casts the soft shadows and a cool rim light catches the edges.
const fill = new THREE.HemisphereLight(0xdfe7ff, 0x3a3444, 0.35);
scene.add(fill);
const sun = new THREE.DirectionalLight(0xffe4c8, 2.6);       // warm key
sun.position.set(7, 13, 6);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.near = 0.5;
sun.shadow.camera.far = 80;
sun.shadow.camera.left = sun.shadow.camera.bottom = -15;
sun.shadow.camera.right = sun.shadow.camera.top = 15;
sun.shadow.bias = -0.0002;
sun.shadow.normalBias = 0.028;
scene.add(sun, sun.target);
const rim = new THREE.DirectionalLight(0xa9c8ff, 1.35);     // cool rim, from behind
rim.position.set(-9, 7, -11);
scene.add(rim);

const floor = new THREE.Mesh(
  new THREE.PlaneGeometry(FLOOR_SIZE, FLOOR_SIZE),
  new THREE.MeshStandardMaterial({ color: 0x2f3a52, roughness: 0.86, metalness: 0, envMapIntensity: 0.55 }),
);
floor.rotation.x = -Math.PI / 2;
floor.position.y = -0.01;
floor.receiveShadow = true;
const grid = new THREE.GridHelper(FLOOR_SIZE, FLOOR_SIZE, 0x3ee6ff, 0x5a6b8f);
grid.position.y = -0.005;
scene.add(floor, grid);

const world = new THREE.Group();   // everything the student builds
scene.add(world);

const selectionBox = new THREE.Box3Helper(new THREE.Box3(), 0x3ee6ff);
selectionBox.visible = false;
scene.add(selectionBox);

const brushRing = new THREE.Mesh(
  new THREE.RingGeometry(0.9, 1, 48),
  new THREE.MeshBasicMaterial({ color: 0x3ee6ff, side: THREE.DoubleSide, transparent: true, opacity: 0.95, depthTest: false }),
);
brushRing.renderOrder = 10;
brushRing.visible = false;
scene.add(brushRing);

const preview = new THREE.Mesh(
  new THREE.BufferGeometry(),
  new THREE.MeshBasicMaterial({ color: 0xff2a6d, transparent: true, opacity: 0.45, depthWrite: false }),
);
preview.visible = false;
preview.renderOrder = 5;
scene.add(preview);

const gizmo = new TransformControls(camera, renderer.domElement);
gizmo.setMode('rotate');
gizmo.setSpace('local');
gizmo.setRotationSnap(THREE.MathUtils.degToRad(5));
gizmo.setSize(0.9);
const gizmoHelper = gizmo.getHelper();
scene.add(gizmoHelper);

const state = {
  tool: 'move',
  brush: 'pull',
  holeDepth: 'through',
  selected: null,
  nextId: 1,
  gapCount: 0,
  busy: false,
  presenting: false,
  extra: new Set(),                 // other shapes picked along with `selected`
  multi: false,                     // "Select More" switched on
};

let gesture = null;                 // the drag currently in progress
const lastPointer = { x: 0, y: 0, inside: false };
const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();
const vec = (a) => new THREE.Vector3().fromArray(a);

// Everything the feature files need from the app is shared through this object.
const app = {
  $, $$, state, world, scene, camera, controls, renderer, raycaster, FLOOR_SIZE,
  revision: 0,                      // changes whenever the creation changes
  pointerTools: {},                 // tools added by other files
  warmHooks: [],                    // each gives samples of what may be added, so their shaders are ready (frame-loop.js)
  frameHooks: [], refreshHooks: [], dragHooks: [], dropHooks: [], closers: [], hiddenInPictures: [],
  buildActions: {},                 // extra Build tool modes added by other files
};


/* ============================================================== objects */

// The wiggle effect runs on the graphics card, so the real shape never changes.
function makeMaterial() {
  const material = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.36, metalness: 0.06, clearcoat: 0.55, clearcoatRoughness: 0.12 });
  const uniforms = {
    uMode: { value: 0 }, uTime: { value: 0 }, uEnergy: { value: 0 },
    uOffset: { value: new THREE.Vector3() }, uCenter: { value: new THREE.Vector3() }, uHalf: { value: new THREE.Vector3(1, 1, 1) },
    // Fine surface grain (look.js): x = tiles per unit, y = bump strength, z = roughness wobble.
    uMicro: { value: microTexture() }, uMicroSet: { value: new THREE.Vector3(9, 0.045, 0.14) },
    // Close-up detail (detail.js, look.js): which kind of object this is, and for people
    // which vertex color is skin, hair, clothes, shoes or eyes.
    uDetail: detailUniform, uSurf: { value: 0 },
    uPalC: { value: Array.from({ length: 8 }, () => new THREE.Color(-9, -9, -9)) },
    uPalL: { value: new Float32Array(8).fill(-1) },
    uSkin: { value: skinTable() },         // how light bleeds under skin (surface-shaders.js)
  };
  material.userData.wiggle = uniforms;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    // The grain is laid on from three sides (no texture coordinates needed) and
    // sticks to the shape, measured in real size so stretched shapes are not smeared.
    shader.fragmentShader = `
      uniform sampler2D uMicro; uniform vec3 uMicroSet;
      uniform sampler2DArray uDetail; uniform int uSurf; uniform vec3 uPalC[8]; uniform float uPalL[8];
      varying vec3 vMicroPos; varying vec3 vMicroNormal; varying vec3 vMicroX; varying vec3 vMicroY; varying vec3 vMicroZ;
      uniform sampler2D uSkin;
    ${shader.fragmentShader}`
      .replace('#include <lights_pars_begin>', `#include <lights_pars_begin>\n${SKIN_GLSL}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
      vec3 microBlend = pow(abs(normalize(vMicroNormal)), vec3(4.0));
      microBlend /= max(microBlend.x + microBlend.y + microBlend.z, 1e-4);

      // Close-up detail: which surface is this? 0 fabric, 1 skin, 2 wood, 3 hair, 4 leather, -1 none.
      float dLayer = -1.0, dEye = 0.0, dDust = 0.0;
      vec4 dX = vec4(0.5), dY = vec4(0.5), dZ = vec4(0.5), dTex = vec4(0.5);
      #if defined( USE_COLOR )
      if (uSurf == 1) {
        // A person: the vertex color says which part it is (look.js passes the colors).
        for (int i = 0; i < 8; i++) {
          vec3 d = vColor.rgb - uPalC[i];
          if (dLayer < -0.5 && dEye < 0.5 && dot(d, d) < 4e-4) {
            if (uPalL[i] > 4.5) dEye = 1.0; else dLayer = uPalL[i];
          }
        }
        // blushing cheeks and shaded eyelids are still skin, though a little off its color
        if (dLayer < -0.5 && dEye < 0.5) for (int i = 0; i < 8; i++) if (abs(uPalL[i] - 1.0) < 0.1) {
          vec3 q = vColor.rgb / max(uPalC[i], vec3(1e-3));
          float qh = max(q.r, max(q.g, q.b)), ql = min(q.r, min(q.g, q.b));
          if (qh < 1.08 && ql > 0.45 && qh - ql < 0.24) dLayer = 1.0;
        }
      } else if (uSurf == 4) {
        dLayer = 2.0;                                   // made of wood all through
      } else if (uSurf > 1) {
        // Furniture: brown parts are wood; on sofas, beds and pillows the rest is cloth.
        vec3 s = pow(max(vColor.rgb, vec3(0.0)), vec3(1.0 / 2.2));
        float hi = max(s.r, max(s.g, s.b)), lo = min(s.r, min(s.g, s.b));
        float sat = hi > 0.0 ? (hi - lo) / hi : 0.0;
        float hue = (s.g - s.b) / max(hi - lo, 1e-4);   // 0 red .. 1 yellow, when red is strongest
        bool woody = s.r >= s.g && s.g >= s.b && sat > 0.2 && sat < 0.88 && hi > 0.1 && hi < 0.88 && hue > 0.12 && hue < 0.8;
        if (woody) dLayer = 2.0;
        else if (uSurf == 2 && !(sat < 0.12 && hi < 0.32)) dLayer = 0.0;
      }
      #endif
      vec3 dWide = fwidth(vMicroPos);
      if (dLayer > -0.5) {
        // tiles per unit: threads, pores and strands are small; wood rings are long
        // Clothes are woven much finer than upholstery.
        float clothes = (uSurf == 1 && dLayer < 0.5) ? 1.0 : 0.0;
        float scale = dLayer < 0.5 ? mix(2.4, 6.5, clothes) : dLayer < 1.5 ? 4.5 : dLayer < 2.5 ? 0.55 : dLayer < 3.5 ? 3.0 : 6.0;
        vec3 at = vMicroPos * scale;
        dX = texture(uDetail, vec3(at.zy, dLayer));
        dY = texture(uDetail, vec3(at.xz, dLayer));
        dZ = texture(uDetail, vec3(at.xy, dLayer));
        if (dLayer < 0.5) {
          // threads thinner than a pixel would shimmer and turn into stripes: from further away cloth is smooth
          float threads = max(dWide.x, max(dWide.y, dWide.z)) * scale * 36.0;          // how many fit in one pixel
          float seen = 1.0 - smoothstep(0.16, 0.36, threads);
          dX = mix(vec4(0.5), dX, seen); dY = mix(vec4(0.5), dY, seen); dZ = mix(vec4(0.5), dZ, seen);
        }
        dTex = dX * microBlend.x + dY * microBlend.y + dZ * microBlend.z;
        float colorDepth = dLayer < 0.5 ? mix(0.45, 0.3, clothes) : dLayer < 1.5 ? 0.16 : dLayer < 2.5 ? 0.85 : dLayer < 3.5 ? 0.6 : 0.22;
        diffuseColor.rgb *= 1.0 + (dTex.a - 0.5) * colorDepth;
        if (dLayer > 1.5 && dLayer < 2.5) {
          // A trace of dust settles on the tops of wooden things.
          float up = smoothstep(0.55, 0.95, normalize(vMicroNormal).y);
          dDust = up * smoothstep(0.42, 0.85, dY.b);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.36, 0.34, 0.31), dDust * 0.3);
        }
      }
      // Nothing in the real world is perfectly black or perfectly white.
      diffuseColor.rgb = clamp(diffuseColor.rgb, vec3(0.012), vec3(0.86));`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
      vec3 microAt = vMicroPos * uMicroSet.x;
      vec4 microX = texture2D(uMicro, microAt.zy), microY = texture2D(uMicro, microAt.xz), microZ = texture2D(uMicro, microAt.xy);
      float microRough = microX.z * microBlend.x + microY.z * microBlend.y + microZ.z * microBlend.z;
      roughnessFactor = clamp(roughnessFactor + (microRough - 0.5) * uMicroSet.z, 0.04, 1.0);
      if (dLayer > -0.5) {
        float base = dLayer < 0.5 ? 0.88 : dLayer < 1.5 ? 0.54 : dLayer < 2.5 ? 0.45 : dLayer < 3.5 ? 0.42 : 0.55;
        roughnessFactor = clamp(base + (dTex.b - 0.5) * 0.3 + dDust * 0.35, 0.3, 1.0);
      }
      if (dEye > 0.5) roughnessFactor = 0.1;`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
      if (dLayer > -0.5 || dEye > 0.5) metalnessFactor = 0.0;`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      vec3 microSlope = vec3(0.0, microX.y - 0.5, microX.x - 0.5) * microBlend.x
        + vec3(microY.x - 0.5, 0.0, microY.y - 0.5) * microBlend.y
        + vec3(microZ.x - 0.5, microZ.y - 0.5, 0.0) * microBlend.z;
      normal = normalize(normal + (microSlope.x * vMicroX + microSlope.y * vMicroY + microSlope.z * vMicroZ) * (2.0 * uMicroSet.y));
      if (dLayer > -0.5) {
        vec3 dSlope = vec3(0.0, dX.y - 0.5, dX.x - 0.5) * microBlend.x
          + vec3(dY.x - 0.5, 0.0, dY.y - 0.5) * microBlend.y
          + vec3(dZ.x - 0.5, dZ.y - 0.5, 0.0) * microBlend.z;
        float bump = dLayer < 0.5 ? (uSurf == 1 ? 0.65 : 1.1) : dLayer < 1.5 ? 0.55 : dLayer < 2.5 ? 0.6 : dLayer < 3.5 ? 0.9 : 0.8;
        normal = normalize(normal + (dSlope.x * vMicroX + dSlope.y * vMicroY + dSlope.z * vMicroZ) * bump);
      }`)
      .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
      #ifdef USE_SHEEN
      // Soft light skimming over cloth fibres, a warm glow on skin, a sheen along hair.
      if (dLayer > -0.5 && dLayer < 0.5) { material.sheenColor = mix(diffuseColor.rgb, vec3(1.0), 0.45) * 0.85; material.sheenRoughness = 0.65; }
      else if (dLayer > 0.5 && dLayer < 1.5) { material.sheenColor = mix(diffuseColor.rgb, vec3(1.0, 0.72, 0.6), 0.35) * 0.4; material.sheenRoughness = 0.5; }
      else if (dLayer > 2.5 && dLayer < 3.5) { material.sheenColor = diffuseColor.rgb * 0.8 + 0.04; material.sheenRoughness = 0.35; }
      else material.sheenColor = vec3(0.0);
      #endif
      #ifdef USE_CLEARCOAT
      // Cloth, skin and hair have no varnish; wood and leather a little.
      if (dLayer > -0.5) material.clearcoat *= (dLayer > 1.5 && dLayer < 2.5) ? 0.7 : (dLayer > 3.5 ? 0.5 : 0.0);
      if (dEye > 0.5) { material.clearcoat = 1.0; material.clearcoatRoughness = 0.04; }
      #endif`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
      #if NUM_DIR_LIGHTS > 0
      if (dLayer > 0.5 && dLayer < 1.5) {
        // Skin lets light in: it spills warm and red past the shadow line, further where the skin curves
        // sharply, and thin edges glow when lit from behind (looked up in a table, surface-shaders.js).
        reflectedLight.directDiffuse += skinGlow(normal, geometryViewDir, nonPerturbedNormal, vViewPosition) * diffuseColor.rgb * 0.85;
        // a touch of blood-warm light in the shade, so skin never looks grey
        reflectedLight.indirectDiffuse *= vec3(1.03, 0.99, 0.97);
      }
      #endif`);
    shader.vertexShader = `
      uniform int uMode; uniform float uTime; uniform float uEnergy;
      uniform vec3 uOffset; uniform vec3 uCenter; uniform vec3 uHalf;
      varying vec3 vMicroPos; varying vec3 vMicroNormal; varying vec3 vMicroX; varying vec3 vMicroY; varying vec3 vMicroZ;
    ${shader.vertexShader}`.replace('#include <project_vertex>', `
      #include <project_vertex>
      vec3 microScale = vec3(length(modelMatrix[0].xyz), length(modelMatrix[1].xyz), length(modelMatrix[2].xyz));
      #ifdef USE_SKINNING
      vMicroPos = position * microScale;                 // cloth and skin detail stays put on a bending limb
      vMicroNormal = normal;
      #else
      vMicroPos = transformed * microScale;
      vMicroNormal = objectNormal;
      #endif
      vMicroX = normalize(normalMatrix * vec3(1.0, 0.0, 0.0));
      vMicroY = normalize(normalMatrix * vec3(0.0, 1.0, 0.0));
      vMicroZ = normalize(normalMatrix * vec3(0.0, 0.0, 1.0));`).replace('#include <begin_vertex>', `#include <begin_vertex>
      if (uMode > 0) {
        vec3 rel = (position - uCenter) / max(uHalf, vec3(0.001));
        if (uMode == 1) {
          float w = clamp(length(rel.xz) / 1.2, 0.0, 1.0);
          transformed += uOffset * w * w;
          transformed.y += sin(uTime * 13.0 + rel.x * 5.0 + rel.z * 3.0) * uEnergy * w;
        } else if (uMode == 2) {
          float w = clamp(1.0 - rel.x * rel.x, 0.0, 1.0);
          transformed += uOffset * w;
          transformed.y += sin(uTime * 11.0 + rel.x * 6.0) * uEnergy * w;
          transformed.z += cos(uTime * 9.0 + rel.x * 4.0) * uEnergy * w;
        } else {
          float w = clamp(rel.y * 0.5 + 0.5, 0.0, 1.0);
          transformed += uOffset * w * w;
          transformed.xz += rel.xz * uHalf.xz * sin(uTime * 17.0) * uEnergy * (1.0 - abs(rel.y) * 0.7);
        }
      }`);
  };
  return material;
}

function applyLook(obj) {
  giveFinish(obj);
  const hole = !!obj.userData.hole;
  const opacity = hole ? 0.45 : (obj.userData.opacity ?? 1);
  const material = obj.material;
  const clear = opacity < 0.99;
  // A hole is drawn as a gray ghost, whatever its color.
  if (material.vertexColors === hole) {
    material.vertexColors = !hole;
    material.color.set(hole ? 0xaab6cc : 0xffffff);
    material.needsUpdate = true;
  }
  if (material.transparent !== clear) {
    material.transparent = clear;
    material.side = clear ? THREE.DoubleSide : THREE.FrontSide;
    material.needsUpdate = true;
  }
  material.depthWrite = !clear;
  material.opacity = opacity;
  obj.castShadow = opacity > 0.6;
}

function addObject(geometry, name, extra = {}) {
  const obj = new THREE.Mesh(geometry, makeMaterial());
  obj.receiveShadow = true;
  obj.userData = {
    id: state.nextId++, name, own: [0, 0, 0, 1], normal: [0, 1, 0],
    supportId: null, anchor: null, anchorNormal: null,
    opacity: 1, jiggle: null, kind: null, param: null, part: null, person: null, hole: false, free: false,
    gaps: [], fit: null, credit: '', ...extra,
  };
  obj.parts = null;                  // the shapes a group was made from
  applyLook(obj);
  world.add(obj);
  return obj;
}

const byId = (id) => world.children.find((o) => o.userData.id === id);
const colorOf = (obj) => new THREE.Color().fromBufferAttribute(obj.geometry.attributes.color, 0);

function dependentsOf(obj) {
  const out = [];
  const visit = (parent) => {
    for (const child of world.children) {
      if (child.userData.supportId === parent.userData.id && child !== obj && !out.includes(child)) {
        out.push(child);
        visit(child);
      }
    }
  };
  visit(obj);
  return out;
}

function geometryInUse(geometry) {
  return world.children.some((o) => o.geometry === geometry)
    || [...history, ...future].some((s) => s.items.some((i) => i.geometry === geometry));
}

function replaceGeometry(obj, geometry) {
  const old = obj.geometry;
  obj.geometry = geometry;
  if (!geometryInUse(old)) old.dispose();
}

const highlight = (obj, on = true) => obj.material.emissive.set(on ? 0x0b2a36 : 0x000000);

function select(obj) {
  // Picking something already in a multi-selection keeps the others picked.
  if (obj && state.extra.has(obj)) {
    state.extra.delete(obj);
    state.extra.add(state.selected);
  } else if (obj !== state.selected) {
    state.extra.forEach((o) => highlight(o, false));
    state.extra.clear();
    if (state.selected) highlight(state.selected, false);
  }
  state.selected = obj;
  if (obj) highlight(obj);
  syncGizmo();
  refreshInspector();
}

// Shift-click (or Select More) adds a shape to the selection, or takes it out.
function toggleSelect(obj) {
  // Doors and windows belong to their wall, so they are picked one at a time.
  if (obj.userData.mount || state.selected?.userData.mount) return select(obj);
  if (!state.selected) return select(obj);
  if (obj === state.selected) {
    const [next] = state.extra;
    highlight(obj, false);
    state.extra.delete(next);
    state.selected = next ?? null;
  } else if (state.extra.has(obj)) {
    state.extra.delete(obj);
    highlight(obj, false);
  } else {
    state.extra.add(obj);
    highlight(obj);
  }
  syncGizmo();
  return refreshInspector();
}

function removeObject(obj) {
  const orphans = world.children.filter((o) => o.userData.supportId === obj.userData.id);
  if (state.selected === obj) select(null);
  state.extra.delete(obj);
  world.remove(obj);
  obj.material.dispose();
  orphans.forEach(dropDown);
}

// Pick a free patch of floor for a new shape.
function findFreeSpot(obj) {
  const size = worldBox(obj).getSize(new THREE.Vector3());
  const others = world.children.filter((o) => o !== obj).map(worldBox);
  for (let ring = 0; ring < 9; ring++) {
    const steps = ring ? ring * 8 : 1;
    for (let s = 0; s < steps; s++) {
      const a = (s / steps) * Math.PI * 2 + Math.PI / 2;
      const x = Math.cos(a) * ring * 1.3;
      const z = Math.sin(a) * ring * 1.3;
      const test = new THREE.Box3().setFromCenterAndSize(new THREE.Vector3(x, size.y / 2, z), size).expandByScalar(0.15);
      if (!others.some((b) => b.intersectsBox(test))) return new THREE.Vector3(x, 0, z);
    }
  }
  return new THREE.Vector3();
}

function spawn(geometry, name, extra) {
  // A newly added shape should be ready to drag, whatever tool was in use.
  if (!isTransformTool()) setTool('move');
  pushUndo();
  const gap = extra?.kind === 'panel' && extra.opacity < 1 ? newestFreeGap() : null;
  // Machine parts stay where you put them, so they can float and be stacked in the air.
  const floating = (extra?.part && PARTS[extra.part.kind]?.group !== 'generators') || !$('#stickyNew').checked;
  const obj = addObject(geometry, name, floating ? { ...extra, free: true } : extra);
  window.TechSparxArchitecture?.upgrade(obj);          // hook 3: spawned houses, towers and buildings (architecture-ultra.js)
  window.TechSparxModels?.upgrade(obj);               // library models: studio surfaces (aaa-models-upgrade.js)
  const spot = app.spawnSpot?.(obj);
  if (gap) {
    fitPane(obj, gap.owner, gap.index);
    toast(`${name} fitted into the gap`);
  } else if (spot) {
    place(obj, spot.point, spot.normal);
    if (!obj.userData.free) attach(obj, spot.support, spot.point, spot.normal);
    toast(`Added ${name} where you are looking`);
  } else {
    place(obj, new THREE.Vector3(), UP);
    place(obj, findFreeSpot(obj), UP);
    toast(`Added ${name}`);
  }
  select(obj);
  wiggleKick(obj);
  return obj;
}

/* ================================================== gravity + snapping */

const getNormal = (obj) => vec(obj.userData.normal);
const surfaceTurn = (normal) => new THREE.Quaternion().setFromUnitVectors(UP, normal);

function orient(obj) {
  obj.quaternion.copy(surfaceTurn(getNormal(obj)).multiply(new THREE.Quaternion().fromArray(obj.userData.own)));
}

function setRotation(obj, quaternion) {
  const own = surfaceTurn(getNormal(obj)).invert().multiply(quaternion);
  obj.userData.own = own.toArray();
  obj.quaternion.copy(quaternion);
}

// How far the shape reaches "below" its center, measured along `direction`.
function lowestAlong(obj, direction) {
  const d = direction.clone().applyQuaternion(obj.quaternion.clone().invert()).multiply(obj.scale);
  const p = obj.geometry.attributes.position.array;
  let min = Infinity;
  for (let i = 0; i < p.length; i += 3) {
    const v = p[i] * d.x + p[i + 1] * d.y + p[i + 2] * d.z;
    if (v < min) min = v;
  }
  return min;
}

function keepAboveFloor(obj) {
  const bottom = obj.position.y + lowestAlong(obj, UP);
  if (bottom < 0) obj.position.y -= bottom;
}

// Sit `obj` flat against a surface at `point` facing `normal`.
function place(obj, point, normal) {
  obj.userData.normal = normal.toArray();
  orient(obj);
  obj.position.copy(point).addScaledVector(normal, -lowestAlong(obj, normal));
  keepAboveFloor(obj);
  obj.updateMatrixWorld();
}

function worldBox(obj) {
  obj.updateMatrixWorld();
  if (!obj.geometry.boundingBox) obj.geometry.computeBoundingBox();
  const all = obj.children;                       // architectural dressing (architecture-ultra.js) never changes a size
  obj.children = all.filter((c) => !c.userData.isArchDressing);
  const box = new THREE.Box3().setFromObject(obj, true);
  obj.children = all;
  return box;
}

// Remember which spot of which shape this one is stuck to.
function attach(obj, support, point, normal) {
  obj.userData.fit = null;
  if (!support) {
    Object.assign(obj.userData, { supportId: null, anchor: null, anchorNormal: null });
    return;
  }
  support.updateMatrixWorld();
  const localNormal = normal.clone()
    .applyQuaternion(support.quaternion.clone().invert())
    .multiply(support.scale).normalize();
  Object.assign(obj.userData, {
    supportId: support.userData.id,
    anchor: support.worldToLocal(point.clone()).toArray(),
    anchorNormal: localNormal.toArray(),
  });
}

function anchorWorld(obj, support) {
  support.updateMatrixWorld();
  const point = support.localToWorld(vec(obj.userData.anchor));
  const normal = vec(obj.userData.anchorNormal).divide(support.scale).applyQuaternion(support.quaternion).normalize();
  return { point, normal };
}

const ridersOf = (obj) => world.children.filter((o) => o.userData.supportId === obj.userData.id
  && !o.userData.fit && !o.userData.mount && !o.userData.roof);
const panesOf = (obj) => world.children.filter((o) => o.userData.fit?.owner === obj.userData.id);

// Shapes stuck to `support` ride along when it moves, turns or resizes.
function followSupport(support, seen = new Set()) {
  seen.add(support);
  for (const child of world.children) {
    if (child.userData.supportId !== support.userData.id || seen.has(child)) continue;
    if (child.userData.mount) {
      app.seat(child, support);
    } else if (child.userData.fit) {
      fitPane(child, support, child.userData.fit.gap);
    } else {
      const { point, normal } = anchorWorld(child, support);
      place(child, point, normal);
      wiggleKick(child, 0.2);
    }
    followSupport(child, seen);
  }
}

// Gravity: land on whatever is directly underneath, or on the floor.
function dropDown(obj) {
  if (obj.userData.mount) {
    const wall = byId(obj.userData.supportId);
    if (wall) { app.seat(obj, wall); return; }
    obj.userData.mount = null;
  }
  // With its magnet off, a shape stays exactly where it was put.
  if (obj.userData.free) {
    attach(obj, null);
    followSupport(obj);
    return;
  }
  if (obj.userData.fit) {
    obj.userData.normal = [0, 1, 0];
    setRotation(obj, obj.quaternion.clone());
  }
  obj.userData.normal = [0, 1, 0];
  orient(obj);
  keepAboveFloor(obj);
  const bounds = worldBox(obj);
  const blocked = new Set([obj, ...dependentsOf(obj)]);
  const others = world.children.filter((o) => !blocked.has(o));
  const best = { y: 0, support: null };
  const down = new THREE.Vector3(0, -1, 0);
  for (let i = 0; i < 5; i++) {
    for (let j = 0; j < 5; j++) {
      const origin = new THREE.Vector3(
        THREE.MathUtils.lerp(bounds.min.x, bounds.max.x, 0.05 + i * 0.225),
        bounds.min.y + 0.02,
        THREE.MathUtils.lerp(bounds.min.z, bounds.max.z, 0.05 + j * 0.225));
      raycaster.set(origin, down);
      const hit = raycaster.intersectObjects(others, false)[0];
      if (hit && hit.point.y > best.y) Object.assign(best, { y: hit.point.y, support: hit.object });
    }
  }
  obj.position.y += best.y - bounds.min.y;
  obj.updateMatrixWorld();
  attach(obj, best.support, new THREE.Vector3(obj.position.x, best.y, obj.position.z), UP);
  followSupport(obj);
}

// After a shape's surface changes, make sure it and its riders still touch.
function reshape(obj, edit) {
  const riders = ridersOf(obj).map((o) => ({ o, ...anchorWorld(o, obj) }));
  edit();
  obj.updateMatrixWorld();
  if (obj.userData.free) {
    keepAboveFloor(obj);
    obj.updateMatrixWorld();
  } else if (obj.userData.supportId === null) {
    obj.position.y -= obj.position.y + lowestAlong(obj, UP);
    obj.updateMatrixWorld();
  } else {
    const support = byId(obj.userData.supportId);
    const { normal } = anchorWorld(obj, support);
    raycaster.set(obj.position.clone(), normal.clone().negate());
    const hit = raycaster.intersectObject(support, false)[0];
    if (hit) {
      place(obj, hit.point, normal);
      attach(obj, support, hit.point, normal);
    } else {
      dropDown(obj);
    }
  }
  for (const { o, point, normal } of riders) {
    raycaster.set(point.clone().addScaledVector(normal, 0.6), normal.clone().negate());
    raycaster.far = 1.2;
    const hit = raycaster.intersectObject(obj, false)[0];
    raycaster.far = Infinity;
    if (hit) {
      place(o, hit.point, normal);
      attach(o, obj, hit.point, normal);
      followSupport(o);
    } else {
      dropDown(o);
    }
  }
  panesOf(obj).forEach((pane) => fitPane(pane, obj, pane.userData.fit.gap));
}

function surfaceNormal(hit) {
  const n = hit.face.normal.clone()
    .applyNormalMatrix(new THREE.Matrix3().getNormalMatrix(hit.object.matrixWorld)).normalize();
  if (n.dot(raycaster.ray.direction) > 0) n.negate();
  return tidyDirection(n, 0.995);
}

// Snap a nearly-straight direction so things sit perfectly flat.
function tidyDirection(n, limit) {
  for (const axis of ['x', 'y', 'z']) {
    if (Math.abs(n[axis]) > limit) {
      const sign = Math.sign(n[axis]);
      n.set(0, 0, 0);
      n[axis] = sign;
    }
  }
  return n;
}

/* ======================================================== glass fitting */

// A gap is stored on its shape as a center plus three half-size arrows.
function makeGap(center, u, v, n) {
  return { c: center.toArray(), u: u.toArray(), v: v.toArray(), n: n.toArray(), order: ++state.gapCount };
}

// Keep gaps in place when a shape's size gets baked in or it is re-centered.
function bakeGaps(obj, scale, offset) {
  app.bakeMounts?.(obj, scale, offset);
  obj.userData.gaps = obj.userData.gaps.map((g) => ({
    ...g,
    c: vec(g.c).multiply(scale).sub(offset).toArray(),
    u: vec(g.u).multiply(scale).toArray(),
    v: vec(g.v).multiply(scale).toArray(),
    n: vec(g.n).multiply(scale).toArray(),
  }));
}

function gapInWorld(owner, gap) {
  owner.updateMatrixWorld();
  const arrow = (a) => vec(a).multiply(owner.scale).applyQuaternion(owner.quaternion);
  return { center: owner.localToWorld(vec(gap.c)), u: arrow(gap.u), v: arrow(gap.v), n: arrow(gap.n) };
}

function freeGaps(pane) {
  const out = [];
  for (const owner of world.children) {
    if (owner === pane) continue;
    owner.userData.gaps.forEach((gap, index) => {
      const taken = world.children.some((o) => o !== pane && o.userData.fit?.owner === owner.userData.id && o.userData.fit.gap === index);
      if (!taken) out.push({ owner, index, gap });
    });
  }
  return out;
}

const newestFreeGap = () => freeGaps(null).sort((a, b) => b.gap.order - a.gap.order)[0] ?? null;

// Resize and turn a pane so it fills a gap exactly.
function fitPane(pane, owner, index) {
  const gap = owner.userData.gaps[index];
  if (!gap) return;
  const g = gapInWorld(owner, gap);
  const size = [g.u.length() * 2, g.v.length() * 2, g.n.length() * 2];
  const x = g.u.clone().normalize();
  const y = g.v.clone().addScaledVector(x, -g.v.dot(x)).normalize();
  const z = new THREE.Vector3().crossVectors(x, y);
  const current = currentSize(pane).toArray();
  if (size.some((s, i) => Math.abs(s - current[i]) > 1e-3) || pane.scale.x !== 1) {
    replaceGeometry(pane, tidy(standardize(box(...size), colorOf(pane))));
    pane.scale.set(1, 1, 1);
  }
  pane.userData.normal = [0, 1, 0];
  setRotation(pane, new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z)));
  pane.position.copy(g.center);
  pane.updateMatrixWorld();
  Object.assign(pane.userData, {
    supportId: owner.userData.id, anchor: null, anchorNormal: null, param: null,
    fit: { owner: owner.userData.id, gap: index },
  });
}

// While dragging a panel, pointing at an empty gap pops it into place.
function gapUnderPointer(pane) {
  let best = null;
  const blocked = new Set([pane, ...dependentsOf(pane)]);
  for (const { owner, index, gap } of freeGaps(pane)) {
    if (blocked.has(owner)) continue;
    const g = gapInWorld(owner, gap);
    const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(g.n.clone().normalize(), g.center);
    const point = raycaster.ray.intersectPlane(plane, new THREE.Vector3());
    if (!point) continue;
    const rel = point.clone().sub(g.center);
    const inside = (arrow) => Math.abs(rel.dot(arrow) / arrow.lengthSq()) <= 0.9;
    const distance = point.distanceTo(raycaster.ray.origin);
    if (inside(g.u) && inside(g.v) && (!best || distance < best.distance)) best = { owner, index, distance };
  }
  return best;
}

function fitSelected() {
  const pane = state.selected;
  if (!pane) return;
  const nearest = freeGaps(pane)
    .map((f) => ({ ...f, d: gapInWorld(f.owner, f.gap).center.distanceTo(pane.position) }))
    .filter((f) => !dependentsOf(pane).includes(f.owner))
    .sort((a, b) => a.d - b.d)[0];
  if (!nearest) {
    toast('No empty gap yet. Use Sculpt > Slot or Window to cut one.');
    return;
  }
  pushUndo();
  fitPane(pane, nearest.owner, nearest.index);
  followSupport(pane);
  refreshInspector();
  toast('Fitted into the gap');
}

function clearWorld() {
  select(null);
  for (const o of [...world.children]) {
    o.material.dispose();
    world.remove(o);
  }
}

/* ================================================================= undo */

const history = [];                 // steps that Undo can take back
const future = [];                  // steps that Redo can bring back
const MAX_HISTORY = 40;

// Geometry is never edited after it is saved, so snapshots can share it.
function snapshot() {
  return {
    selectedId: state.selected?.userData.id ?? null,
    items: world.children.map((o) => ({
      geometry: o.geometry,
      position: o.position.clone(),
      quaternion: o.quaternion.clone(),
      scale: o.scale.clone(),
      userData: structuredClone(o.userData),
      parts: o.parts,
    })),
  };
}

function pushUndo(snap = snapshot()) {
  app.revision++;
  history.push(snap);
  if (history.length > MAX_HISTORY) forget([history.shift()]);
  forget(future.splice(0));         // doing something new ends the Redo trail
  updateHistoryButtons();
}

function forget(snaps) {
  for (const snap of snaps) {
    for (const item of snap.items) if (!geometryInUse(item.geometry)) item.geometry.dispose();
  }
}

function updateHistoryButtons() {
  $('#undoBtn').disabled = !history.length;
  $('#redoBtn').disabled = !future.length;
}

// Takes one step from one trail and leaves the present on the other.
function travel(from, to, message) {
  if (gesture || state.busy || !from.length) return;
  to.push(snapshot());
  restore(from.pop());
  updateHistoryButtons();
  toast(message);
}

const undo = () => travel(history, future, 'Undone');
const redo = () => travel(future, history, 'Redone');

// Backs out of an edit that failed, without offering to redo it.
function rollback() {
  if (!history.length) return;
  restore(history.pop());
  updateHistoryButtons();
}

function restore(snap) {
  app.revision++;
  clearWorld();
  for (const item of snap.items) {
    const o = addObject(item.geometry, item.userData.name);
    o.userData = structuredClone(item.userData);
    o.parts = item.parts;
    o.position.copy(item.position);
    o.quaternion.copy(item.quaternion);
    o.scale.copy(item.scale);
    applyLook(o);
    o.updateMatrixWorld();
  }
  select(byId(snap.selectedId) ?? null);
}

/* ============================================================== library */

const gltfLoader = sharedLoader(renderer);      // Meshopt, Draco and KTX2, unpacked in worker threads (asset-pipeline.js)
const modelCache = new Map();

function loadModel(url) {
  if (url.startsWith('proc:')) {      // library-expanded.js builds these in code, no download
    if (!modelCache.has(url)) modelCache.set(url, import('./library-expanded.js?v=thumbs3').then((m) => ({ scene: m.buildProcedural(url.slice(5)) })));
    return modelCache.get(url);
  }
  if (!modelCache.has(url)) {
    const request = gltfLoader.loadAsync(url).then((g) => { window.TechSparxArchitecture?.weather(g.scene, url); return g; });   // pastel paint weathered
    request.catch(() => modelCache.delete(url));
    modelCache.set(url, request);
  }
  return modelCache.get(url);
}

// Combine every part of a model into one paintable, sculptable shape: at a standard height, smooth
// across small facets and crisp at real corners. Loaded models are joined in a background thread.
const BAKE = { height: MODEL_HEIGHT, span: MODEL_MAX_SPAN };
function bakeModel(root) { const g = bakeNow(root, BAKE); centerGeometry(g); return g; }
async function bakeModelAway(root) { const g = await bake(root, BAKE); centerGeometry(g); return g; }

function guessJiggle(name) {
  if (/cable|wire|rope|cord/i.test(name)) return 'cable';
  if (/paper|cloth|flag|banner|curtain|rug|towel/i.test(name)) return 'sheet';
  if (/jelly|plant|tree|bush|balloon|grass|flower|mattress|pillow|cushion|couch|sofa|armchair|ottoman|\bbed\b|beanbag|jacket|hoodie|shirt|outfit|dress|sock|hat/i.test(name)) return 'jelly';
  return null;
}

async function addModelFromUrl(url, name, credit = '') {
  $('#busyText').textContent = 'Loading model';
  $('#busy').hidden = false;
  try {
    if (window.TechSparxLiving?.match(url)) { app.living.spawn(url, name); return; }        // houses, cabins, shops and towers you can walk into (world-living-studio.js)
    const city = window.TechSparxArchitecture?.libraryBuilding(url);        // city buildings A to H are rebuilt in code (architecture-ultra.js)
    if (city) { spawn(city.geometry, name, { credit, archBuilding: city.spec }); return; }
    const gltf = await loadModel(url);
    const car = url.startsWith('proc:') && CARS[url.slice(5)] ? url.slice(5) : null;       // our own cars keep their design, so the Panel Workshop can swap parts
    spawn(await bakeModelAway(gltf.scene), name, { ...(car ? { car: { id: car } } : {}), credit, jiggle: guessJiggle(name), aaa: true });
  } catch (error) {
    console.error(error);
    toast(`Sorry, "${name}" could not be loaded.`);
  } finally {
    $('#busy').hidden = true;
  }
}

/* ---------------------------------------------------------- thumbnails */

const thumbRenderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
thumbRenderer.setPixelRatio(2);      // cards are sharp on high-density screens: 288 x 224 pixels for a 144 x 112 card
thumbRenderer.setSize(144, 112);
const thumbScene = new THREE.Scene();
thumbScene.add(new THREE.HemisphereLight(0xffffff, 0x445070, 2));
const thumbSun = new THREE.DirectionalLight(0xffffff, 1.6);
thumbSun.position.set(3, 6, 5);
thumbScene.add(thumbSun);
const thumbCamera = new THREE.PerspectiveCamera(30, 144 / 112, 0.01, 2000);
window.TechSparxModels?.studioThumbs(thumbRenderer, thumbScene);   // shared studio sky, ACES and key + rim lights (aaa-models-upgrade.js)

function thumbnail(object) {
  thumbScene.add(object);
  object.updateMatrixWorld(true);
  const sphere = new THREE.Box3().setFromObject(object).getBoundingSphere(new THREE.Sphere());
  const distance = sphere.radius / Math.sin(THREE.MathUtils.degToRad(15)) * 0.98;
  thumbCamera.position.set(0.75, 0.55, 1).normalize().multiplyScalar(distance).add(sphere.center);
  thumbCamera.lookAt(sphere.center);
  thumbRenderer.render(thumbScene, thumbCamera);
  thumbScene.remove(object);
  return thumbRenderer.domElement.toDataURL();
}

// Library previews are drawn fresh each visit from the live model, never stored. The version key below is the one place to
// bump when the models change: any older stored preview (techsparx_thumb_*) is cleared so no card shows a stale picture.
const THUMB_VERSION = "techsparx_thumb_v19";
try {
  for (const store of [localStorage, sessionStorage]) for (const key of Object.keys(store)) if (key.startsWith("techsparx_thumb") && key !== THUMB_VERSION) store.removeItem(key);
  localStorage.setItem(THUMB_VERSION, "1");
  indexedDB?.deleteDatabase("techsparx_thumbs");
  caches?.keys().then((names) => names.filter((n) => n.startsWith("techsparx_thumb") && n !== THUMB_VERSION).forEach((n) => caches.delete(n)));
} catch { /* private browsing: nothing stored anyway */ }

const thumbQueue = [];
let thumbWorkers = 0;

async function runThumbQueue() {
  while (thumbWorkers < 3 && thumbQueue.length) {
    const { img, url } = thumbQueue.shift();
    if (!img.isConnected) continue;
    thumbWorkers++;
    const city = window.TechSparxLiving?.libraryScene(url) ?? window.TechSparxArchitecture?.libraryScene(url);          // the real brick-and-glass building, not the cartoon box
    (city ? Promise.resolve({ scene: city }) : loadModel(url))
      .then((gltf) => { const shot = city ?? gltf.scene.clone(); if (!city) window.TechSparxModels?.prepareThumb(shot, url); img.src = thumbnail(shot); city?.userData.dispose(); img.classList.add('ready'); })
      .catch(() => img.classList.add('failed'))
      .finally(() => { thumbWorkers--; runThumbQueue(); });
  }
}

const thumbWatcher = new IntersectionObserver((entries) => {
  for (const entry of entries) {
    if (!entry.isIntersecting) continue;
    thumbWatcher.unobserve(entry.target);
    thumbQueue.push({ img: entry.target, url: entry.target.dataset.model });
  }
  runThumbQueue();
});

// Electronics are drawn one at a time, so opening their list never holds up the page.
const partQueue = [];
function drawPartCards() {
  const img = partQueue.shift();
  if (!img) return;
  try { img.src = thumbnail(dressUp(img.dataset.part)); img.classList.add('ready'); } catch (error) { console.warn('electronics-live.js: no picture', error); img.classList.add('failed'); }
  if (partQueue.length) setTimeout(drawPartCards, 12);
}
const partWatcher = new IntersectionObserver((entries) => {
  const idle = !partQueue.length;
  for (const e of entries) if (e.isIntersecting) { partWatcher.unobserve(e.target); partQueue.push(e.target); }
  if (idle && partQueue.length) setTimeout(drawPartCards, 0);
});

function libraryButton({ name, image, model, subtitle, tip }, onClick) {
  const button = document.createElement('button');
  button.className = 'item';
  button.dataset.tip = tip;
  button.dataset.search = name.toLowerCase();
  const img = document.createElement('img');
  img.alt = '';
  if (image) {
    img.src = image;
    img.classList.add('ready');
  } else if (model) {
    img.dataset.model = model;
    thumbWatcher.observe(img);
  }
  const label = document.createElement('span');
  label.className = 'name';
  label.textContent = name;
  button.append(img, label);
  if (subtitle) {
    const small = document.createElement('small');
    small.textContent = subtitle;
    button.append(small);
  }
  button.addEventListener('click', () => { if (!state.busy) onClick(); });
  return button;
}

function section(id, title) {
  const el = document.createElement('section');
  el.id = `${id}Section`;
  const heading = document.createElement('h3');
  heading.textContent = title;
  const gridEl = document.createElement('div');
  gridEl.className = 'grid';
  gridEl.id = `${id}Grid`;
  el.append(heading, gridEl);
  $('#sections').append(el);
  return gridEl;
}

function buildLibrary() {
  for (const group of SHAPE_GROUPS) {
    const gridEl = section(group.id, group.title);
    for (const entry of group.items) {
      const geometry = entry.make();
      const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55 });
      const image = thumbnail(new THREE.Mesh(geometry, material));
      geometry.dispose();
      material.dispose();
      gridEl.append(libraryButton({ name: entry.name, image, tip: entry.tip },
        () => spawn(entry.make(), entry.name, entry.extra())));
    }
  }
  const generatorsGrid = section('generators', 'Shape Generators');
  $('#basicSection').after($('#generatorsSection'));
  const partsGrid = section('parts', 'Machine Parts');
  section('cad', 'Part Workshop');
  $('#partsSection').before($('#cadSection'));
  $('#cadSection').hidden = true;
  const electronicsGrid = section('electronics', 'Electronics and Circuits');
  for (const [kind, spec] of Object.entries(PARTS)) {
    if (spec.group === 'electronics') {                          // pictured from the detailed model, the first time it is looked at
      const card = libraryButton({ name: spec.name, tip: spec.tip }, () => spawn(makePart(kind, {}), spec.name, { part: { kind, values: defaultsFor(kind), color: spec.color } }));
      const img = card.querySelector('img'); img.dataset.part = kind; partWatcher.observe(img); electronicsGrid.append(card);
      continue;
    }
    const geometry = makePart(kind, {});
    const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, metalness: 0.3 });
    const image = thumbnail(new THREE.Mesh(geometry, material));
    geometry.dispose();
    material.dispose();
    (spec.group === 'generators' ? generatorsGrid : partsGrid).append(libraryButton({ name: spec.name, image, tip: spec.tip },
      () => spawn(makePart(kind, {}), spec.name, { part: { kind, values: defaultsFor(kind), color: spec.color } })));
  }
  $('#partsSection').hidden = true;
  $('#electronicsSection').hidden = true;
  const peopleGrid = section('people', 'People');
  for (const [kind, spec] of Object.entries(PEOPLE)) {
    peopleGrid.append(libraryButton({ name: spec.name, image: photoOf(kind), tip: spec.tip }, () => working('Adding', async () => {
      if (!await people.again()) { toast('The people could not be loaded. Check your connection and try again.'); return; }
      const person = window.TechSparxHumans.newcomer(kind); spawn(makePerson(person), spec.name, { person });
    })));
  }
  peopleGrid.append(libraryButton({ name: 'Scanned Face', image: 'public/models/actor_head.png', tip: 'Look at a real scanned human face up close, and move its brows, eyes and mouth.' },
    () => import('./head-loader.js').then((m) => m.openActor(app)).catch((e) => { console.warn('head-loader.js did not load', e); toast('The face could not be opened. Check your connection and try again.'); })));
  $('#peopleSection').hidden = true;
  section('local', 'Class Models');
  section('library', 'Model Library');
  $('#libraryGrid').before(Object.assign(document.createElement('div'), { id: 'chips' }));
  const more = Object.assign(document.createElement('button'), { id: 'moreBtn', className: 'btn wide', textContent: 'Show more' });
  more.dataset.tip = 'Shows more models from this list.';
  more.addEventListener('click', () => { catalog.shown += 12; renderCatalog(false); });
  $('#librarySection').append(more);
  const status = Object.assign(document.createElement('p'), { id: 'catalogStatus', className: 'note', hidden: true });
  const retry = Object.assign(document.createElement('button'), { id: 'catalogRetry', className: 'btn wide', textContent: 'Try again', hidden: true });
  retry.addEventListener('click', loadCatalog);
  $('#libraryGrid').before(status, retry);
  section('online', 'Poly Pizza');
  $('#onlineGrid').before(Object.assign(document.createElement('p'), { id: 'onlineStatus', className: 'note' }));
  $('#onlineSection').hidden = true;
  $('#localSection').hidden = true;
  $('#librarySection').hidden = true;
}

const catalog = { models: [], packs: [], pack: 0, shown: 12, tab: 'shapes' };
const SYNONYMS = { sofa: 'couch', tv: 'television', house: 'home', auto: 'car', cupboard: 'cabinet', bin: 'trash', meal: 'food' };

function prettyName(file) {
  return file.split('/').pop()
    .replace(/(\.gltf)?\.(glb|gltf)$/i, '')
    .replace(/_(blue|neutral)$/i, '')
    .replace(/^building_/i, '')
    .replace(/[_-]+/g, ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

let catalogTries = 0;

async function loadCatalog() {
  catalog.error = '';
  renderCatalog();
  try {
    // A fresh address on retry, because browsers remember a failed file.
    const { default: data } = await import(catalogTries++ ? `./library.js?try=${catalogTries}` : './library.js');
    // about 150 distinct built-in procedural models (library-expanded.js), added after the downloadable packs
    let packs = data.packs;
    try { packs = [...packs, ...(await import('./library-expanded.js?v=thumbs3')).packs]; } catch (error) { console.warn('Could not load library-expanded.js', error); }
    packs = [...(window.TechSparxLiving?.packs ?? []), ...packs];             // walk-in buildings first
    packs.forEach((pack, index) => {
      catalog.packs.push(pack.label);
      for (const file of pack.files) {
        const city = window.TechSparxArchitecture?.libraryName(file, pack.label);   // real names for city buildings; A, B, C stay searchable
        const name = city?.name ?? prettyName(file);
        catalog.models.push({
          name, pack: index, url: `${pack.base}${file}`,
          words: `${name} ${city?.words ?? ''} ${file} ${pack.label}`.toLowerCase().replace(/[_/-]+/g, ' '),
        });
      }
    });
    catalog.credit = data.credit;
    catalog.packs.forEach((label, index) => {
      const chip = Object.assign(document.createElement('button'), { className: 'chip', textContent: label });
      chip.dataset.tip = `Shows ${label} models.`;
      chip.addEventListener('click', () => { catalog.pack = index; catalog.shown = 12; renderCatalog(); });
      $('#chips').append(chip);
    });
    renderCatalog();
  } catch (error) {
    console.warn('Could not load library.js', error);
    catalog.error = error.message || 'unknown problem';
    renderCatalog();
  }
}

function renderCatalog(reset = true) {
  const waiting = !catalog.models.length;
  $('#catalogStatus').hidden = !waiting;
  $('#catalogRetry').hidden = !waiting || !catalog.error;
  if (waiting) {
    // Say what is happening instead of showing an empty tab.
    $('#librarySection').hidden = catalog.tab !== 'models';
    $('#chips').hidden = true;
    $('#moreBtn').hidden = true;
    $('#catalogStatus').textContent = catalog.error
      ? 'The model list could not load. Check that library.js was uploaded next to index.html.'
      : 'Loading models...';
    updateNoMatch();
    return;
  }
  const words = $('#search').value.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const matches = catalog.models.filter((m) => (words.length
    ? words.every((w) => m.words.includes(w) || (SYNONYMS[w] && m.words.includes(SYNONYMS[w])))
    : m.pack === catalog.pack));
  const gridEl = $('#libraryGrid');
  if (reset) gridEl.replaceChildren();
  for (const m of matches.slice(gridEl.children.length, catalog.shown)) {
    gridEl.append(libraryButton({ name: m.name, model: m.url, tip: `Adds ${m.name} to your world.` },
      () => addModelFromUrl(m.url, m.name, catalog.credit)));
  }
  $('#librarySection').hidden = !matches.length || (!words.length && catalog.tab !== 'models');
  $('#librarySection h3').textContent = words.length ? `Model Library (${matches.length} found)` : `Model Library (${catalog.models.length})`;
  $('#chips').hidden = words.length > 0;
  $$('.chip').forEach((chip, i) => chip.classList.toggle('active', i === catalog.pack));
  $('#moreBtn').hidden = matches.length <= catalog.shown;
  updateNoMatch();
}

// GitHub Pages cannot list a folder, so models/models.json names the files.
async function loadLocalModels() {
  try {
    const response = await fetch('models/models.json', { cache: 'no-cache' });
    if (!response.ok) return;
    const data = await response.json();
    for (const entry of data.models ?? []) {
      const file = typeof entry === 'string' ? entry : entry.file;
      if (!file) continue;
      const name = entry.name ?? prettyName(file);
      const url = `models/${file.split('/').map(encodeURIComponent).join('/')}`;
      $('#localGrid').append(libraryButton({ name, model: url, tip: `Adds the ${name} model.` },
        () => addModelFromUrl(url, name)));
    }
    filterLibrary();
  } catch (error) {
    console.warn('Could not read models/models.json', error);
  }
}

function updateNoMatch() {
  $('#noMatch').hidden = $$('#sections section').some((s) => !s.hidden && s.id !== 'onlineSection');
}

function filterLibrary() {
  const query = $('#search').value.trim().toLowerCase();
  for (const id of [...SHAPE_GROUPS.map((g) => g.id), 'generators', 'cad', 'parts', 'electronics', 'people', 'local', 'scapes']) {
    let shown = 0;
    for (const button of $$(`#${id}Grid .item`)) {
      button.hidden = !button.dataset.search.includes(query);
      if (!button.hidden) shown++;
    }
    $(`#${id}Section`).hidden = !shown || (!query && catalog.tab !== ({ parts: 'parts', cad: 'parts', electronics: 'parts', people: 'people', scapes: 'scapes' }[id] ?? 'shapes'));
  }
  updateNoMatch();
}

const settings = {
  get key() { return localStorage.getItem('polyPizzaKey') ?? ''; },
  get proxy() { return localStorage.getItem('polyPizzaProxy') ?? ''; },
};

let searchTimer = null;
let searchAbort = null;

function onSearchInput() {
  catalog.shown = 12;
  filterLibrary();
  renderCatalog();
  clearTimeout(searchTimer);
  searchAbort?.abort();
  const query = $('#search').value.trim();
  $('#onlineGrid').replaceChildren();
  $('#onlineSection').hidden = query.length < 2;
  if (query.length < 2) return;
  if (!settings.key) {
    $('#onlineStatus').textContent = 'Add a free Poly Pizza key with the settings button for even more results.';
    return;
  }
  $('#onlineStatus').textContent = 'Searching...';
  searchTimer = setTimeout(() => searchPolyPizza(query), 450);
}

async function searchPolyPizza(query) {
  const abort = searchAbort = new AbortController();
  const base = (settings.proxy || 'https://api.poly.pizza').replace(/\/+$/, '');
  const status = $('#onlineStatus');
  try {
    const response = await fetch(`${base}/v1/search/${encodeURIComponent(query)}?limit=50`, {
      headers: { 'X-Auth-Token': settings.key },
      signal: abort.signal,
    });
    if (response.status === 401 || response.status === 403) {
      status.textContent = 'That key did not work. Check it with the settings button.';
      return;
    }
    if (response.status === 429) {
      status.textContent = 'Too many searches at once. Wait a moment and try again.';
      return;
    }
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    if (abort.signal.aborted) return;
    const results = (data.results ?? []).filter((r) => r.Download);
    status.textContent = results.length ? `${results.length} found. Click one to add it.` : 'Nothing found on Poly Pizza.';
    for (const r of results) {
      const name = r.Title || 'Model';
      const creator = r.Creator?.Username ?? '';
      const credit = r.Attribution || [name, creator && `by ${creator}`, r.Licence].filter(Boolean).join(' - ');
      $('#onlineGrid').append(libraryButton(
        { name, image: r.Thumbnail, subtitle: creator && `by ${creator}`, tip: `Adds "${name}" to your world.` },
        () => addModelFromUrl(r.Download, name, credit)));
    }
  } catch (error) {
    if (error.name === 'AbortError') return;
    console.error(error);
    status.textContent = settings.proxy
      ? 'Could not reach Poly Pizza through your helper address.'
      : 'The browser could not reach Poly Pizza. A teacher can add the connection helper in settings.';
  }
}

/* ======================================================== pointer tools */

function aimAt(x, y) {
  const rect = renderer.domElement.getBoundingClientRect();
  pointer.set(((x - rect.left) / rect.width) * 2 - 1, -((y - rect.top) / rect.height) * 2 + 1);
  raycaster.setFromCamera(pointer, camera);
}
const aim = (event) => aimAt(event.clientX, event.clientY);

function pick(event, exclude) {
  aim(event);
  // hidden and locked things (outliner) cannot be clicked
  const list = world.children.filter((o) => o.visible && !o.userData.locked && !exclude?.has(o));
  const hit = raycaster.intersectObjects(list, false)[0] ?? null;
  // in the flat 2D view a circuit symbol can be clicked anywhere on it
  if (!exclude && isTransformTool() && app.neonCircuit?.on && !app.neonCircuit.covers(hit?.object)) return app.neonCircuit.pickAt(event) ?? hit;
  return hit;
}

const isTransformTool = () => ['move', 'resize', 'rotate'].includes(state.tool);
const isKnife = () => state.tool === 'sculpt' && KNIVES.includes(state.brush);

// Starts whatever a press on the 3D view means. Used by the mouse, touch and hands.
function press(event) {
  // A second finger while drawing or dragging turns the view instead (there is no right button on a phone).
  if (gesture && event.pointerType === 'touch' && !event.isPrimary && gesture.type !== 'view') endGesture({ pointerId: gesture.id }, true);
  if (event.button !== 0 || gesture || state.presenting) return;
  if (state.busy) { event.stopPropagation(); return; }
  if ((state.tool === 'rotate' || gizmoMode) && gizmo.object && gizmo.axis && !event.hand) { controls.enabled = false; return; }
  const start = { x: event.clientX, y: event.clientY, id: event.pointerId, moved: false };

  const custom = app.pointerTools[state.tool];
  if (!custom && !isTransformTool() && pick(event)?.object.userData.fixture) {
    toast('Switch to Move to use doors and windows.');
    gesture = { ...start, type: 'view' };
    return;
  }
  if (custom) {
    const handler = custom.down(event);
    if (handler) controls.enabled = false;
    gesture = handler ? { ...start, ...handler } : { ...start, type: 'view' };
    return;
  }
  // The line and free-hand knives may start on empty space, like a drawing app.
  if (isKnife() && state.brush !== 'window') {
    controls.enabled = false;
    gesture = { ...start, type: 'knife', path: [[event.clientX, event.clientY]] };
    return;
  }
  const hit = pick(event);
  if (!hit) {
    gesture = { ...start, type: 'view' };
    return;
  }
  controls.enabled = false;
  const base = { ...start, obj: hit.object };
  if (isTransformTool()) {
    if (event.shiftKey || state.multi) {
      // A click picks or unpicks on release; a drag still moves the shapes.
      gesture = { ...base, type: 'move', toggle: true, before: snapshot() };
      return;
    }
    select(hit.object);
    wiggleKick(hit.object);
    gesture = { ...base, type: 'move', before: snapshot() };
  } else if (state.tool === 'hole') {
    gesture = { ...base, type: 'hole' };
  } else if (state.brush === 'window') {
    gesture = { ...base, type: 'window', ...startWindow(hit) };
  } else {
    gesture = { ...base, type: 'sculpt', ...startStroke(hit) };
  }
}

// Registered on the parent in the capture phase so it runs before the camera.
viewport.addEventListener('pointerdown', press, true);

function moveAt(event) {
  lastPointer.x = event.clientX;
  lastPointer.y = event.clientY;
  lastPointer.inside = event.target === renderer.domElement;
  if (gesture && event.pointerId === gesture.id) {
    if (Math.hypot(event.clientX - gesture.x, event.clientY - gesture.y) > 5) gesture.moved = true;
    if (gesture.type === 'move' && gesture.moved && gesture.obj.userData.mount) {
      if (!gesture.warned) toast('Doors and windows stay in their wall. Delete it to put it somewhere else.');
      gesture.warned = true;
    } else if (gesture.type === 'move' && gesture.moved) {
      if (gesture.toggle && !gesture.lifted) {
        const { obj } = gesture;
        if (obj !== state.selected && !state.extra.has(obj)) toggleSelect(obj);
        select(obj);
      }
      dragMove(event);
    }
    else if (gesture.type === 'sculpt') continueStroke(event);
    else if (gesture.type === 'knife') drawKnife(event);
    else if (gesture.type === 'window') dragWindow(event);
    else if (gesture.type === 'resize') dragResize(event);
    else if (gesture.type === 'custom') gesture.move(event);
  }
  updateIndicators();
}
window.addEventListener('pointermove', moveAt);

function endGesture(event, cancelled) {
  if (!gesture || event.pointerId !== gesture.id) return;
  const g = gesture;
  gesture = null;
  controls.enabled = true;
  if (g.type === 'view') {
    if (!cancelled && isTransformTool() && Math.hypot(event.clientX - g.x, event.clientY - g.y) < 5) select(null);
  } else if (g.type === 'move') {
    if (g.obj.userData.mount) {
      if (!g.moved && !cancelled) app.toggleFixture(g.obj);     // a click opens or closes it
    } else if (g.moved) {
      app.dropHooks.forEach((hook) => hook(g.obj));
      pushUndo(g.before);
      wiggleKick(g.obj);
      refreshInspector();
    } else if (g.toggle && !cancelled) {
      toggleSelect(g.obj);
    }
  } else if (g.type === 'sculpt') {
    finishStroke(g);
  } else if (g.type === 'knife') {
    clearKnife();
    if (!cancelled && g.moved) (state.brush === 'free' ? freeCut : lineCut)(g.path);
    else if (!cancelled) toast(state.brush === 'free' ? 'Draw a loop around the part to remove.' : 'Drag a line across a shape.');
  } else if (g.type === 'window') {
    preview.visible = false;
    if (!cancelled) (g.done ? g.done(g) : finishWindow(g));
  } else if (g.type === 'custom') {
    g.up(event, cancelled);
  } else if (g.type === 'resize') {
    finishResize(g);
  } else if (!cancelled && !g.moved) {
    const hit = pick(event);
    if (hit && hit.object === g.obj) punchHole(hit);
    hideIndicators();
    return;
  }
  updateIndicators();
}
window.addEventListener('pointerup', (e) => endGesture(e, false));
window.addEventListener('pointercancel', (e) => endGesture(e, true));
renderer.domElement.addEventListener('pointerleave', () => {
  lastPointer.inside = false;
  hideIndicators();
});

// Parts attached together move as one.
function linkedOf(obj) {
  const id = obj.userData.link;
  return id ? world.children.filter((o) => o !== obj && o.userData.link === id && !o.userData.mount) : [];
}

function dragMove(event) {
  const obj = gesture.obj;
  const from = obj.position.clone();
  moveShape(event, obj);
  app.dragHooks.forEach((hook) => hook(obj));
  followSupport(obj);
  // Other picked shapes travel along, keeping their places relative to this one.
  const delta = obj.position.clone().sub(from);
  const riding = new Set(dependentsOf(obj));
  for (const other of new Set([...state.extra, ...linkedOf(obj)])) {
    if (riding.has(other) || delta.lengthSq() === 0) continue;
    attach(other, null);
    other.position.add(delta);
    keepAboveFloor(other);
    other.updateMatrixWorld();
    followSupport(other);
  }
}

function moveShape(event, obj) {
  if (!gesture.lifted) {
    gesture.lifted = true;
    // A fitted pane keeps its shape when pulled out, then stands upright.
    if (obj.userData.fit) attach(obj, null);
    // Where on a floating shape it was grabbed, so it does not jump.
    aimAt(gesture.x, gesture.y);
    gesture.level = new THREE.Plane(UP, -obj.position.y);
    const grabbed = raycaster.ray.intersectPlane(gesture.level, new THREE.Vector3());
    gesture.grab = grabbed ? obj.position.clone().sub(grabbed) : new THREE.Vector3();
    if (gesture.grab.length() > 8) gesture.grab.set(0, 0, 0);
  }
  aim(event);
  // Magnet off (holes and aligned parts): slide level, passing through things.
  if (obj.userData.free) {
    const point = raycaster.ray.intersectPlane(gesture.level, new THREE.Vector3());
    if (!point) return;
    point.add(gesture.grab);
    const limit = app.floorHalf ?? FLOOR_SIZE / 2;
    obj.position.x = THREE.MathUtils.clamp(snapStep === GRID_SNAP ? Math.round(point.x * 10) / 10 : snapTo(point.x), -limit, limit);
    obj.position.z = THREE.MathUtils.clamp(snapStep === GRID_SNAP ? Math.round(point.z * 10) / 10 : snapTo(point.z), -limit, limit);
    obj.updateMatrixWorld();
    attach(obj, null);
    return;
  }
  if (obj.userData.kind === 'panel') {
    const gap = gapUnderPointer(obj);
    if (gap) {
      fitPane(obj, gap.owner, gap.index);
      return;
    }
    if (obj.userData.fit) attach(obj, null);
  }
  const picked = [obj, ...state.extra];
  const blocked = new Set([...picked, ...picked.flatMap(dependentsOf)]);
  const hit = pick(event, blocked);
  if (hit) {
    const normal = surfaceNormal(hit);
    place(obj, hit.point, normal);
    attach(obj, hit.object, hit.point, normal);
  } else {
    const point = raycaster.ray.intersectPlane(new THREE.Plane(UP, 0), new THREE.Vector3());
    if (!point) return;
    const limit = app.floorHalf ?? FLOOR_SIZE / 2;
    point.x = THREE.MathUtils.clamp(snapTo(point.x), -limit, limit);
    point.z = THREE.MathUtils.clamp(snapTo(point.z), -limit, limit);
    place(obj, point, UP);
    attach(obj, null);
  }
}

/* ============================================================ sculpting */

const sculptCache = new WeakMap();   // geometry -> shared-point description

// A shape's geometry with its current width/height/depth applied.
function sizedGeometry(obj) {
  const g = obj.geometry.clone();
  g.scale(obj.scale.x, obj.scale.y, obj.scale.z);
  g.computeBoundingBox();
  return g;
}

function sculptData(obj) {
  const unscaled = obj.scale.distanceTo(new THREE.Vector3(1, 1, 1)) < 1e-6;
  const cached = unscaled && sculptCache.get(obj.geometry);
  if (cached) return { ...cached, points: cached.points.slice() };

  const sized = sizedGeometry(obj);
  const welded = sealSeams(weld(sized));
  const diagonal = sized.boundingBox.getSize(new THREE.Vector3()).length();
  let area = 0;
  const tri = new THREE.Triangle();
  for (let t = 0; t < welded.tris.length; t += 3) {
    tri.a.fromArray(welded.points, welded.tris[t] * 3);
    tri.b.fromArray(welded.points, welded.tris[t + 1] * 3);
    tri.c.fromArray(welded.points, welded.tris[t + 2] * 3);
    area += tri.getArea();
  }
  sized.dispose();
  const mesh = subdivide(welded, Math.max(diagonal / 40, Math.sqrt(area / 6500)));
  return { ...mesh, ...connectivity(mesh.points, mesh.tris) };
}

function startStroke(hit) {
  const obj = hit.object;
  select(obj);
  const before = snapshot();
  obj.updateMatrixWorld();
  // Hit position and direction in the shape's own space (rotation + position only).
  const point = obj.worldToLocal(hit.point.clone()).multiply(obj.scale);
  const normal = surfaceNormal(hit).applyQuaternion(obj.quaternion.clone().invert()).normalize();
  const riders = ridersOf(obj).map((o) => ({ o, ...anchorWorld(o, obj) }));

  const data = sculptData(obj);
  const geometry = buildGeometry(data, data.pointFaces);
  bakeGaps(obj, obj.scale, new THREE.Vector3());
  obj.geometry = geometry;
  obj.scale.set(1, 1, 1);
  obj.updateMatrixWorld();
  if (obj.userData.fit) attach(obj, null);
  obj.userData.param = null;
  obj.userData.part = obj.userData.person = null;
  obj.parts = null;
  for (const r of riders) attach(r.o, obj, r.point, r.normal);

  const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(camera.getWorldDirection(new THREE.Vector3()), hit.point);
  const stroke = { before, data, geometry, obj, plane, last: point.clone(), lastWorld: hit.point.clone(), changed: false };

  if (state.brush === 'pull') {
    stroke.grabbed = verticesInBrush(data, point, normal).list;
    stroke.original = data.points.slice();
    if (state.symmetry) stroke.twin = verticesInBrush(data, mirrored(point), mirrored(normal)).list;
  } else if (state.brush !== 'smudge') {
    dab(stroke, point, normal);
  }
  return stroke;
}

// Symmetry: whatever you do on one side also happens on the other, left to right through the middle of the shape.
const mirrored = (v) => new THREE.Vector3(-v.x, v.y, v.z);

// Points inside the brush circle, with a soft edge. Skips the far side of thin parts.
function verticesInBrush(data, center, normal) {
  const radius = +$('#brushSize').value;
  const r2 = radius * radius;
  const { points, pointFaces, tris } = data;
  const list = [];
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3();
  for (let i = 0; i < points.length / 3; i++) {
    const dx = points[i * 3] - center.x, dy = points[i * 3 + 1] - center.y, dz = points[i * 3 + 2] - center.z;
    const d2 = dx * dx + dy * dy + dz * dz;
    if (d2 >= r2) continue;
    let facing = false;
    for (const f of pointFaces[i]) {
      a.fromArray(points, tris[f * 3] * 3);
      b.fromArray(points, tris[f * 3 + 1] * 3);
      c.fromArray(points, tris[f * 3 + 2] * 3);
      n.subVectors(b, a).cross(c.sub(a)).normalize();
      if (n.dot(normal) > -0.3) { facing = true; break; }
    }
    if (!facing) continue;
    const t = 1 - d2 / r2;
    list.push([i, t * t]);
  }
  return { list, radius };
}

function dab(stroke, center, normal, motion) {
  dabOnce(stroke, center, normal, motion);
  if (state.symmetry) dabOnce(stroke, mirrored(center), mirrored(normal), motion && mirrored(motion));
}
function dabOnce(stroke, center, normal, motion) {
  const { data } = stroke;
  const { points, neighbors } = data;
  const { list, radius } = verticesInBrush(data, center, normal);
  const power = +$('#brushPower').value / 10;
  if (state.brush === 'puff' || state.brush === 'dent') {
    const amount = (state.brush === 'puff' ? 1 : -1) * power * radius * 0.12;
    for (const [i, w] of list) {
      points[i * 3] += normal.x * amount * w;
      points[i * 3 + 1] += normal.y * amount * w;
      points[i * 3 + 2] += normal.z * amount * w;
    }
  } else if (state.brush === 'pinch') {           // towards the middle of the brush, along the surface only
    const k = 0.12 + power * 0.22;
    for (const [i, w] of list) {
      const dx = center.x - points[i * 3], dy = center.y - points[i * 3 + 1], dz = center.z - points[i * 3 + 2], up = dx * normal.x + dy * normal.y + dz * normal.z;
      points[i * 3] += (dx - normal.x * up) * w * k;
      points[i * 3 + 1] += (dy - normal.y * up) * w * k;
      points[i * 3 + 2] += (dz - normal.z * up) * w * k;
    }
  } else if (state.brush === 'smudge') {
    const k = Math.min(1, 0.35 + power);
    for (const [i, w] of list) {
      points[i * 3] += motion.x * w * k;
      points[i * 3 + 1] += motion.y * w * k;
      points[i * 3 + 2] += motion.z * w * k;
    }
  } else {
    for (let pass = 0; pass < 2; pass++) {
      const moves = list.map(([i, w]) => {
        let x = 0, y = 0, z = 0;
        for (const j of neighbors[i]) { x += points[j * 3]; y += points[j * 3 + 1]; z += points[j * 3 + 2]; }
        const n = neighbors[i].length || 1;
        const k = Math.min(1, Math.sqrt(w) * (0.25 + power * 0.65));
        return [i, (x / n - points[i * 3]) * k, (y / n - points[i * 3 + 1]) * k, (z / n - points[i * 3 + 2]) * k];
      });
      for (const [i, x, y, z] of moves) { points[i * 3] += x; points[i * 3 + 1] += y; points[i * 3 + 2] += z; }
    }
  }
  if (list.length) updateStrokeGeometry(stroke);
}

function updateStrokeGeometry(stroke) {
  const { data, geometry } = stroke;
  writeNormals(data.points, data.tris, data.pointFaces, geometry.attributes.position.array, geometry.attributes.normal.array);
  geometry.attributes.position.needsUpdate = true;
  geometry.attributes.normal.needsUpdate = true;
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  stroke.changed = true;
}

const localDirection = (obj, v) => v.applyQuaternion(obj.quaternion.clone().invert());

function continueStroke(event) {
  const stroke = gesture;
  const obj = stroke.obj;
  aim(event);

  if (state.brush === 'pull') {
    const target = raycaster.ray.intersectPlane(stroke.plane, new THREE.Vector3());
    if (!target) return;
    const strength = 0.4 + +$('#brushPower').value * 0.12;
    const motion = localDirection(obj, target.sub(stroke.lastWorld)).multiplyScalar(strength);
    const { points } = stroke.data;
    for (const [i, w] of stroke.grabbed) {
      points[i * 3] = stroke.original[i * 3] + motion.x * w;
      points[i * 3 + 1] = stroke.original[i * 3 + 1] + motion.y * w;
      points[i * 3 + 2] = stroke.original[i * 3 + 2] + motion.z * w;
    }
    for (const [i, w] of stroke.twin ?? []) {      // where both sides meet, each point goes half of each way
      const both = stroke.grabbed.some(([j]) => j === i);
      points[i * 3] = (both ? points[i * 3] : stroke.original[i * 3]) - motion.x * w;
      points[i * 3 + 1] = both ? Math.max(points[i * 3 + 1], stroke.original[i * 3 + 1] + motion.y * w) : stroke.original[i * 3 + 1] + motion.y * w;
      points[i * 3 + 2] = both ? points[i * 3 + 2] : stroke.original[i * 3 + 2] + motion.z * w;
    }
    updateStrokeGeometry(stroke);
    return;
  }

  const hit = raycaster.intersectObject(obj, false)[0];
  if (!hit) return;
  const point = obj.worldToLocal(hit.point.clone());
  const normal = localDirection(obj, surfaceNormal(hit)).normalize();
  const size = +$('#brushSize').value;
  if (point.distanceTo(stroke.last) < size * 0.18) return;
  const motion = point.clone().sub(stroke.last).clampLength(0, size * 0.6);
  dab(stroke, state.brush === 'smudge' ? stroke.last : point, normal, motion);
  stroke.last.copy(point);
}

// Holding still keeps puffing, denting or smoothing.
setInterval(() => {
  if (gesture?.type !== 'sculpt' || !['puff', 'dent', 'smooth', 'pinch'].includes(state.brush)) return;
  aimAt(lastPointer.x, lastPointer.y);
  const hit = raycaster.intersectObject(gesture.obj, false)[0];
  if (!hit) return;
  const point = gesture.obj.worldToLocal(hit.point.clone());
  dab(gesture, point, localDirection(gesture.obj, surfaceNormal(hit)).normalize());
}, 120);

function finishStroke(stroke) {
  const obj = stroke.obj;
  if (!stroke.changed) {
    // Nothing moved: put the original shape back.
    const original = stroke.before.items[world.children.indexOf(obj)];
    stroke.geometry.dispose();
    obj.geometry = original.geometry;
    obj.scale.copy(original.scale);
    for (const item of stroke.before.items) byId(item.userData.id).userData = structuredClone(item.userData);
    refreshInspector();
    return;
  }
  pushUndo(stroke.before);
  reshape(obj, () => {
    const offset = centerGeometry(stroke.geometry);
    obj.position.add(offset.clone().applyQuaternion(obj.quaternion));
    bakeGaps(obj, new THREE.Vector3(1, 1, 1), offset);
    const { points } = stroke.data;
    for (let i = 0; i < points.length; i += 3) {
      points[i] -= offset.x; points[i + 1] -= offset.y; points[i + 2] -= offset.z;
    }
    sculptCache.set(stroke.geometry, stroke.data);
  });
  wiggleKick(obj, 0.5);
  refreshInspector();
}

/* ================================================================ knife */

// Shows a busy message and lets the screen repaint before heavy work.
async function working(label, job) {
  state.busy = true;
  $('#busyText').textContent = label;
  $('#busy').hidden = false;
  await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
  try {
    await job();          // a job may be async (scapes build in the background)
  } catch (error) {
    console.error(error);
    toast('That cut was too tricky. Try a slightly different one.');
  } finally {
    state.busy = false;
    $('#busy').hidden = true;
  }
}

// Subtract `cutter` from a shape given in its sized local space.
function carveShape(sized, cutter, shade) {
  const tool = standardize(cutter, shade);
  const raw = csg(sized, tool, SUBTRACTION);
  const mesh = sealSeams(weld(raw));
  tool.dispose();
  raw.dispose();
  cutter.dispose();
  return mesh.tris.length < 12 ? null : buildGeometry(mesh);
}

// Swap in a cut result while keeping position, gaps and riders correct.
function applyCut(obj, result, gap) {
  reshape(obj, () => {
    const offset = centerGeometry(result);
    bakeGaps(obj, obj.scale, offset);
    if (gap) {
      obj.userData.gaps.push(makeGap(gap.center.clone().sub(offset), gap.u, gap.v, gap.n));
    }
    if (obj.userData.fit) attach(obj, null);
    obj.userData.param = null;
    obj.userData.part = obj.userData.person = null;
    obj.parts = null;
    replaceGeometry(obj, result);
    obj.scale.set(1, 1, 1);
    obj.position.add(offset.clone().applyQuaternion(obj.quaternion));
  });
}

function cut(obj, cutter, { message, gap, otherCutter } = {}) {
  return working('Cutting', () => {
    const sized = sizedGeometry(obj);
    const shade = colorOf(obj).multiplyScalar(0.6);      // darker so the cut shows
    const result = carveShape(sized, cutter, shade);
    const other = otherCutter ? carveShape(sized, otherCutter, shade) : null;
    sized.dispose();
    if (!result) {
      toast('That would remove the whole shape. Try a smaller cut.');
      return;
    }
    pushUndo();
    const start = { position: obj.position.clone(), quaternion: obj.quaternion.clone() };
    applyCut(obj, result, gap);
    if (other) {
      const offset = centerGeometry(other);
      const piece = addObject(other, `${obj.userData.name} piece`, {
        own: obj.quaternion.toArray(), opacity: obj.userData.opacity, jiggle: obj.userData.jiggle, credit: obj.userData.credit,
      });
      orient(piece);
      piece.position.copy(offset.applyQuaternion(start.quaternion)).add(start.position);
      // Slide the loose piece clear of the original, then let it fall.
      const side = piece.position.clone().sub(obj.position).setY(0);
      if (side.lengthSq() < 0.01) side.set(1, 0, 0);
      side.normalize();
      const reach = worldBox(obj).getSize(new THREE.Vector3()).dot(new THREE.Vector3(Math.abs(side.x), 0, Math.abs(side.z)));
      piece.position.addScaledVector(side, reach + 0.4);
      dropDown(piece);
    }
    select(obj);
    wiggleKick(obj, 0.5);
    toast(message);
  });
}

function drawKnife(event) {
  const path = gesture.path;
  const last = path[path.length - 1];
  if (state.brush === 'free') {
    // The pen trails a little behind the pointer, so a shaky hand still draws a smooth curve.
    const follow = event.hand ? 0.22 : 0.5;
    const points = event.getCoalescedEvents?.().length ? event.getCoalescedEvents() : [event];
    const pen = gesture.pen ??= [last[0], last[1]];
    for (const p of points) {
      pen[0] += (p.clientX - pen[0]) * follow;
      pen[1] += (p.clientY - pen[1]) * follow;
      const end = path[path.length - 1];
      if (Math.hypot(pen[0] - end[0], pen[1] - end[1]) >= 3) path.push([pen[0], pen[1]]);
    }
  } else {
    path[1] = [event.clientX, event.clientY];
  }
  const rect = stage.getBoundingClientRect();
  const d = state.brush === 'free' ? curvePath(path, rect) : path.map(([x, y], i) => `${i ? 'L' : 'M'}${x - rect.left} ${y - rect.top}`).join(' ');
  $('#knifePath').setAttribute('d', d);
  $('#knifePath').style.strokeWidth = state.brush === 'slot' ? '9' : '2.5';
  $('#knife').hidden = false;
  $('#knife').style.display = 'block';
}

// A smooth curve through the points (each point is the middle of a curved piece), closed at the end.
function curvePath(path, rect) {
  const p = path.map(([x, y]) => [x - rect.left, y - rect.top]);
  if (p.length < 3) return p.map(([x, y], i) => `${i ? 'L' : 'M'}${x} ${y}`).join(' ');
  const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  let d = `M${mid(p[p.length - 1], p[0]).join(' ')}`;
  for (let i = 0; i < p.length; i++) {
    const m = mid(p[i], p[(i + 1) % p.length]);
    d += ` Q${p[i][0]} ${p[i][1]} ${m[0]} ${m[1]}`;
  }
  return `${d} Z`;
}

function clearKnife() {
  $('#knifePath').setAttribute('d', '');
  $('#knife').style.display = 'none';
}

// Which shape did the stroke go over? The picked one wins if it was touched.
function strokeTarget(samples) {
  const found = new Map();
  for (const [x, y] of samples) {
    aimAt(x, y);
    const hit = raycaster.intersectObjects(world.children.filter((o) => !o.userData.fixture), false)[0];
    if (!hit) continue;
    if (!found.has(hit.object)) found.set(hit.object, []);
    found.get(hit.object).push({ point: hit.point.clone(), normal: surfaceNormal(hit) });
  }
  if (found.has(state.selected)) return [state.selected, found.get(state.selected)];
  return [...found].sort((a, b) => b[1].length - a[1].length)[0] ?? [null, []];
}

const slab = (n, from, to, reach) => {
  const g = new THREE.BoxGeometry(reach, to - from, reach);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, n));
  const c = n.clone().multiplyScalar((from + to) / 2);
  return g.translate(c.x, c.y, c.z);
};

function axisPair(n) {
  const helper = Math.abs(n.y) < 0.9 ? UP : new THREE.Vector3(0, 0, 1);
  const u = new THREE.Vector3().crossVectors(helper, n).normalize();
  return [u, new THREE.Vector3().crossVectors(n, u)];
}

// Work out the flat cut described by a line drawn on the screen.
function linePlane(a, b) {
  const samples = Array.from({ length: 19 }, (_, i) => [a[0] + (b[0] - a[0]) * (i / 18), a[1] + (b[1] - a[1]) * (i / 18)]);
  const [obj, hits] = strokeTarget(samples);
  if (!obj) return null;
  obj.updateMatrixWorld();
  const inverse = obj.quaternion.clone().invert();
  const toLocal = (p) => p.clone().sub(obj.position).applyQuaternion(inverse);

  aimAt(...a);
  const first = raycaster.ray.direction.clone();
  aimAt(...b);
  let normal = new THREE.Vector3().crossVectors(first, raycaster.ray.direction).normalize();
  let through = camera.position.clone();

  if ($('#straight').checked && hits.length > 1) {
    // Cut straight into the side the line was drawn on.
    const sides = hits.map((h) => hits.filter((o) => o.normal.dot(h.normal) > 0.8));
    const side = sides.sort((x, y) => y.length - x.length)[0];
    const along = side[side.length - 1].point.clone().sub(side[0].point);
    const face = side.reduce((sum, h) => sum.add(h.normal), new THREE.Vector3()).normalize();
    const straight = new THREE.Vector3().crossVectors(along, face);
    if (side.length > 1 && straight.lengthSq() > 1e-4) {
      normal = straight.normalize();
      through = side.reduce((sum, h) => sum.add(h.point), new THREE.Vector3()).divideScalar(side.length);
    }
  }
  const n = normal.applyQuaternion(inverse).normalize();
  // A nearly level or upright cut becomes exactly level or upright.
  if ($('#straight').checked) tidyDirection(n, Math.cos(THREE.MathUtils.degToRad(30)));
  return { obj, n, d: n.dot(toLocal(through)) };
}

function lineCut(path) {
  const plane = path.length > 1 && linePlane(path[0], path[1]);
  if (!plane) {
    toast('Draw the line across a shape.');
    return;
  }
  let { obj, n, d } = plane;
  const sized = sizedGeometry(obj);
  const reach = sized.boundingBox.getSize(new THREE.Vector3()).length() * 4 + 2;
  const p = sized.attributes.position;
  const [u, v] = axisPair(n);
  const tri = new THREE.Triangle();
  let min = Infinity, max = -Infinity, above = 0, below = 0;
  const section = new THREE.Box2();
  for (let i = 0; i < p.count; i += 3) {
    tri.setFromAttributeAndIndices(p, i, i + 1, i + 2);
    const corners = [tri.a, tri.b, tri.c];
    const heights = corners.map((c) => c.dot(n));
    min = Math.min(min, ...heights);
    max = Math.max(max, ...heights);
    if ((heights[0] + heights[1] + heights[2]) / 3 > d) above += tri.getArea(); else below += tri.getArea();
    // Record the outline where the cut passes through the surface.
    for (let k = 0; k < 3; k++) {
      const h0 = heights[k] - d, h1 = heights[(k + 1) % 3] - d;
      if ((h0 < 0) === (h1 < 0)) continue;
      const q = corners[k].clone().lerp(corners[(k + 1) % 3], h0 / (h0 - h1));
      section.expandByPoint(new THREE.Vector2(q.dot(u), q.dot(v)));
    }
  }
  sized.dispose();
  if (d <= min + 0.02 || d >= max - 0.02) {
    toast('Draw the line across the middle of the shape.');
    return;
  }

  if (state.brush === 'slot') {
    const width = +$('#slotWidth').value;
    const mid = section.getCenter(new THREE.Vector2());
    const size = section.getSize(new THREE.Vector2());
    const gap = {
      center: n.clone().multiplyScalar(d).addScaledVector(u, mid.x).addScaledVector(v, mid.y),
      u: u.clone().multiplyScalar(size.x / 2), v: v.clone().multiplyScalar(size.y / 2), n: n.clone().multiplyScalar(width / 2),
    };
    cut(obj, slab(n, d - width / 2, d + width / 2, reach), { gap, message: 'Gap cut. Add a Glass Pane to fill it.' });
    return;
  }
  // Slice: the smaller side comes off.
  const removeAbove = above <= below;
  const upper = slab(n, d, d + reach, reach);
  const lower = slab(n, d - reach, d, reach);
  cut(obj, removeAbove ? upper : lower, {
    message: $('#keepBoth').checked ? 'Sliced into two pieces' : 'Sliced off',
    otherCutter: $('#keepBoth').checked ? (removeAbove ? lower : upper) : null,
  });
  if (!$('#keepBoth').checked) (removeAbove ? lower : upper).dispose();
}

const insideLoop = (x, y, loop) => {
  let inside = false;
  for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
    const [xi, yi] = loop[i], [xj, yj] = loop[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
};

function crossesItself(loop) {
  const side = (a, b, c) => Math.sign((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
  for (let i = 0; i < loop.length; i++) {
    for (let j = i + 2; j < loop.length; j++) {
      if (i === 0 && j === loop.length - 1) continue;
      const a = loop[i], b = loop[i + 1], c = loop[j], d = loop[(j + 1) % loop.length];
      if (side(a, b, c) !== side(a, b, d) && side(c, d, a) !== side(c, d, b)) return true;
    }
  }
  return false;
}

// The smallest rubber-band outline around the points, used for tangled loops.
function hull(points) {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const turn = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list) => {
    const out = [];
    for (const p of list) {
      while (out.length > 1 && turn(out[out.length - 2], out[out.length - 1], p) <= 0) out.pop();
      out.push(p);
    }
    out.pop();
    return out;
  };
  return [...half(sorted), ...half([...sorted].reverse())];
}

// Rounds the drawn loop off and spaces its points evenly, so curves stay curves.
function smoothLoop(path) {
  let loop = path.filter((p, i) => !i || Math.hypot(p[0] - path[i - 1][0], p[1] - path[i - 1][1]) > 0.5);
  if (loop.length < 3) return loop;
  for (let round = 0; round < 2; round++) {
    const next = [];
    for (let i = 0; i < loop.length; i++) {
      const a = loop[i], b = loop[(i + 1) % loop.length];
      next.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]);
    }
    loop = next;
  }
  let length = 0;
  for (let i = 0; i < loop.length; i++) length += Math.hypot(loop[(i + 1) % loop.length][0] - loop[i][0], loop[(i + 1) % loop.length][1] - loop[i][1]);
  const step = Math.max(5, length / 180);
  const out = [loop[0]];
  let carried = 0;
  for (let i = 0; i < loop.length; i++) {
    const a = loop[i], b = loop[(i + 1) % loop.length];
    const seg = Math.hypot(b[0] - a[0], b[1] - a[1]);
    let at = step - carried;
    while (at <= seg) { out.push([a[0] + ((b[0] - a[0]) * at) / seg, a[1] + ((b[1] - a[1]) * at) / seg]); at += step; }
    carried = seg - (at - step);
  }
  return out.length >= 3 ? out : loop;
}

const loopArea = (loop) => Math.abs(loop.reduce((sum, p, i) => { const q = loop[(i + 1) % loop.length]; return sum + p[0] * q[1] - q[0] * p[1]; }, 0)) / 2;

// A loop that crosses itself (an overshoot when closing a circle, a figure eight) keeps its biggest clean piece.
function untangle(loop) {
  for (let round = 0; round < 6 && crossesItself(loop); round++) {
    let best = null;
    const n = loop.length;
    for (let i = 0; i < n && !best; i++) {
      for (let j = i + 2; j < n; j++) {
        if (i === 0 && j === n - 1) continue;
        const a = loop[i], b = loop[i + 1], c = loop[j], d = loop[(j + 1) % n];
        const r = [b[0] - a[0], b[1] - a[1]], s = [d[0] - c[0], d[1] - c[1]];
        const denom = r[0] * s[1] - r[1] * s[0];
        if (!denom) continue;
        const t = ((c[0] - a[0]) * s[1] - (c[1] - a[1]) * s[0]) / denom;
        const u = ((c[0] - a[0]) * r[1] - (c[1] - a[1]) * r[0]) / denom;
        if (t < 0 || t > 1 || u < 0 || u > 1) continue;
        const cross = [a[0] + r[0] * t, a[1] + r[1] * t];
        const inner = [cross, ...loop.slice(i + 1, j + 1)];
        const outer = [cross, ...loop.slice(j + 1), ...loop.slice(0, i + 1)];
        best = loopArea(inner) >= loopArea(outer) ? inner : outer;
        break;
      }
    }
    if (!best || best.length < 3) break;
    loop = best;
  }
  return loop;
}

// Free cut: everything inside the drawn loop is removed, straight through.
function freeCut(path) {
  let loop = smoothLoop(path);
  if (loop.length < 3) {
    toast('Draw a loop around the part to remove.');
    return;
  }
  if (crossesItself(loop)) loop = untangle(loop);
  if (crossesItself(loop)) loop = hull(loop);
  const xs = loop.map((p) => p[0]), ys = loop.map((p) => p[1]);
  const samples = [];
  for (let i = 0; i <= 5; i++) {
    for (let j = 0; j <= 5; j++) {
      const x = Math.min(...xs) + ((Math.max(...xs) - Math.min(...xs)) * i) / 5;
      const y = Math.min(...ys) + ((Math.max(...ys) - Math.min(...ys)) * j) / 5;
      if (insideLoop(x, y, loop)) samples.push([x, y]);
    }
  }
  const [obj] = strokeTarget([...samples, ...loop.filter((_, i) => i % 4 === 0)]);
  if (!obj) {
    toast('Draw the loop over a shape.');
    return;
  }
  obj.updateMatrixWorld();
  const inverse = obj.quaternion.clone().invert();
  const sphere = new THREE.Sphere();
  worldBox(obj).getBoundingSphere(sphere);
  const forward = camera.getWorldDirection(new THREE.Vector3());
  const depth = sphere.center.clone().sub(camera.position).dot(forward);
  const ring = (distance) => loop.map(([x, y]) => {
    aimAt(x, y);
    const dir = raycaster.ray.direction;
    return camera.position.clone().addScaledVector(dir, distance / dir.dot(forward)).sub(obj.position).applyQuaternion(inverse);
  });
  const near = ring(Math.max(0.2, depth - sphere.radius - 0.5));
  const far = ring(depth + sphere.radius + 0.5);
  const flat = loop.map(([x, y]) => new THREE.Vector2(x, -y));
  const corners = [];
  const push = (...p) => p.forEach((q) => corners.push(q.x, q.y, q.z));
  for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(flat, [])) {
    const ccw = (flat[b].x - flat[a].x) * (flat[c].y - flat[a].y) - (flat[b].y - flat[a].y) * (flat[c].x - flat[a].x) > 0;
    const [i, j, k] = ccw ? [a, b, c] : [a, c, b];
    push(near[i], near[j], near[k]);
    push(far[i], far[k], far[j]);
  }
  const ccwLoop = !THREE.ShapeUtils.isClockWise(flat);
  for (let i = 0; i < loop.length; i++) {
    const a = ccwLoop ? i : (i + 1) % loop.length;
    const b = ccwLoop ? (i + 1) % loop.length : i;
    push(near[a], far[a], far[b]);
    push(near[a], far[b], near[b]);
  }
  // Make sure the cutter's surface faces outward.
  let volume = 0;
  const t = new THREE.Triangle();
  for (let i = 0; i < corners.length; i += 9) {
    t.a.fromArray(corners, i); t.b.fromArray(corners, i + 3); t.c.fromArray(corners, i + 6);
    volume += t.a.dot(t.b.clone().cross(t.c));
  }
  if (volume < 0) {
    for (let i = 0; i < corners.length; i += 9) {
      for (let k = 0; k < 3; k++) [corners[i + 3 + k], corners[i + 6 + k]] = [corners[i + 6 + k], corners[i + 3 + k]];
    }
  }
  const cutter = new THREE.BufferGeometry();
  cutter.setAttribute('position', new THREE.Float32BufferAttribute(corners, 3));
  cutter.computeVertexNormals();
  cut(obj, cutter, { message: 'Trimmed' });
}

/* ---------------------------------------------------------- window cut */

function startWindow(hit) {
  const obj = hit.object;
  select(obj);
  obj.updateMatrixWorld();
  const inverse = obj.quaternion.clone().invert();
  const normal = tidyDirection(surfaceNormal(hit).applyQuaternion(inverse).normalize(), 0.97);
  const origin = hit.point.clone().sub(obj.position).applyQuaternion(inverse);
  const [u, v] = axisPair(normal);
  return { normal, origin, u, v, du: 0, dv: 0 };
}

function windowBox(g, outside, inside) {
  const center = g.origin.clone().addScaledVector(g.u, g.du / 2).addScaledVector(g.v, g.dv / 2)
    .addScaledVector(g.normal, (outside - inside) / 2);
  const geometry = new THREE.BoxGeometry(Math.max(0.02, Math.abs(g.du)), Math.max(0.02, Math.abs(g.dv)), outside + inside);
  geometry.applyMatrix4(new THREE.Matrix4().makeBasis(g.u, g.v, g.normal));
  return geometry.translate(center.x, center.y, center.z);
}

function dragWindow(event) {
  const g = gesture;
  aim(event);
  const inverse = g.obj.quaternion.clone().invert();
  const ray = new THREE.Ray(
    raycaster.ray.origin.clone().sub(g.obj.position).applyQuaternion(inverse),
    raycaster.ray.direction.clone().applyQuaternion(inverse));
  const point = ray.intersectPlane(new THREE.Plane(g.normal, -g.normal.dot(g.origin)), new THREE.Vector3());
  if (!point) return;
  point.sub(g.origin);
  g.du = point.dot(g.u);
  g.dv = point.dot(g.v);
  preview.geometry.dispose();
  preview.geometry = windowBox(g, 0.04, 0.04);
  preview.position.copy(g.obj.position);
  preview.quaternion.copy(g.obj.quaternion);
  preview.visible = true;
}

// How thick the shape is going straight in from a point on its surface.
function thicknessAt(obj, worldPoint, inward) {
  const probe = new THREE.Raycaster(worldPoint.clone().addScaledVector(inward, 0.003), inward);
  const side = obj.material.side;
  obj.material.side = THREE.DoubleSide;
  const exit = probe.intersectObject(obj, false)[0];
  obj.material.side = side;
  return exit ? exit.distance + 0.003 : null;
}

function finishWindow(g) {
  if (Math.abs(g.du) < 0.15 || Math.abs(g.dv) < 0.15) {
    toast('Drag across a side of the shape to draw the window.');
    return;
  }
  const obj = g.obj;
  const inward = g.normal.clone().negate().applyQuaternion(obj.quaternion);
  const toWorld = (p) => p.clone().applyQuaternion(obj.quaternion).add(obj.position);
  const middle = g.origin.clone().addScaledVector(g.u, g.du / 2).addScaledVector(g.v, g.dv / 2);
  const depth = thicknessAt(obj, toWorld(middle), inward) ?? thicknessAt(obj, toWorld(g.origin), inward) ?? 0.3;
  const pane = Math.min(depth, 0.12);
  const gap = {
    center: middle.clone().addScaledVector(g.normal, -depth / 2),
    u: g.u.clone().multiplyScalar(Math.abs(g.du) / 2),
    v: g.v.clone().multiplyScalar(Math.abs(g.dv) / 2),
    n: g.normal.clone().multiplyScalar(pane / 2),
  };
  return cut(obj, windowBox(g, 0.08, depth + 0.012), { gap, message: 'Window cut. Add a Glass Pane to fill it.' });
}

/* ------------------------------------------------------------ hole punch */

function holeCutter(hit) {
  const obj = hit.object;
  obj.updateMatrixWorld();
  const inverse = obj.quaternion.clone().invert();
  const point = hit.point.clone().sub(obj.position).applyQuaternion(inverse);
  const normal = surfaceNormal(hit).applyQuaternion(inverse).normalize();
  const radius = +$('#holeSize').value / 2;
  let depth = worldBox(obj).getSize(new THREE.Vector3()).length() + 1;
  if (state.holeDepth === 'half') depth = (thicknessAt(obj, hit.point, surfaceNormal(hit).negate()) ?? 1) / 2;
  const outside = Math.max(0.3, radius);
  const length = depth + outside;
  const geometry = new THREE.CylinderGeometry(radius, radius, length, 48);
  geometry.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, normal));
  const center = point.addScaledVector(normal, outside - length / 2);
  return geometry.translate(center.x, center.y, center.z);
}

const punchHole = (hit) => cut(hit.object, holeCutter(hit), { message: 'Hole punched' });

/* ---------------------------------------------------- brush + previews */

function hideIndicators() {
  $('#brushCursor').hidden = true;
  brushRing.visible = false;
  if (gesture?.type !== 'window') preview.visible = false;
}

function updateIndicators() {
  if (state.presenting) return;
  const clay = state.tool === 'sculpt' && CLAY.includes(state.brush);
  const holing = state.tool === 'hole';
  const sculpting = gesture?.type === 'sculpt';
  if ((!clay && !holing) || (!lastPointer.inside && !sculpting) || gesture?.type === 'view' || state.busy) {
    hideIndicators();
    return;
  }
  aimAt(lastPointer.x, lastPointer.y);
  const hit = raycaster.intersectObjects(world.children, false)[0];
  if (clay) {
    preview.visible = false;
    const radius = +$('#brushSize').value;
    const distance = hit ? hit.distance : camera.position.distanceTo(controls.target);
    const pixels = (radius / (distance * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)))) * (viewport.clientHeight / 2);
    const rect = stage.getBoundingClientRect();
    Object.assign($('#brushCursor').style, {
      left: `${lastPointer.x - rect.left}px`, top: `${lastPointer.y - rect.top}px`,
      width: `${pixels * 2}px`, height: `${pixels * 2}px`,
    });
    $('#brushCursor').hidden = false;
    brushRing.visible = !!hit;
    if (hit) {
      const n = surfaceNormal(hit);
      brushRing.position.copy(hit.point).addScaledVector(n, 0.02);
      brushRing.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), n);
      brushRing.scale.setScalar(radius);
    }
    return;
  }
  $('#brushCursor').hidden = true;
  brushRing.visible = false;
  preview.visible = !!hit && !gesture?.moved;
  if (!preview.visible) return;
  preview.geometry.dispose();
  preview.geometry = holeCutter(hit);
  preview.position.copy(hit.object.position);
  preview.quaternion.copy(hit.object.quaternion);
}

/* ====================================================== resize + rotate */

function currentSize(obj) {
  if (!obj.geometry.boundingBox) obj.geometry.computeBoundingBox();
  return obj.geometry.boundingBox.getSize(new THREE.Vector3()).multiply(obj.scale);
}

// Set one of width (0), height (1) or depth (2) to an exact size.
function setDimension(obj, axis, value) {
  const size = THREE.MathUtils.clamp(value, 0.1, 40);
  const { param } = obj.userData;
  if (param) {
    param.size[axis] = size;
    replaceGeometry(obj, PARAMETRIC[param.kind](param.size, param.color));
    obj.scale.set(1, 1, 1);
  } else {
    const key = 'xyz'[axis];
    obj.scale[key] *= size / currentSize(obj)[key];
  }
}

// The first time a shape is resized or turned, how it started is remembered so
// Reset (Ctrl+Shift+D) can bring it back. A new geometry (sculpting, cutting) starts over.
function rememberHome(obj) {
  obj.userData.home = { size: currentSize(obj).toArray(), quat: obj.quaternion.toArray(), gid: obj.geometry.uuid };
}

function validHome(obj) {
  const home = obj.userData.home;
  return !!home && (!!obj.userData.param || home.gid === obj.geometry.uuid);
}

function canReset(obj) {
  if (!validHome(obj) || obj.userData.fit || obj.userData.fixture) return false;
  const { size, quat } = obj.userData.home;
  const now = currentSize(obj).toArray();
  const turn = 1 - Math.abs(obj.quaternion.dot(new THREE.Quaternion().fromArray(quat)));
  return turn > 1e-6 || size.some((v, i) => Math.abs(v - now[i]) > 1e-3);
}

function resetShape(obj) {
  const { size, quat } = obj.userData.home;
  adjust(obj, () => {
    setRotation(obj, new THREE.Quaternion().fromArray(quat));
    size.forEach((value, axis) => setDimension(obj, axis, value));
  });
}

// Change size or angle while keeping the touching side where it is.
function adjust(obj, change) {
  if (!validHome(obj)) rememberHome(obj);
  const normal = getNormal(obj);
  const contact = obj.position.dot(normal) + lowestAlong(obj, normal);
  change();
  obj.updateMatrixWorld();
  obj.position.addScaledVector(normal, contact - (obj.position.dot(normal) + lowestAlong(obj, normal)));
  keepAboveFloor(obj);
  obj.updateMatrixWorld();
  followSupport(obj);
}

function isLocked(obj) {
  if (!obj.userData.fit) return false;
  toast('This pane is fitted in a gap. Drag it out to resize or rotate it.');
  return true;
}

const handles = [];
// No bottom handle: shapes rest on that side.
for (const [axis, sign] of [[0, 1], [0, -1], [1, 1], [2, 1], [2, -1], [3, 1]]) {
  const el = document.createElement('button');
  el.className = axis === 3 ? 'handle all' : `handle axis${axis}`;
  el.dataset.tip = axis === 3 ? 'Drag to make the whole shape bigger or smaller.' : 'Drag to stretch this side.';
  el.setAttribute('aria-label', el.dataset.tip);
  el.innerHTML = axis === 3 ? icon('resize') : '';
  el.addEventListener('pointerdown', (event) => startResize(event, axis, sign));
  $('#handles').append(el);
  handles.push({ el, axis, sign });
}

function handlePosition(obj, axis, sign) {
  const half = currentSize(obj).multiplyScalar(0.5);
  const local = axis === 3 ? half.clone() : new THREE.Vector3().setComponent(axis, half.getComponent(axis) * sign);
  return local.applyQuaternion(obj.quaternion).add(obj.position);
}

function screenPosition(world3) {
  const p = world3.clone().project(camera);
  const rect = renderer.domElement.getBoundingClientRect();
  return { x: rect.left + ((p.x + 1) / 2) * rect.width, y: rect.top + ((1 - p.y) / 2) * rect.height, visible: p.z < 1 };
}

function updateHandles() {
  const obj = state.selected;
  const show = state.tool === 'resize' && obj && !obj.userData.fit && !obj.userData.mount && !state.presenting;
  $('#handles').hidden = !show;
  if (!show) return;
  const rect = stage.getBoundingClientRect();
  for (const { el, axis, sign } of handles) {
    const face = handlePosition(obj, axis, sign);
    // Float each dot a little outside its side so dots never pile up on thin shapes.
    const out = face.clone().sub(obj.position).normalize();
    if (axis !== 3) out.set(0, 0, 0).setComponent(axis, sign).applyQuaternion(obj.quaternion);
    const s = screenPosition(face.addScaledVector(out, camera.position.distanceTo(obj.position) * 0.028));
    el.hidden = !s.visible;
    el.style.transform = `translate(${s.x - rect.left}px, ${s.y - rect.top}px) translate(-50%, -50%)`;
  }
}

// Distance along a line (through `origin`) closest to the pointer ray.
function alongAxis(origin, direction) {
  const w = raycaster.ray.origin.clone().sub(origin);
  const b = raycaster.ray.direction.dot(direction);
  const d = raycaster.ray.direction.dot(w);
  const e = direction.dot(w);
  return Math.abs(1 - b * b) < 0.01 ? 0 : (e - b * d) / (1 - b * b);
}

function startResize(event, axis, sign) {
  const obj = state.selected;
  if (event.button !== 0 || gesture || state.busy || !obj) return;
  event.preventDefault();
  event.stopPropagation();
  controls.enabled = false;
  const g = {
    type: 'resize', id: event.pointerId, x: event.clientX, y: event.clientY, moved: false,
    obj, axis, sign, before: snapshot(), size: currentSize(obj), position: obj.position.clone(),
  };
  if (obj.userData.param) obj.userData.param = structuredClone(obj.userData.param);
  if (axis === 3) {
    const c = screenPosition(obj.position);
    g.center = c;
    g.start = Math.max(10, Math.hypot(event.clientX - c.x, event.clientY - c.y));
  } else {
    g.direction = new THREE.Vector3().setComponent(axis, sign).applyQuaternion(obj.quaternion);
    g.origin = handlePosition(obj, axis, sign);
    aim(event);
    g.start = alongAxis(g.origin, g.direction);
  }
  gesture = g;
}

function dragResize(event) {
  const g = gesture;
  const obj = g.obj;
  if (g.axis === 3) {
    const factor = Math.max(0.1, Math.hypot(event.clientX - g.center.x, event.clientY - g.center.y) / g.start);
    adjust(obj, () => [0, 1, 2].forEach((i) => setDimension(obj, i, g.size.getComponent(i) * factor)));
  } else {
    aim(event);
    const old = g.size.getComponent(g.axis);
    const size = Math.max(0.1, Math.round((old + alongAxis(g.origin, g.direction) - g.start) * 10) / 10);
    setDimension(obj, g.axis, size);
    // Keep the opposite side still, like stretching a box in a drawing app.
    obj.position.copy(g.position).addScaledVector(g.direction, (currentSize(obj).getComponent(g.axis) - old) / 2);
    keepAboveFloor(obj);
    obj.updateMatrixWorld();
    followSupport(obj);
  }
  refreshInspector();
}

function finishResize(g) {
  if (!g.moved) return;
  pushUndo(g.before);
  settle(g.obj);
  wiggleKick(g.obj, 0.6);
  refreshInspector();
}

// Nothing is allowed to be left hanging in mid-air.
function settle(obj) {
  if (obj.userData.fit || obj.userData.free) return;
  const support = byId(obj.userData.supportId);
  if (!support) {
    if (obj.position.y + lowestAlong(obj, UP) > 0.01) dropDown(obj);
    return;
  }
  const { point, normal } = anchorWorld(obj, support);
  obj.position.addScaledVector(normal, point.dot(normal) - (obj.position.dot(normal) + lowestAlong(obj, normal)));
  obj.updateMatrixWorld();
  followSupport(obj);
}

// The on-object gizmo: rotation arcs with the Rotate tool, and from the action pill red, green
// and blue move arrows, rotation arcs or scale handles on whatever is picked.
let gizmoMode = null;               // 'translate' | 'rotate' | 'scale' from the pill, or null
gizmo.setTranslationSnap(GRID_SNAP);
app.setSnapStep = (step) => { snapStep = step; gizmo.setTranslationSnap(step > 0 ? step : null); };
app.getSnapStep = () => snapStep;
function syncGizmo() {
  const obj = state.selected;
  const mode = state.tool === 'rotate' ? 'rotate' : gizmoMode;
  if (mode && obj && !obj.userData.fit && !obj.userData.mount && !state.presenting) {
    gizmo.setMode(mode);
    gizmo.setSpace(mode === 'translate' ? 'world' : 'local');
    gizmo.attach(obj);
  } else gizmo.detach();
}
function setGizmoMode(mode) {
  gizmoMode = mode;
  syncGizmo();
}

let turning = null;
gizmo.addEventListener('mouseDown', () => {
  const obj = gizmo.object;
  const normal = getNormal(obj);
  if (gizmo.mode === 'scale' && !validHome(obj)) rememberHome(obj);
  turning = { before: snapshot(), position: obj.position.clone(), contact: obj.position.dot(normal) + lowestAlong(obj, normal) };
  controls.enabled = false;
});
gizmo.addEventListener('objectChange', () => {
  const obj = gizmo.object;
  if (!turning || !obj) return;
  const normal = getNormal(obj);
  if (gizmo.mode === 'translate') {
    // lifted off whatever it stood on; it never sinks below the floor
    attach(obj, null);
    keepAboveFloor(obj);
  } else {
    // turning or resizing keeps the touching side where it was
    if (gizmo.mode === 'rotate') setRotation(obj, obj.quaternion.clone());
    else obj.scale.set(...obj.scale.toArray().map((s) => THREE.MathUtils.clamp(s, 0.05, 40)));
    obj.position.copy(turning.position);
    obj.position.addScaledVector(normal, turning.contact - (obj.position.dot(normal) + lowestAlong(obj, normal)));
    keepAboveFloor(obj);
  }
  obj.updateMatrixWorld();
  turning.changed = true;
  followSupport(obj);
  refreshInspector();
});
gizmo.addEventListener('mouseUp', () => {
  controls.enabled = true;
  const obj = gizmo.object;
  if (turning?.changed && obj) {
    // shapes rebuilt from sizes keep even walls: bake the new size into them
    if (gizmo.mode === 'scale' && obj.userData.param) {
      const size = currentSize(obj).toArray();
      for (let axis = 0; axis < 3; axis++) setDimension(obj, axis, size[axis]);
      followSupport(obj);
    }
    pushUndo(turning.before);
    wiggleKick(obj, 0.6);
  }
  turning = null;
});

/* =============================================================== wiggle */

const motion = new WeakMap();

function motionOf(obj) {
  if (!motion.has(obj)) {
    motion.set(obj, { offset: new THREE.Vector3(), speed: new THREE.Vector3(), energy: 0, last: obj.position.clone() });
  }
  return motion.get(obj);
}

function wiggleKick(obj, strength = 1) {
  if (!obj?.userData.jiggle) return;
  const m = motionOf(obj);
  m.speed.y += 2.2 * strength;
  m.energy = Math.min(0.22, m.energy + 0.1 * strength);
}

const MODES = { sheet: 1, cable: 2, jelly: 3 };

const wiggleMove = new THREE.Vector3(), wiggleTurn = new THREE.Quaternion();
function updateWiggle(dt, time) {
  for (const obj of world.children) {
    const uniforms = obj.material.userData.wiggle;
    uniforms.uMode.value = MODES[obj.userData.jiggle] ?? 0;
    if (!obj.userData.jiggle) continue;
    const m = motionOf(obj);
    const delta = wiggleMove.copy(obj.position).sub(m.last);
    m.last.copy(obj.position);
    // The soft parts lag behind, then spring back.
    m.offset.addScaledVector(delta, -0.7);
    m.energy = Math.min(0.22, m.energy + delta.length() * 0.12) * Math.exp(-2.6 * dt);
    m.speed.addScaledVector(m.offset, -130 * dt).multiplyScalar(Math.exp(-6 * dt));
    m.offset.addScaledVector(m.speed, dt).clampLength(0, 0.9);

    if (!obj.geometry.boundingBox) obj.geometry.computeBoundingBox();
    const bounds = obj.geometry.boundingBox;
    bounds.getCenter(uniforms.uCenter.value);
    bounds.getSize(uniforms.uHalf.value).multiplyScalar(0.5);
    uniforms.uOffset.value.copy(m.offset).applyQuaternion(wiggleTurn.copy(obj.quaternion).invert()).divide(obj.scale);
    uniforms.uEnergy.value = m.energy < 0.002 ? 0 : m.energy / Math.max(0.2, obj.scale.y);
    uniforms.uTime.value = time;
  }
}

/* ============================================================ inspector */

const SIZE_FIELDS = ['width', 'height', 'depth'];
const TURN_FIELDS = ['tilt', 'spin', 'roll'];     // around X, Y, Z

function angles(obj) {
  const e = new THREE.Euler().setFromQuaternion(obj.quaternion, 'YXZ');
  return [e.x, e.y, e.z].map((r) => Math.round(THREE.MathUtils.radToDeg(r)));
}

function refreshInspector() {
  const obj = state.selected;
  $('#picked').hidden = !obj;
  $('#nothingPicked').hidden = !!obj;
  if (!obj) {
    app.refreshHooks.forEach((hook) => hook());
    return;
  }
  const size = currentSize(obj).toArray();
  $('#pickedName').textContent = obj.userData.name;
  SIZE_FIELDS.forEach((id, i) => {
    const slider = $(`#${id}`);
    slider.max = Math.max(10, Math.ceil(size[i]));
    slider.value = size[i];
    if (document.activeElement !== $(`#${id}Num`)) $(`#${id}Num`).value = +size[i].toFixed(2);
  });
  angles(obj).forEach((value, i) => {
    const id = TURN_FIELDS[i];
    if (document.activeElement !== $(`#${id}`)) $(`#${id}`).value = value;
    $(`#${id}Out`).textContent = `${value}°`;
  });
  const clear = Math.round((1 - obj.userData.opacity) * 100);
  $('#clear').value = clear;
  $('#resetShapeBtn').disabled = !canReset(obj);
  $('#clearOut').textContent = `${clear}%`;
  $('#picker').value = `#${colorOf(obj).getHexString()}`;
  $('#wiggle').value = obj.userData.jiggle ?? 'none';
  $('#fitBtn').hidden = obj.userData.kind !== 'panel';
  $('#fitNote').hidden = !obj.userData.fit;
  $('#credit').textContent = obj.userData.credit ? `Model credit: ${obj.userData.credit}` : '';
  app.refreshHooks.forEach((hook) => hook());
}

let sliderBusy = false;

function liveSlider(selector, apply) {
  const input = $(selector);
  input.addEventListener('input', () => {
    if (!state.selected || state.busy) return;
    if (!sliderBusy) {
      pushUndo();
      const { param } = state.selected.userData;
      if (param) state.selected.userData.param = structuredClone(param);
      sliderBusy = true;
    }
    apply(state.selected, +input.value, input.value);
  });
  input.addEventListener('change', () => {
    sliderBusy = false;
    if (state.selected) refreshInspector();
  });
}

SIZE_FIELDS.forEach((id, axis) => {
  liveSlider(`#${id}`, (obj, value) => {
    if (isLocked(obj)) return;
    adjust(obj, () => setDimension(obj, axis, value));
    $(`#${id}Num`).value = value;
  });
  $(`#${id}Num`).addEventListener('change', (event) => {
    const obj = state.selected;
    const value = +event.target.value;
    if (!obj || !(value > 0) || isLocked(obj)) return refreshInspector();
    pushUndo();
    if (obj.userData.param) obj.userData.param = structuredClone(obj.userData.param);
    adjust(obj, () => setDimension(obj, axis, value));
    event.target.blur();
    return refreshInspector();
  });
});

TURN_FIELDS.forEach((id) => {
  liveSlider(`#${id}`, (obj) => {
    if (isLocked(obj)) return;
    const [x, y, z] = TURN_FIELDS.map((f) => THREE.MathUtils.degToRad(+$(`#${f}`).value));
    adjust(obj, () => setRotation(obj, new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z, 'YXZ'))));
    $(`#${id}Out`).textContent = `${$(`#${id}`).value}°`;
    wiggleKick(obj, 0.08);
  });
});

liveSlider('#clear', (obj, value) => {
  obj.userData.opacity = 1 - value / 100;
  applyLook(obj);
  $('#clearOut').textContent = `${value}%`;
});

// Painting makes a fresh geometry once per gesture so Undo can restore colors.
let paintedGeometry = null;

function recolor(obj, color) {
  paintOver(obj, color);
  giveFinish(obj);           // a bright color makes a metal part painted, gray makes it bare metal
}

function paintOver(obj, color) {
  const c = new THREE.Color(color);
  if (obj.geometry !== paintedGeometry) {
    const data = sculptCache.get(obj.geometry);
    obj.geometry = paintedGeometry = obj.geometry.clone();
    if (data) sculptCache.set(paintedGeometry, { ...data, colors: data.colors.slice() });
  }
  const spec = obj.userData.part && PARTS[obj.userData.part.kind];
  if (spec?.tinted) {            // multi-colored parts only change their own tint
    const fresh = makePart(obj.userData.part.kind, obj.userData.part.values, `#${c.getHexString()}`);
    obj.geometry.attributes.color.array.set(fresh.attributes.color.array);
    obj.geometry.attributes.color.needsUpdate = true;
    fresh.dispose();
    obj.userData.part = { ...obj.userData.part, color: `#${c.getHexString()}` };
    return;
  }
  const data = sculptCache.get(obj.geometry);
  if (data) for (let i = 0; i < data.colors.length; i += 3) c.toArray(data.colors, i);
  paintGeometry(obj.geometry, c);
  if (obj.userData.param) obj.userData.param.color = `#${c.getHexString()}`;
  if (obj.userData.part) obj.userData.part = { ...obj.userData.part, color: `#${c.getHexString()}` };
  if (obj.userData.person) obj.userData.person = { ...obj.userData.person, paint: `#${c.getHexString()}` };
}

liveSlider('#picker', (obj, _, hex) => recolor(obj, hex));
$('#picker').addEventListener('change', () => { paintedGeometry = null; });

for (const hex of COLORS) {
  const swatch = document.createElement('button');
  swatch.className = 'swatch';
  swatch.style.background = hex;
  swatch.dataset.tip = 'Paints the shape this color.';
  swatch.setAttribute('aria-label', `Color ${hex}`);
  swatch.addEventListener('click', () => {
    const obj = state.selected;
    if (!obj || state.busy) return;
    pushUndo();
    for (const target of [obj, ...state.extra]) {
      if (target.userData.param) target.userData.param = structuredClone(target.userData.param);
      paintedGeometry = null;
      recolor(target, hex);
    }
    paintedGeometry = null;
    refreshInspector();
  });
  $('#swatches').append(swatch);
}

$('#wiggle').addEventListener('change', (event) => {
  const obj = state.selected;
  if (!obj) return;
  pushUndo();
  obj.userData.jiggle = event.target.value === 'none' ? null : event.target.value;
  motion.delete(obj);
  wiggleKick(obj);
  event.target.blur();
});

function putOnTop() {
  const obj = state.selected;
  if (!obj || state.busy) return;
  const riding = new Set([obj, ...dependentsOf(obj)]);
  const flatDistance = (o) => Math.hypot(o.position.x - obj.position.x, o.position.z - obj.position.z);
  const target = world.children.filter((o) => !riding.has(o)).sort((a, b) => flatDistance(a) - flatDistance(b))[0];
  if (!target) {
    toast('Add another shape first, then press Put on Top.');
    return;
  }
  pushUndo();
  const bounds = worldBox(target);
  const center = bounds.getCenter(new THREE.Vector3());
  if (obj.userData.fit) attach(obj, null);
  obj.userData.free = false;
  place(obj, new THREE.Vector3(center.x, bounds.max.y + 0.5, center.z), UP);
  dropDown(obj);
  wiggleKick(obj);
  refreshInspector();
  toast(`${obj.userData.name} is on top of ${target.userData.name}`);
}

// An exact twin in the same place.
function duplicate(source) {
  const { id, supportId, anchor, anchorNormal, fit, ...data } = structuredClone(source.userData);
  data.link = null;
  data.wires = null;
  const obj = addObject(source.geometry, data.name, data);
  obj.parts = source.parts;
  obj.position.copy(source.position);
  obj.quaternion.copy(source.quaternion);
  obj.scale.copy(source.scale);
  applyLook(obj);
  obj.updateMatrixWorld();
  return obj;
}

function copySelected() {
  const source = state.selected;
  if (!source || state.busy) return;
  pushUndo();
  const others = [...state.extra];
  const obj = duplicate(source);
  obj.userData.free = false;
  place(obj, new THREE.Vector3(), UP);
  place(obj, findFreeSpot(obj), UP);
  const delta = obj.position.clone().sub(source.position);
  const twins = others.map((other) => {
    const twin = duplicate(other);
    twin.position.add(delta);
    keepAboveFloor(twin);
    twin.updateMatrixWorld();
    return twin;
  });
  // A hole copied alone still floats; everything else rests again.
  obj.userData.free = source.userData.hole || (!!source.userData.part && PARTS[source.userData.part.kind]?.group !== 'generators');
  select(null);
  select(obj);
  twins.forEach((twin) => { state.extra.add(twin); highlight(twin); });
  if (source.userData.link && twins.length) app.linkParts([obj, ...twins]);
  refreshInspector();
  wiggleKick(obj);
}

function deleteSelected() {
  if (!state.selected || state.busy || gesture) return;
  pushUndo();
  const picked = [state.selected, ...state.extra];
  select(null);
  const doomed = app.beforeDelete(picked);
  doomed.forEach(removeObject);
  toast('Deleted. Undo brings it back.');
}

/* =============================================================== export */

function saveFile(data, name, type) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([data], { type }));
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 5000);
  toast(`Saved ${name} to your downloads`);
}

function exportGroup(matrix) {
  const group = new THREE.Group();
  for (const obj of world.children) {
    if (obj.userData.hole || obj.userData.ownWorld) continue;
    obj.updateMatrixWorld();
    const g = obj.geometry.clone().applyMatrix4(obj.matrixWorld).applyMatrix4(matrix);
    const opacity = obj.userData.opacity;
    const mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial({
      vertexColors: true, roughness: 0.55, metalness: 0.08, opacity, transparent: opacity < 0.99,
      side: opacity < 0.99 ? THREE.DoubleSide : THREE.FrontSide,
    }));
    mesh.name = obj.userData.name;
    group.add(mesh);
    const glass = obj.children.find((c) => !c.userData.isArchDressing);
    if (glass) {                           // the glass in a window
      const pane = glass.geometry.clone().applyMatrix4(glass.matrixWorld).applyMatrix4(matrix);
      group.add(new THREE.Mesh(pane, app.glassMaterial.clone()));
    }
    obj.traverse((c) => {                  // plinths, sills, frames and roof tiles travel with the building
      if (!c.isMesh || !c.userData.isArchDressing) return;
      const m = c.material;
      group.add(new THREE.Mesh(c.geometry.clone().applyMatrix4(c.matrixWorld).applyMatrix4(matrix),
        new THREE.MeshStandardMaterial({ color: m.color, roughness: m.roughness, metalness: m.metalness })));
    });
  }
  group.updateMatrixWorld(true);
  return group;
}

const disposeGroup = (group) => group.children.forEach((m) => { m.geometry.dispose(); m.material.dispose(); });

function needShapes() {
  if (world.children.some((o) => !o.userData.hole && !o.userData.ownWorld)) return false;
  toast('Add a solid shape first.');
  return true;
}

const holeWarning = () => (world.children.some((o) => o.userData.hole) ? ' Holes that are not grouped were left out.' : '');

function downloadSTL() {
  if (needShapes()) return;
  // Printers expect millimeters with "up" along Z.
  const group = exportGroup(new THREE.Matrix4().makeScale(MM_PER_UNIT, MM_PER_UNIT, MM_PER_UNIT)
    .multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2)));
  saveFile(new STLExporter().parse(group, { binary: true }), 'my-creation.stl', 'model/stl');
  disposeGroup(group);
  if (holeWarning()) toast(`Saved my-creation.stl.${holeWarning()}`);
}

async function downloadGLB() {
  if (needShapes()) return;
  const group = exportGroup(new THREE.Matrix4().makeScale(0.01, 0.01, 0.01));
  try {
    const data = await new GLTFExporter().parseAsync(group, { binary: true });
    saveFile(data, 'my-creation.glb', 'model/gltf-binary');
  } finally {
    disposeGroup(group);
  }
}

// A picture with a see-through background, ready to drop onto a slide.
function savePicture() {
  if (needShapes()) return;
  const hidden = [floor, grid, selectionBox, gizmoHelper, preview, brushRing,
    ...app.hiddenInPictures.flatMap((list) => list()), ...world.children.filter((o) => o.userData.hole)].filter((o) => o.visible);
  hidden.forEach((o) => { o.visible = false; });
  if (app.renderFrame) app.renderFrame(true); else renderer.render(scene, camera);
  const url = renderer.domElement.toDataURL('image/png');
  hidden.forEach((o) => { o.visible = true; });
  const link = Object.assign(document.createElement('a'), { href: url, download: 'my-creation.png' });
  link.click();
  toast('Saved my-creation.png to your downloads');
}

// A small snapshot of the whole creation, for the project list.
function sceneThumbnail() {
  const copy = new THREE.Group();
  for (const o of world.children) {
    if (o.userData.hole) continue;
    const mesh = new THREE.Mesh(o.geometry, new THREE.MeshStandardMaterial({
      vertexColors: true, roughness: 0.55, transparent: o.userData.opacity < 0.99, opacity: o.userData.opacity,
    }));
    mesh.position.copy(o.position);
    mesh.quaternion.copy(o.quaternion);
    mesh.scale.copy(o.scale);
    copy.add(mesh);
  }
  if (!copy.children.length) return '';
  const url = thumbnail(copy);
  copy.children.forEach((m) => m.material.dispose());
  return url;
}

function present(on) {
  if (on && needShapes()) return;
  state.presenting = on;
  document.body.classList.toggle('presenting', on);
  controls.autoRotate = on;
  grid.visible = !on;
  world.children.forEach((o) => { o.visible = !on || !o.userData.hole; });
  hideIndicators();
  if (on) select(null);
  syncGizmo();
}

/* =================================================================== UI */

const HINTS = {
  move: 'Drag a shape to move it. Shift-click to pick several. Drag empty space to look around.',
  resize: 'Click a shape, then drag the glowing dots to stretch it.',
  rotate: 'Click a shape, then drag the colored rings to turn it.',
  hole: 'Click any side of a shape to punch a hole.',
  pull: 'Drag on a shape to stretch the clay. Drag empty space to look around.',
  puff: 'Drag or hold on a shape to grow a bump.',
  dent: 'Drag or hold on a shape to press a dip.',
  smudge: 'Drag across a shape to smear it.',
  smooth: 'Drag over rough spots to smooth them.',
  pinch: 'Drag along an edge to pull the clay together and make it sharp.',
  slice: 'Draw a line across a shape. The smaller part comes off. Right-drag to look around.',
  slot: 'Draw a line across a shape to cut an even gap. Right-drag to look around.',
  window: 'Drag on a side of a shape to cut a window. Drag empty space to look around.',
  free: 'Draw any shape, even curves, around the part to carve it away. Right-drag (or two fingers) to look around.',
};

let toastTimer = null;
function toast(message) {
  const el = $('#toast');
  el.textContent = message;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 3000);
}

function updateToolUI() {
  $$('.tool').forEach((b) => b.classList.toggle('active', b.dataset.tool === state.tool));
  $$('.options').forEach((o) => { o.hidden = o.dataset.for !== state.tool; });
  const custom = app.pointerTools[state.tool];
  $$('#brushChoices .choice, #knifeChoices .choice').forEach((b) => b.classList.toggle('active', b.dataset.brush === state.brush));
  $$('[data-when]').forEach((el) => { el.hidden = !el.dataset.when.split(' ').includes(state.brush); });
  $('#hint').textContent = custom ? custom.hint() : HINTS[state.tool === 'sculpt' ? state.brush : state.tool];
  const drawing = (isKnife() && state.brush !== 'window') || !!custom;
  controls.mouseButtons.RIGHT = drawing ? THREE.MOUSE.ROTATE : THREE.MOUSE.PAN;
  renderer.domElement.style.cursor = isTransformTool() ? 'grab' : 'crosshair';
  hideIndicators();
  syncGizmo();
}

function setTool(tool) {
  state.tool = tool;
  updateToolUI();
}

function moveView(action) {
  const offset = camera.position.clone().sub(controls.target);
  const s = new THREE.Spherical().setFromVector3(offset);
  if (app.blueprint?.on) {               // the flat page: quarter turns, zoom and back to the middle, but never tilted
    if (action === 'left') s.theta -= Math.PI / 2;
    if (action === 'right') s.theta += Math.PI / 2;
    if (action === 'in') s.radius *= 0.8;
    if (action === 'out') s.radius *= 1.25;
    if (action === 'home') { controls.target.set(0, 0, 0); s.theta = 0; s.radius = 90; }
    s.phi = 1e-4;
    s.radius = THREE.MathUtils.clamp(s.radius, controls.minDistance, controls.maxDistance);
    camera.position.copy(controls.target).add(offset.setFromSpherical(s));
    controls.update();
    return;
  }
  if (action === 'left') s.theta -= Math.PI / 8;
  if (action === 'right') s.theta += Math.PI / 8;
  if (action === 'up') s.phi -= Math.PI / 12;
  if (action === 'down') s.phi += Math.PI / 12;
  if (action === 'in') s.radius *= 0.8;
  if (action === 'out') s.radius *= 1.25;
  s.phi = THREE.MathUtils.clamp(s.phi, 0.05, controls.maxPolarAngle);
  s.radius = THREE.MathUtils.clamp(s.radius, controls.minDistance, controls.maxDistance);
  if (action === 'home') {
    controls.target.set(0, 1, 0);
    camera.position.copy(HOME_CAMERA);
  } else {
    camera.position.copy(controls.target).add(offset.setFromSpherical(s));
  }
  controls.update();
}

function setupTooltips() {
  const tip = $('#tooltip');
  let timer = null;
  const hide = () => { clearTimeout(timer); tip.hidden = true; };
  const show = (el) => {
    hide();
    timer = setTimeout(() => {
      if (!el.isConnected || gesture) return;
      tip.textContent = el.dataset.tip;
      tip.hidden = false;
      const r = el.getBoundingClientRect();
      const t = tip.getBoundingClientRect();
      const left = THREE.MathUtils.clamp(r.left + r.width / 2 - t.width / 2, 8, innerWidth - t.width - 8);
      const below = r.bottom + 8;
      tip.style.left = `${left}px`;
      tip.style.top = `${below + t.height > innerHeight - 8 ? r.top - t.height - 8 : below}px`;
    }, 400);
  };
  document.addEventListener('pointerover', (e) => {
    const el = e.target.closest?.('[data-tip]');
    if (el) show(el); else hide();
  });
  document.addEventListener('focusin', (e) => { if (e.target.matches('button[data-tip]:focus-visible')) show(e.target); });
  document.addEventListener('focusout', hide);
  document.addEventListener('pointerdown', hide, true);
}

function setupUI() {
  buildLibrary();
  loadCatalog();
  loadLocalModels();
  setupTooltips();
  updateToolUI();

  $$('.tool').forEach((b) => b.addEventListener('click', () => setTool(b.dataset.tool)));
  for (const container of ['#brushChoices', '#knifeChoices']) {
    $(container).addEventListener('click', (event) => {
      const button = event.target.closest('.choice');
      if (!button) return;
      state.brush = button.dataset.brush;
      updateToolUI();
    });
  }
  $('#holeChoices').addEventListener('click', (event) => {
    const button = event.target.closest('.choice');
    if (!button) return;
    state.holeDepth = button.dataset.depth;
    $$('#holeChoices .choice').forEach((b) => b.classList.toggle('active', b === button));
  });
  for (const [input, output] of [['#holeSize', '#holeOut'], ['#slotWidth', '#slotOut']]) {
    const update = () => { $(output).textContent = `${$(input).value} cm`; };
    $(input).addEventListener('input', update);
    update();
  }

  $('#undoBtn').addEventListener('click', undo);
  $('#redoBtn').addEventListener('click', redo);
  $('#glbBtn').addEventListener('click', downloadGLB);
  $('#pictureBtn').addEventListener('click', savePicture);
  $('#presentBtn').addEventListener('click', () => present(true));
  $('#presentExit').addEventListener('click', () => present(false));
  $('#topBtn').addEventListener('click', putOnTop);
  $('#fitBtn').addEventListener('click', fitSelected);
  $('#copyBtn').addEventListener('click', copySelected);
  $('#deleteBtn').addEventListener('click', deleteSelected);
  $('#clearBtn').addEventListener('click', () => {
    if (!world.children.length || state.busy) return;
    pushUndo();
    clearWorld();
    toast('All clear. Undo brings it back.');
  });
  const shareMenu = (open) => {
    $('#shareMenu').hidden = !open;
    $('#shareBtn').setAttribute('aria-expanded', String(open));
  };
  $('#shareBtn').addEventListener('click', () => shareMenu($('#shareMenu').hidden));
  document.addEventListener('click', (e) => { if (!e.target.closest('#shareBtn')) shareMenu(false); });
  $('#viewButtons').addEventListener('click', (e) => {
    const button = e.target.closest('[data-view]');
    if (button) moveView(button.dataset.view);
  });

  $('#search').addEventListener('input', onSearchInput);
  $$('#tabs .tab').forEach((tab) => tab.addEventListener('click', () => {
    catalog.tab = tab.dataset.tab;
    catalog.shown = 12;
    $$('#tabs .tab').forEach((t) => t.classList.toggle('active', t === tab));
    $('#search').value = '';
    onSearchInput();
    $('#library').scrollTop = 0;
  }));

  const closeWelcome = () => {
    $('#welcome').hidden = true;
    localStorage.setItem('seenWelcome2', 'yes');
  };
  $('#welcome').hidden = localStorage.getItem('seenWelcome2') === 'yes';
  $('#welcomeClose').addEventListener('click', closeWelcome);
  $('#helpBtn').addEventListener('click', () => { $('#welcome').hidden = false; });

  $('#settingsBtn').addEventListener('click', () => {
    $('#apiKey').value = settings.key;
    $('#proxyUrl').value = settings.proxy;
    $('#settings').hidden = false;
    $('#apiKey').focus();
  });
  $('#settingsCancel').addEventListener('click', () => { $('#settings').hidden = true; });
  $('#settingsForm').addEventListener('submit', (e) => {
    e.preventDefault();
    localStorage.setItem('polyPizzaKey', $('#apiKey').value.trim());
    localStorage.setItem('polyPizzaProxy', $('#proxyUrl').value.trim());
    $('#settings').hidden = true;
    toast('Saved');
    onSearchInput();
  });

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (!$('#welcome').hidden) closeWelcome();
      $('#settings').hidden = true;
      app.closers.forEach((close) => close());
      shareMenu(false);
      if (state.presenting) present(false);
    }
    if (e.target.matches?.('input:not([type="range"]), select') || $$('.overlay').some((o) => !o.hidden) || state.presenting) return;
    if ((e.ctrlKey || e.metaKey) && ['z', 'y'].includes(e.key.toLowerCase())) {
      e.preventDefault();
      if (e.key.toLowerCase() === 'y' || e.shiftKey) redo(); else undo();
    }
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); deleteSelected(); }
    if (e.key.startsWith('Page') || (e.key.startsWith('Arrow') && !e.target.matches?.('input'))) {
      if (!gesture && !state.busy && app.nudge(e.key, e.shiftKey)) e.preventDefault();
    }
  });

  setupLeaveWarning();

  $('#resetShapeBtn').addEventListener('click', resetToDefault);
  $$('[data-reset-settings]').forEach((b) => b.addEventListener('click', resetToDefault));
  // Ctrl+Shift+D resets (Ctrl+D is Duplicate, in cadkeys.js).
  window.addEventListener('keydown', (e) => {
    if (!(e.ctrlKey || e.metaKey) || !e.shiftKey || e.key.toLowerCase() !== 'd') return;
    e.preventDefault();
    if ($$('.overlay').some((o) => !o.hidden) || state.presenting) return;
    resetToDefault();
  });
}

// Tool settings are remembered once everything has loaded, then put back on request.
const toolDefaults = new Map();

function rememberToolDefaults() {
  for (const el of $$('#toolOptions input, #toolOptions select')) {
    toolDefaults.set(el, el.type === 'checkbox' ? el.checked : el.value);
  }
}

function resetToolSettings() {
  let changed = 0;
  for (const el of $$('#toolOptions .options:not([hidden]) input, #toolOptions .options:not([hidden]) select')) {
    const original = toolDefaults.get(el);
    const box = el.type === 'checkbox';
    if (original === undefined || (box ? el.checked : el.value) === original) continue;
    if (box) el.checked = original; else el.value = original;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    changed++;
  }
  if (state.tool === 'hole' && state.holeDepth !== 'through') {
    $('#holeChoices [data-depth="through"]').click();
    changed++;
  }
  return changed;
}

function resetToDefault() {
  if (state.busy || gesture) return;
  const shapes = [state.selected, ...state.extra].filter((o) => o && canReset(o));
  if (shapes.length) {
    pushUndo();
    shapes.forEach(resetShape);
    refreshInspector();
  }
  const settings = resetToolSettings();
  toast(shapes.length && settings ? 'Size, angle and settings are back to the start'
    : shapes.length ? 'Back to the original size and angle'
      : settings ? 'Settings are back to the start' : 'Nothing to reset');
}

// Warns before unsaved work is lost. Refresh keys get our own box, which can
// also save. The browser's reload and close buttons only allow its own warning.
function setupLeaveWarning() {
  let leaving = false;
  const close = () => { $('#leave').hidden = true; };

  window.addEventListener('beforeunload', (e) => {
    if (leaving || !app.isDirty()) return;
    e.preventDefault();
    e.returnValue = '';
  });
  window.addEventListener('keydown', (e) => {
    const refresh = e.key === 'F5' || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'r');
    if (!refresh || !app.isDirty()) return;
    e.preventDefault();
    $('#leave').hidden = false;
    $('#leaveStay').focus();
  });
  $('#leaveSave').addEventListener('click', () => { close(); app.quickSave(); });
  $('#leaveStay').addEventListener('click', close);
  $('#leaveGo').addEventListener('click', () => { leaving = true; location.reload(); });
  app.closers.push(close);

  // a dot on the Save button shows there is something to save
  app.frameHooks.push(() => { $('#saveBtn').classList.toggle('unsaved', app.isDirty()); });
}

function resize() {
  const width = viewport.clientWidth || 1;
  const height = viewport.clientHeight || 1;
  renderer.setSize(width, height);
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
}
new ResizeObserver(resize).observe(viewport);

Object.assign(app, {
  rim, fill, overlays: [selectionBox, gizmoHelper, brushRing, preview],
  floor, grid, sun, pushUndo, snapshot, addObject, removeObject, applyLook, select, highlight, byId, colorOf, spawn, duplicate, clearWorld,
  place, dropDown, attach, followSupport, keepAboveFloor, worldBox, setRotation, reshape, replaceGeometry, setDimension,
  currentSize, surfaceNormal, axisPair, aim, pick, working, toast, updateToolUI, setTool, refreshInspector,
  startWindow, finishWindow, fitPane, freeGaps, gapInWorld, newestFreeGap, saveFile, sceneThumbnail, press, moveAt,
  thumbnail, libraryButton, addModelFromUrl, bakeModel,
  makeMaterial, cut, applyCut, sizedGeometry, thicknessAt, undo, redo, rollback, lastPointer,
  dropUndo: () => { history.pop(); updateHistoryButtons(); },
  // Live sharing: start a fresh Undo trail, and keep old steps in line with other people's edits.
  resetHistory: () => { forget(history.splice(0)); forget(future.splice(0)); updateHistoryButtons(); },
  eachSnapshot: (fn) => [...history, ...future].forEach(fn),
  linkedOf, walking: false, mmPerUnit: MM_PER_UNIT,
  setGizmoMode, gizmoMode: () => gizmoMode, gizmoDragging: () => !!turning, copySelected, deleteSelected, dependentsOf,
  isBusy: () => state.busy || !!gesture,
  // used by Hand Control, which has no real mouse events
  releaseAt: (event, cancelled) => endGesture(event, cancelled),
  gestureType: () => gesture?.type ?? null,
  cancelGesture: () => { gesture = null; controls.enabled = true; },
  pressHandle(element, event) {
    const found = handles.find((h) => h.el === element);
    if (found) startResize(event, found.axis, found.sign);
  },
  hover(event) {
    lastPointer.inside = event.target === renderer.domElement;
    lastPointer.x = event.clientX;
    lastPointer.y = event.clientY;
    updateIndicators();
  },
  orbit(turn, tip) {
    const offset = camera.position.clone().sub(controls.target);
    const s = new THREE.Spherical().setFromVector3(offset);
    s.theta += turn;
    s.phi = THREE.MathUtils.clamp(s.phi + tip, 0.05, controls.maxPolarAngle);
    camera.position.copy(controls.target).add(offset.setFromSpherical(s));
    controls.update();
  },
  spin(obj, angle) {
    if (obj.userData.fit) return;
    adjust(obj, () => setRotation(obj, new THREE.Quaternion().setFromAxisAngle(UP, angle).multiply(obj.quaternion)));
    refreshInspector();
  },
});

setupUI();
initCombine(app);
initCadKeys(app);
initAlignPoints(app);
initPeople(app);
initBuild(app);
initHouse(app);
initLook(app);
initStudio(app);
window.TechSparxEngine?.init(app);          // crevice shade, reflections, sun shafts, lens and the physics thread (engine-peak-glsl.js)
initSit(app);                 // after the studio: it wraps how a frame is drawn
app.filterLibrary = filterLibrary;
initScapes(app);
initExportPro(app);
initFluid(app);               // Fluid Sim: pour, hold still, freeze into a shape (fluid-ssfr.js)
initViewSwitch(app);          // Studio CAD / Real World, and Population off / on (real-scapes.js)
initGraphicsUltra(app);       // contact shadows, lighting, depth of field, materials
window.TechSparxStudioDepth?.init(app);     // drill-down dimming and spring settle (studio-depth.js)
window.TechSparxArchitecture?.init(app);   // hard-surface buildings (architecture-ultra.js, after shaders-aaa.js)
window.TechSparxLiving?.init(app);         // walk-in buildings and the material drawer (world-living-studio.js)
window.TechSparxModels?.init(app);         // studio surfaces for library models (aaa-models-upgrade.js)
import('./lens.js').then((m) => m.initLens(app)).catch((e) => console.warn('lens.js did not load', e));   // f-stop camera, hover focus, haze, vignette and grain, Snap Grid
import('./drilldown.js').then((m) => m.initDrillDown(app)).catch((e) => console.warn('drilldown.js did not load', e));   // double-click a group to open it; Origin commands
initRaytracer(app);           // Z: shading modes and Studio Ray Trace
initProKeys(app);             // after the studio and scapes: it draws the axis gizmo over each frame
initModifiers(app);
initMeshEdit(app);
initFaces(app);               // after sit.js: expressions, blinks, gaze and speech on the live figures
initNpcAI(app);               // people who roam, sit, tinker and chat on their own
initSurfaceGlide(app);        // dragged shapes ease into place
window.TechSparxHumans?.init(app);        // movement, upbringings, voices, subtitles and first-person play (humans-living.js)
initActionPill(app);          // the quick actions under a picked shape
initGlide(app);               // panels that pick up, glide and dock
initCadStudio(app);           // the Part Workshop: editable parts, machines, STEP / STL / 3MF files
initPrecision(app);           // the Precision tool: sketch and extrude, edges, patterns, slices and thin walls (precision-tools.js)
import('./meshy.js').then((m) => m.initMeshy(app)).catch((e) => console.warn('meshy.js did not load', e));   // AI Maker: characters and objects from a description, with your own Meshy account
initMotion(app);
initWalk(app);
try {
  initCircuit(app);
  initNeonCircuit(app);       // the same circuit as a neon schematic in the flat 2D view
} catch (error) { console.error('The circuit tools did not start', error); }
initVision(app);
useKinds({ param: (k) => !!PARAMETRIC[k], part: (k) => !!PARTS[k], person: isKind });
initAccounts(app);
initCollab(app);
initFriends(app);
initProfile(app);
initPlayKit(app);             // the World tool: ground brush, spawn and jump pads, training targets, movie camera
initWorkshopLab(app);         // Hero Lab: faces, bodies, moves, attacks, snap dots, car panels, Export Game Pack
initQuests(app);              // quests, dialogue and rewards for people
initMobile(app);
// The game side. If one of these fails, the rest of TechSparx still opens.
for (const [name, start] of [
  ['own-world.js', initOwnWorld],            // your own open world: spline road, city, hills, weather
  ['play-physics.js', initPlayPhysics],      // breaking things: Jolt, or the solver built in
  ['play-runtime.js', initPlayRuntime],      // Play Game (Alt+P): third person, rope, cars, tumbling, slow motion, photos
  ['blueprints.js', initBlueprints],         // WHEN / DO cards
  ['lathe-tools.js', initLathe],             // the outline drawing for turned parts
  ['higgsfield-bridge.js', initHiggsfield],  // textures, part sounds and the showcase film
  ['studio-extras.js', initExtras],          // gives each of these its place in the panels, so it comes last
]) try { start(app); } catch (error) { console.error(`${name} did not start`, error); }
rememberToolDefaults();
resize();
// One loop, started once every shader is ready (frame-loop.js).
await warmUp(app);
startLoop(app, {
  update(dt, time) {
    if (!app.walking) controls.update();
    updateWiggle(dt, time);
    selectionBox.visible = !!state.selected && !app.seamsShown;      // a picked shape shows its own seams instead (real-scapes.js)
    if (state.selected) selectionBox.box.copy(worldBox(state.selected));
    updateHandles();
    if (!app.holdStill) for (const hook of app.frameHooks) hook(dt);      // a ray-traced picture needs everyone to stand still
  },
  draw() { if (app.renderFrame) app.renderFrame(); else renderer.render(scene, camera); },
});
window.techSparxReady = true;
$('#bootError').hidden = true;
