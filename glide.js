// Panels that move. Every floating panel can be picked up by its grip (or any empty part
// of it) and follows the pointer on a soft spring; let go and it glides on a little, then
// settles inside the view. The two side panels can be pulled off the edge as well.
//   double-click the grip       back to its own place
//   arrow keys on the grip      move it without a mouse (Shift: further), Home puts it back
// Places are remembered in this browser.

const KEY = 'techsparx.glide', GAP = 8;
const SMALL = matchMedia('(max-width: 820px)'), CALM = matchMedia('(prefers-reduced-motion: reduce)');
const clamp = (v, a, b) => Math.min(Math.max(v, a), Math.max(a, b));
const PANELS = [
  ['#cadPanel', 'Part Workshop'], ['#actionPill', 'quick actions'], ['#tools', 'tools'], ['#viewButtons', 'view buttons'], ['#toolOptions', 'tool options'],
  ['#mapBar', 'map bar'], ['#surfaceDrawer', 'surface panel'], ['#motionPanel', 'motion panel'], ['#circuitPanel', 'circuit panel'], ['.look-panel', 'look panel'], ['.bl-outliner', 'outliner'], ['#handPanel', 'hand panel'],
  ['#library', 'shapes panel', 'left'], ['#inspector', 'properties panel', 'right'],
];
const CONTROL = 'button:not(.glide-grip), input, select, textarea, label, a, summary, canvas, video, [contenteditable], [role="slider"], .item';

