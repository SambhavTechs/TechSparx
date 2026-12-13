// Profile effects: animations that play over a profile card, like Discord's. Each one
// is drawn on a see-through canvas laid over the card, mostly around the edges, the
// banner and the profile photo, so the writing on the card stays easy to read.
//
// An effect is { id, name, make(w, h) -> state, draw(c, state, t, dt, w, h, a) }:
// c is the 2D context in CSS pixels, t the time in seconds, dt the time since the last
// frame, and a = { x, y, r } the middle and radius of the profile photo.

const TAU = Math.PI * 2;
const rnd = (a = 1, b) => (b === undefined ? Math.random() * a : a + Math.random() * (b - a));
const pick = (list) => list[Math.floor(Math.random() * list.length)];

function path(c, pts) {
  c.beginPath();
  c.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) c.lineTo(pts[i][0], pts[i][1]);
}

// A jagged lightning line between two points (midpoint displacement).
function boltPoints(x1, y1, x2, y2, rough = 0.35) {
  let pts = [[x1, y1], [x2, y2]];
  let d = Math.hypot(x2 - x1, y2 - y1) * rough;
  for (let k = 0; k < 6; k++) {
    const next = [];
    for (let i = 0; i < pts.length - 1; i++) {
      const [ax, ay] = pts[i], [bx, by] = pts[i + 1];
      const nx = -(by - ay), ny = bx - ax, l = Math.hypot(nx, ny) || 1, o = (Math.random() - 0.5) * d;
      next.push(pts[i], [(ax + bx) / 2 + (nx / l) * o, (ay + by) / 2 + (ny / l) * o]);
    }
    next.push(pts[pts.length - 1]);
    pts = next;
    d /= 2;
  }
  return pts;
}

// Particles that live for a while: spawn, move, fade.
function stepParticles(list, dt, max) {
  for (let i = list.length - 1; i >= 0; i--) {
    const p = list[i];
    p.life -= dt;
    if (p.life <= 0) { list.splice(i, 1); continue; }
    p.x += p.vx * dt;
    p.y += p.vy * dt;
  }
  if (list.length > max) list.splice(0, list.length - max);
}

function glowRing(c, a, color, width, alpha, pad = 4) {
  c.save();
  c.globalAlpha = alpha;
  c.strokeStyle = color;
  c.lineWidth = width;
  c.shadowColor = color;
  c.shadowBlur = 14;
  c.beginPath();
  c.arc(a.x, a.y, a.r + pad, 0, TAU);
  c.stroke();
  c.restore();
}

/* ======================================================================= */

// Soft round glows, drawn once and stamped many times (far faster than a gradient each time).
const sprites = new Map();
function sprite(key, stops) {
  if (sprites.has(key)) return sprites.get(key);
  const s = document.createElement('canvas');
  s.width = s.height = 64;
  const g = s.getContext('2d');
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  for (const [o, col] of stops) gr.addColorStop(o, col);
  g.fillStyle = gr;
  g.fillRect(0, 0, 64, 64);
  sprites.set(key, s);
  return s;
}
function stamp(c, img, x, y, size, alpha = 1) {
  c.globalAlpha = Math.max(0, Math.min(1, alpha));
  c.drawImage(img, x - size / 2, y - size / 2, size, size);
  c.globalAlpha = 1;
}

/* ======================================================================= */

const lightning = {
  id: 'lightning', name: 'Lightning', tip: 'A thunderstorm: bolts strike your photo and crackle round the card.',
  make: () => ({ bolts: [], next: 0.1, flash: 0 }),
  draw(c, s, t, dt, w, h, a) {
    const glow = sprite('bolt', [[0, 'rgba(220, 240, 255, 1)'], [0.25, 'rgba(120, 180, 255, 0.6)'], [1, 'rgba(60, 110, 255, 0)']]);
    s.next -= dt;
    if (s.next <= 0) {
      s.next = rnd(0.12, 0.42);
      const kind = Math.random();
      let x1, y1, x2, y2;
      if (kind < 0.5) {                          // down from the sky onto the photo
        const q = rnd(TAU);
        x1 = rnd(w); y1 = -5; x2 = a.x + Math.cos(q) * a.r; y2 = a.y + Math.sin(q) * a.r;
      } else if (kind < 0.75) {                  // across the banner
        x1 = -5; y1 = rnd(10, 90); x2 = w + 5; y2 = rnd(10, 110);
      } else {                                   // down one side of the card
        x1 = Math.random() < 0.5 ? rnd(0, 40) : rnd(w - 40, w); y1 = -5; x2 = x1 + rnd(-40, 40); y2 = rnd(h * 0.5, h);
      }
      const main = boltPoints(x1, y1, x2, y2, 0.28);
      const branches = [];
      for (let k = 0, n = Math.floor(rnd(3, 7)); k < n; k++) {
        const [bx, by] = main[Math.floor(rnd(main.length * 0.15, main.length * 0.85))];
        const len = rnd(40, 120), q = Math.atan2(y2 - y1, x2 - x1) + rnd(-1, 1);
        branches.push(boltPoints(bx, by, bx + Math.cos(q) * len, by + Math.sin(q) * len, 0.45));
      }
      s.bolts.push({ main, branches, end: [x2, y2], life: 0.7, max: 0.7, seed: rnd(100) });
      s.flash = 1;
    }
    c.save();
    // the storm sky over the banner, lighting up with each strike
    s.flash = Math.max(0, s.flash - dt * 3);
    const sky = c.createLinearGradient(0, 0, 0, 170);
    sky.addColorStop(0, `rgba(80, 100, 230, ${0.4 + s.flash * 0.4 + 0.08 * Math.sin(t * 17) * Math.sin(t * 5)})`);
    sky.addColorStop(1, 'rgba(70, 90, 200, 0)');
    c.fillStyle = sky;
    c.fillRect(0, 0, w, 170);
    if (s.flash > 0.6) { c.fillStyle = `rgba(190, 220, 255, ${(s.flash - 0.6) * 0.5})`; c.fillRect(0, 0, w, h); }
    c.globalCompositeOperation = 'lighter';
    c.lineJoin = 'round';
    c.lineCap = 'round';
    for (let i = s.bolts.length - 1; i >= 0; i--) {
      const b = s.bolts[i];
      b.life -= dt;
      if (b.life <= 0) { s.bolts.splice(i, 1); continue; }
      const f = b.life / b.max;
      // real lightning flickers: it strikes, dims, and strikes again down the same path
      const al = f > 0.75 ? 1 : (Math.sin(b.life * 55 + b.seed) > -0.2 ? f * 1.2 : f * 0.25);
      for (const [pts, k] of [[b.main, 1], ...b.branches.map((p) => [p, 0.5])]) {
        path(c, pts);
        c.strokeStyle = `rgba(80, 130, 255, ${0.22 * al})`;
        c.lineWidth = 22 * k;
        c.stroke();
        c.shadowColor = '#7ab8ff';
        c.shadowBlur = 26;
        c.strokeStyle = `rgba(160, 210, 255, ${0.85 * al})`;
        c.lineWidth = 7 * k;
        c.stroke();
        c.shadowBlur = 0;
        c.strokeStyle = `rgba(255, 255, 255, ${al})`;
        c.lineWidth = 2.6 * k;
        c.stroke();
      }
      stamp(c, glow, b.end[0], b.end[1], 110 * f, al);
    }
    // a crackling electric aura round the photo
    c.shadowColor = '#8fd0ff';
    c.shadowBlur = 12;
    for (let k = 0; k < 9; k++) {
      const q = rnd(TAU), len = rnd(0.3, 0.9);
      const pts = [];
      for (let i = 0; i <= 8; i++) {
        const qq = q + (len * i) / 8, rr = a.r + 5 + rnd(-2, 14);
        pts.push([a.x + Math.cos(qq) * rr, a.y + Math.sin(qq) * rr]);
      }
      path(c, pts);
      c.strokeStyle = `rgba(200, 235, 255, ${rnd(0.5, 1)})`;
      c.lineWidth = rnd(1.4, 2.8);
      c.stroke();
    }
    // sparks jumping off the card's edges now and then
    for (let n = 0; n < 2; n++) if (Math.random() < 0.35) {
      const side = Math.floor(rnd(4));
      const along = rnd(side % 2 ? h : w);
      const [px, py] = side === 0 ? [along, 2] : side === 1 ? [w - 2, along] : side === 2 ? [along, h - 2] : [2, along];
      const [qx, qy] = side % 2 ? [px + (side === 1 ? -1 : 1) * rnd(15, 40), py + rnd(-30, 30)] : [px + rnd(-30, 30), py + (side === 0 ? 1 : -1) * rnd(15, 40)];
      path(c, boltPoints(px, py, qx, qy, 0.5));
      c.strokeStyle = 'rgba(210, 240, 255, 0.9)';
      c.lineWidth = 2;
      c.stroke();
    }
    c.restore();
    glowRing(c, a, '#8fd0ff', 3, 0.75 + 0.25 * Math.sin(t * 13));
  },
};

