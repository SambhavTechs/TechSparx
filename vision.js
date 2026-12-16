// Computer vision helpers. Everything runs on the student's own computer.
// 1. Sketch Scan turns a drawing (webcam or photo) into 3D parts and walls.
// 2. Hand Control lets students point and pinch in front of the webcam.

import * as THREE from 'three';
import { UP, tidy, standardize } from './geometry.js';

const SCAN_SIZE = 460;        // drawings are analysed at this many pixels on the long side
const HANDS = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.3.0';
const HAND_MODEL = 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

/* ====================================================== image analysis */

// Ink = pixels clearly darker than the paper around them (copes with shadows).
export function findInk({ data, width, height }, strength) {
  const gray = new Float32Array(width * height);
  for (let i = 0; i < gray.length; i++) {
    const a = data[i * 4 + 3] / 255;
    gray[i] = (0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2]) * a + 255 * (1 - a);
  }
  const stride = width + 1;
  const sums = new Float64Array(stride * (height + 1));
  for (let y = 0; y < height; y++) {
    let row = 0;
    for (let x = 0; x < width; x++) {
      row += gray[y * width + x];
      sums[(y + 1) * stride + x + 1] = sums[y * stride + x + 1] + row;
    }
  }
  const reach = Math.round(Math.max(width, height) / 12);
  const ink = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    const y0 = Math.max(0, y - reach), y1 = Math.min(height, y + reach + 1);
    for (let x = 0; x < width; x++) {
      const x0 = Math.max(0, x - reach), x1 = Math.min(width, x + reach + 1);
      const mean = (sums[y1 * stride + x1] - sums[y0 * stride + x1] - sums[y1 * stride + x0] + sums[y0 * stride + x0])
        / ((x1 - x0) * (y1 - y0));
      const g = gray[y * width + x];
      // Very dark pixels count even in the middle of a large filled area.
      ink[y * width + x] = g < mean - strength || g < 70 - strength ? 1 : 0;
    }
  }
  return ink;
}

function grow(mask, width, height, times) {
  let current = mask;
  for (let n = 0; n < times; n++) {
    const next = current.slice();
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const i = y * width + x;
        if (current[i]) continue;
        if ((x > 0 && current[i - 1]) || (x < width - 1 && current[i + 1])
          || (y > 0 && current[i - width]) || (y < height - 1 && current[i + width])) next[i] = 1;
      }
    }
    current = next;
  }
  return current;
}

// Label connected areas of equal value.
function regions(mask, width, height) {
  const labels = new Int32Array(width * height).fill(-1);
  const list = [];
  const stack = [];
  for (let start = 0; start < mask.length; start++) {
    if (labels[start] >= 0) continue;
    const id = list.length;
    const value = mask[start];
    const region = { value, pixels: [], edge: false };
    labels[start] = id;
    stack.push(start);
    while (stack.length) {
      const i = stack.pop();
      region.pixels.push(i);
      const x = i % width, y = (i / width) | 0;
      if (!x || !y || x === width - 1 || y === height - 1) region.edge = true;
      // Ink joins diagonally, paper does not, so thin slanted lines stay closed.
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if ((!dx && !dy) || (!value && dx && dy)) continue;
          const nx = x + dx, ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
          const j = ny * width + nx;
          if (labels[j] < 0 && mask[j] === value) { labels[j] = id; stack.push(j); }
        }
      }
    }
    list.push(region);
  }
  return { labels, list };
}

