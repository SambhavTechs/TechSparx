// Five places to start from. Each one is a whole scene you can press Play Game in at once, and change afterwards.

import * as THREE from 'three';
import { ROADS } from './own-world.js';
import { fbm, ridge, smooth, lerp } from './open-world.js';
import { makePerson } from './people.js';
import { again } from './human-cast.js';

export const WORLDS = [
  { id: 'metropolis', name: 'Spline Metropolis', tip: 'A winding highway, towers, ziplines from roof to roof, traffic. Drag the white handles to move the road.', look: 'linear-gradient(#4a8ad8 0 38%, #c9dff0 62%, #59616c 63%)', art: '<path d="M8 62V30h12v32M24 62V16h14v46M42 62V24h10v38M78 62V12h16v50M98 62V28h12v34" fill="#27374d"/><path d="M0 78C30 60 52 84 74 70s30-8 46-4" stroke="#2b2f36" stroke-width="11"/><path d="M0 78C30 60 52 84 74 70s30-8 46-4" stroke="#ffd35a" stroke-width="1" stroke-dasharray="5 4"/><g fill="#fff"><circle cx="28" cy="69" r="3.4"/><circle cx="72" cy="71" r="3.4"/><circle cx="106" cy="65" r="3.4"/></g>' },
  { id: 'portrait', name: 'Cinematic Portrait Studio', tip: 'One real person, an 85 mm lens and three lights.', look: 'radial-gradient(circle at 36% 38%, #7a5a48, #191317 72%)', art: '<path d="M60 20c10 0 16 8 15 19s-7 19-15 19-14-8-15-19 5-19 15-19zM34 90c2-20 14-28 26-28s24 8 26 28" fill="#c99072"/><path d="M12 14l16 8-6 8zM106 24l-14 8 6 8z" fill="#ffe2b0"/>' },
  { id: 'highlands', name: 'Misty Highlands', tip: 'Rocky mountains, low clouds, a river and an off-road car.', look: 'linear-gradient(#8d9ca8, #c6ced2 58%, #66705d 59%)', art: '<path d="M0 60 26 22 44 48 66 12 96 54 120 34V90H0z" fill="#5b6864"/><path d="M58 24 66 12l9 13-6 3z" fill="#eef2f4"/><path d="M50 90c14-10-6-16 10-26" stroke="#9fc4d2" stroke-width="7"/><path d="M0 44c30-8 60 8 120-4" stroke="#fff" stroke-width="9" opacity=".45"/>' },
  { id: 'neon', name: 'Neon Rain Street', tip: 'Wet asphalt, glowing signs, rain and a crowd.', look: 'linear-gradient(#0a0618, #4a1a66 60%, #0c0918 61%)', art: '<path d="M4 58V14h20v44M30 58V24h14v34M76 58V18h18v40M98 58V8h18v50" fill="#140d28"/><path d="M10 20v22M36 30v18M82 24v22M106 14v28" stroke="#ff2ea0" stroke-width="3"/><path d="M18 22v14M88 28v14M112 18v18" stroke="#22e0ff" stroke-width="3"/><path d="M10 64v18M82 64v20" stroke="#ff2ea0" stroke-width="3" opacity=".5"/><path d="M36 64v14M106 64v20" stroke="#22e0ff" stroke-width="3" opacity=".5"/>' },
  { id: 'blank', name: 'Blank Creator Grid', tip: 'An empty floor. Your last build comes back with Undo.', look: 'linear-gradient(#39455f, #1a2234)', art: '<path d="M60 40 6 84M60 40l54 44M60 40 40 88M60 40l20 48M60 40v50M16 60h88M4 74h112M28 50h64" stroke="#8fa4cc" stroke-width="1"/>' },
];