const fire = {
  id: 'fire', name: 'Inferno', tip: 'Roaring flames along the bottom, a ring of fire round your photo, and flying embers.',
  make: () => ({ p: [], sparks: [], acc: 0, sacc: 0 }),
  draw(c, s, t, dt, w, h, a) {
    const hot = sprite('flameHot', [[0, 'rgba(255, 250, 220, 1)'], [0.2, 'rgba(255, 200, 80, 0.9)'], [0.55, 'rgba(255, 90, 10, 0.4)'], [1, 'rgba(255, 40, 0, 0)']]);
    const cool = sprite('flameCool', [[0, 'rgba(255, 130, 30, 0.9)'], [0.45, 'rgba(230, 50, 0, 0.4)'], [1, 'rgba(140, 0, 0, 0)']]);
    const smoke = sprite('smoke', [[0, 'rgba(40, 28, 28, 0.55)'], [1, 'rgba(20, 14, 14, 0)']]);
    s.acc += dt * 300;
    while (s.acc > 1) {
      s.acc--;
      if (Math.random() < 0.3) {                  // the ring of fire round the photo
        const q = rnd(TAU), life = rnd(0.3, 0.6);
        s.p.push({ x: a.x + Math.cos(q) * (a.r + 5), y: a.y + Math.sin(q) * (a.r + 5), vx: rnd(-10, 10), vy: rnd(-90, -50), life, max: life, size: rnd(14, 28), seed: rnd(TAU) });
      } else {                                    // the fire along the bottom, tallest at the corners
        const x = rnd(-10, w + 10);
        const tall = 1 + 0.8 * Math.pow(Math.abs(x / w - 0.5) * 2, 2) + 0.35 * Math.sin(x * 0.02 + t * 1.7);
        const life = rnd(0.6, 1.2) * tall;
        s.p.push({ x, y: h + rnd(0, 25), vx: rnd(-15, 15), vy: rnd(-150, -80), life, max: life, size: rnd(34, 72), seed: rnd(TAU) });
      }
    }
    s.sacc += dt * 30;
    while (s.sacc > 1) {
      s.sacc--;
      const fromRing = Math.random() < 0.35, q = rnd(Math.PI, TAU);
      s.sparks.push({ x: fromRing ? a.x + Math.cos(q) * a.r : rnd(w), y: fromRing ? a.y + Math.sin(q) * a.r : h - rnd(10, 60), vx: rnd(-40, 40), vy: rnd(-260, -110), life: rnd(0.9, 2.4), max: 2.4, seed: rnd(TAU) });
    }
    stepParticles(s.p, dt, 700);
    stepParticles(s.sparks, dt, 120);
    c.save();
    // heat: the bottom and sides glow orange
    const heat = c.createLinearGradient(0, h, 0, h * 0.45);
    heat.addColorStop(0, 'rgba(255, 90, 10, 0.55)');
    heat.addColorStop(1, 'rgba(255, 60, 0, 0)');
    c.fillStyle = heat;
    c.fillRect(0, h * 0.45, w, h * 0.55);
    for (const p of s.p) {
      const f = p.life / p.max;
      if (f < 0.3) stamp(c, smoke, p.x, p.y - 10, p.size * 1.4, f * 1.2);
    }
    c.globalCompositeOperation = 'lighter';
    for (const p of s.p) {
      const f = p.life / p.max;
      p.x += Math.sin(t * 7 + p.seed) * 30 * dt;
      p.vy -= 40 * dt;                           // flames speed up as they rise
      const alpha = Math.min(1, (1 - f) * 7) * Math.pow(f, 0.6);
      stamp(c, f > 0.55 ? hot : cool, p.x, p.y, p.size * (0.3 + 0.7 * f), alpha);
    }
    c.lineCap = 'round';
    for (const p of s.sparks) {
      p.vx += Math.sin(t * 5 + p.seed) * 60 * dt;
      const f = p.life / p.max;
      c.strokeStyle = `rgba(255, ${170 + 60 * f}, 80, ${Math.min(1, f * 1.6)})`;
      c.lineWidth = 1.8;
      c.beginPath();
      c.moveTo(p.x, p.y);
      c.lineTo(p.x - p.vx * 0.025, p.y - p.vy * 0.025);
      c.stroke();
    }
    c.restore();
    glowRing(c, a, '#ff8a2a', 3.5, 0.8 + 0.2 * Math.sin(t * 11));
  },
};