// Which pixels become material?
export function solidMask(ink, width, height, mode) {
  const lines = grow(ink, width, height, mode === 'outline' ? 2 : 1);     // closes small pen gaps
  const minimum = width * height * 0.0006;
  const clean = regions(lines, width, height);
  for (const r of clean.list) {
    if (r.value && r.pixels.length < minimum) for (const i of r.pixels) lines[i] = 0;
  }
  if (mode !== 'outline') return lines;

  // Count how many pen lines must be crossed to get from the page edge to each area.
  const { labels, list } = regions(lines, width, height);
  const touching = list.map(() => new Set());
  for (let i = 0; i < lines.length; i++) {
    for (const j of [i + 1, i + width]) {
      if (j >= lines.length || (j === i + 1 && j % width === 0)) continue;
      if (labels[i] !== labels[j]) { touching[labels[i]].add(labels[j]); touching[labels[j]].add(labels[i]); }
    }
  }
  const depth = list.map((r) => (!r.value && r.edge ? 0 : Infinity));
  const queue = depth.map((d, i) => (d === 0 ? i : -1)).filter((i) => i >= 0);
  for (let q = 0; q < queue.length; q++) {
    const a = queue[q];
    for (const b of touching[a]) {
      const d = depth[a] + (!list[b].value && list[a].value ? 1 : 0);
      if (d < depth[b]) { depth[b] = d; queue.push(b); }
    }
  }
  const solid = new Uint8Array(width * height);
  const enclosed = list.some((r, i) => !r.value && Number.isFinite(depth[i]) && depth[i] > 0 && r.pixels.length >= minimum);
  if (!enclosed) return solid;
  list.forEach((r, i) => {
    // Odd areas are material, even areas are holes; lines are material.
    const keep = r.value || !Number.isFinite(depth[i]) || depth[i] % 2 === 1 || r.pixels.length < minimum;
    if (keep) for (const p of r.pixels) solid[p] = 1;
  });
  return solid;
}

// Walk the border between material and empty pixels.
function traceLoops(mask, width, height) {
  const at = (x, y) => (x >= 0 && y >= 0 && x < width && y < height ? mask[y * width + x] : 0);
  const stride = width + 1;
  const edges = new Map();                  // start corner -> list of end corners
  const add = (x0, y0, x1, y1) => {
    const key = y0 * stride + x0;
    if (!edges.has(key)) edges.set(key, []);
    edges.get(key).push(y1 * stride + x1);
  };
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!at(x, y)) continue;
      if (!at(x, y - 1)) add(x, y, x + 1, y);
      if (!at(x + 1, y)) add(x + 1, y, x + 1, y + 1);
      if (!at(x, y + 1)) add(x + 1, y + 1, x, y + 1);
      if (!at(x - 1, y)) add(x, y + 1, x, y);
    }
  }
  const loops = [];
  for (const start of edges.keys()) {
    while (edges.get(start).length) {
      const loop = [];
      let from = start;
      let heading = null;
      do {
        const choices = edges.get(from);
        if (!choices?.length) break;
        let pick = 0;
        if (choices.length > 1 && heading !== null) {
          // Where two pixels touch at a corner, turn the same way every time.
          const turn = (to) => {
            const d = [(to % stride) - (from % stride), ((to / stride) | 0) - ((from / stride) | 0)];
            return heading[0] * d[1] - heading[1] * d[0];
          };
          pick = turn(choices[0]) > turn(choices[1]) ? 0 : 1;
        }
        const to = choices.splice(pick, 1)[0];
        loop.push([from % stride, (from / stride) | 0]);
        heading = [(to % stride) - (from % stride), ((to / stride) | 0) - ((from / stride) | 0)];
        from = to;
      } while (from !== start);
      if (loop.length > 7) loops.push(loop);
    }
  }
  return loops;
}

const area = (loop) => loop.reduce((sum, [x, y], i) => {
  const [nx, ny] = loop[(i + 1) % loop.length];
  return sum + x * ny - nx * y;
}, 0) / 2;

function distanceToSegment(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dy * t);
}

function simplifyOpen(points, tolerance) {
  if (points.length < 3) return points;
  let worst = 0, index = 0;
  for (let i = 1; i < points.length - 1; i++) {
    const d = distanceToSegment(points[i], points[0], points[points.length - 1]);
    if (d > worst) { worst = d; index = i; }
  }
  if (worst <= tolerance) return [points[0], points[points.length - 1]];
  return [...simplifyOpen(points.slice(0, index + 1), tolerance).slice(0, -1), ...simplifyOpen(points.slice(index), tolerance)];
}