export async function openWorld(app, id, shell) {
  const { camera, controls, world } = app, look = (p, t, fov = null) => { camera.position.set(...p); controls.target.set(...t); if (fov) { camera.fov = fov; camera.updateProjectionMatrix(); } controls.update(); };
  const own = app.ownWorld, start = (at, face) => { app.game.start = at; app.game.face = face; };
  if (app.walking) app.unpossess(); app.select(null);
  if (id === 'metropolis') {
    if (!await own.load({ mood: 'day', points: ROADS.winding, density: 0.95, traffic: 0.9, people: 0.8, parkour: true, seed: 11, ramps: [[6, 22, 0]], cars: [[-9, 14, 0.3, 4], [15, -12, 2.4, 0]] })) return;
    start([0, 4], Math.PI); shell.mode('world'); look([-150, 88, 236], [10, 14, 20], 42); app.setTool('road');
  }
  if (id === 'highlands') {
    // a valley with a river down the middle, rising into rock on both sides
    const river = (z) => Math.sin(z / 95) * 46 + Math.sin(z / 41 + 1) * 13 - 62;
    const shape = (x, z) => {
      const d = Math.abs(x - river(z)), bank = smooth(9, 34, d), up = smooth(60, 230, d) * (0.35 + 0.65 * smooth(24, 70, Math.hypot(x, z)));
      return lerp(-6.5, 1.2 + (fbm(x / 34, z / 34, 3) - 0.5) * 5 * smooth(20, 46, Math.hypot(x, z)), bank) + up * (6 + 52 * ridge(x / 170 + 3, z / 170 + 8, 5));
    };
    if (!await own.load({ mood: 'misty', points: [[-260, 9, 190], [-150, 6, 96], [-60, 4.6, 60], [34, 2.5, 46], [96, 6, -30], [70, 12, -140], [130, 24, -250]], density: 0, traffic: 0, people: 0, seed: 5, cars: [[11, 9, 0.6, 2]], shape })) return;
    start([4, 4], Math.PI * 0.75); shell.mode('world'); look([46, 15, 62], [-18, 7, -14], 45); app.setTool('move');
  }
  if (id === 'neon') {
    const crowd = []; for (let i = 0; i < 24; i++) crowd.push([-44 + (i % 12) * 8 + Math.sin(i * 9) * 2, i < 12 ? 33.5 : 55.5 + Math.sin(i * 5)]);
    if (!await own.load({ mood: 'neon', points: ROADS.street, density: 1, traffic: 0.7, people: 1, seed: 23, crowd, cars: [[4, 16, 0.2, 4]] })) return;
    start([0, 20], Math.PI); shell.mode('world'); look([-30, 3.4, 42], [30, 8, 44], 46); app.setTool('move');
  }
  if (id === 'portrait') {
    if (app.scapes.current !== 'studio') await app.scapes.choose('studio');
    let who = world.children.find((o) => o.userData.person && !o.userData.target && o.visible);
    if (!who) { if (!await again()) { app.toast('The people could not be loaded. Check your connection and try again.'); return; } const p = window.TechSparxHumans.newcomer('layla'); who = app.spawn(makePerson(p), 'Layla', { person: p }); }
    shell.mode('studio'); app.look.prefs.rig = 'dramatic'; app.look.applyRig(); app.select(who); shell.tab('actor'); app.setTool('move');
    const box = app.worldBox(who), size = box.getSize(new THREE.Vector3()), k = size.y, eye = [who.position.x, box.max.y - k * 0.085, who.position.z], f = new THREE.Vector3(0.32, 0.03, 1).normalize().applyQuaternion(who.quaternion);
    const away = (k * 0.2) / Math.tan(THREE.MathUtils.degToRad(16 / 2)); start(null, null); look([eye[0] + f.x * away, eye[1] + f.y * away, eye[2] + f.z * away], eye, 16); shell.lens(85);
  }
  if (id === 'blank') {
    if (app.scapes.current !== 'studio') await app.scapes.choose('studio');
    if (world.children.length) { app.pushUndo(); app.clearWorld(); app.toast('All clear. Undo brings your last build back.'); }
    start(null, null); shell.mode('studio'); shell.lens(0); document.querySelector('[data-view="home"]')?.click();
  }
}
