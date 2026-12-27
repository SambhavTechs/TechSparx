// The Workshop: one person on a lit obsidian pedestal, and nothing else on screen.
//
//   Sculpt    drag the glowing blocks (Brow, Cheeks, Nose, Jaw, Build). Sideways and up or down each do something.
//   Swatches  skin tone and outfit, on the right.
//   Prompt    one line at the bottom: "cyber ninja, red hoodie, sword, 3 dummies". It is read here in the browser by
//             matching words (no AI service, no account), makes the character and stands training dummies in the world.
//   Export    one .GLB: feet at 0, metres, a skeleton, named materials and every move as a clip (game-pack.js).
//
// It has its own small scene and camera. The live figure is lent to that scene for each drawing and handed straight
// back, so the build itself is never moved or hidden, and nothing here can end up in a saved project.

import * as THREE from 'three';
import { BODY, PEOPLE, defaultPerson, makePerson } from './people.js';

const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), UP = V3(0, 1, 0);
const { clamp, lerp } = THREE.MathUtils;

/* ============================================================ the prompt */

const COLORS = {
  black: '#17181c', white: '#eef0f2', grey: '#7b818a', gray: '#7b818a', silver: '#b9c0c8', red: '#c62f2f', crimson: '#9c1f2e', orange: '#ee7a1c', gold: '#d9a62e', golden: '#d9a62e', yellow: '#f0c93a', green: '#2f8f4e', lime: '#8fce3a', olive: '#66703a',
  teal: '#1f8a8a', cyan: '#2fc9e0', blue: '#2b62d9', navy: '#1d2a4d', purple: '#7a3fc4', violet: '#7a3fc4', pink: '#ec6fa6', brown: '#6b4427', tan: '#b98f63', beige: '#d6c3a2',
};
const HAIR_COLORS = { ...COLORS, blonde: '#e3c069', blond: '#e3c069', ginger: '#b5532a', brunette: '#4a2f20', red: '#8f3420', brown: '#4a2f20' };
const TONE_WORDS = [[/\b(very dark|deep|ebony)\b[\w ]{0,12}\bskin/, '#3b2219'], [/\bdark\b[\w ]{0,12}\bskin/, '#5f3424'], [/\b(brown|bronze)\b[\w ]{0,12}\bskin/, '#8a5533'], [/\b(tan|tanned|olive|golden)\b[\w ]{0,12}\bskin/, '#b98a5a'], [/\b(light|fair)\b[\w ]{0,12}\bskin/, '#f0c8aa'], [/\bpale\b[\w ]{0,12}\bskin/, '#f6d8c2']];
const TYPES = [['cyber', /\b(cyber\w*|hacker|shadow|assassin|futuristic|neon)\b/], ['anime', /\b(anime|manga|ninja|samurai|martial artist|warrior|fighter)\b/], ['boss', /\b(boss|gangster|mobster|bouncer|brawler|villain|biker|thug)\b/], ['vip', /\b(vip|ceo|business\w*|agent|spy|president|butler|boxing promoter|knight|king|queen|prince|princess|royal)\b/], ['athlete', /\b(athlete|athletic|runner|boxer|footballer|basketball\w*|gym|sporty|sprinter)\b/]];
const BUILD_WORDS = [['petite', /\b(petite|small|tiny)\b/], ['tall', /\b(tall|towering|giant)\b/], ['slim', /\b(slim|skinny|thin|lean|slender)\b/], ['broad', /\b(broad|big|huge|heavy|stocky|bulky|burly)\b(?! (?:nose|jaw|chin|ears|hair|curls))/], ['athletic', /\b(muscular|ripped|buff|strong|athletic|jacked)\b(?! (?:jaw|chin|nose|brow))/]];
const OUTFIT_WORDS = [['suit', /\b(suit|tuxedo|tux)\b/], ['labcoat', /\b(lab ?coat)\b/], ['hoodie', /\b(hoodie|hoody|sweatshirt)\b/], ['jacket', /\b(jacket|coat|blazer)\b/], ['tee', /\b(t-?shirt|tee|shirt|top|jersey)\b/]];
const LEG_WORDS = [['shorts', /\bshorts\b/], ['cargo', /\b(cargo\w*|combat trousers)\b/], ['jeans', /\b(jeans|trousers|pants)\b/]];
const HAIR_WORDS = [['none', /\b(bald|no hair|shaved head)\b/], ['buzz', /\bbuzz ?cut|crew ?cut\b/], ['ponytail', /\bpony ?tail\b/], ['locs', /\b(locs|dreadlocks|dreads|braids)\b/], ['afro', /\b(afro|big curls)\b/], ['curly', /\b(curly|spiky|wavy)\b/], ['bob', /\bbob\b/], ['bun', /\bbun\b/], ['long', /\blong[\w ]{0,10}hair\b/], ['short', /\bshort[\w ]{0,10}hair\b/]];
// [words, slider in the face list, how far]
const FACE_WORDS = [[/\b(strong|square|wide|big|broad) jaw/, 0, 0.95], [/\b(narrow|slim|soft|small) jaw/, 0, 0.1], [/\b(strong|big|long|sharp) chin/, 9, 0.9], [/\b(small|weak|short) chin/, 9, 0.15], [/\b(big|wide|broad) nose/, 1, 0.95], [/\b(small|narrow|thin|slim) nose/, 1, 0.08], [/\b(high|sharp|strong) cheek ?bones?/, 7, 0.95], [/\b(full|round|chubby) cheeks/, 3, 1], [/\b(heavy|strong|angry|thick) brows?/, 4, 0.95], [/\b(full|big) lips/, 10, 0.95], [/\b(big|pointy) ears/, 12, 0.95]];
const GEAR_WORDS = [['sword', /\b(sword|blade|katana)\b/], ['shield', /\bshield\b/], ['cape', /\b(cape|cloak)\b/], ['crown', /\b(crown|tiara)\b/]];
const ATTACK_WORDS = [['ember', /\b(fire|flame|ember|lava)\b/], ['tide', /\b(water|tide|wave|ocean)\b/], ['quake', /\b(earth|quake|rock|stone)\b/], ['storm', /\b(storm|lightning|thunder|electric)\b/], ['frost', /\b(ice|frost|snow)\b/], ['comet', /\b(shadow|comet|dark magic|void)\b/]];
const NUMBERS = { no: 0, zero: 0, one: 1, a: 1, two: 2, three: 3, four: 4, five: 5, six: 6 };