// Turn pixel staircases into a tidy outline.
function tidyLoop(loop) {
  let points = loop;
  for (let pass = 0; pass < 3; pass++) {
    points = points.map((p, i) => {
      const a = points[(i + points.length - 1) % points.length], b = points[(i + 1) % points.length];
      return [(a[0] + 2 * p[0] + b[0]) / 4, (a[1] + 2 * p[1] + b[1]) / 4];
    });
  }
  let far = 0;
  points.forEach((p, i) => {
    if (Math.hypot(p[0] - points[0][0], p[1] - points[0][1]) > Math.hypot(points[far][0] - points[0][0], points[far][1] - points[0][1])) far = i;
  });
  const first = simplifyOpen(points.slice(0, far + 1), 1.3);
  const second = simplifyOpen([...points.slice(far), points[0]], 1.3);
  return [...first.slice(0, -1), ...second.slice(0, -1)];
}

const contains = (loop, [x, y]) => loop.reduce((inside, [ax, ay], i) => {
  const [bx, by] = loop[(i + 1) % loop.length];
  return (ay > y) !== (by > y) && x < ax + ((y - ay) / (by - ay)) * (bx - ax) ? !inside : inside;
}, false);

// Outlines of the material, each with the holes inside it.
export function outlines(mask, width, height) {
  const loops = traceLoops(mask, width, height).map((raw) => ({ raw, size: area(raw) }));
  const minimum = width * height * 0.0006;
  const outers = loops.filter((l) => l.size > minimum).map((l) => ({ raw: l.raw, size: l.size, points: tidyLoop(l.raw), holes: [] }));
  for (const hole of loops.filter((l) => l.size < -minimum)) {
    // A point just inside the hole's border, on the material side.
    const home = outers
      .filter((o) => contains(o.raw, [hole.raw[0][0] + 0.01, hole.raw[0][1] + 0.013]))
      .sort((a, b) => a.size - b.size)[0];
    const points = tidyLoop(hole.raw);
    if (home && points.length > 2) home.holes.push(points);
  }
  return outers.filter((o) => o.points.length > 2);
}

// Extrude the outlines into one shape lying on the floor; the top of the page is "away".
export function solidFromOutlines(shapes, longest, thickness, color) {
  const all = shapes.flatMap((s) => s.points);
  const xs = all.map((p) => p[0]), ys = all.map((p) => p[1]);
  const span = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) || 1;
  const scale = longest / span;
  const cx = (Math.max(...xs) + Math.min(...xs)) / 2, cy = (Math.max(...ys) + Math.min(...ys)) / 2;
  const toPlane = ([x, y]) => new THREE.Vector2((x - cx) * scale, (cy - y) * scale);
  const built = shapes.map((s) => {
    const shape = new THREE.Shape(s.points.map(toPlane));
    shape.holes = s.holes.map((h) => new THREE.Path(h.map(toPlane)));
    return shape;
  });
  const geometry = new THREE.ExtrudeGeometry(built, { depth: thickness, bevelEnabled: false }).rotateX(-Math.PI / 2);
  const result = tidy(standardize(geometry, color));
  geometry.dispose();
  return result;
}

/* ============================================================= sketch scan */

