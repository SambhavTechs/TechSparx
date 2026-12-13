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

const lightning = {
  id: 'lightning', name: 'Lightning', tip: 'Bolts of lightning strike around your photo.',
  make: () => ({ bolts: [], next: 0.2 }),
  draw(c, s, t, dt, w, h, a) {
    s.next -= dt;
    if (s.next <= 0) {
      s.next = rnd(0.45, 1.3);
      const ang = rnd(TAU);
      const tx = a.x + Math.cos(ang) * a.r * 1.1, ty = a.y + Math.sin(ang) * a.r * 1.1;
      const fromTop = Math.random() < 0.65;
      const x1 = fromTop ? rnd(w) : pick([0, w]), y1 = fromTop ? 0 : rnd(h * 0.4);
      const main = boltPoints(x1, y1, fromTop ? tx : rnd(w * 0.2, w * 0.8), fromTop ? ty : rnd(h * 0.05, h * 0.3));
      const branches = [];
      for (let k = 0; k < 3; k++) {
        const [bx, by] = main[Math.floor(rnd(main.length * 0.2, main.length * 0.8))];
        branches.push(boltPoints(bx, by, bx + rnd(-70, 70), by + rnd(20, 70), 0.5));
      }
      s.bolts.push({ main, branches, life: 0.5, max: 0.5 });
    }
    c.save();
    c.globalCompositeOperation = 'lighter';
    c.lineJoin = 'round';
    for (let i = s.bolts.length - 1; i >= 0; i--) {
      const b = s.bolts[i];
      b.life -= dt;
      if (b.life <= 0) { s.bolts.splice(i, 1); continue; }
      const f = b.life / b.max;
      if (Math.random() < 0.18) continue;                      // flicker
      if (f > 0.85) { c.fillStyle = `rgba(160, 210, 255, ${0.08 * f})`; c.fillRect(0, 0, w, h); }
      for (const [pts, width] of [[b.main, 1], ...b.branches.map((p) => [p, 0.55])]) {
        path(c, pts);
        c.strokeStyle = `rgba(120, 190, 255, ${0.35 * f})`;
        c.lineWidth = 7 * width;
        c.stroke();
        c.strokeStyle = `rgba(235, 248, 255, ${0.95 * f})`;
        c.lineWidth = 1.6 * width;
        c.stroke();
      }
    }
    // little sparks crackling round the photo
    for (let k = 0; k < 3; k++) {
      const ang = rnd(TAU), len = rnd(0.25, 0.6);
      const pts = [];
      for (let i = 0; i <= 6; i++) {
        const q = ang + (len * i) / 6, rr = a.r + 5 + rnd(-3, 5);
        pts.push([a.x + Math.cos(q) * rr, a.y + Math.sin(q) * rr]);
      }
      path(c, pts);
      c.strokeStyle = `rgba(170, 225, 255, ${rnd(0.3, 0.8)})`;
      c.lineWidth = 1.2;
      c.stroke();
    }
    c.restore();
    glowRing(c, a, '#7cc8ff', 2, 0.5 + 0.3 * Math.sin(t * 9));
  },
};

const fire = {
  id: 'fire', name: 'Inferno', tip: 'Flames and embers rise from the bottom and around your photo.',
  make: () => ({ p: [], acc: 0 }),
  draw(c, s, t, dt, w, h, a) {
    s.acc += dt * 90;
    while (s.acc > 1) {
      s.acc--;
      const ring = Math.random() < 0.35;
      const ang = rnd(Math.PI * 1.05, Math.PI * 1.95);
      const max = rnd(0.8, 2.2);
      s.p.push(ring
        ? { x: a.x + Math.cos(ang) * (a.r + 2), y: a.y + Math.sin(ang) * (a.r + 2), vx: rnd(-8, 8), vy: rnd(-45, -20), life: max * 0.6, max: max * 0.6, size: rnd(1.5, 3.5), seed: rnd(TAU) }
        : { x: rnd(w), y: h + 4, vx: rnd(-10, 10), vy: rnd(-90, -35), life: max, max, size: rnd(1.5, 4), seed: rnd(TAU) });
    }
    stepParticles(s.p, dt, 320);
    c.save();
    // glowing bed of flames along the bottom
    const g = c.createLinearGradient(0, h, 0, h - 90);
    g.addColorStop(0, 'rgba(255, 90, 20, 0.45)');
    g.addColorStop(1, 'rgba(255, 90, 20, 0)');
    c.fillStyle = g;
    c.beginPath();
    c.moveTo(0, h);
    for (let x = 0; x <= w; x += 6) {
      const y = h - 30 - 26 * Math.abs(Math.sin(x * 0.035 + t * 2.6)) * (0.6 + 0.4 * Math.sin(x * 0.011 - t * 1.3));
      c.lineTo(x, y);
    }
    c.lineTo(w, h);
    c.fill();
    c.globalCompositeOperation = 'lighter';
    for (const p of s.p) {
      const f = p.life / p.max;
      p.x += Math.sin(t * 4 + p.seed) * 12 * dt;
      c.fillStyle = `hsla(${12 + 40 * f}, 100%, ${45 + 25 * f}%, ${0.85 * f})`;
      c.beginPath();
      c.arc(p.x, p.y, p.size * (0.4 + 0.6 * f), 0, TAU);
      c.fill();
    }
    c.restore();
    glowRing(c, a, '#ff7a2a', 2.5, 0.55 + 0.25 * Math.sin(t * 7));
  },
};