const water = {
  id: 'water', name: 'Ocean', tip: 'Under the sea: sunbeams, rolling waves with foam, bubbles and ripples.',
  make: (w) => ({
    b: [], acc: 0, rings: [], next: 0, drops: [],
    rays: Array.from({ length: 6 }, () => ({ x: rnd(-40, w), wd: rnd(25, 70), ph: rnd(TAU), sp: rnd(0.4, 1) })),
  }),
  draw(c, s, t, dt, w, h, a) {
    const bub = sprite('bubble', [[0, 'rgba(200, 245, 255, 0)'], [0.6, 'rgba(160, 230, 255, 0.15)'], [0.85, 'rgba(200, 245, 255, 0.85)'], [1, 'rgba(200, 245, 255, 0)']]);
    c.save();
    // deep water round the edges
    const deep = c.createRadialGradient(w / 2, h * 0.45, Math.min(w, h) * 0.3, w / 2, h * 0.45, Math.max(w, h) * 0.75);
    deep.addColorStop(0, 'rgba(0, 80, 160, 0)');
    deep.addColorStop(1, 'rgba(0, 70, 170, 0.5)');
    c.fillStyle = deep;
    c.fillRect(0, 0, w, h);
    // sunbeams slanting down from the surface
    c.globalCompositeOperation = 'lighter';
    for (const r of s.rays) {
      const x = r.x + Math.sin(t * r.sp + r.ph) * 25, al = 0.16 + 0.1 * Math.sin(t * 1.3 + r.ph);
      const g = c.createLinearGradient(0, 0, 0, h * 0.75);
      g.addColorStop(0, `rgba(150, 225, 255, ${al})`);
      g.addColorStop(1, 'rgba(150, 225, 255, 0)');
      c.fillStyle = g;
      c.beginPath();
      c.moveTo(x, 0); c.lineTo(x + r.wd, 0); c.lineTo(x + r.wd * 2.2 + 90, h * 0.75); c.lineTo(x + 90, h * 0.75);
      c.fill();
    }
    c.globalCompositeOperation = 'source-over';
    // rolling waves along the bottom
    const wave = (x, i) => h - 120 + i * 24 + Math.sin(x * 0.018 + t * (1 + i * 0.3) + i * 1.3) * 11 + Math.sin(x * 0.047 - t * 1.9 + i) * 4;
    for (let i = 0; i < 4; i++) {
      const g = c.createLinearGradient(0, h - 130 + i * 24, 0, h);
      g.addColorStop(0, `rgba(${40 - i * 8}, ${170 - i * 20}, 255, ${0.45 + i * 0.08})`);
      g.addColorStop(1, `rgba(0, ${60 - i * 8}, 150, ${0.8})`);
      c.fillStyle = g;
      c.beginPath();
      c.moveTo(0, h);
      for (let x = 0; x <= w + 5; x += 5) c.lineTo(x, wave(x, i));
      c.lineTo(w, h);
      c.fill();
      // foam on each crest
      c.strokeStyle = `rgba(230, 250, 255, ${0.75 - i * 0.12})`;
      c.lineWidth = 2.2 - i * 0.3;
      c.beginPath();
      for (let x = 0; x <= w + 5; x += 5) x ? c.lineTo(x, wave(x, i)) : c.moveTo(x, wave(x, i));
      c.stroke();
    }
    // light dancing on the water (caustics)
    c.globalCompositeOperation = 'lighter';
    c.strokeStyle = 'rgba(170, 240, 255, 0.35)';
    c.lineWidth = 1.2;
    for (let k = 0; k < 16; k++) {
      const x0 = ((k * 53 + t * 18) % (w + 60)) - 30, y0 = h - 70 + (k % 4) * 16;
      c.beginPath();
      for (let j = 0; j <= 6; j++) {
        const x = x0 + j * 5, y = y0 + Math.sin(t * 3 + k + j * 0.9) * 3;
        j ? c.lineTo(x, y) : c.moveTo(x, y);
      }
      c.stroke();
    }
    // bubbles from the sea and from round the photo
    s.acc += dt * 38;
    while (s.acc > 1) {
      s.acc--;
      const ring = Math.random() < 0.25, q = rnd(TAU), life = rnd(3, 6);
      s.b.push({ x: ring ? a.x + Math.cos(q) * (a.r + 4) : rnd(w), y: ring ? a.y + Math.sin(q) * (a.r + 4) : h - rnd(0, 60), vx: 0, vy: rnd(-70, -30), life, max: life, r: rnd(3, 11), seed: rnd(TAU) });
    }
    stepParticles(s.b, dt, 160);
    for (const p of s.b) {
      const f = Math.min(1, (p.life / p.max) * 3);
      p.x += Math.sin(t * 3 + p.seed) * 22 * dt;
      stamp(c, bub, p.x, p.y, p.r * 2.4, f);
      c.fillStyle = `rgba(255, 255, 255, ${0.9 * f})`;
      c.beginPath();
      c.arc(p.x - p.r * 0.35, p.y - p.r * 0.4, p.r * 0.22, 0, TAU);
      c.fill();
    }
    // ripples spreading from the photo
    s.next -= dt;
    if (s.next <= 0) { s.next = 0.75; s.rings.push(0); }
    c.shadowColor = '#5fd4ff';
    c.shadowBlur = 10;
    for (let i = s.rings.length - 1; i >= 0; i--) {
      s.rings[i] += dt;
      const k = s.rings[i] / 2.2;
      if (k >= 1) { s.rings.splice(i, 1); continue; }
      c.strokeStyle = `rgba(140, 225, 255, ${0.9 * (1 - k)})`;
      c.lineWidth = 3.5 * (1 - k) + 0.6;
      c.beginPath();
      c.arc(a.x, a.y, a.r + 4 + k * 55, 0, TAU);
      c.stroke();
    }
    c.restore();
    glowRing(c, a, '#5fd4ff', 3, 0.8);
  },
};