function initScan(app) {
  const { $, $$ } = app;
  const canvas = $('#scanCanvas');
  const context = canvas.getContext('2d', { willReadFrequently: true });
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  let picture = null;           // the still drawing being worked on
  let stream = null;
  let shapes = [];
  let mode = 'outline';
  let timer = null;

  function stopCamera() {
    stream?.getTracks().forEach((t) => t.stop());
    stream = null;
    cancelAnimationFrame(timer);
    $('#scanSnap').hidden = true;
  }

  function fitCanvas(w, h) {
    const scale = SCAN_SIZE / Math.max(w, h);
    const width = Math.round(w * scale), height = Math.round(h * scale);
    // Setting the size wipes and reallocates the canvas, so only do it on a real change.
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
  }

  function say(text) { $('#scanNote').textContent = text; }

  function analyse() {
    if (!picture) return;
    canvas.width = picture.width;
    canvas.height = picture.height;
    context.putImageData(picture, 0, 0);
    const ink = findInk(picture, +$('#scanDark').value);
    shapes = outlines(solidMask(ink, picture.width, picture.height, mode), picture.width, picture.height);
    context.fillStyle = 'rgba(62, 230, 255, .38)';
    context.strokeStyle = '#00a6c8';
    context.lineWidth = 2;
    for (const s of shapes) {
      context.beginPath();
      for (const loop of [s.points, ...s.holes]) {
        loop.forEach(([x, y], i) => (i ? context.lineTo(x, y) : context.moveTo(x, y)));
        context.closePath();
      }
      context.fill('evenodd');
      context.stroke();
    }
    $('#scanAdd').disabled = !shapes.length;
    const holes = shapes.reduce((n, s) => n + s.holes.length, 0);
    say(shapes.length
      ? `Found ${shapes.length} piece${shapes.length > 1 ? 's' : ''} and ${holes} hole${holes === 1 ? '' : 's'}. The blue areas become solid.`
      : (mode === 'outline'
        ? 'No closed outline found. Close the gaps in your lines or move the Darkness slider.'
        : 'No dark lines found. Use a thick dark pen or move the Darkness slider.'));
  }

  function takeStill(source, w, h) {
    fitCanvas(w, h);
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(source, 0, 0, canvas.width, canvas.height);
    picture = context.getImageData(0, 0, canvas.width, canvas.height);
    analyse();
  }

  async function useCamera() {
    stopCamera();
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: 1280, height: 720 } });
    } catch (error) {
      console.warn(error);
      say('The camera could not be opened. Allow camera access, or choose a photo instead.');
      return;
    }
    video.srcObject = stream;
    await video.play();
    picture = null;
    $('#scanAdd').disabled = true;
    $('#scanSnap').hidden = false;
    say('Hold your drawing flat and close to the camera, then press Snap.');
    let drawn = 0;
    const show = (now = performance.now()) => {
      if (!stream) return;
      // 30 pictures a second is plenty for a preview, and leaves time for the 3D scene
      if (video.videoWidth && now - drawn > 32) {
        drawn = now;
        fitCanvas(video.videoWidth, video.videoHeight);
        context.drawImage(video, 0, 0, canvas.width, canvas.height);
      }
      timer = requestAnimationFrame(show);
    };
    show();
  }

  function sample() {
    stopCamera();
    const c = document.createElement('canvas');
    c.width = 460; c.height = 320;
    const x = c.getContext('2d');
    x.fillStyle = '#fff';
    x.fillRect(0, 0, 460, 320);
    x.strokeStyle = '#111';
    x.lineWidth = 6;
    x.lineJoin = 'round';
    if (mode === 'walls') {
      x.lineWidth = 11;
      x.strokeRect(50, 40, 360, 240);
      x.beginPath(); x.moveTo(230, 40); x.lineTo(230, 170); x.moveTo(230, 230); x.lineTo(230, 280); x.stroke();
    } else {
      x.beginPath();
      x.roundRect(50, 70, 360, 180, 80);
      if (mode === 'filled') { x.fillStyle = '#111'; x.fill(); x.fillStyle = '#fff'; } else x.stroke();
      for (const cx of [130, 330]) {
        x.beginPath(); x.arc(cx, 160, 38, 0, Math.PI * 2);
        if (mode === 'filled') x.fill(); else x.stroke();
      }
    }
    takeStill(c, 460, 320);
  }

  function open() {
    $('#scan').hidden = false;
    if (!picture) {
      fitCanvas(460, 320);
      context.fillStyle = '#fff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      say('Draw a part or a floor plan with a dark pen on white paper. Then use the camera or choose a photo.');
    } else analyse();
  }

  function close() {
    stopCamera();
    $('#scan').hidden = true;
  }

  function addToWorld() {
    if (!shapes.length) return;
    const walls = mode === 'walls';
    const longest = +$('#scanSize').value;
    const thick = +$('#scanThick').value;
    const color = walls ? '#cbc0d3' : '#4cc9f0';
    let geometry;
    try {
      geometry = solidFromOutlines(shapes, longest, thick, color);
    } catch (error) {
      console.error(error);
      say('That drawing was too tricky. Try a simpler one.');
      return;
    }
    close();
    app.spawn(geometry, walls ? 'Scanned Walls' : 'Scanned Part', {});
  }

  function setMode(next) {
    mode = next;
    $$('#scanModes .choice').forEach((b) => b.classList.toggle('active', b.dataset.scan === mode));
    // Walls are tall; parts are flat.
    $('#scanThick').value = mode === 'walls' ? 2.5 : 0.5;
    $('#scanSize').value = mode === 'walls' ? 10 : 5;
    labels();
    analyse();
  }

  function labels() {
    $('#scanThickOut').textContent = `${$('#scanThick').value} cm`;
    $('#scanSizeOut').textContent = `${$('#scanSize').value} cm`;
  }

  $('#scanBtn').addEventListener('click', () => { if (visionAllowed(app)) open(); else app.toast(VISION_LOCKED); });
  (app.roleHooks ??= []).push(() => { if (!visionAllowed(app)) close(); });
  $('#scanClose').addEventListener('click', close);
  $('#scanCamera').addEventListener('click', useCamera);
  $('#scanSample').addEventListener('click', sample);
  $('#scanSnap').addEventListener('click', () => {
    if (!video.videoWidth) return;
    takeStill(video, video.videoWidth, video.videoHeight);
    stopCamera();
  });
  $('#scanPhoto').addEventListener('click', () => $('#scanFile').click());
  $('#scanFile').addEventListener('change', async (event) => {
    const file = event.target.files[0];
    event.target.value = '';
    if (!file) return;
    stopCamera();
    try {
      const image = await createImageBitmap(file);
      takeStill(image, image.width, image.height);
      image.close();
    } catch {
      say('That file is not a picture this browser can read.');
    }
  });
  $('#scanModes').addEventListener('click', (e) => {
    const button = e.target.closest('.choice');
    if (button) setMode(button.dataset.scan);
  });
  $('#scanDark').addEventListener('input', analyse);
  $('#scanThick').addEventListener('input', labels);
  $('#scanSize').addEventListener('input', labels);
  $('#scanAdd').addEventListener('click', addToWorld);
  labels();
  app.closers.push(close);
}