const water = {
  id: 'water', name: 'Ocean', tip: 'Waves, bubbles and ripples around your photo.',
  make: () => ({ b: [], acc: 0, rings: [], next: 0 }),
  draw(c, s, t, dt, w, h, a) {
    s.acc += dt * 14;
    while (s.acc > 1) {
      s.acc--;
      const max = rnd(3, 6);
      s.b.push({ x: rnd(w), y: h + 6, vx: 0, vy: rnd(-55, -25), life: max, max, r: rnd(1.5, 5), seed: rnd(TAU) });
    }
    stepParticles(s.b, dt, 90);
    s.next -= dt;
    if (s.next <= 0) { s.next = 1.1; s.rings.push(0); }
    c.save();
    for (let i = 0; i < 3; i++) {
      c.fillStyle = `rgba(40, ${140 + i * 25}, 255, ${0.13 + i * 0.05})`;
      c.beginPath();
      c.moveTo(0, h);
      for (let x = 0; x <= w; x += 5) {
        c.lineTo(x, h - 42 + i * 13 + Math.sin(x * 0.02 + t * (1.1 + i * 0.35) + i) * 7 + Math.sin(x * 0.051 - t * 1.7) * 3);
      }
      c.lineTo(w, h);
      c.fill();
    }
    for (const p of s.b) {
      const f = Math.min(1, p.life / p.max * 2);
      p.x += Math.sin(t * 2.5 + p.seed) * 14 * dt;
      c.strokeStyle = `rgba(180, 235, 255, ${0.6 * f})`;
      c.lineWidth = 1;
      c.beginPath();
      c.arc(p.x, p.y, p.r, 0, TAU);
      c.stroke();
      c.fillStyle = `rgba(255, 255, 255, ${0.6 * f})`;
      c.beginPath();
      c.arc(p.x - p.r * 0.35, p.y - p.r * 0.35, p.r * 0.25, 0, TAU);
      c.fill();
    }
    for (let i = s.rings.length - 1; i >= 0; i--) {
      s.rings[i] += dt;
      const k = s.rings[i] / 2.4;
      if (k >= 1) { s.rings.splice(i, 1); continue; }
      c.strokeStyle = `rgba(90, 200, 255, ${0.6 * (1 - k)})`;
      c.lineWidth = 2 * (1 - k) + 0.5;
      c.beginPath();
      c.arc(a.x, a.y, a.r + 3 + k * 42, 0, TAU);
      c.stroke();
    }
    c.restore();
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

const GLYPHS = 'アイウエオカキクケコサシスセソタチツテトナニヌネノハヒフヘホ0123456789ABCDEF<>/=+';
const matrix = {
  id: 'matrix', name: 'Code Rain', tip: 'Green code pours down the banner and the sides.',
  make: (w, h) => ({
    cols: Array.from({ length: Math.ceil(w / 13) }, (_, i) => ({ x: i * 13 + 2, y: rnd(-h, h * 0.5), speed: rnd(50, 130), g: Array.from({ length: 16 }, () => pick(GLYPHS)) })),
  }),
  draw(c, s, t, dt, w, h, a) {
    c.save();
    c.font = '12px ui-monospace, Consolas, monospace';
    c.textBaseline = 'top';
    for (const col of s.cols) {
      col.y += col.speed * dt;
      if (col.y - 16 * 14 > h) { col.y = rnd(-120, 0); col.speed = rnd(50, 130); }
      if (Math.random() < 0.05) col.g[Math.floor(rnd(16))] = pick(GLYPHS);
      const side = col.x < 34 || col.x > w - 40;
      for (let k = 0; k < 16; k++) {
        const y = col.y - k * 14;
        if (y < -14 || y > h) continue;
        const where = y < 120 ? 1 : side ? 0.8 : 0.1;    // keep the writing readable
        const alpha = (1 - k / 16) * where;
        if (alpha < 0.03) continue;
        c.fillStyle = k === 0 ? `rgba(220, 255, 225, ${alpha})` : `rgba(40, 255, 110, ${alpha * 0.8})`;
        c.fillText(col.g[k], col.x, y);
      }
    }
    c.restore();
    glowRing(c, a, '#30ff7a', 2, 0.55 + 0.2 * Math.sin(t * 5));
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