function snowflake(c, x, y, size, rot, alpha) {
  c.save();
  c.translate(x, y);
  c.rotate(rot);
  c.strokeStyle = `rgba(225, 242, 255, ${alpha})`;
  c.lineWidth = Math.max(0.6, size * 0.12);
  c.beginPath();
  for (let k = 0; k < 6; k++) {
    c.rotate(TAU / 6);
    c.moveTo(0, 0); c.lineTo(0, -size);
    c.moveTo(0, -size * 0.55); c.lineTo(size * 0.28, -size * 0.78);
    c.moveTo(0, -size * 0.55); c.lineTo(-size * 0.28, -size * 0.78);
  }
  c.stroke();
  c.restore();
}

const ice = {
  id: 'ice', name: 'Frostbite', tip: 'Snowflakes drift down and frost grows round your photo.',
  make: (w, h) => ({
    f: Array.from({ length: 42 }, () => ({ x: rnd(w), y: rnd(h), size: rnd(3, 8), rot: rnd(TAU), vr: rnd(-1, 1), vy: rnd(12, 32), seed: rnd(TAU) })),
    spikes: Array.from({ length: 30 }, (_, i) => ({ ang: (i / 30) * TAU + rnd(-0.05, 0.05), len: rnd(4, 13) })),
  }),
  draw(c, s, t, dt, w, h, a) {
    c.save();
    const g = c.createLinearGradient(0, 0, 0, 50);
    g.addColorStop(0, 'rgba(210, 238, 255, 0.28)');
    g.addColorStop(1, 'rgba(210, 238, 255, 0)');
    c.fillStyle = g;
    c.fillRect(0, 0, w, 50);
    for (const f of s.f) {
      f.y += f.vy * dt;
      f.x += Math.sin(t * 0.8 + f.seed) * 10 * dt;
      f.rot += f.vr * dt;
      if (f.y > h + 10) { f.y = -10; f.x = rnd(w); }
      snowflake(c, f.x, f.y, f.size, f.rot, 0.75);
    }
    // frost spikes round the photo, growing and shrinking slowly
    c.strokeStyle = 'rgba(190, 235, 255, 0.85)';
    c.lineWidth = 1.3;
    c.beginPath();
    for (const sp of s.spikes) {
      const len = sp.len * (0.75 + 0.25 * Math.sin(t * 1.5 + sp.ang * 3));
      c.moveTo(a.x + Math.cos(sp.ang) * (a.r + 3), a.y + Math.sin(sp.ang) * (a.r + 3));
      c.lineTo(a.x + Math.cos(sp.ang) * (a.r + 3 + len), a.y + Math.sin(sp.ang) * (a.r + 3 + len));
    }
    c.stroke();
    // twinkles
    for (let k = 0; k < 4; k++) {
      const x = rnd(w), y = rnd(h), r = rnd(2, 5);
      c.strokeStyle = `rgba(255, 255, 255, ${rnd(0.2, 0.7)})`;
      c.beginPath();
      c.moveTo(x - r, y); c.lineTo(x + r, y); c.moveTo(x, y - r); c.lineTo(x, y + r);
      c.stroke();
    }
    c.restore();
    glowRing(c, a, '#a8e6ff', 2, 0.7);
  },
};

const earth = {
  id: 'earth', name: 'Planet Earth', tip: 'A little spinning Earth and its Moon orbit your photo.',
  make: () => ({
    land: Array.from({ length: 9 }, () => ({ u: rnd(), v: rnd(-0.75, 0.75), rx: rnd(0.18, 0.42), ry: rnd(0.12, 0.3), g: pick(['#4fb05a', '#6cbf4a', '#3d9a52', '#c2a66a']) })),
    stars: Array.from({ length: 30 }, () => ({ x: rnd(), y: rnd(0, 0.3), ph: rnd(TAU) })),
  }),
  draw(c, s, t, dt, w, h, a) {
    c.save();
    for (const st of s.stars) {
      c.fillStyle = `rgba(255, 255, 255, ${0.25 + 0.5 * Math.abs(Math.sin(t * 1.3 + st.ph))})`;
      c.fillRect(st.x * w, st.y * h, 1.4, 1.4);
    }
    const rx = Math.min(a.r + 46, a.x - 16), ry = rx * 0.32, tilt = -0.25;
    c.translate(a.x, a.y);
    c.rotate(tilt);
    c.strokeStyle = 'rgba(140, 200, 255, 0.35)';
    c.setLineDash([3, 5]);
    c.beginPath();
    c.ellipse(0, 0, rx, ry, 0, 0, TAU);
    c.stroke();
    c.setLineDash([]);
    const ang = t * 0.55;
    const gx = Math.cos(ang) * rx, gy = Math.sin(ang) * ry;
    const behind = Math.sin(ang) < 0;
    const R = (behind ? 10 : 14) * Math.min(1, a.r / 40 + 0.3);
    c.rotate(-tilt);
    const [px, py] = [gx * Math.cos(tilt) - gy * Math.sin(tilt), gx * Math.sin(tilt) + gy * Math.cos(tilt)];
    c.globalAlpha = behind ? 0.45 : 1;
    // atmosphere
    const halo = c.createRadialGradient(px, py, R, px, py, R * 1.6);
    halo.addColorStop(0, 'rgba(120, 200, 255, 0.55)');
    halo.addColorStop(1, 'rgba(120, 200, 255, 0)');
    c.fillStyle = halo;
    c.beginPath(); c.arc(px, py, R * 1.6, 0, TAU); c.fill();
    c.save();
    c.beginPath(); c.arc(px, py, R, 0, TAU); c.clip();
    c.fillStyle = '#1f6fd1';
    c.fillRect(px - R, py - R, R * 2, R * 2);
    for (const l of s.land) {
      const u = ((l.u + t * 0.08) % 1) * 2.4 - 1.2;
      c.fillStyle = l.g;
      c.beginPath();
      c.ellipse(px + u * R, py + l.v * R, l.rx * R, l.ry * R, 0, 0, TAU);
      c.fill();
    }
    c.fillStyle = 'rgba(255, 255, 255, 0.85)';
    c.fillRect(px - R, py - R, R * 2, R * 0.18);
    c.fillRect(px - R, py + R * 0.84, R * 2, R * 0.2);
    const shade = c.createRadialGradient(px - R * 0.4, py - R * 0.4, R * 0.2, px, py, R * 1.05);
    shade.addColorStop(0, 'rgba(255, 255, 255, 0.18)');
    shade.addColorStop(0.6, 'rgba(0, 0, 0, 0)');
    shade.addColorStop(1, 'rgba(0, 0, 20, 0.65)');
    c.fillStyle = shade;
    c.fillRect(px - R, py - R, R * 2, R * 2);
    c.restore();
    // the Moon
    const ma = t * 2.2;
    c.fillStyle = '#d8dbe2';
    c.beginPath();
    c.arc(px + Math.cos(ma) * R * 1.9, py + Math.sin(ma) * R * 0.8, R * 0.27, 0, TAU);
    c.fill();
    c.restore();
    glowRing(c, a, '#5fb8ff', 2, 0.5);
  },
};