export function initGlide(app) {
  const stage = document.querySelector('#stage'), all = new Map();
  let saved = {}, ticking = 0, last = 0;
  try { saved = JSON.parse(localStorage.getItem(KEY)) || {}; } catch { /* nothing saved */ }
  const keep = () => { try { localStorage.setItem(KEY, JSON.stringify(saved)); } catch { /* private window */ } };
  const num = (v) => (Number.isFinite(v) ? v : 0);

  const paint = (p) => {
    p.el.style.translate = p.x || p.y ? `${p.x.toFixed(2)}px ${p.y.toFixed(2)}px` : '';
    p.el.style.rotate = Math.abs(p.tilt) > 0.02 ? `${p.tilt.toFixed(3)}deg` : '';
  };
  // where the panel may go, as offsets from its own place
  function room(p) {
    const r = p.el.getBoundingClientRect();
    if (!r.width) return null;
    const s = p.side ? { left: 0, top: stage.getBoundingClientRect().top, right: innerWidth, bottom: innerHeight } : stage.getBoundingClientRect(), left = r.left - p.x, top = r.top - p.y;
    return { x0: s.left + GAP - left, x1: s.right - GAP - r.width - left, y0: s.top + GAP - top, y1: s.bottom - GAP - r.height - top };
  }
  const inside = (p, x, y) => { const b = room(p); return b ? [clamp(x, b.x0, b.x1), clamp(y, b.y0, b.y1)] : [x, y]; };
  // past the edge it still gives a little, like elastic
  const elastic = (v, a, b) => (b < a ? a : v < a ? a + (v - a) * 0.22 : v > b ? b + (v - b) * 0.22 : v);

  function step(now) {
    const dt = Math.min(0.05, (now - last) / 1000 || 0.016);
    last = now;
    let busy = false;
    for (const p of all.values()) {
      if (!p.moving) continue;
      const w = p.held ? 30 : 12, damp = p.held ? 2 * w : 2 * w * 0.86, n = Math.ceil(dt / 0.005), h = dt / n;
      for (let i = 0; i < n; i++) {
        p.vx += ((p.tx - p.x) * w * w - p.vx * damp) * h; p.vy += ((p.ty - p.y) * w * w - p.vy * damp) * h;
        p.x += p.vx * h; p.y += p.vy * h;
      }
      const lean = p.leans && !CALM.matches ? clamp(p.vx * 0.0011, -1.5, 1.5) : 0;
      p.tilt += (lean - p.tilt) * Math.min(1, dt * 14);
      if (CALM.matches || (!p.held && Math.hypot(p.tx - p.x, p.ty - p.y) < 0.15 && Math.hypot(p.vx, p.vy) < 3 && Math.abs(p.tilt) < 0.03)) { p.x = p.tx; p.y = p.ty; p.vx = p.vy = p.tilt = 0; p.moving = p.held; if (!p.held) p.el.classList.remove('gliding'); }
      paint(p);
      busy ||= p.moving;
    }
    ticking = busy ? requestAnimationFrame(step) : 0;
  }
  function move(p, x, y) {
    p.tx = x; p.ty = y; p.moving = true;
    if (!ticking) { last = performance.now(); ticking = requestAnimationFrame(step); }
  }
  const remember = (p) => { if (p.tx || p.ty || p.free) saved[p.id] = { x: Math.round(p.tx), y: Math.round(p.ty), free: p.free || undefined }; else delete saved[p.id]; keep(); };

  function setFree(p, free) {
    if (!p.side || p.free === free) return;
    const was = p.el.getBoundingClientRect();
    p.free = free;
    document.body.classList.toggle(p.side === 'left' ? 'lib-free' : 'insp-free', free);
    p.x = p.y = 0; p.vx = p.vy = 0; p.tilt = 0; paint(p);
    if (free) { const r = p.el.getBoundingClientRect(); p.x = was.left - r.left; p.y = was.top - r.top; paint(p); }
  }
  function home(p) {
    if (p.side) setFree(p, false);
    p.el.classList.add('gliding');
    move(p, 0, 0); remember(p);
  }
  function settle(p, x, y) { [p.tx, p.ty] = inside(p, x, y); move(p, p.tx, p.ty); remember(p); }

  function take(p, e) {
    if (e.button || SMALL.matches || p.held) return;
    const grip = e.target.closest('.glide-grip'), el = p.el;
    if (!grip) {
      if (e.target.closest(CONTROL) || (p.side && !p.free)) return;
      const r = el.getBoundingClientRect(), scrolls = el.scrollHeight > el.clientHeight + 2;
      if (scrolls && (e.clientX > r.left + el.clientWidth || (e.pointerType !== 'mouse' && !e.target.closest('header')))) return;
      e.preventDefault();
    }
    const from = { x: e.clientX, y: e.clientY }, trail = [[e.timeStamp, e.clientX, e.clientY]];
    let ox = p.x, oy = p.y, started = false, box = null;
    const go = (ev) => {
      if (ev.pointerId !== e.pointerId) return;
      const dx = ev.clientX - from.x, dy = ev.clientY - from.y;
      if (!started) {
        if (Math.hypot(dx, dy) < 4) return;
        started = p.held = true;
        try { el.setPointerCapture(e.pointerId); } catch { /* the pointer has gone */ }
        if (p.side && !p.free) { setFree(p, true); ox = p.x; oy = p.y; }
        p.el.style.rotate = ''; box = room(p);
        el.classList.add('held', 'gliding');
        document.body.classList.add('panel-held');
      }
      trail.push([ev.timeStamp, ev.clientX, ev.clientY]);
      while (trail.length > 2 && ev.timeStamp - trail[0][0] > 90) trail.shift();
      const x = ox + dx, y = oy + dy;
      move(p, box ? elastic(x, box.x0, box.x1) : x, box ? elastic(y, box.y0, box.y1) : y);
      if (p.side) document.body.classList.toggle('dock-near', near(p, ev));
    };
    const end = (ev) => {
      if (ev.type === 'keydown' ? ev.key !== 'Escape' : ev.pointerId !== e.pointerId) return;
      removeEventListener('pointermove', go); removeEventListener('pointerup', end); removeEventListener('pointercancel', end); removeEventListener('keydown', end, true);
      if (!started) return;
      p.held = false;
      el.classList.remove('held');
      document.body.classList.remove('panel-held', 'dock-near');
      if (ev.type === 'keydown') { ev.preventDefault(); ev.stopPropagation(); settle(p, ox, oy); return; }
      if (p.side && near(p, ev)) { home(p); return; }
      // it keeps some of the speed it was let go with
      const a = trail[0], b = trail.at(-1), t = (b[0] - a[0]) / 1000, fresh = ev.timeStamp - b[0] < 70 && t > 0.008, k = CALM.matches || !fresh ? 0 : 0.14 / t;
      settle(p, p.tx + clamp((b[1] - a[1]) * k, -320, 320), p.ty + clamp((b[2] - a[2]) * k, -320, 320));
    };
    addEventListener('pointermove', go); addEventListener('pointerup', end); addEventListener('pointercancel', end); addEventListener('keydown', end, true);
  }
  const near = (p, e) => (p.side === 'left' ? e.clientX < 26 : e.clientX > innerWidth - 26);

  function adopt(sel, name, side) {
    const el = document.querySelector(sel);
    if (!el || all.has(sel)) return;
    const s = saved[sel] ?? {}, p = { id: sel, el, side, name, x: num(s.x), y: num(s.y), tx: num(s.x), ty: num(s.y), vx: 0, vy: 0, tilt: 0, free: false, held: false, moving: false, leans: getComputedStyle(el).transform === 'none' };
    all.set(sel, p);
    el.classList.add('glides');
    if (sel !== '#cadPanel') grip(p);
    el.addEventListener('pointerdown', (e) => take(p, e));
    el.addEventListener('dblclick', (e) => { if (e.target.closest('.glide-grip') || (!e.target.closest(CONTROL) && e.target.closest('header'))) home(p); });
    el.addEventListener('keydown', (e) => {
      if (!e.target.closest?.('.glide-grip') || SMALL.matches) return;
      const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key], far = e.shiftKey ? 80 : 20;
      if (!d && e.key !== 'Home') return;
      e.preventDefault(); e.stopPropagation();
      if (!d) { home(p); return; }
      if (side) setFree(p, true);
      el.classList.add('gliding');
      settle(p, (p.moving ? p.tx : p.x) + d[0] * far, (p.moving ? p.ty : p.y) + d[1] * far);
    });
    if (side && s.free && !SMALL.matches) { setFree(p, true); p.x = p.tx = num(s.x); p.y = p.ty = num(s.y); }
    if (!SMALL.matches) paint(p);
    // shown again, or a different size: still inside the view
    new ResizeObserver(() => fit(p)).observe(el);
  }
  function fit(p) {
    if (p.held || SMALL.matches || (p.side && !p.free)) return;
    if (!p.tx && !p.ty) return;
    const want = saved[p.id] ?? { x: p.tx, y: p.ty }, [x, y] = inside(p, num(want.x), num(want.y));
    if (Math.hypot(x - p.tx, y - p.ty) > 0.5) move(p, x, y);
  }
  function grip(p, into = p.el) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'glide-grip'; b.setAttribute('aria-label', `Move the ${p.name}: drag, or use the arrow keys`); b.title = 'Drag to move. Double-click to put back.';
    into.prepend(b);
    return b;
  }

  const adoptAll = () => PANELS.forEach((x) => adopt(...x));
  adoptAll();
  new MutationObserver(() => { adoptAll(); for (const p of all.values()) if (p.id !== '#cadPanel' && !p.el.querySelector(':scope > .glide-grip')) grip(p); }).observe(stage, { childList: true });
  new ResizeObserver(() => { for (const p of all.values()) fit(p); }).observe(stage);
  SMALL.addEventListener('change', () => { for (const p of all.values()) { if (SMALL.matches) { p.el.style.translate = p.el.style.rotate = ''; if (p.side) document.body.classList.remove('lib-free', 'insp-free'); } else { if (p.free) document.body.classList.add(p.side === 'left' ? 'lib-free' : 'insp-free'); paint(p); fit(p); } } });

  /* a lit line from a panel to the thing it is editing */
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.id = 'tether'; svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML = '<path class="glow"/><path class="wire"/><circle r="4.5"/>';
  stage.append(svg);
  const paths = svg.querySelectorAll('path'), dot = svg.querySelector('circle');
  let ends = null, drawn = '';
  app.frameHooks.push(() => {
    const at = ends && !SMALL.matches && !ends.el.hidden ? ends.point() : null;
    if (!at) { if (drawn) { svg.style.display = 'none'; drawn = ''; } return; }
    const s = stage.getBoundingClientRect(), r = ends.el.getBoundingClientRect(), x = at.x, y = at.y, left = r.left - s.left, right = r.right - s.left, top = r.top - s.top, bottom = r.bottom - s.top;
    const over = x > left - 14 && x < right + 14;
    const d = over ? '' : (() => { const out = x > right, ax = out ? right : left, ay = clamp(y, top + 34, bottom - 24), mid = ax + (x - ax) * 0.45; return `M${ax.toFixed(1)} ${ay.toFixed(1)}H${mid.toFixed(1)}L${x.toFixed(1)} ${y.toFixed(1)}`; })();
    if (d === drawn) return;
    drawn = d || ' ';
    svg.style.display = d ? 'block' : 'none';
    if (d) { paths.forEach((p) => p.setAttribute('d', d)); dot.setAttribute('cx', x); dot.setAttribute('cy', y); }
  });

  app.glide = { home: (sel) => { const p = all.get(sel); if (p) home(p); }, grip: (el, name) => grip({ name }, el), tether: (el, point) => { ends = el ? { el, point } : null; }, panels: all };
}