/* ============================================================ hand control */

// Turns a stream of hand points into a cursor that can press, drag and release.
export function createHandPointer(app) {
  const { $ } = app;
  const cursor = { x: innerWidth / 2, y: innerHeight / 2, down: false, seen: false };
  let held = null;          // what the pinch is holding

  const fake = (target) => ({
    clientX: cursor.x, clientY: cursor.y, pointerId: 'hand', button: 0, hand: true, target,
    shiftKey: false, preventDefault() {}, stopPropagation() {},
  });

  const under = () => document.elementFromPoint(cursor.x, cursor.y);

  function setRange(input) {
    const rect = input.getBoundingClientRect();
    const t = Math.min(1, Math.max(0, (cursor.x - rect.left) / rect.width));
    const min = +input.min || 0, max = +input.max || 100;
    input.value = min + t * (max - min);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }

  function press() {
    const el = under();
    if (!el) return;
    const handle = el.closest('.handle');
    const range = el.closest('input[type="range"]');
    if (el === app.renderer.domElement) {
      app.press(fake(el));
      const kind = app.gestureType();
      if (kind === 'view') held = { type: 'orbit', x: cursor.x, y: cursor.y, travel: 0 };
      else if (app.state.tool === 'rotate' && app.state.selected && kind === 'move') {
        app.cancelGesture();
        held = { type: 'spin', x: cursor.x, y: cursor.y, obj: app.state.selected, before: app.snapshot() };
      } else held = { type: 'scene' };
    } else if (handle) {
      app.pressHandle(handle, fake(el));
      held = { type: 'scene' };
    } else if (range) {
      held = { type: 'range', el: range };
      setRange(range);
    } else {
      held = { type: 'click', el: el.closest('button, label, summary, .item') };
      held.el?.classList.add('handed');
    }
  }

  function drag() {
    if (held.type === 'scene') app.moveAt(fake(app.renderer.domElement));
    else if (held.type === 'range') setRange(held.el);
    else if (held.type === 'orbit') {
      held.travel += Math.hypot(cursor.x - held.x, cursor.y - held.y);
      app.orbit((cursor.x - held.x) * -0.006, (cursor.y - held.y) * -0.005);
      held.x = cursor.x;
      held.y = cursor.y;
    } else if (held.type === 'spin') {
      const turn = (cursor.x - held.x) * 0.012;
      if (Math.abs(turn) > 0.002) {
        held.changed = true;
        app.spin(held.obj, turn);
        held.x = cursor.x;
      }
    }
  }

  function release(lost = false) {
    if (!held) return;
    const h = held;
    held = null;
    if (h.type === 'scene') app.releaseAt(fake(app.renderer.domElement), lost);
    else if (h.type === 'orbit') {
      app.cancelGesture();
      if (!lost && h.travel < 8) app.select(null);
    } else if (h.type === 'range') h.el.dispatchEvent(new Event('change', { bubbles: true }));
    else if (h.type === 'spin') {
      if (h.changed) app.pushUndo(h.before);
    } else if (h.type === 'click') {
      h.el?.classList.remove('handed');
      if (!lost && h.el && under()?.closest('button, label, summary, .item') === h.el) h.el.click();
    }
  }

  // `points` are the 21 hand landmarks (0..1), or null when no hand is visible.
  function update(points) {
    const dot = $('#handCursor');
    if (!points) {
      if (cursor.down) { cursor.down = false; release(true); }
      cursor.seen = false;
      dot.hidden = true;
      return;
    }
    const distance = (a, b) => Math.hypot(points[a].x - points[b].x, points[a].y - points[b].y);
    const size = distance(0, 9) || 0.1;
    const pinch = distance(4, 8) / size;
    // Mirrored like a mirror; the middle of the picture covers the whole screen.
    const mx = 1 - (points[4].x + points[8].x) / 2;
    const my = (points[4].y + points[8].y) / 2;
    const tx = Math.min(1, Math.max(0, (mx - 0.18) / 0.64)) * (innerWidth - 2) + 1;
    const ty = Math.min(1, Math.max(0, (my - 0.2) / 0.58)) * (innerHeight - 2) + 1;
    // Steady when the hand is nearly still, quick when it moves far.
    const follow = cursor.seen ? Math.min(0.9, 0.3 + Math.hypot(tx - cursor.x, ty - cursor.y) / 200) : 1;
    cursor.x += (tx - cursor.x) * follow;
    cursor.y += (ty - cursor.y) * follow;
    cursor.seen = true;
    dot.hidden = false;
    dot.style.transform = `translate(${cursor.x}px, ${cursor.y}px)`;

    const wasDown = cursor.down;
    cursor.down = wasDown ? pinch < 0.48 : pinch < 0.28;
    dot.classList.toggle('down', cursor.down);
    if (cursor.down && !wasDown) press();
    else if (cursor.down && held) drag();
    else if (!cursor.down && wasDown) release();
    else app.hover(fake(under()));
  }

  return { update, cursor };
}