const wind = {
  id: 'wind', name: 'Cyclone', tip: 'Gusts of wind swirl past and round your photo.',
  make: () => ({ g: [], acc: 0, leaves: [] }),
  draw(c, s, t, dt, w, h, a) {
    s.acc += dt * 3.2;
    while (s.acc > 1) {
      s.acc--;
      s.g.push({ x: -80, y: rnd(h), len: rnd(60, 160), speed: rnd(160, 300), amp: rnd(4, 14), ph: rnd(TAU) });
      if (Math.random() < 0.35) s.leaves.push({ x: -10, y: rnd(h), vx: rnd(70, 140), vy: rnd(-15, 15), rot: rnd(TAU), vr: rnd(-6, 6) });
    }
    c.save();
    c.lineCap = 'round';
    for (let i = s.g.length - 1; i >= 0; i--) {
      const g = s.g[i];
      g.x += g.speed * dt;
      if (g.x - g.len > w + 20) { s.g.splice(i, 1); continue; }
      for (let k = 0; k < 14; k++) {
        const x0 = g.x - (k / 14) * g.len, x1 = g.x - ((k + 1) / 14) * g.len;
        const y = (x) => g.y + Math.sin(x * 0.025 + g.ph) * g.amp;
        c.strokeStyle = `rgba(215, 240, 255, ${0.55 * (1 - k / 14)})`;
        c.lineWidth = 1.6 * (1 - k / 14) + 0.3;
        c.beginPath(); c.moveTo(x0, y(x0)); c.lineTo(x1, y(x1)); c.stroke();
      }
    }
    for (let i = s.leaves.length - 1; i >= 0; i--) {
      const l = s.leaves[i];
      l.x += l.vx * dt; l.y += (l.vy + Math.sin(t * 3 + i) * 20) * dt; l.rot += l.vr * dt;
      if (l.x > w + 20) { s.leaves.splice(i, 1); continue; }
      c.save();
      c.translate(l.x, l.y); c.rotate(l.rot);
      c.fillStyle = 'rgba(140, 220, 120, 0.85)';
      c.beginPath(); c.ellipse(0, 0, 5, 2.4, 0, 0, TAU); c.fill();
      c.restore();
    }
    // a whirlwind round the photo
    for (let k = 0; k < 4; k++) {
      const r = a.r + 6 + k * 6, start = t * (2.4 - k * 0.35) + k * 1.7;
      c.strokeStyle = `rgba(200, 235, 255, ${0.65 - k * 0.12})`;
      c.lineWidth = 2 - k * 0.3;
      c.beginPath(); c.arc(a.x, a.y, r, start, start + 1.3); c.stroke();
      c.beginPath(); c.arc(a.x, a.y, r, start + Math.PI, start + Math.PI + 0.9); c.stroke();
    }
    c.restore();
  },
};

const GLYPHS = 'アイウエオカキクケコサシスセソタチツテトナニヌネノハヒフヘホマミムメモヤユヨラリルレロワ0123456789ABCDEF<>/=+*';
const matrix = {
  id: 'matrix', name: 'Code Rain', tip: 'Glowing green code pours down the whole card, near and far.',
  make(w, h) {
    const layer = (size, gap, speed, depth) => Array.from({ length: Math.ceil(w / gap) + 1 }, (_, i) => ({
      x: i * gap + rnd(-2, 2), y: rnd(-h, h), speed: rnd(speed[0], speed[1]), size, depth,
      len: Math.floor(rnd(10, 26)), g: Array.from({ length: 26 }, () => pick(GLYPHS)),
    }));
    return { cols: [...layer(11, 12, [45, 100], 0.65), ...layer(16, 18, [100, 210], 1)], ring: Array.from({ length: 18 }, () => pick(GLYPHS)) };
  },
  draw(c, s, t, dt, w, h, a) {
    c.save();
    c.fillStyle = 'rgba(0, 40, 14, 0.32)';
    c.fillRect(0, 0, w, h);
    c.textBaseline = 'top';
    c.textAlign = 'center';
    for (const col of s.cols) {
      const step = col.size * 1.15;
      col.y += col.speed * dt;
      if (col.y - col.len * step > h) { col.y = rnd(-150, 0); col.speed *= rnd(0.85, 1.15); col.len = Math.floor(rnd(10, 26)); }
      if (Math.random() < 0.12) col.g[Math.floor(rnd(col.len))] = pick(GLYPHS);
      c.font = `${col.size}px ui-monospace, Consolas, monospace`;
      const side = col.x < 40 || col.x > w - 40;
      for (let k = col.len - 1; k >= 0; k--) {
        const y = col.y - k * step;
        if (y < -step || y > h) continue;
        const where = y < 130 || side ? 1 : 0.62;         // a little softer behind the writing
        const alpha = Math.pow(1 - k / col.len, 0.7) * where * col.depth;
        if (alpha < 0.03) continue;
        if (k === 0) {
          c.shadowColor = '#4dff7c';
          c.shadowBlur = 16;
          c.fillStyle = `rgba(240, 255, 242, ${Math.min(1, alpha * 1.4)})`;
        } else {
          c.shadowBlur = k < 4 ? 8 : 0;
          c.fillStyle = `rgba(${k < 4 ? 150 : 60}, 255, ${k < 4 ? 170 : 110}, ${Math.min(1, alpha * 1.1)})`;
        }
        c.fillText(col.g[k % col.g.length], col.x, y);
      }
    }
    c.shadowBlur = 0;
    // code circling the photo
    c.font = '11px ui-monospace, Consolas, monospace';
    c.textBaseline = 'middle';
    c.shadowColor = '#4dff7c';
    c.shadowBlur = 8;
    if (Math.random() < 0.2) s.ring[Math.floor(rnd(s.ring.length))] = pick(GLYPHS);
    s.ring.forEach((g, k) => {
      const q = t * 0.8 + (k / s.ring.length) * TAU;
      c.fillStyle = `rgba(120, 255, 150, ${0.55 + 0.45 * Math.sin(t * 4 + k)})`;
      c.fillText(g, a.x + Math.cos(q) * (a.r + 14), a.y + Math.sin(q) * (a.r + 14));
    });
    c.restore();
    glowRing(c, a, '#3dff70', 3, 0.8 + 0.2 * Math.sin(t * 6));
  },
};


