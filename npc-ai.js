// People with a mind of their own.
//
// Every person in the scene has four drives that rise and fall over time: Energy, Curiosity,
// Social and Tinker. When one gets strong enough they act on it: a tired person finds a chair,
// sofa or bench and sits down; a curious one walks over to look at a model; a tinkerer goes to
// inspect circuits and electronics; a sociable one goes to chat with someone. Otherwise they
// wander. They find their way on a grid of the floor that walls, furniture and models block and
// doors let through, so they never walk through walls.
//
// Pick a person to see their Mind & Mood card: their drives, how they feel, and a choice of
// Free Roam, Tinker, Socialize, Guard (patrol near home) or Follow Me. Pause, 1x and 3x set
// the speed for everyone. A person posed by hand, or seated by you, stays where they are; while
// a project is shared live, everyone pauses so all copies of the scene stay the same.

import * as THREE from 'three';

const MODES = { roam: 'Free Roam', tinker: 'Tinker', social: 'Socialize', guard: 'Guard', follow: 'Follow Me' };
const DRIVES = [['energy', 'Energy'], ['curiosity', 'Curiosity'], ['social', 'Social'], ['tinker', 'Tinker']];
const GADGETS = /led|battery|motor|circuit|arduino|board|robot|sensor|switch|servo|computer|laptop|phone|tv|screen|monitor|speaker|radio|drone|console|keyboard|electronic/i;
const CELL = 0.25;
const STEPS = 24;            // body poses per stride: enough for a smooth walk, few enough to keep
const UP = new THREE.Vector3(0, 1, 0);
const clamp = THREE.MathUtils.clamp;
const rand = (a, b) => a + Math.random() * (b - a);

// Arms and legs for each moment of a stride, and a few standing gestures.
function walkRig(ph, r = { legR: [[0.04, -1, 0], [0, -1, 0]], legL: [[0.04, -1, 0], [0, -1, 0]], armR: [[0.14, -1, 0], [0.06, -1, 0]], armL: [[0.14, -1, 0], [0.06, -1, 0]], spine: [0.05, 0, 0], head: [0, 0] }) {
  const s = Math.sin(ph), c = Math.cos(ph);
  const swing = 0.5 * s;
  r.legR[0][2] = swing; r.legR[1][2] = swing - 0.6 * Math.max(0, c);
  r.legL[0][2] = -swing; r.legL[1][2] = -swing - 0.6 * Math.max(0, -c);
  r.armR[0][2] = -0.42 * s; r.armR[1][2] = -0.42 * s + 0.32;
  r.armL[0][2] = 0.42 * s; r.armL[1][2] = 0.42 * s + 0.32;
  r.spine[1] = 0.07 * s; r.head[1] = -0.04 * s;
  return r;
}
const WALK = [];      // the names of the moments of a stride
const STAND = { legR: [[0.04, -1, 0], [0.04, -1, 0]], legL: [[0.04, -1, 0], [0.04, -1, 0]] };
const GESTURES = {
  inspect: { ...STAND, armR: [[0.2, -0.6, 0.8], [0.05, -0.35, 1]], armL: [[0.16, -1, 0.1], [0.08, -1, 0.3]], spine: [0.32, 0, 0], head: [0.38, 0] },
  guard: { ...STAND, armR: [[0.25, -1, -0.35], [-0.7, -0.2, -0.5]], armL: [[0.25, -1, -0.35], [-0.7, -0.2, -0.5]], spine: [-0.04, 0, 0], head: [0, 0] },
  talk0: { ...STAND, armR: [[0.14, -1, 0.15], [0.05, -0.2, 1]], armL: [[0.16, -1, 0], [0.08, -1, 0.06]], spine: [0.04, 0, 0], head: [0.05, 0] },
  talk1: { ...STAND, armR: [[0.2, -1, 0.2], [0.35, -0.1, 0.95]], armL: [[0.2, -1, 0.2], [0.35, -0.1, 0.95]], spine: [0.02, 0, 0], head: [-0.04, 0] },
  listen: { ...STAND, armR: [[0.16, -1, 0], [0.08, -1, 0.06]], armL: [[0.16, -1, 0], [0.08, -1, 0.06]], spine: [0, 0, 0.03], head: [0.08, 0] },
};