function initHands(app) {
  const { $ } = app;
  const hand = createHandPointer(app);
  const video = $('#handVideo');
  let tracker = null;
  let running = false;
  let starting = false;
  let lastTime = -1;

  function stop() {
    running = false;
    hand.update(null);
    video.srcObject?.getTracks().forEach((t) => t.stop());
    video.srcObject = null;
    $('#handPanel').hidden = true;
    $('#handBtn').classList.remove('active');
  }

  let nextAt = 0;
  let shownState = '';

  // Tracking shares the one thread with the 3D scene. It is paced by how long it
  // takes: a slow computer tracks less often instead of freezing the scene.
  function loop() {
    if (!running) return;
    const start = performance.now();
    if (!document.hidden && start >= nextAt && video.readyState >= 2 && video.currentTime !== lastTime) {
      lastTime = video.currentTime;
      try {
        const found = tracker.detectForVideo(video, start).landmarks?.[0] ?? null;
        hand.update(found);
        const state = !found ? 'Show one hand to the camera' : (hand.cursor.down ? 'Pinching' : 'Pinch to press and drag');
        if (state !== shownState) { shownState = state; $('#handState').textContent = state; }
        nextAt = start + Math.max(25, (performance.now() - start) * 1.5);
      } catch (error) {
        console.error(error);
        app.toast('Hand Control stopped because of an error.');
        stop();
        return;
      }
    }
    requestAnimationFrame(loop);
  }

  async function start() {
    starting = true;
    $('#handPanel').hidden = false;
    $('#handBtn').classList.add('active');
    $('#handState').textContent = 'Starting the camera';
    try {
      video.srcObject = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 480 }, height: { ideal: 360 }, frameRate: { ideal: 30, max: 30 }, facingMode: 'user' } });
      await video.play();
    } catch (error) {
      console.warn(error);
      app.toast('The camera could not be opened. Check the camera permission.');
      stop();
      starting = false;
      return;
    }
    try {
      if (!tracker) {
        $('#handState').textContent = 'Loading hand tracking (first time only)';
        const { FilesetResolver, HandLandmarker } = await import(`${HANDS}/vision_bundle.mjs`);
        const files = await FilesetResolver.forVisionTasks(`${HANDS}/wasm`);
        const options = (delegate) => ({ baseOptions: { modelAssetPath: HAND_MODEL, delegate }, runningMode: 'VIDEO', numHands: 1 });
        try {
          tracker = await HandLandmarker.createFromOptions(files, options('GPU'));
        } catch {
          tracker = await HandLandmarker.createFromOptions(files, options('CPU'));
        }
      }
    } catch (error) {
      console.error(error);
      app.toast('Hand tracking could not load. Check the internet connection.');
      stop();
      starting = false;
      return;
    }
    starting = false;
    if (!video.srcObject) return;       // switched off while loading
    running = true;
    app.toast('Hand Control on. The camera picture stays on this computer.');
    loop();
  }

  $('#handBtn').addEventListener('click', () => {
    if (running || video.srcObject) stop();
    else if (!visionAllowed(app)) app.toast(VISION_LOCKED);
    else if (!starting) start();
  });
  (app.roleHooks ??= []).push(() => { if (!visionAllowed(app)) stop(); });
  $('#handStop').addEventListener('click', stop);
  app.hands = hand;
}

// Scan and Hands are in beta: everyone sees the buttons, only beta testers and admins can use them.
const VISION_LOCKED = 'Computer vision is in beta: only beta testers can use it for now.';
const visionAllowed = (app) => !!app.cloud?.can?.('beta');

export function initVision(app) {
  initScan(app);
  initHands(app);
  const buttons = [...document.querySelectorAll('#tools [data-beta-only]')];
  const tips = buttons.map((b) => b.dataset.tip);
  const markLocks = () => buttons.forEach((b, i) => {
    b.dataset.tip = visionAllowed(app) ? tips[i] : VISION_LOCKED;
    b.setAttribute('aria-disabled', String(!visionAllowed(app)));
  });
  markLocks();
  (app.roleHooks ??= []).push(markLocks);
}