const circuit = {
  id: 'circuit', name: 'Circuit Board', tip: 'Signals race along glowing circuit traces.',
  make(w, h) {
    const traces = [];
    for (let i = 0; i < 16; i++) {
      const side = i % 4;
      let x = side === 0 ? 0 : side === 1 ? w : rnd(w);
      let y = side < 2 ? rnd(h) : side === 2 ? 0 : h;
      let dx = side === 0 ? 1 : side === 1 ? -1 : 0, dy = side === 2 ? 1 : side === 3 ? -1 : 0;
      const pts = [[x, y]];
      for (let k = 0; k < 4; k++) {
        const len = rnd(18, 55);
        x += dx * len; y += dy * len;
        x = Math.max(4, Math.min(w - 4, x)); y = Math.max(4, Math.min(h - 4, y));
        pts.push([x, y]);
        // turn 45 or 90 degrees
        const turn = pick([-1, 1]) * pick([Math.PI / 4, Math.PI / 2]);
        const ang = Math.atan2(dy, dx) + turn;
        dx = Math.round(Math.cos(ang) * 100) / 100; dy = Math.round(Math.sin(ang) * 100) / 100;
        const toMiddle = Math.hypot(x - w / 2, y - h / 2) < Math.min(w, h) * 0.3;
        if (toMiddle) break;
      }
      const lens = [0];
      for (let k = 1; k < pts.length; k++) lens.push(lens[k - 1] + Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]));
      traces.push({ pts, lens, total: lens[lens.length - 1] });
    }
    return { traces, pulses: traces.map((tr, i) => ({ tr, pos: rnd(tr.total), speed: rnd(50, 110), hue: i % 3 ? 188 : 300 })) };
  },
  draw(c, s, t, dt, w, h, a) {
    const at = (tr, d) => {
      d = Math.max(0, Math.min(tr.total, d));
      let k = 1;
      while (k < tr.lens.length - 1 && tr.lens[k] < d) k++;
      const f = (d - tr.lens[k - 1]) / ((tr.lens[k] - tr.lens[k - 1]) || 1);
      return [tr.pts[k - 1][0] + (tr.pts[k][0] - tr.pts[k - 1][0]) * f, tr.pts[k - 1][1] + (tr.pts[k][1] - tr.pts[k - 1][1]) * f];
    };
    c.save();
    c.lineWidth = 1.5;
    c.strokeStyle = 'rgba(62, 230, 255, 0.2)';
    for (const tr of s.traces) {
      path(c, tr.pts);
      c.stroke();
      const [ex, ey] = tr.pts[tr.pts.length - 1];
      c.beginPath(); c.arc(ex, ey, 2.6, 0, TAU); c.stroke();
    }
    c.globalCompositeOperation = 'lighter';
    for (const p of s.pulses) {
      p.pos += p.speed * dt;
      if (p.pos > p.tr.total + 40) p.pos = -rnd(10, 80);
      for (let k = 0; k < 10; k++) {
        const [x, y] = at(p.tr, p.pos - k * 3);
        if (p.pos - k * 3 < 0 || p.pos - k * 3 > p.tr.total) continue;
        c.fillStyle = `hsla(${p.hue}, 100%, ${70 - k * 3}%, ${1 - k / 10})`;
        c.beginPath(); c.arc(x, y, 2.2 - k * 0.15, 0, TAU); c.fill();
      }
    }
    // a chip outline round the photo, with pins
    const r = a.r + 10, rot = t * 0.3;
    c.strokeStyle = 'rgba(62, 230, 255, 0.6)';
    c.lineWidth = 1.5;
    c.setLineDash([10, 6]);
    c.lineDashOffset = -t * 20;
    c.beginPath(); c.arc(a.x, a.y, r, 0, TAU); c.stroke();
    c.setLineDash([]);
    for (let k = 0; k < 12; k++) {
      const q = rot + (k / 12) * TAU;
      const on = Math.sin(t * 3 + k) > 0.3;
      c.fillStyle = on ? 'rgba(255, 95, 200, 0.95)' : 'rgba(62, 230, 255, 0.5)';
      c.beginPath(); c.arc(a.x + Math.cos(q) * (r + 6), a.y + Math.sin(q) * (r + 6), 2, 0, TAU); c.fill();
    }
    c.restore();
  },
};