// Reads one line and says what it found. Pure, so it can be tested on its own.
export function readPrompt(text) {
  const t = ` ${String(text).toLowerCase().replace(/[^\w\s-]/g, ' ').replace(/\s+/g, ' ')} `, first = (list) => list.find(([, re]) => re.test(t))?.[0] ?? null, found = [];
  const colorOf = (re, list = COLORS) => { const m = t.match(new RegExp(`\\b(${Object.keys(list).join('|')})\\b(?: [\\w-]+)? (?:${re.source})`)); return m ? list[m[1]] : null; };
  const out = { type: first(TYPES), build: first(BUILD_WORDS), outfit: first(OUTFIT_WORDS), legs: first(LEG_WORDS), hair: first(HAIR_WORDS), skin: TONE_WORDS.find(([re]) => re.test(t))?.[1] ?? null, gear: GEAR_WORDS.filter(([, re]) => re.test(t)).map(([k]) => k), attacks: ATTACK_WORDS.filter(([, re]) => re.test(t)).map(([k]) => k), face: FACE_WORDS.filter(([re]) => re.test(t)).map(([, i, v]) => [i, v]) };
  out.kind = /\b(scientist|professor|doctor)\b/.test(t) ? 'scientist' : /\b(builder|construction|engineer)\b/.test(t) ? 'worker' : 'adult';
  out.outfitColor = colorOf(/hoodie|hoody|sweatshirt|jacket|coat|blazer|suit|tuxedo|t-?shirt|tee|shirt|top|jersey/);
  out.legsColor = colorOf(/shorts|cargo\w*|jeans|trousers|pants/);
  out.hairColor = colorOf(/hair|bob|bun|afro|pony ?tail|locs|dreadlocks|dreads|braids|curls|buzz/, HAIR_COLORS) ?? (/\bblonde?\b/.test(t) ? HAIR_COLORS.blonde : /\bginger\b/.test(t) ? HAIR_COLORS.ginger : /\bbrunette\b/.test(t) ? HAIR_COLORS.brunette : null);
  out.name = String(text).match(/\b(?:named|called)\s+([\p{L}][\p{L}'-]{0,20})/iu)?.[1] ?? null;
  const many = t.match(/\b(\d+|no|zero|one|a|two|three|four|five|six)(?: more)?(?: [\w-]+)? (?:dumm(?:y|ies)|targets?)\b/);
  out.dummies = many ? clamp(NUMBERS[many[1]] ?? +many[1], 0, 6) : /\bwithout (?:any )?(?:dumm|target)/.test(t) ? 0 : 3;
  for (const k of ['type', 'build', 'outfit', 'legs', 'hair', 'skin', 'outfitColor', 'legsColor', 'hairColor', 'name']) if (out[k]) found.push(k);
  out.understood = found.length + out.gear.length + out.attacks.length + out.face.length + (out.kind !== 'adult' ? 1 : 0);
  out.dummiesOnly = !out.understood && !!many;
  return out;
}

/* ========================================================== the blocks */

// Where each block lies: on the head in half head heights, on the body in metres. pair: one on each side.
const BLOCKS = [
  { id: 'brow', label: 'Brow', at: [0, 0.26], half: [0.47, 0.105], side: 1, tip: 'Up for a heavier brow, sideways to tilt the eyes' },
  { id: 'cheeks', label: 'Cheeks', at: [0.41, -0.17], half: [0.16, 0.15], pair: true, side: 1, tip: 'Up for higher cheekbones, outward for fuller cheeks' },
  { id: 'nose', label: 'Nose', at: [0, -0.08], half: [0.135, 0.2], side: -1, tip: 'Up for a higher bridge, outward for a wider nose' },
  { id: 'jaw', label: 'Jaw', at: [0, -0.72], half: [0.46, 0.2], side: -1, tip: 'Down for a longer chin, outward for a wider jaw' },
  { id: 'build', label: 'Build', at: [0, 1.24], half: [0.155, 0.115], body: true, side: 1, tip: 'Outward or up for more muscle' },
];
// How far inside a block's rounded square a spot is: under 0 is inside.
const reach = (b, x, y) => { const dx = Math.abs((b.pair ? Math.abs(x) : x) - b.at[0]) / b.half[0], dy = Math.abs(y - b.at[1]) / b.half[1]; return (dx ** 4 + dy ** 4) ** 0.25 - 1; };
const LOOKS = [
  ['Street Tee', { outfit: 'tee', legs: 'jeans', shirt: '#e9edf2', pants: '#2f3f63' }], ['Red Hoodie', { outfit: 'hoodie', legs: 'cargo', shirt: '#b32a2f', pants: '#1b1d22' }],
  ['Night Hoodie', { outfit: 'hoodie', legs: 'cargo', shirt: '#15181f', pants: '#0f1116' }], ['Leather Jacket', { outfit: 'jacket', legs: 'jeans', shirt: '#d9dce0', pants: '#26304a', outer: '#2a1d18' }],
  ['Field Jacket', { outfit: 'jacket', legs: 'cargo', shirt: '#23262b', pants: '#4a4a38', outer: '#5b6340' }], ['Black Suit', { outfit: 'suit', legs: 'jeans', shirt: '#eef0f2', pants: '#17191e', outer: '#1a1c22' }],
  ['Blue Suit', { outfit: 'suit', legs: 'jeans', shirt: '#eef0f2', pants: '#1d2a4d', outer: '#22315a' }], ['Track Kit', { outfit: 'tee', legs: 'shorts', shirt: '#1f8a8a', pants: '#14171c' }],
];
const PEDESTAL = 0.2;

export function initWorkshopStudio(app, { act, idle, victory, give, ARCHETYPES, EFFECTS, TONES }) {
  const { $, state, world, scene, renderer } = app, isPerson = (o) => !!o?.userData.person && !o.userData.target && o.parent === world, personaOf = (o) => app.livingHumans.personaOf(o);

  /* ----------------------------------------------------------- the screen */

  const ui = document.createElement('section');
  ui.id = 'workshop'; ui.hidden = true; ui.setAttribute('aria-label', 'Character Workshop');
  ui.innerHTML = `<div class="ws-pad"></div><svg class="ws-lines" aria-hidden="true">${BLOCKS.map(() => '<path></path>').join('')}</svg>
    ${BLOCKS.map((b) => `<button type="button" class="ws-tag" data-block="${b.id}" title="${b.tip}" aria-label="${b.label}: drag, or use the arrow keys. ${b.tip}">${b.label}</button>`).join('')}
    <div class="ws-top"><div><b>Workshop</b><span id="wsName"></span></div><button type="button" class="btn primary" id="wsExport"><span>Export for Roblox / .GLB</span></button><button type="button" class="btn square" id="wsClose" aria-label="Close the Workshop"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>
    <div class="ws-swatches"><div role="group" aria-label="Skin tone">${TONES.map((t, i) => `<button type="button" data-tone="${t}" style="--a:${t};--b:${t}" title="Skin tone ${i + 1}" aria-label="Skin tone ${i + 1} of ${TONES.length}"></button>`).join('')}</div>
      <div role="group" aria-label="Outfit">${LOOKS.map(([name, l], i) => `<button type="button" data-look="${i}" style="--a:${l.outer ?? l.shirt};--b:${l.pants}" title="${name}" aria-label="Outfit: ${name}"></button>`).join('')}</div></div>
    <div class="ws-foot"><p id="wsStatus" role="status"></p><form id="wsPrompt"><input type="text" id="wsText" maxlength="200" autocomplete="off" spellcheck="false" aria-label="Describe your character" placeholder="cyber ninja, black hoodie, cyan hair, sword, 3 dummies"><button type="submit" class="btn primary"><span>Create</span></button></form></div>`;
  $('#stage').append(ui);
  const q = (s) => ui.querySelector(s), pad = q('.ws-pad'), tags = [...ui.querySelectorAll('.ws-tag')], paths = [...ui.querySelectorAll('.ws-lines path')], tell = (t) => { q('#wsStatus').textContent = t; };
  const swatches = q('.ws-swatches'), foot = q('.ws-foot');
  new ResizeObserver(() => ui.style.setProperty('--foot', `${foot.offsetHeight}px`)).observe(foot);
  const HELP = 'Drag a glowing block to sculpt. Drag the background to turn, scroll to zoom.';

  /* ------------------------------------------------------------ the set */

  let set = null;
  function makeSet() {
    const room = new THREE.Scene(), camera = new THREE.PerspectiveCamera(24, 1, 0.1, 40), rig = new THREE.Group(), props = new THREE.Group();
    rig.matrixAutoUpdate = false; rig.add(props); room.add(rig);
    const paper = (w, h, draw) => { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d')); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; };
    const round = (stops) => paper(512, 512, (x) => { const g = x.createRadialGradient(256, 256, 0, 256, 256, 256); stops.forEach(([k, c]) => g.addColorStop(k, c)); x.fillStyle = g; x.fillRect(0, 0, 512, 512); });
    room.background = round([[0, '#1b2028'], [0.45, '#0e1116'], [1, '#050608']]);

    // reflections: a black room with three soft boxes
    const box = new THREE.Scene(), card = (w, h, hex, k, at) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(hex).multiplyScalar(k), side: THREE.DoubleSide })); m.position.set(...at); m.lookAt(0, 1, 0); box.add(m); };
    box.background = new THREE.Color(0x14171c); card(7, 5, 0xfff1e0, 5, [5, 7, 6]); card(2, 9, 0xbcd8ff, 7, [-7, 4, -3]); card(2, 9, 0xffffff, 3.5, [7, 3, -5]); card(12, 12, 0x2a3038, 1, [0, -6, 0]);
    const pmrem = new THREE.PMREMGenerator(renderer); room.environment = pmrem.fromScene(box, 0.02).texture; pmrem.dispose(); box.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); }); room.environmentIntensity = 0.55;

    const key = new THREE.DirectionalLight(0xffeedd, 2.7), rim = new THREE.DirectionalLight(0xa9d0ff, 2.6), sky = new THREE.HemisphereLight(0xcfdcf2, 0x1a1c22, 0.5);
    key.position.set(1.9, 4, 3.6); key.target.position.set(0, 1, 0); rim.position.set(-2.6, 3, -3.2); rim.target.position.set(0, 1, 0);
    key.castShadow = true; key.shadow.mapSize.set(2048, 2048); Object.assign(key.shadow.camera, { left: -1.6, right: 1.6, top: 1.8, bottom: -1.6, near: 0.5, far: 10 }); key.shadow.bias = -0.0002; key.shadow.normalBias = 0.012;
    room.add(sky, key, key.target, rim, rim.target);

    const obsidian = new THREE.MeshPhysicalMaterial({ color: 0x0a0b0e, roughness: 0.2, metalness: 0.1, clearcoat: 1, clearcoatRoughness: 0.05 });
    const block = new THREE.Mesh(new THREE.LatheGeometry([[0, 0], [0.74, 0], [0.76, 0.012], [0.76, 0.05], [0.7, 0.07], [0.68, 0.082], [0.68, PEDESTAL - 0.022], [0.665, PEDESTAL - 0.004], [0.65, PEDESTAL], [0, PEDESTAL]].map(([x, y]) => new THREE.Vector2(x, y)), 160), obsidian);
    block.geometry.computeVertexNormals(); block.receiveShadow = true;
    const lit = new THREE.Mesh(new THREE.TorusGeometry(0.692, 0.0075, 12, 200).rotateX(Math.PI / 2).translate(0, 0.078, 0), new THREE.MeshBasicMaterial({ color: 0x6fe9ff, toneMapped: false }));
    const flat = (size, map, y, more) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(size, size).rotateX(-Math.PI / 2).translate(0, y, 0), new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, ...more })); room.add(m); return m; };
    flat(9, round([[0, 'rgba(0,0,0,.85)'], [0.2, 'rgba(0,0,0,.55)'], [0.6, 'rgba(0,0,0,0)'], [1, 'rgba(0,0,0,0)']]), 0.001, {});
    flat(3.4, round([[0, 'rgba(90,220,255,.0)'], [0.42, 'rgba(90,220,255,.34)'], [0.6, 'rgba(60,170,220,.1)'], [1, 'rgba(0,0,0,0)']]), 0.002, { blending: THREE.AdditiveBlending, toneMapped: false });
    room.add(block, lit);

    // the glow of the blocks, painted straight onto the skin so it bends with the face
    const glow = (body) => {
      const mine = BLOCKS.filter((b) => !!b.body === body), n = mine.length;
      return Object.assign(new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
        uniforms: { uBox: { value: mine.map((b) => new THREE.Vector4(...b.at, ...b.half)) }, uPair: { value: mine.map((b) => (b.pair ? 1 : 0)) }, uHot: { value: mine.map(() => 0) }, uFrom: { value: body ? 0 : HEAD().y }, uUnit: { value: body ? 1 : HEAD().r }, uFront: { value: body ? 0.03 : 0.12 } },
        vertexShader: `#include <common>
          #include <skinning_pars_vertex>
          varying vec3 vAt; varying vec3 vN; varying float vTrunk; uniform float uFrom, uUnit;
          void main() { vTrunk = 1.0;
            #ifdef USE_SKINNING
              vTrunk = dot(skinWeight, vec4(lessThan(skinIndex, vec4(1.5))));             // hips and chest, not the arms
            #endif
            vAt = vec3(position.x, position.y - uFrom, position.z) / uUnit; vN = normal;
            #include <beginnormal_vertex>
            #include <skinbase_vertex>
            #include <begin_vertex>
            transformed += normal * 0.0012;
            #include <skinning_vertex>
            #include <project_vertex>
          }`,
        fragmentShader: `varying vec3 vAt; varying vec3 vN; varying float vTrunk; uniform float uFrom; uniform vec4 uBox[${n}]; uniform float uPair[${n}], uHot[${n}], uFront;
          void main() {
            if (vTrunk < 0.5 || vAt.z < uFront || vN.z < 0.05 || (uFrom > 0.0 && vAt.y < -0.62 && vAt.z < 0.3 - vAt.y * 0.12 - 0.05)) discard;      // the last one is the neck
            vec4 sum = vec4(0.0);
            for (int i = 0; i < ${n}; i++) {
              vec2 d = abs(vec2(uPair[i] > 0.5 ? abs(vAt.x) : vAt.x, vAt.y) - uBox[i].xy) / uBox[i].zw;
              float r = pow(pow(d.x, 4.0) + pow(d.y, 4.0), 0.25) - 1.0, w = max(fwidth(r), 0.0001);
              float inside = smoothstep(w, -w, r), line = 1.0 - smoothstep(w * 0.8, w * 2.0, abs(r + w * 1.4));
              float halo = inside * exp(r * 5.0) * 0.38;                      // brighter towards the rim, like a lit edge
              float a = max(line * 0.95, inside * (0.13 + 0.16 * uHot[i]) + halo);
              vec3 c = mix(mix(vec3(0.0, 0.62, 0.86), vec3(0.45, 0.95, 1.0), line), mix(vec3(1.0, 0.6, 0.12), vec3(1.0, 0.86, 0.5), line), uHot[i]);
              if (a > sum.a) sum = vec4(c, a);
            }
            if (sum.a < 0.01) discard;
            gl_FragColor = sum;
            #include <colorspace_fragment>
          }`,
      }), { blocks: mine });
    };
    return { room, camera, rig, props, glow: { head: glow(false), body: glow(true) }, head: null, body: null, shadow: key };
  }
  const HEAD = () => window.TechSparxHumans.parts.HEAD;

  /* -------------------------------------------------------- lending the figure */

  let id = null, yaw = 0, spin = 0.32, zoom = 0, zoomTo = 0, dirty = false, hot = null, drag = null, stepBack = false;
  const who = () => (id == null ? null : app.byId(id)), M = new THREE.Matrix4(), M2 = new THREE.Matrix4(), size = V3(), quat = new THREE.Quaternion(), spot = V3(), ray = new THREE.Raycaster();

  // Puts the live figure on the pedestal, does the work, and gives it back to the build.
  function onStage(work) {
    const o = who(), actor = o && app.sit.actors.get(o), live = o && app.livingBody.parts(o);
    if (!live) return null;
    const { rig, props, room } = set, root = actor.root;
    size.setFromMatrixScale(root.matrix);
    M.compose(spot.set(0, PEDESTAL + (BODY.hip.y + 0.012) * size.y, 0), quat.setFromAxisAngle(UP, yaw), size);
    rig.matrix.multiplyMatrices(M, M2.copy(root.matrix).invert());
    if (set.head?.geometry !== live.head.geometry) { set.head?.removeFromParent(); set.head = new THREE.Mesh(live.head.geometry, set.glow.head); set.head.frustumCulled = false; set.head.raycast = () => {}; }
    if (set.body?.geometry !== live.body.geometry || set.body.skeleton !== live.body.skeleton) { set.body?.removeFromParent(); set.body = new THREE.SkinnedMesh(live.body.geometry, set.glow.body); set.body.frustumCulled = false; set.body.raycast = () => {}; set.body.bind(live.body.skeleton, live.body.bindMatrix); }
    // what they hold follows along as stand-ins that share the same shape and material
    const held = world.children.filter((x) => x.userData.socket?.to === id && x.visible);
    while (props.children.length > held.length) props.children.at(-1).removeFromParent();
    held.forEach((x, i) => { const m = props.children[i] ?? new THREE.Mesh(); if (!m.parent) { m.matrixAutoUpdate = false; m.castShadow = m.receiveShadow = true; props.add(m); } m.geometry = x.geometry; m.material = x.material; m.matrix.copy(x.matrixWorld); });
    actor.head.add(set.head); actor.frame.add(set.body);
    const shown = root.visible; root.visible = true;
    rig.add(root); room.updateMatrixWorld(true);
    try { return work({ o, actor, live, tall: size.y * 1.8 }); } finally {
      set.head.removeFromParent(); set.body.removeFromParent();
      root.visible = shown; scene.add(root); root.updateMatrixWorld(true);
    }
  }

  const slim = (W, H) => W < 700 && H > 640;                                          // a phone held upright: swatches lie in rows above the prompt
  function aim(dt, { actor, tall }) {
    const W = ui.clientWidth || 1, H = ui.clientHeight || 1, narrow = slim(W, H), { camera } = set;
    zoom += (zoomTo - zoom) * (1 - Math.exp(-7 * dt)); yaw += (spin - yaw) * (1 - Math.exp(-14 * dt));
    const top = 62, under = foot.offsetHeight + (narrow ? 88 : 20), half = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const frame = (high, mid, wide) => { const px = Math.min((H - top - under) / high, W / wide), dist = H / (px * 2 * half); return [dist, mid - (under - top) / 2 / px]; };      // pictures high, centred between the top bar and the prompt
    const head = actor.head.getWorldPosition(spot).y + HEAD().y * size.y;
    const [d0, y0] = frame(tall + PEDESTAL + 0.16, (tall + PEDESTAL) / 2, narrow ? 1.7 : 2.4), [d1, y1] = frame(0.5 * size.y, head, narrow ? 0.62 : 0.9), d = lerp(d0, d1, zoom), y = lerp(y0, y1, zoom);
    camera.aspect = W / H; camera.position.set(0, y + d * lerp(0.07, 0.02, zoom), d); camera.lookAt(0, y, 0); camera.updateProjectionMatrix(); camera.updateMatrixWorld(true);
  }

  // Each block's place on screen, and its label beside the figure with a thin line between them.
  const screen = (v) => { v.project(set.camera); return [(v.x + 1) / 2 * ui.clientWidth, (1 - v.y) / 2 * ui.clientHeight]; };
  function anchor(b, { actor, live }) {
    const r = HEAD().r;
    if (!b.body) return actor.head.localToWorld(V3(b.at[0] + (b.pair ? 0 : b.half[0] * 0.55 * b.side), b.at[1], 0.78).multiplyScalar(r).add(V3(0, HEAD().y, 0)));
    const chest = live.bones[1], rest = window.TechSparxHumans.parts.REST[1];
    return chest.localToWorld(V3(b.half[0] * 0.8, b.at[1], 0.13).sub(V3().fromArray(rest)));
  }
  function label(on) {
    const W = ui.clientWidth, H = ui.clientHeight, narrow = slim(W, H), mid = W / 2, edge = narrow ? W - 104 : swatches.offsetLeft - 46, facing = Math.cos(yaw), last = { 1: -1e9, '-1': -1e9 }, sideways = facing > 0 ? 1 : -1;
    const spots = BLOCKS.map((b, i) => ({ b, i, at: screen(anchor(b, on)) })).sort((a, z) => a.at[1] - z.at[1]);
    const away = narrow ? Math.min(112, mid - 74) : Math.max(150, lerp(150, 290, zoom));
    for (const { b, i, at: [x, y] } of spots) {
      const side = b.side * sideways, tag = tags[i], lx = clamp(mid + side * away, 44, edge), ly = clamp(Math.max(y + (b.id === 'brow' ? -8 : 0), last[side] + 40), 84, H - 150), seen = facing > 0.25;
      last[side] = ly;
      tag.style.transform = `translate(${lx.toFixed(1)}px, ${ly.toFixed(1)}px) translate(-50%, -50%)`; tag.hidden = !seen; tag.classList.toggle('hot', hot === b.id);
      paths[i].style.display = seen ? '' : 'none'; paths[i].setAttribute('d', `M${x.toFixed(1)} ${y.toFixed(1)}L${(lx - side * 34).toFixed(1)} ${ly.toFixed(1)}`); paths[i].classList.toggle('hot', hot === b.id);
    }
  }

  let clock = performance.now();
  function draw() {
    const now = performance.now(), dt = Math.min(0.05, (now - clock) / 1000); clock = now;
    for (const m of Object.values(set.glow)) m.blocks.forEach((b, i) => { const u = m.uniforms.uHot.value; u[i] += ((hot === b.id ? 1 : 0) - u[i]) * (1 - Math.exp(-14 * dt)); });
    const done = onStage((on) => {
      aim(dt, on); label(on);
      const exposure = renderer.toneMappingExposure; renderer.toneMappingExposure = 1.05;
      renderer.setRenderTarget(null); renderer.render(set.room, set.camera);
      renderer.toneMappingExposure = exposure;
      // they look at you, not at the empty air in front of the build's own camera
      app.humans?.setLook?.(on.o, spot.copy(set.camera.position).applyMatrix4(M2.copy(set.rig.matrix).invert()));
      return true;
    });
    if (!done) { renderer.setRenderTarget(null); renderer.render(set.room, set.camera); }
  }
  const outer = app.renderFrame;
  app.renderFrame = (picture = false) => { if (id == null || picture) outer(picture); else draw(); };
  app.frameHooks.push(() => { if (id == null) return; const o = who(); if (!isPerson(o)) { close(); return; } if (!app.actions.busy(o)) act(o, idle, { loop: true }); });

  /* ----------------------------------------------------------- sculpting */

  const patch = (o, more) => { o.userData.person = { ...o.userData.person, ...more }; };
  const shapeOf = (o) => ({ face: Array.from({ length: 13 }, (_, i) => personaOf(o).face?.[i] ?? 0.5), muscle: o.userData.person.muscle ?? 0.5 });
  function mould(o, block, from, outward, up) {
    const face = [...from.face], add = (i, v) => { face[i] = clamp(from.face[i] + v, 0, 1); };
    if (block === 'build') { patch(o, { muscle: clamp(from.muscle + (Math.abs(outward) > Math.abs(up) ? outward : up), 0, 1) }); return; }
    if (block === 'jaw') { add(0, outward); add(9, -up); }
    if (block === 'cheeks') { add(3, outward); add(7, up); }
    if (block === 'nose') { add(1, outward); add(6, up); }
    if (block === 'brow') { add(5, outward); add(4, up); add(2, up); }
    patch(o, { persona: { ...personaOf(o), face } });
  }
  function blockAt(e) {
    const r = ui.getBoundingClientRect(), p = new THREE.Vector2((e.clientX - r.left) / r.width * 2 - 1, 1 - (e.clientY - r.top) / r.height * 2);
    return onStage(({ live, actor }) => {
      ray.setFromCamera(p, set.camera);
      const hits = []; THREE.Mesh.prototype.raycast.call(live.head, ray, hits); hits.sort((a, b) => a.distance - b.distance);
      const h = hits[0];
      if (h) { actor.head.worldToLocal(spot.copy(h.point)); spot.y -= HEAD().y; spot.divideScalar(HEAD().r); if (spot.z < 0.12) return null; return BLOCKS.filter((b) => !b.body).map((b) => [reach(b, spot.x, spot.y), b]).filter(([k]) => k < 0.12).sort((a, b) => a[0] - b[0])[0]?.[1].id ?? null; }
      // the chest: a flat target just in front of it
      const rest = window.TechSparxHumans.parts.REST[1], near = ray.ray.clone().applyMatrix4(M2.copy(live.bones[1].matrixWorld).invert()), t = (0.12 - near.origin.z) / near.direction.z, at = near.at(t, V3()), b = BLOCKS.at(-1);
      return t > 0 && near.direction.z < 0 && reach(b, at.x + rest[0], at.y + rest[1]) < 0.05 ? b.id : null;
    }) ?? null;
  }
  // The solid copy again after a change of shape, with the feet left where they stood.
  function remake(o, person) {
    const feet = app.worldBox(o).min.y; app.sit.rebuild(o, person);
    o.position.y += feet - app.worldBox(o).min.y; o.updateMatrixWorld(true);
  }
  let due = 0;
  const press = (e, block) => {
    if (e.button || drag) return;
    const o = who(); if (!o) return;
    const mid = ui.getBoundingClientRect().left + ui.clientWidth / 2;
    drag = { id: e.pointerId, block, x: e.clientX, y: e.clientY, moved: false, spin, from: shapeOf(o), out: e.clientX < mid ? -1 : 1, on: e.currentTarget };
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* the pointer has already gone */ }
    hot = block; pad.classList.toggle('held', true);
  };
  const move = (e) => {
    if (!drag) { if (e.currentTarget === pad && e.pointerType !== 'touch') { cancelAnimationFrame(due); due = requestAnimationFrame(() => { if (id == null || drag) return; hot = blockAt(e); pad.classList.toggle('over', !!hot); }); } return; }
    if (e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 4) return;
    if (!drag.moved) { drag.moved = true; if (drag.block) app.pushUndo(); }
    if (!drag.block) { spin = drag.spin + dx * 0.0085; return; }
    cancelAnimationFrame(due); const held = drag; due = requestAnimationFrame(() => { const o = who(); if (o) mould(o, held.block, held.from, (dx * held.out) / 200, -dy / 200); });
  };
  const release = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    if (drag.block && drag.moved) { dirty = true; app.revision++; } else if (!drag.moved) zoomTo = drag.block && drag.block !== 'build' ? 1 : 0;      // a tap on the face comes closer, a tap elsewhere steps back
    drag = null; hot = null; pad.classList.remove('held');
  };
  pad.addEventListener('pointerdown', (e) => { document.activeElement?.blur?.(); press(e, blockAt(e)); });
  for (const t of tags) {
    t.addEventListener('pointerdown', (e) => press(e, t.dataset.block));
    t.addEventListener('pointerenter', () => { if (!drag) hot = t.dataset.block; }); t.addEventListener('pointerleave', () => { if (!drag) hot = null; });
    t.addEventListener('focus', () => { if (!drag) hot = t.dataset.block; }); t.addEventListener('blur', () => { if (!drag) hot = null; });
    t.addEventListener('keydown', (e) => {
      const d = { ArrowLeft: [-0.05, 0], ArrowRight: [0.05, 0], ArrowUp: [0, 0.05], ArrowDown: [0, -0.05] }[e.key], o = who();
      if (!d || !o) return;
      e.preventDefault(); if (!e.repeat) app.pushUndo(); mould(o, t.dataset.block, shapeOf(o), ...d); dirty = true; app.revision++;
    });
  }
  for (const el of [pad, ...tags]) { el.addEventListener('pointermove', move); el.addEventListener('pointerup', release); el.addEventListener('pointercancel', release); }
  pad.addEventListener('pointerleave', () => { if (!drag) { hot = null; cancelAnimationFrame(due); } });
  ui.addEventListener('wheel', (e) => { e.preventDefault(); e.stopPropagation(); zoomTo = clamp(zoomTo - e.deltaY * 0.0012, 0, 1); }, { passive: false });

  /* ------------------------------------------------------------ swatches */

  function chosen() {
    const o = who(); if (!o) return;
    const p = o.userData.person; q('#wsName').textContent = personaOf(o).name;
    ui.querySelectorAll('[data-tone]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.tone === p.skin)));
    ui.querySelectorAll('[data-look]').forEach((b) => b.setAttribute('aria-pressed', String(Object.entries(LOOKS[+b.dataset.look][1]).every(([k, v]) => p[k] === v))));
  }
  q('.ws-swatches').addEventListener('click', (e) => {
    const b = e.target.closest('button'), o = who(); if (!b || !o) return;
    app.pushUndo(); const { paint: _, ...p } = o.userData.person;
    o.userData.person = { ...p, ...(b.dataset.tone ? { skin: b.dataset.tone } : LOOKS[+b.dataset.look][1]) };
    dirty = true; app.revision++; chosen();
  });

  /* -------------------------------------------------------- making someone */

  // Free places in an arc in front of someone, for the dummies.
  function places(o, n) {
    const ahead = V3(0, 0, 1).applyQuaternion(o.quaternion).setY(0); if (ahead.lengthSq() < 1e-4) ahead.set(0, 0, 1); ahead.normalize();
    const turn0 = Math.atan2(ahead.x, ahead.z), boxes = world.children.filter((x) => x !== o && !x.userData.ground && x.visible).map((x) => app.worldBox(x).expandByScalar(0.35)), out = [];
    for (let far = 2.6; far < 9 && out.length < n; far += 1.4) for (const k of [0, 1, -1, 2, -2]) {
      if (out.length >= n) break;
      const a = turn0 + (k * 1.35) / far, p = V3(o.position.x + Math.sin(a) * far, o.position.y, o.position.z + Math.cos(a) * far);
      if (!boxes.some((b) => p.x > b.min.x && p.x < b.max.x && p.z > b.min.z && p.z < b.max.z && b.max.y > p.y - 0.6) && !out.some((x) => x.distanceTo(p) < 1)) out.push(p);
    }
    return out;
  }
  async function create(text) {
    const o = who(), want = readPrompt(text);
    if (!o) return null;
    if (!want.understood && !want.dummiesOnly) { tell('Name a style, clothes, hair, build or something to hold. For example: tall boxer, red shorts, buzz cut.'); return null; }
    app.pushUndo();                                                                   // one Undo takes back all of it
    if (!want.dummiesOnly) {
      for (const x of world.children.filter((x) => x.userData.socket?.to === id)) app.removeObject(x);
      const type = ARCHETYPES[want.type], me = personaOf(o), was = o.userData.person, plain = { ...defaultPerson(want.kind), ...(want.kind === 'adult' ? LOOKS[Math.floor(Math.random() * LOOKS.length)][1] : {}), hair: ['short', 'curly', 'buzz', 'bob', 'ponytail'][Math.floor(Math.random() * 5)], skin: TONES[1 + Math.floor(Math.random() * 9)], muscle: 0.5 };
      const p = { ...plain, ...(type?.person ?? {}), kind: want.kind, pose: 'stand', detail: Math.max(1, was.detail ?? 0), ...(was.anim ? { anim: was.anim } : {}) };      // their moves and combo stay theirs
      if (want.kind !== 'adult') { const own = PEOPLE[want.kind].look; p.outfit = own.outfit; p.outer = own.outer; }
      if (want.build) { p.build = want.build; p.muscle = { athletic: 0.9, broad: 0.75, slim: 0.35, petite: 0.4, tall: 0.55 }[want.build]; }
      if (want.outfit) p.outfit = want.outfit;
      if (want.outfitColor) p[['jacket', 'suit', 'labcoat'].includes(p.outfit) ? 'outer' : 'shirt'] = want.outfitColor;
      if (want.outfit === 'suit' && want.outfitColor && !want.legsColor) p.pants = want.outfitColor;
      if (want.legs) p.legs = want.legs;
      if (want.legsColor) p.pants = want.legsColor;
      if (want.hair) p.hair = want.hair;
      if (want.hairColor) p.hairColor = want.hairColor;
      if (want.skin) p.skin = want.skin;
      const face = type ? [...type.face] : Array.from({ length: 13 }, (_, i) => (i === 8 ? 0.5 : +(0.3 + Math.random() * 0.4).toFixed(2)));
      for (const [i, v] of want.face) face[i] = v;
      const attacks = [...new Set([...want.attacks, ...(type?.attacks ?? ['ember', 'tide', 'quake'])])].slice(0, 3);
      remake(o, { ...p, persona: { ...me, ...(type ? { up: type.up } : {}), ...(want.name ? { name: want.name } : {}), face }, attacks: Object.fromEntries(attacks.map((k, i) => [i + 1, structuredClone(EFFECTS[k])])) });
      for (const g of want.gear) give(g, o, true);
    }
    // last time's dummies make way for the new ones
    for (const x of world.children.filter((x) => x.userData.target?.by === 'workshop')) app.removeObject(x);
    const made = want.dummies ? app.playKit.addDummies(places(o, want.dummies), o, makePerson) : [];
    dirty = false; stepBack ||= made.length > 0; app.revision++; app.select(null);
    act(o, victory); chosen();
    tell(`${want.dummiesOnly ? 'Done' : `${personaOf(o).name} is ready`}. ${made.length ? `${made.length} Training ${made.length === 1 ? 'Dummy is' : 'Dummies are'} in the world. Close this and press P to fight.` : 'No dummies this time.'}`);
    return { want, made };
  }
  let making = false;
  q('#wsPrompt').addEventListener('submit', async (e) => {
    e.preventDefault(); const text = q('#wsText').value.trim(); if (!text || making) return;
    making = true; tell('Making your character...');
    await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
    try { await create(text); } catch (error) { console.error(error); tell('That did not work. Try different words.'); } finally { making = false; }
  });

  /* -------------------------------------------------------------- export */

  let saving = false;
  q('#wsExport').addEventListener('click', async () => {
    const o = who(); if (!o || saving) return;
    saving = true; q('#wsExport').disabled = true; tell('Building your file...'); await new Promise((r) => setTimeout(r, 30));
    try {
      const out = await app.gamePack.glb({ all: false, only: o });
      app.saveFile(out.data, `${personaOf(o).name.replace(/[^\w-]+/g, '_') || 'character'}.glb`, 'model/gltf-binary');
      tell(`Saved. ${out.meshes} meshes, ${out.triangles.toLocaleString()} triangles, ${out.clips} animations, feet at 0.`);
    } catch (error) { console.error(error); tell(`The export did not work: ${error.message}`); } finally { saving = false; q('#wsExport').disabled = false; }
  });

  /* ------------------------------------------------------- coming and going */

  function open(o = isPerson(state.selected) ? state.selected : world.children.find(isPerson)) {
    if (id != null) return;
    if (state.busy || app.isBusy() || state.presenting || app.walking || app.openMap?.driving) { app.toast('Finish what you are doing first, then open the Workshop.'); return; }
    if (app.blueprint?.on) $('#blueprintBtn').click();
    if (!o) {
      app.pushUndo();
      const person = { ...window.TechSparxHumans.newcomer('adult'), detail: 1 };
      o = app.addObject(makePerson(person), 'Person', { person }); o.position.set(0, app.currentSize(o).y / 2, 0); o.updateMatrixWorld(true); app.revision++;
    }
    set ??= makeSet();
    app.closers.forEach((c) => { if (c !== close) c(); });                            // whatever panel was open is put away
    id = o.userData.id; yaw = spin = 0.32; zoom = zoomTo = 0; dirty = false; hot = null; clock = performance.now(); stepBack = false;
    app.select(null); app.npc?.stop?.(o);
    app.workshop.person = o;
    ui.hidden = false; document.body.classList.add('in-workshop'); button.classList.add('active'); button.setAttribute('aria-pressed', 'true');
    act(o, idle, { loop: true }); chosen(); tell(HELP);
  }
  function close() {
    if (id == null) return;
    const o = who(); id = null; drag = null; app.workshop.person = null;
    ui.hidden = true; document.body.classList.remove('in-workshop'); button.classList.remove('active'); button.setAttribute('aria-pressed', 'false');
    if (!o) return;
    app.actions.stop(o); app.humans?.setLook?.(o, null); app.npc?.settle?.(o);
    if (dirty) remake(o, o.userData.person);                                          // the solid copy, for cutting and printing, catches up with the sculpting
    app.select(o);
    if (stepBack) {                                                                   // step back far enough to see the new dummies as well
      const ahead = V3(0, 0, 1).applyQuaternion(o.quaternion).setY(0).normalize(), side = V3(ahead.z, 0, -ahead.x);
      app.controls.target.copy(o.position).addScaledVector(ahead, 1.4); app.camera.position.copy(app.controls.target).addScaledVector(side, 6.5).addScaledVector(ahead, -2.5).add(V3(0, 2.1, 0)); app.controls.update();
    }
  }
  q('#wsClose').addEventListener('click', close); app.closers.push(close);
  // while it is open the keys belong to it, apart from Undo, Redo and Tab
  window.addEventListener('keydown', (e) => {
    if (id == null || e.key === 'Tab' || ((e.ctrlKey || e.metaKey) && /^[zy]$/i.test(e.key))) return;
    if (e.key === 'Escape') { e.stopImmediatePropagation(); if (e.target === q('#wsText') && q('#wsText').value) q('#wsText').value = ''; else close(); return; }
    if (!ui.contains(e.target)) e.stopImmediatePropagation();
  }, true);
  ui.addEventListener('keydown', (e) => { if (!(e.ctrlKey || e.metaKey)) e.stopPropagation(); });

  const button = Object.assign(document.createElement('button'), { type: 'button', id: 'workshopBtn', textContent: 'Workshop' });
  button.dataset.tip = 'Sculpt, dress and describe a character on a lit pedestal, then export it.'; button.setAttribute('aria-pressed', 'false');
  button.addEventListener('click', () => (id == null ? open() : close()));
  $('#viewSwitch .duo').append(button);
  const enter = Object.assign(document.createElement('button'), { type: 'button', className: 'btn wide accent', innerHTML: '<span>Open in Workshop</span>' });
  enter.addEventListener('click', () => open(state.selected)); $('#personBox h3').after(enter);
  app.refreshHooks.push(() => { if (id != null) chosen(); });

  app.workshop = { open, close, create, person: null, blockAt, get on() { return id != null; }, get set() { return set; }, zoom(v) { zoomTo = clamp(v, 0, 1); } };
  app.commands?.push({ name: 'Workshop: sculpt and dress a character', run: () => open() });
}