export function initNpcAI(app) {
  const { $, state, world, camera, controls } = app;
  const isPerson = (o) => !!o?.userData.person && !o.userData.target;      // training dummies stay put
  const savedSpeed = localStorage.getItem('techsparxSimSpeed');
  let speed = savedSpeed !== null && [0, 1, 3].includes(+savedSpeed) ? +savedSpeed : 1;
  const brains = new Map();

  /* ------------------------------------------------------------ the nav grid */

  const N = Math.round(app.FLOOR_SIZE / CELL);
  const half = app.FLOOR_SIZE / 2;
  const grids = new Map();               // floor level (cm, rounded) -> { blocked, revision }
  const cellOf = (x, z) => [clamp(Math.floor((x + half) / CELL), 0, N - 1), clamp(Math.floor((z + half) / CELL), 0, N - 1)];
  const centerOf = (i, j) => new THREE.Vector3(-half + (i + 0.5) * CELL, 0, -half + (j + 0.5) * CELL);

  function gridAt(level) {
    const key = Math.round(level * 10);
    let g = grids.get(key);
    if (g && g.revision === app.revision) return g;
    const blocked = new Uint8Array(N * N);
    const local = new THREE.Vector3(), p = new THREE.Vector3(), inv = new THREE.Matrix4();
    const doors = [];
    const rasterize = (obj, wb, test) => {
      const [i0, j0] = cellOf(wb.min.x - 0.3, wb.min.z - 0.3), [i1, j1] = cellOf(wb.max.x + 0.3, wb.max.z + 0.3);
      inv.copy(obj.matrixWorld).invert();
      if (!obj.geometry.boundingBox) obj.geometry.computeBoundingBox();
      const box = obj.geometry.boundingBox;
      const y = (Math.max(wb.min.y, level + 0.15) + Math.min(wb.max.y, level + 1.6)) / 2;
      for (let i = i0; i <= i1; i++) {
        for (let j = j0; j <= j1; j++) {
          p.copy(centerOf(i, j)).setY(y);
          local.copy(p).applyMatrix4(inv);
          test(i, j, local, box);
        }
      }
    };
    for (const obj of world.children) {
      if (isPerson(obj) || obj.userData.hole || !obj.visible) continue;
      const wb = app.worldBox(obj);
      if (obj.userData.fixture?.type === 'door') { doors.push([obj, wb]); continue; }
      if (wb.max.y < level + 0.15 || wb.min.y > level + 1.6) continue;      // under foot, or overhead
      const s = obj.scale;
      const solids = app.living?.solidsOf(obj);
      if (solids) {                                                       // a building: only its walls and furniture block, not its whole outline
        for (const b of solids) {
          const sb = new THREE.Box3(new THREE.Vector3(b[0], b[1], b[2]), new THREE.Vector3(b[3], b[4], b[5])).applyMatrix4(obj.matrixWorld);
          if (sb.max.y < level + 0.15 || sb.min.y > level + 1.6) continue;
          const ax = 0.22 / Math.abs(s.x || 1), az = 0.22 / Math.abs(s.z || 1);
          rasterize(obj, sb, (i, j, l) => { if (l.x > b[0] - ax && l.x < b[3] + ax && l.z > b[2] - az && l.z < b[5] + az) blocked[i * N + j] = 1; });
        }
        continue;
      }
      const mx = 0.22 / Math.abs(s.x || 1), my = 0.22 / Math.abs(s.y || 1), mz = 0.22 / Math.abs(s.z || 1);
      rasterize(obj, wb, (i, j, l, box) => {
        if (l.x > box.min.x - mx && l.x < box.max.x + mx && l.y > box.min.y - my && l.y < box.max.y + my && l.z > box.min.z - mz && l.z < box.max.z + mz) blocked[i * N + j] = 1;
      });
    }
    // doorways: open the cells through the door, a little narrower than the door itself
    for (const [obj, wb] of doors) {
      const s = obj.scale;
      const shrink = 0.12 / Math.abs(s.x || 1), deep = 0.45 / Math.abs(s.z || 1);
      rasterize(obj, wb, (i, j, l, box) => {
        if (l.x > box.min.x + shrink && l.x < box.max.x - shrink && l.z > box.min.z - deep && l.z < box.max.z + deep) blocked[i * N + j] = 0;
      });
    }
    g = { blocked, revision: app.revision };
    grids.set(key, g);
    if (grids.size > 6) grids.delete(grids.keys().next().value);
    return g;
  }

  const free = (g, i, j) => i >= 0 && j >= 0 && i < N && j < N && !g.blocked[i * N + j];

  function nearestFree(g, i, j, reach = 12) {
    if (free(g, i, j)) return [i, j];
    for (let r = 1; r <= reach; r++) {
      let best = null, bd = Infinity;
      for (let a = -r; a <= r; a++) {
        for (const [x, y] of [[i + a, j - r], [i + a, j + r], [i - r, j + a], [i + r, j + a]]) {
          const d = (x - i) ** 2 + (y - j) ** 2;
          if (free(g, x, y) && d < bd) { bd = d; best = [x, y]; }
        }
      }
      if (best) return best;
    }
    return null;
  }

  // A* over the grid, eight ways, never cutting a blocked corner.
  function findPath(g, from, to) {
    const s = nearestFree(g, ...cellOf(from.x, from.z)), t = nearestFree(g, ...cellOf(to.x, to.z));
    if (!s || !t) return null;
    const start = s[0] * N + s[1], goal = t[0] * N + t[1];
    const gScore = new Float32Array(N * N).fill(Infinity), came = new Int32Array(N * N).fill(-1);
    const heap = [];
    const push = (node, f) => {
      heap.push([f, node]);
      let k = heap.length - 1;
      while (k > 0) { const up = (k - 1) >> 1; if (heap[up][0] <= heap[k][0]) break; [heap[up], heap[k]] = [heap[k], heap[up]]; k = up; }
    };
    const pop = () => {
      const top = heap[0], last = heap.pop();
      if (heap.length) {
        heap[0] = last;
        let k = 0;
        for (;;) {
          const l = 2 * k + 1, r = l + 1;
          let m = k;
          if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
          if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
          if (m === k) break;
          [heap[m], heap[k]] = [heap[k], heap[m]];
          k = m;
        }
      }
      return top[1];
    };
    const h = (n) => Math.hypot((n / N | 0) - t[0], (n % N) - t[1]);
    gScore[start] = 0;
    push(start, h(start));
    let expanded = 0;
    while (heap.length && expanded++ < 12000) {
      const n = pop();
      if (n === goal) break;
      const i = n / N | 0, j = n % N;
      for (let di = -1; di <= 1; di++) {
        for (let dj = -1; dj <= 1; dj++) {
          if (!di && !dj) continue;
          const a = i + di, b = j + dj;
          if (!free(g, a, b)) continue;
          if (di && dj && (!free(g, i + di, j) || !free(g, i, j + dj))) continue;
          const m = a * N + b, cost = gScore[n] + (di && dj ? 1.4142 : 1);
          if (cost < gScore[m]) { gScore[m] = cost; came[m] = n; push(m, cost + h(m)); }
        }
      }
    }
    if (came[goal] === -1 && goal !== start) return null;
    const cells = [];
    for (let n = goal; n !== -1; n = came[n]) cells.push(n);
    cells.reverse();
    // pull the string tight: skip any corner that can be seen past
    const points = cells.map((n) => centerOf(n / N | 0, n % N));
    const out = [points[0]];
    let k = 0;
    while (k < points.length - 1) {
      let far = k + 1;
      for (let m = points.length - 1; m > k + 1; m--) if (clear(g, points[k], points[m])) { far = m; break; }
      out.push(points[far]);
      k = far;
    }
    out.shift();
    if (out.length) out[out.length - 1] = to.clone();
    return out;
  }

  function clear(g, a, b) {
    const steps = Math.ceil(a.distanceTo(b) / (CELL * 0.5));
    for (let k = 1; k < steps; k++) {
      const x = a.x + ((b.x - a.x) * k) / steps, z = a.z + ((b.z - a.z) * k) / steps;
      if (!free(g, ...cellOf(x, z))) return false;
    }
    return true;
  }

  /* ---------------------------------------------------------------- brains */

  function brainOf(obj) {
    let b = brains.get(obj);
    if (!b) {
      b = {
        drives: { energy: rand(0.6, 1), curiosity: rand(0.2, 0.6), social: rand(0.2, 0.6), tinker: rand(0.1, 0.5) },
        mode: MODES[obj.userData.mind?.mode] ? obj.userData.mind.mode : 'roam',
        task: null, wait: rand(1, 4), phase: Math.random() * 6, home: obj.position.clone(), thought: 'Looking around',
        satByAI: !!obj.userData.mind?.resting,          // sat down on their own (kept in the project)
      };
      brains.set(obj, b);
    }
    return b;
  }

  const heightOf = (obj) => Math.max(0.3, app.currentSize(obj).y);
  const yawOf = (obj) => new THREE.Euler().setFromQuaternion(obj.quaternion, 'YXZ').y;
  // The floor level under a person (their lowest point). Turning about the up axis and walking
  // do not change it, so it is only measured again when the person is lifted, resized or rebuilt.
  const levels = new WeakMap();
  const levelOf = (obj) => {
    const c = levels.get(obj);
    if (c && c.y === obj.position.y && c.s === obj.scale.y && c.g === obj.geometry.uuid) return c.v;
    const v = app.worldBox(obj).min.y;
    levels.set(obj, { y: obj.position.y, s: obj.scale.y, g: obj.geometry.uuid, v });
    return v;
  };
  const headOf = (obj) => obj.position.clone().setY(levelOf(obj) + heightOf(obj) * 0.92);

  // Who can act on their own right now, and why not if they cannot.
  function blockedReason(obj) {
    const p = obj.userData.person;
    if (app.possessed === obj) return 'You are playing as them.';
    if (app.workshop?.person === obj) return 'In the Workshop.';
    if (app.animator?.person === obj) return 'In the Animate screen.';
    if (obj.userData.hole) return 'A hole shape does not move.';
    if (p.rig && !p.seat) return 'Posed by hand, so they hold still.';
    if ((p.pose ?? 'stand') !== 'stand' && !p.seat) return 'Holding the pose you gave them. Choose Standing to set them free.';
    if (p.seat && !brains.get(obj)?.satByAI) return 'Seated by you, so they stay put.';
    if (Math.abs(obj.quaternion.x) > 0.05 || Math.abs(obj.quaternion.z) > 0.05) return 'Tipped over, so they hold still.';
    const support = app.byId(obj.userData.supportId);
    if (support && !p.seat && !(support.userData.kind === 'panel' && app.currentSize(support).y < 0.6)) return 'Standing on something, so they stay there.';
    return null;
  }

  function globalPause() {
    if (speed === 0) return 'Paused';
    if (app.collab?.connected?.() && app.collab.room?.()) return 'Paused while the project is shared live';
    const gesture = app.gestureType?.();
    if (app.editMode?.active || state.busy || (gesture && gesture !== 'view')) return 'Paused while you edit';
    return null;
  }

  const drive = (obj, rig, key, bob = 0) => app.sit.drives.set(obj, { rig, key, bob });
  const release = (obj) => app.sit.drives.delete(obj);

  function endTask(obj, b, wait = rand(1.5, 4)) {
    if (b.task?.partner) {
      const other = brains.get(b.task.partner);
      if (other?.task?.partner === obj) { app.humans?.setTalking(b.task.partner, false); app.humans?.setLook(b.task.partner, null); other.task = null; other.wait = rand(2, 5); release(b.task.partner); }
    }
    b.task = null;
    b.wait = wait;
    app.humans?.setTalking(obj, false);
    app.humans?.setLook(obj, null);
    app.humans?.setMood(obj, null);
    release(obj);
  }

  function goTo(obj, b, point, then, thought) {
    const g = gridAt(levelOf(obj));
    const path = findPath(g, obj.position, point);
    if (!path || !path.length) return false;
    if (obj.userData.supportId && !obj.userData.person.seat) app.attach(obj, null);
    b.task = { type: 'walk', path, then, stuck: 0, repath: 0 };
    b.thought = thought;
    return true;
  }

  // A free spot next to something, nearest to the person.
  function spotBeside(obj, target) {
    const g = gridAt(levelOf(obj));
    const wb = app.worldBox(target);
    const c = wb.getCenter(new THREE.Vector3());
    const reach = Math.max(wb.max.x - wb.min.x, wb.max.z - wb.min.z) / 2 + 0.45;
    let best = null, bd = Infinity;
    for (let a = 0; a < 16; a++) {
      const ang = (a / 16) * Math.PI * 2;
      for (const extra of [0, 0.25, 0.5]) {
        const p = c.clone().add(new THREE.Vector3(Math.cos(ang), 0, Math.sin(ang)).multiplyScalar(reach + extra));
        if (!free(g, ...cellOf(p.x, p.z)) || Math.abs(p.x) > half || Math.abs(p.z) > half) continue;
        const d = p.distanceTo(obj.position);
        if (d < bd) { bd = d; best = p; }
      }
    }
    return best ? best.setY(obj.position.y) : null;
  }

  const others = (obj) => world.children.filter((o) => o !== obj && o.visible && !o.userData.hole && !isPerson(o));
  const seatTaken = (seat) => world.children.some((o) => isPerson(o) && o.userData.supportId === seat.userData.id);

  function decide(obj, b) {
    const d = b.drives, h = heightOf(obj);
    if (b.mode === 'follow') return follow(obj, b);
    if (b.mode === 'guard') {
      const p = b.home.clone().add(new THREE.Vector3(rand(-1, 1), 0, rand(-1, 1)).normalize().multiplyScalar(rand(0.5, 2) * h));
      if (goTo(obj, b, p, 'guard', 'On patrol')) return;
      b.task = { type: 'pose', key: 'guard', time: rand(3, 6), mood: 'focused' };
      b.thought = 'Keeping watch';
      return;
    }
    if (d.energy < 0.3) {
      const seats = others(obj).filter((o) => app.sit.isSeat(o) && !seatTaken(o));
      seats.sort((x, y) => x.position.distanceTo(obj.position) - y.position.distanceTo(obj.position));
      for (const seat of seats.slice(0, 3)) {
        const spot = spotBeside(obj, seat);
        if (spot && goTo(obj, b, spot, { type: 'sit', seat }, `Tired: going to sit on the ${seat.userData.name}`)) return;
      }
    }
    if (b.mode === 'social' || d.social > 0.7) {
      const mates = [...brains.entries()].filter(([o, ob]) => o !== obj && world.children.includes(o) && !blockedReason(o) && !o.userData.person.seat
        && (!ob.task || ob.task.type === 'walk' && !ob.task.then) && ['roam', 'social', 'tinker'].includes(ob.mode));
      mates.sort((x, y) => x[0].position.distanceTo(obj.position) - y[0].position.distanceTo(obj.position));
      const mate = app.society ? app.society.mate(obj, mates.map((m) => m[0])) : mates[0]?.[0];       // friends first, never someone they avoid
      if (mate) {
        const dir = obj.position.clone().sub(mate.position).setY(0);
        if (dir.lengthSq() < 1e-6) dir.set(1, 0, 0);
        const spot = mate.position.clone().addScaledVector(dir.normalize(), 0.75 * h);
        if (goTo(obj, b, spot, { type: 'talk', partner: mate }, `Going to chat with ${mate.userData.name}`)) {
          const mb = brainOf(mate);
          release(mate);
          mb.task = { type: 'await', partner: obj, time: 25 };
          mb.thought = `Waiting for ${obj.userData.name}`;
          return;
        }
      }
    }
    const things = others(obj).filter((o) => !o.userData.fixture && !(o.userData.living && o.userData.living.role !== 'furniture') && !o.userData.archBuilding && o.userData.kind !== 'wall' && o.userData.kind !== 'panel' && app.currentSize(o).y < 2.5 * h);
    const gadgets = things.filter((o) => o.userData.part || GADGETS.test(o.userData.name ?? ''));
    const pickNear = (list) => list.sort(() => Math.random() - 0.5).slice(0, 4).sort((x, y) => x.position.distanceTo(obj.position) - y.position.distanceTo(obj.position))[0];
    for (const [want, list, mood, label] of [
      [b.mode === 'tinker' || d.tinker > 0.75, gadgets, 'focused', 'Tinkering with'],
      [b.mode === 'tinker' || d.curiosity > 0.6, things, 'curious', 'Curious about'],
    ]) {
      if (!want || !list.length) continue;
      const target = pickNear(list);
      const spot = spotBeside(obj, target);
      if (spot && goTo(obj, b, spot, { type: 'inspect', target, mood }, `${label} the ${target.userData.name}`)) return;
    }
    // wander somewhere reachable nearby
    for (let tries = 0; tries < 6; tries++) {
      const p = obj.position.clone().add(new THREE.Vector3(rand(-1, 1), 0, rand(-1, 1)).multiplyScalar(4 * h));
      p.x = clamp(p.x, -half + 0.5, half - 0.5);
      p.z = clamp(p.z, -half + 0.5, half - 0.5);
      if (goTo(obj, b, p, null, 'Wandering about')) return;
    }
    b.wait = rand(2, 4);
  }

  function follow(obj, b) {
    // you are where the camera is: walk toward it (inside the floor) and stop a step away
    const goal = camera.position.clone().setY(obj.position.y);
    goal.x = clamp(goal.x, -half + 0.4, half - 0.4);
    goal.z = clamp(goal.z, -half + 0.4, half - 0.4);
    const h = heightOf(obj);
    b.thought = 'Following you';
    app.humans?.setLook(obj, camera.position);
    if (goal.distanceTo(obj.position) < 1.6 * h) { b.wait = 0.8; return; }
    const spot = goal.addScaledVector(obj.position.clone().sub(goal).setY(0).normalize(), 1.1 * h);
    if (!goTo(obj, b, spot, 'follow', 'Following you')) b.wait = 1.5;
  }

  function face(obj, point, dt, rate = 6) {
    const dx = point.x - obj.position.x, dz = point.z - obj.position.z;
    if (dx * dx + dz * dz < 1e-6) return true;
    const want = Math.atan2(dx, dz);
    let yaw = yawOf(obj), diff = want - yaw;
    diff = Math.atan2(Math.sin(diff), Math.cos(diff));
    yaw += clamp(diff * (1 - Math.exp(-7 * dt)), -rate * dt, rate * dt);      // quick at first, then settling
    app.setRotation(obj, new THREE.Quaternion().setFromAxisAngle(UP, yaw));
    return Math.abs(diff) < 0.08;
  }

  /* ------------------------------------------------------------ each frame */

  function step(obj, b, dt) {
    const d = b.drives, t = b.task, h = heightOf(obj);
    const seated = !!obj.userData.person.seat;
    d.energy = clamp(d.energy + dt * (seated ? 0.045 : t?.type === 'walk' ? -0.012 : -0.003), 0, 1);
    d.curiosity = clamp(d.curiosity + dt * (t?.type === 'inspect' ? -0.09 : 0.008), 0, 1);
    d.social = clamp(d.social + dt * (t?.type === 'talk' ? -0.08 : 0.007), 0, 1);
    d.tinker = clamp(d.tinker + dt * (t?.type === 'inspect' && t.gadget ? -0.1 : b.mode === 'tinker' ? 0.012 : 0.005), 0, 1);

    app.society?.live(obj, b, dt);
    if (seated) {
      b.thought = 'Resting';
      app.humans?.setMood(obj, d.energy < 0.4 ? 'tired' : null);
      if (d.energy > 0.88 && b.satByAI) {
        app.sit.standUp(obj);
        b.satByAI = false;
        obj.userData.mind = { ...obj.userData.mind, resting: false };
        b.wait = rand(1, 2);
      }
      return;
    }
    if (!t) {
      closeBehind(obj, b, h);
      app.humans?.setMood(obj, d.energy < 0.25 ? 'tired' : b.mode === 'guard' ? 'focused' : null);
      b.wait -= dt;
      if (b.wait <= 0) decide(obj, b);
      return;
    }

    if (t.type === 'walk') {
      const target = t.path[0];
      const flat = target.clone().setY(obj.position.y);
      const dist = flat.distanceTo(obj.position);
      // slow down to turn, and to stop
      const off = Math.atan2(flat.x - obj.position.x, flat.z - obj.position.z) - yawOf(obj), away2 = Math.abs(Math.atan2(Math.sin(off), Math.cos(off)));
      const full = (t.then === 'follow' ? 1.05 : 0.72 * (app.society?.pace(obj) ?? 1)) * (t.hurry ?? 1) * h * clamp(1.15 - away2 / 1.5, 0.12, 1) * (t.path.length === 1 ? clamp(dist / (0.35 * h), 0.3, 1) : 1);
      t.pace = (t.pace ?? 0) + (full - (t.pace ?? 0)) * (1 - Math.exp(-5 * dt));
      const pace = t.pace;
      if (dist < 0.08 * h) {
        t.path.shift();
        if (!t.path.length) return arrive(obj, b, t.then);
        return;
      }
      face(obj, flat, dt);
      // keep a little apart from other people
      const move = flat.clone().sub(obj.position).normalize();
      if (app.society) move.add(app.society.steer(obj, move, pace, h));
      else for (const o of brains.keys()) {
        if (o === obj || !world.children.includes(o)) continue;
        const away = obj.position.clone().sub(o.position).setY(0);
        const gap = away.length();
        if (gap > 1e-3 && gap < 0.45 * h) move.addScaledVector(away.normalize(), (0.45 * h - gap) / (0.45 * h) * 0.8);
      }
      move.setY(0).normalize();
      const stepTo = obj.position.clone().addScaledVector(move, Math.min(dist, pace * dt));
      const g = gridAt(levelOf(obj));
      if (free(g, ...cellOf(stepTo.x, stepTo.z)) || !free(g, ...cellOf(obj.position.x, obj.position.z))) {
        obj.position.x = stepTo.x;
        obj.position.z = stepTo.z;
        const at = levelOf(obj), under = app.living?.groundAt(stepTo.x, stepTo.z, at + 0.02, 0.3) ?? 0;     // up a front step, along a house floor
        if (under > 0 || b.indoors) obj.position.y += clamp(under - at, -0.5, 0.3) * (1 - Math.exp(-14 * dt));
        b.indoors = under > 0 || (b.indoors && Math.abs(under - at) > 0.004);
        obj.updateMatrixWorld();
        t.stuck = 0;
      } else if ((t.stuck += dt) > 1.2) {
        endTask(obj, b, 0.5);
        return;
      }
      if (t.then === 'follow' && (t.repath += dt) > 1.5) { b.task = null; b.wait = 0; follow(obj, b); return; }
      doors(obj, b, move, h);
      b.phase += (dt * pace) / (1.25 * h) * Math.PI * 2;
      const q = Math.round((b.phase / (Math.PI * 2)) * STEPS) % STEPS;
      const ph = (q / STEPS) * Math.PI * 2;
      drive(obj, b.stride = walkRig(ph, b.stride), WALK[q] ??= `walk${q}`, Math.abs(Math.cos(ph)) * 0.012 * h);
      app.humans?.setMood(obj, t.then?.type === 'sit' ? 'tired' : null);
      return;
    }

    if (t.type === 'await') {
      release(obj);
      if (world.children.includes(t.partner)) face(obj, t.partner.position, dt);
      app.humans?.setLook(obj, headOf(t.partner));
      if ((t.time -= dt) <= 0 || !world.children.includes(t.partner)) endTask(obj, b);
      return;
    }

    if (t.type === 'talk') {
      const p = t.partner;
      if (!world.children.includes(p)) return endTask(obj, b);
      face(obj, p.position, dt);
      face(p, obj.position, dt);
      t.time -= dt;
      t.turn -= dt;
      if (t.turn <= 0) { t.speaker = t.speaker === obj ? p : obj; t.turn = rand(2.6, 4.2); app.livingHumans?.chat(t.speaker); }
      for (const [who, other] of [[obj, p], [p, obj]]) {
        const talking = t.speaker === who;
        app.humans?.setTalking(who, talking);
        app.humans?.setLook(who, headOf(other));
        const g = talking ? (Math.floor(t.time / 1.3) % 2 ? 'talk1' : 'talk0') : 'listen';
        drive(who, GESTURES[g], g);
      }
      brainOf(p).drives.social = clamp(brainOf(p).drives.social - dt * 0.08, 0, 1);
      if (t.time <= 0) { app.society?.met(obj, p); if (!app.society) app.humans?.setMood(obj, 'happy'); endTask(obj, b, rand(2, 4)); }
      return;
    }

    if (t.type === 'pose') {
      drive(obj, GESTURES[t.key], t.key);
      if (t.look) app.humans?.setLook(obj, t.look);
      app.humans?.setMood(obj, t.mood ?? null);
      if (t.face) face(obj, t.face, dt);
      if ((t.time -= dt) <= 0) endTask(obj, b);
    }
  }

  // A closed door just ahead gets opened; once through and clear, they close it behind them.
  // Doors they did not open themselves are left as they are.
  const doorsIn = () => world.children.filter((o) => o.userData.fixture?.type === 'door');
  function doors(obj, b, move, h) {
    b.opened ??= new Set();
    for (const door of doorsIn()) {
      const to = door.position.clone().sub(obj.position).setY(0);
      const d = to.length();
      if (door.userData.fixture.open < 0.5 && d < 0.9 * h && to.dot(move) > 0) {
        app.toggleFixture(door, 1);
        b.opened.add(door);
        b.thought = 'Opening the door';
      }
    }
    closeBehind(obj, b, h);
  }
  function closeBehind(obj, b, h) {
    if (!b.opened?.size) return;
    for (const door of [...b.opened]) {
      if (!world.children.includes(door)) { b.opened.delete(door); continue; }
      const near = [...brains.keys()].some((o) => world.children.includes(o) && o.position.distanceTo(door.position) < 1.1 * h);
      if (!near && obj.position.distanceTo(door.position) > 1.5 * h) {
        if (door.userData.fixture.open > 0.5) app.toggleFixture(door, 0);
        b.opened.delete(door);
      }
    }
  }

  function arrive(obj, b, then) {
    release(obj);
    b.task = null;
    if (!then || then === 'follow') { b.wait = then ? 0.4 : rand(1.5, 4); return; }
    if (then === 'guard') {
      b.task = { type: 'pose', key: 'guard', time: rand(3, 6), mood: 'focused' };
      b.thought = 'Keeping watch';
      return;
    }
    if (then.type === 'sit') {
      if (!world.children.includes(then.seat) || seatTaken(then.seat)) { b.wait = 1; return; }
      app.sit.sitDown(obj, then.seat);
      b.satByAI = !!obj.userData.person.seat;
      obj.userData.mind = { mode: b.mode, ...obj.userData.mind, resting: b.satByAI };
      b.thought = 'Resting';
      return;
    }
    if (then.type === 'inspect') {
      if (!world.children.includes(then.target)) { b.wait = 1; return; }
      const c = app.worldBox(then.target).getCenter(new THREE.Vector3());
      b.task = { type: 'pose', key: 'inspect', time: rand(4, 7), mood: then.mood, look: c, face: c, gadget: then.mood === 'focused' };
      return;
    }
    if (then.type === 'talk') {
      const p = then.partner;
      const pb = brains.get(p);
      if (!world.children.includes(p) || pb?.task?.type !== 'await' || pb.task.partner !== obj) { b.wait = 1; return; }
      b.task = { type: 'talk', partner: p, time: rand(10, 16), turn: rand(2.6, 4), speaker: obj };
      app.livingHumans?.chat(obj);
      pb.task = { type: 'talking', partner: obj };
      b.thought = `Chatting with ${p.userData.name}`;
      pb.thought = `Chatting with ${obj.userData.name}`;
    }
  }

  let lastRevision = app.revision;
  app.frameHooks.push((dt) => {
    for (const obj of brains.keys()) if (!world.children.includes(obj) || !isPerson(obj)) { release(obj); brains.delete(obj); }
    const pause = globalPause() || document.hidden;
    // anything the person was doing ends when someone edits the scene around them
    if (app.revision !== lastRevision && !pause) {
      lastRevision = app.revision;
      for (const [obj, b] of brains) if (b.task?.type === 'walk' && b.task.path.length) b.task.path = findPath(gridAt(levelOf(obj)), obj.position, b.task.path.at(-1)) ?? [];
    }
    for (const obj of world.children) {
      if (!isPerson(obj)) continue;
      const b = brainOf(obj);
      const why = blockedReason(obj) || (app.gestureType?.() && state.selected === obj ? 'Being moved' : null) || (app.sit.posing(obj) ? 'Being posed' : null);
      b.blocked = why;
      if (why) {
        if (b.task) endTask(obj, b);
        if (!obj.userData.person.seat) b.home.copy(obj.position);
        continue;
      }
      if (pause) continue;
      if (b.task?.type === 'walk' && !b.task.path.length) { endTask(obj, b, 0.5); continue; }
      if (b.task?.type === 'talking') continue;           // the other person runs the chat
      step(obj, b, dt * speed);
    }
    if (!card.hidden) updateCard(false);
  });

  /* ------------------------------------------------------- Mind & Mood card */

  const card = document.createElement('div');
  card.id = 'mindCard';
  card.className = 'mind-card';
  card.hidden = true;
  card.innerHTML = `
    <div class="mind-top"><b>Mind &amp; Mood</b><span class="mind-mood" id="mindMood"></span></div>
    <p class="mind-thought" id="mindThought"></p>
    <div class="mind-bars">${DRIVES.map(([k, label]) => `<div class="mind-bar" data-drive="${k}"><span>${label}</span><i><em></em></i></div>`).join('')}</div>
    <div class="mind-modes" role="group" aria-label="What they do">${Object.entries(MODES).map(([k, label]) => `<button type="button" data-mode="${k}">${label}</button>`).join('')}</div>
    <div class="mind-speed" role="group" aria-label="Simulation speed"><span>Simulation</span>${[[0, 'Pause'], [1, '1x'], [3, '3x']].map(([v, l]) => `<button type="button" data-speed="${v}">${l}</button>`).join('')}</div>`;
  $('#mindSlot').append(card);

  card.querySelector('.mind-modes').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-mode]');
    const obj = state.selected;
    if (!btn || !isPerson(obj)) return;
    const b = brainOf(obj);
    b.mode = btn.dataset.mode;
    obj.userData.mind = { ...obj.userData.mind, mode: b.mode };
    if (b.task?.type !== 'talking') endTask(obj, b, 0.2);
    if (b.mode === 'guard') b.home.copy(obj.position);
    app.toast(`${obj.userData.name}: ${MODES[b.mode]}`);
    updateCard();
  });
  card.querySelector('.mind-speed').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-speed]');
    if (btn) setSpeed(+btn.dataset.speed);
  });

  function setSpeed(v) {
    speed = v;
    localStorage.setItem('techsparxSimSpeed', String(v));
    updateCard();
  }

  let cardTick = 0;
  function updateCard(force = true) {
    const obj = state.selected;
    if (!isPerson(obj)) return;
    if (!force && (cardTick++ % 10)) return;
    const b = brainOf(obj);
    const mood = app.humans?.mood(obj) ?? 'happy';
    $('#mindMood').textContent = app.humans?.MOODS[mood]?.name ?? 'Happy';
    $('#mindMood').dataset.mood = mood;
    $('#mindThought').textContent = b.blocked ?? globalPause() ?? b.thought;
    for (const [k] of DRIVES) card.querySelector(`[data-drive="${k}"] em`).style.width = `${Math.round(b.drives[k] * 100)}%`;
    for (const btn of card.querySelectorAll('[data-mode]')) btn.classList.toggle('active', btn.dataset.mode === b.mode);
    for (const btn of card.querySelectorAll('[data-speed]')) btn.classList.toggle('active', +btn.dataset.speed === speed);
  }

  app.refreshHooks.push(() => {
    card.hidden = !isPerson(state.selected);
    if (!card.hidden) updateCard();
  });

  app.commands?.push(
    { name: 'People: pause the simulation', run: () => setSpeed(0) },
    { name: 'People: simulation at normal speed (1x)', run: () => setSpeed(1) },
    { name: 'People: simulation at triple speed (3x)', run: () => setSpeed(3) },
  );
  app.npc = {
    brains, setSpeed, speed: () => speed, MODES, gridAt, findPath,
    // Someone has their attention for a moment: stop, turn to them and listen.
    hold(obj, { seconds, face: point, look }) {
      if (blockedReason(obj)) { app.humans?.setLook(obj, look); setTimeout(() => app.humans?.setLook(obj, null), seconds * 1000); return; }
      const b = brainOf(obj);
      if (b.task) endTask(obj, b);
      b.task = { type: 'pose', key: 'listen', time: seconds, face: point.clone(), look: look.clone() };
      b.thought = 'Talking with you';
    },
    // Had enough: they turn and walk off, briskly.
    leave(obj, from) {
      if (obj.parent !== world || blockedReason(obj)) return;
      const b = brainOf(obj), h = heightOf(obj), away = obj.position.clone().sub(from).setY(0).normalize();
      if (b.task) endTask(obj, b);
      for (const [d, a] of [[5, 0], [4, 0.7], [4, -0.7], [3, 1.5], [3, -1.5]]) { const p = obj.position.clone().addScaledVector(away.clone().applyAxisAngle(UP, a), d * h * 0.6); if (Math.abs(p.x) < half - 0.5 && Math.abs(p.z) < half - 0.5 && goTo(obj, b, p, null, 'Walking away')) { b.task.hurry = 1.5; return; } }
    },
    stop(obj) { const b = brainOf(obj); if (b.task) endTask(obj, b); b.satByAI = false; if (obj.userData.mind) obj.userData.mind = { ...obj.userData.mind, resting: false }; },
    settle(obj) { const b = brains.get(obj); if (b) { b.home.copy(obj.position); b.wait = 3; b.indoors = (app.living?.groundAt(obj.position.x, obj.position.z, levelOf(obj) + 0.05) ?? 0) > 0; } },
  };
}