const hologram = {
  id: 'hologram', name: 'Hologram', tip: 'A sci-fi scanner frames your profile, with glitches.',
  make: () => ({ glitch: 0, next: 2, slices: [] }),
  draw(c, s, t, dt, w, h, a) {
    c.save();
    c.globalAlpha = 0.85 + 0.15 * Math.random();
    c.strokeStyle = 'rgba(62, 230, 255, 0.12)';
    c.lineWidth = 1;
    c.beginPath();
    for (let x = 0; x <= w; x += 18) { c.moveTo(x, 0); c.lineTo(x, 110); }
    for (let y = 0; y <= 110; y += 18) { c.moveTo(0, y); c.lineTo(w, y); }
    c.stroke();
    const sy = ((t * 70) % (h + 80)) - 40;
    const g = c.createLinearGradient(0, sy - 30, 0, sy + 4);
    g.addColorStop(0, 'rgba(62, 230, 255, 0)');
    g.addColorStop(1, 'rgba(62, 230, 255, 0.22)');
    c.fillStyle = g;
    c.fillRect(0, sy - 30, w, 34);
    // corner brackets
    c.strokeStyle = 'rgba(62, 230, 255, 0.8)';
    c.lineWidth = 2;
    const m = 8, L = 22;
    c.beginPath();
    for (const [x, y, sx, sy2] of [[m, m, 1, 1], [w - m, m, -1, 1], [m, h - m, 1, -1], [w - m, h - m, -1, -1]]) {
      c.moveTo(x, y + sy2 * L); c.lineTo(x, y); c.lineTo(x + sx * L, y);
    }
    c.stroke();
    // a turning targeting ring round the photo
    c.save();
    c.translate(a.x, a.y);
    c.rotate(t * 0.6);
    c.beginPath();
    for (let k = 0; k <= 6; k++) {
      const q = (k / 6) * TAU, r = a.r + 12;
      k ? c.lineTo(Math.cos(q) * r, Math.sin(q) * r) : c.moveTo(Math.cos(q) * r, Math.sin(q) * r);
    }
    c.strokeStyle = 'rgba(62, 230, 255, 0.55)';
    c.lineWidth = 1.2;
    c.stroke();
    c.rotate(-t * 1.6);
    c.strokeStyle = 'rgba(255, 95, 200, 0.75)';
    c.lineWidth = 2;
    for (let k = 0; k < 3; k++) { c.beginPath(); c.arc(0, 0, a.r + 20, (k / 3) * TAU, (k / 3) * TAU + 0.8); c.stroke(); }
    for (let k = 0; k < 36; k++) {
      const q = (k / 36) * TAU, r1 = a.r + 25, r2 = r1 + (k % 3 ? 3 : 6);
      c.beginPath(); c.moveTo(Math.cos(q) * r1, Math.sin(q) * r1); c.lineTo(Math.cos(q) * r2, Math.sin(q) * r2);
      c.strokeStyle = 'rgba(62, 230, 255, 0.4)'; c.lineWidth = 1; c.stroke();
    }
    c.restore();
    c.fillStyle = 'rgba(62, 230, 255, 0.85)';
    c.font = '9px ui-monospace, Consolas, monospace';
    c.fillText(`SYNC ${(97 + Math.sin(t * 2) * 2.5).toFixed(1)}%`, a.x + a.r + 30, a.y - 8);
    c.fillText(`ID ${Math.floor(t * 7) % 2 ? '■' : '□'} VERIFIED`, a.x + a.r + 30, a.y + 4);
    // glitches now and then
    s.next -= dt;
    if (s.next <= 0) { s.next = rnd(1.5, 3.5); s.glitch = 0.18; s.slices = Array.from({ length: 4 }, () => [rnd(h), rnd(3, 10), rnd(-14, 14)]); }
    if (s.glitch > 0) {
      s.glitch -= dt;
      for (const [y, hh, off] of s.slices) {
        c.fillStyle = 'rgba(255, 60, 200, 0.22)'; c.fillRect(off, y, w, hh);
        c.fillStyle = 'rgba(60, 230, 255, 0.22)'; c.fillRect(-off, y + 2, w, hh);
      }
    }
    c.restore();
  },
};

const plasma = {
  id: 'plasma', name: 'Plasma Core', tip: 'An atom-like reactor of plasma rings and electrons.',
  make: () => ({ p: [], acc: 0 }),
  draw(c, s, t, dt, w, h, a) {
    c.save();
    const halo = c.createRadialGradient(a.x, a.y, a.r, a.x, a.y, a.r + 30);
    halo.addColorStop(0, `rgba(190, 80, 255, ${0.45 + 0.15 * Math.sin(t * 4)})`);
    halo.addColorStop(1, 'rgba(190, 80, 255, 0)');
    c.fillStyle = halo;
    c.beginPath(); c.arc(a.x, a.y, a.r + 30, 0, TAU); c.arc(a.x, a.y, a.r, 0, TAU, true); c.fill();
    c.globalCompositeOperation = 'lighter';
    c.lineCap = 'round';
    for (let k = 0; k < 4; k++) {
      const start = t * (1.6 + k * 0.45) * (k % 2 ? -1 : 1) + k;
      c.strokeStyle = `hsla(${270 + k * 22}, 100%, 66%, 0.85)`;
      c.lineWidth = 3 - k * 0.4;
      c.beginPath(); c.arc(a.x, a.y, a.r + 5 + k * 5, start, start + 1.4); c.stroke();
    }
    for (let i = 0; i < 3; i++) {
      const tilt = (i / 3) * Math.PI, rx = a.r + 30, ry = (a.r + 30) * 0.3;
      c.save();
      c.translate(a.x, a.y);
      c.rotate(tilt + 0.3);
      c.strokeStyle = 'rgba(150, 190, 255, 0.25)';
      c.lineWidth = 1;
      c.beginPath(); c.ellipse(0, 0, rx, ry, 0, 0, TAU); c.stroke();
      for (let k = 0; k < 8; k++) {
        const q = t * 2.6 + i * 2 - k * 0.07;
        c.fillStyle = `rgba(160, 230, 255, ${1 - k / 8})`;
        c.beginPath(); c.arc(Math.cos(q) * rx, Math.sin(q) * ry, 3 - k * 0.3, 0, TAU); c.fill();
      }
      c.restore();
    }
    s.acc += dt * 30;
    while (s.acc > 1) {
      s.acc--;
      const max = rnd(2, 4);
      s.p.push({ x: rnd(w), y: h + 4, vx: rnd(-6, 6), vy: rnd(-40, -15), life: max, max });
    }
    stepParticles(s.p, dt, 120);
    for (const p of s.p) {
      c.fillStyle = `rgba(200, 120, 255, ${0.7 * (p.life / p.max)})`;
      c.fillRect(p.x, p.y, 2, 2);
    }
    if (Math.random() < 0.3) {
      const q = rnd(TAU), r1 = a.r + 22;
      c.strokeStyle = 'rgba(230, 200, 255, 0.8)';
      c.lineWidth = 1;
      path(c, boltPoints(a.x + Math.cos(q) * r1, a.y + Math.sin(q) * r1, a.x + Math.cos(q) * (r1 + 18), a.y + Math.sin(q) * (r1 + 18), 0.5));
      c.stroke();
    }
    c.restore();
  },
};

const galaxy = {
  id: 'galaxy', name: 'Galaxy', tip: 'A spiral galaxy turns in the banner among twinkling stars.',
  make: (w, h) => ({
    stars: Array.from({ length: 80 }, () => ({ x: rnd(w), y: rnd(h), s: rnd(0.6, 1.8), ph: rnd(TAU), sp: rnd(0.8, 3) })),
    arm: Array.from({ length: 260 }, (_, i) => ({ i, arm: i % 2, jitter: [rnd(-4, 4), rnd(-4, 4)] })),
    shoot: null, next: 2,
  }),
  draw(c, s, t, dt, w, h, a) {
    c.save();
    const cx = w * 0.74, cy = 50;
    const neb = c.createRadialGradient(cx, cy, 0, cx, cy, 90);
    neb.addColorStop(0, 'rgba(200, 140, 255, 0.35)');
    neb.addColorStop(0.5, 'rgba(90, 80, 220, 0.15)');
    neb.addColorStop(1, 'rgba(40, 40, 120, 0)');
    c.fillStyle = neb;
    c.fillRect(cx - 90, cy - 90, 180, 180);
    for (const st of s.stars) {
      const tw = 0.25 + 0.75 * Math.abs(Math.sin(t * st.sp + st.ph));
      const fade = st.y < 120 || st.x < 30 || st.x > w - 30 ? 1 : 0.35;
      c.fillStyle = `rgba(230, 235, 255, ${tw * fade})`;
      c.fillRect(st.x, st.y, st.s, st.s);
    }
    c.globalCompositeOperation = 'lighter';
    for (const p of s.arm) {
      const q = p.i * 0.045 + p.arm * Math.PI + t * 0.25;
      const r = p.i * 0.28;
      const k = p.i / 260;
      c.fillStyle = `hsla(${280 - k * 90}, 90%, ${75 - k * 25}%, ${0.9 - k * 0.6})`;
      c.fillRect(cx + Math.cos(q) * r + p.jitter[0] * k, cy + Math.sin(q) * r * 0.55 + p.jitter[1] * k, 1.6, 1.6);
    }
    c.fillStyle = 'rgba(255, 245, 230, 0.9)';
    c.beginPath(); c.arc(cx, cy, 4, 0, TAU); c.fill();
    s.next -= dt;
    if (s.next <= 0) { s.next = rnd(2.5, 5); s.shoot = { x: rnd(w * 0.1, w * 0.6), y: rnd(10, 60), life: 0.7 }; }
    if (s.shoot) {
      const sh = s.shoot;
      sh.life -= dt; sh.x += 320 * dt; sh.y += 90 * dt;
      if (sh.life <= 0) s.shoot = null;
      else {
        const g = c.createLinearGradient(sh.x - 60, sh.y - 17, sh.x, sh.y);
        g.addColorStop(0, 'rgba(255, 255, 255, 0)');
        g.addColorStop(1, `rgba(255, 255, 255, ${sh.life})`);
        c.strokeStyle = g; c.lineWidth = 1.6;
        c.beginPath(); c.moveTo(sh.x - 60, sh.y - 17); c.lineTo(sh.x, sh.y); c.stroke();
      }
    }
    c.restore();
    glowRing(c, a, '#b58cff', 2, 0.6);
  },
};

const cybergrid = {
  id: 'cybergrid', name: 'Synthwave', tip: 'A neon grid speeds along under a retro sunset.',
  make: () => ({}),
  draw(c, s, t, dt, w, h, a) {
    c.save();
    // striped sunset sun in the banner
    const sx = w * 0.78, sy = 62, R = 34;
    c.save();
    c.beginPath(); c.arc(sx, sy, R, 0, TAU); c.clip();
    const sun = c.createLinearGradient(0, sy - R, 0, sy + R);
    sun.addColorStop(0, '#ffe066'); sun.addColorStop(0.55, '#ff6fa8'); sun.addColorStop(1, '#a04dff');
    c.fillStyle = sun;
    c.fillRect(sx - R, sy - R, R * 2, R * 2);
    c.globalCompositeOperation = 'destination-out';
    for (let k = 0; k < 6; k++) {
      const y = sy + R * 0.1 + k * 6 + ((t * 8) % 6);
      c.fillRect(sx - R, y, R * 2, 1.2 + k * 0.5);
    }
    c.restore();
    // the grid along the bottom
    const y0 = h - 120;
    const horizon = c.createLinearGradient(0, y0 - 6, 0, y0 + 6);
    horizon.addColorStop(0, 'rgba(255, 95, 200, 0)');
    horizon.addColorStop(0.5, 'rgba(255, 95, 200, 0.7)');
    horizon.addColorStop(1, 'rgba(255, 95, 200, 0)');
    c.fillStyle = horizon;
    c.fillRect(0, y0 - 6, w, 12);
    c.lineWidth = 1.2;
    const N = 12;
    for (let i = 0; i < N; i++) {
      const p = (i + ((t * 0.9) % 1)) / N;
      const y = y0 + p * p * (h - y0);
      c.strokeStyle = `rgba(255, 95, 200, ${0.15 + p * 0.55})`;
      c.beginPath(); c.moveTo(0, y); c.lineTo(w, y); c.stroke();
    }
    for (let j = -10; j <= 10; j++) {
      c.strokeStyle = 'rgba(62, 230, 255, 0.35)';
      c.beginPath(); c.moveTo(w / 2 + j * 8, y0); c.lineTo(w / 2 + j * (w / 6), h); c.stroke();
    }
    c.restore();
    glowRing(c, a, '#ff5fa2', 2.2, 0.6 + 0.25 * Math.sin(t * 3));
    glowRing(c, a, '#3ee6ff', 1.2, 0.6, 8);
  },
};

export const EFFECTS = [lightning, fire, water, ice, earth, wind, matrix, circuit, hologram, plasma, galaxy, cybergrid];

/* ================================================================ players */

// One animation loop draws every effect canvas on screen (the card and the previews).
const players = new Set();
let running = false;
let last = 0;

function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000 || 0.016);
  last = now;
  for (const p of players) p.tick(now / 1000, dt);
  if (players.size) requestAnimationFrame(frame); else running = false;
}

// Plays an effect on a canvas. anchor() says where the profile photo is, in the
// canvas's own CSS pixels. Returns { set(id), stop() }.
export function play(canvas, id, anchor) {
  const c = canvas.getContext('2d');
  let effect = EFFECTS.find((e) => e.id === id) ?? null;
  let state = null, w = 0, h = 0;
  const player = {
    tick(t, dt) {
      if (!canvas.isConnected) return;
      const box = canvas.getBoundingClientRect();
      if (!box.width || !box.height) return;
      const dpr = Math.min(2, devicePixelRatio || 1);
      if (Math.round(box.width) !== w || Math.round(box.height) !== h) {
        w = Math.round(box.width); h = Math.round(box.height);
        canvas.width = w * dpr; canvas.height = h * dpr;
        state = null;
      }
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      c.clearRect(0, 0, w, h);
      if (!effect) return;
      state ??= effect.make(w, h);
      try {
        effect.draw(c, state, t, dt, w, h, anchor(w, h));
      } catch (error) {
        console.error('profile effect', effect.id, error);
        effect = null;
      }
    },
  };
  players.add(player);
  if (!running) { running = true; last = performance.now(); requestAnimationFrame(frame); }
  return {
    set(next) { effect = EFFECTS.find((e) => e.id === next) ?? null; state = null; },
    stop() { players.delete(player); c.clearRect(0, 0, canvas.width, canvas.height); },
  };
}