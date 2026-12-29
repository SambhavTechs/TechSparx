// The first-time tour, like a simulation game's: a welcome card to pick the look, then
// the screen dims a little and a glowing arrow points at one part of TechSparx at a time.
// It runs once per browser (and again after signing in if it never ran there);
// Replay Tutorial (Account Settings, or How to Start) runs it again.
import { picker, previewFonts } from './appearance.js';

const DONE = 'techsparx.tour.v1';
const STEPS = [
  { target: '#library', phone: '#libToggle', title: 'Your vault', text: 'Real people, cars, buildings, shapes and 771 ready-made models. Click one to add it, or type in the search box.' },
  { target: '#dock', title: 'Your tool dock', text: 'Move, Rotate, Scale, Clay Sculpt, Carve Hole and the Camera Lens. More opens walls and rooms, machines and circuits.' },
  { target: '#shellBar', title: 'Two modes and a green button', text: 'Mode 1 builds things and characters. Mode 2 draws roads, cities and weather. Play Game drops you into whatever you made.' },
  { target: '#inspector', phone: false, title: 'Part Settings and Wiggle', text: 'Click any shape you added: its size, colour, Part Settings and Wiggle show up here.' },
  { target: '#accountBtn', title: 'Your profile', text: 'Your badges, photo, banner and effects. Account Settings on your profile is where you change the look again.', out: 'Sign in here to get a profile with badges, a photo and effects. Its Account Settings is where you change the look again.' },
];
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const seen = () => { try { return localStorage.getItem(DONE) === 'yes'; } catch { return true; } };

// Puts the bright hole over a part of the screen, the card beside it and the arrow between them. Gives back the arrow's
// movement, to stop it later. The Animate tutorial (animate-tour.js) uses it too, and may ask for a side.
export function pointAt(root, r, want = null) {
  const hole = root.querySelector('.tour-hole'), arrow = root.querySelector('.tour-arrow'), card = root.querySelector('.tour-card'), pad = 8;
  Object.assign(hole.style, { left: `${r.left - pad}px`, top: `${r.top - pad}px`, width: `${r.width + pad * 2}px`, height: `${r.height + pad * 2}px` });

  // The side with the most room gets the card.
  const cw = card.offsetWidth, ch = card.offsetHeight, gap = 70;
  const room = { right: innerWidth - r.right, left: r.left, below: innerHeight - r.bottom, above: r.top };
  // A short, wide part (like a button in the top bar) gets the card below or above it.
  const sides = r.height < 120 ? { below: room.below, above: room.above } : room;
  const side = want ?? Object.entries(sides).sort((a, b) => b[1] - a[1])[0][0];
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  let x, y, angle;
  if (side === 'right' || side === 'left') {
    y = clamp(r.top + r.height / 2 - ch / 2, 12, innerHeight - ch - 12);
    x = side === 'right' ? r.right + gap : r.left - gap - cw;
    angle = side === 'right' ? 180 : 0;
  } else {
    x = clamp(r.left + r.width / 2 - cw / 2, 12, innerWidth - cw - 12);
    y = side === 'below' ? r.bottom + gap : r.top - gap - ch;
    angle = side === 'below' ? 270 : 90;
  }
  Object.assign(card.style, { left: `${clamp(x, 12, innerWidth - cw - 12)}px`, top: `${clamp(y, 12, innerHeight - ch - 12)}px` });

  // The arrow sits in the gap and points at the part.
  const ax = side === 'right' ? r.right + 14 : side === 'left' ? r.left - 58 : r.left + r.width / 2 - 22;
  const ay = side === 'below' ? r.bottom + 14 : side === 'above' ? r.top - 58 : r.top + r.height / 2 - 22;
  arrow.hidden = false;
  Object.assign(arrow.style, { left: `${ax}px`, top: `${ay}px`, rotate: `${angle}deg` });
  return calm.matches ? null : arrow.animate([{ translate: '0 0' }, { translate: `${angle === 0 ? 10 : angle === 180 ? -10 : 0}px ${angle === 90 ? 10 : angle === 270 ? -10 : 0}px` }],
    { duration: 700, direction: 'alternate', iterations: Infinity, easing: 'ease-in-out' });
}

export function initTour(app) {
  const { $ } = app;
  let root = null, step = -1, bob = null;

  const make = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const button = (label, className, onClick) => {
    const b = make('button', `btn ${className}`);
    b.type = 'button';
    b.append(make('span', '', label));
    b.addEventListener('click', onClick);
    return b;
  };

  function start() {
    if (root) return;
    $('#welcome').hidden = true;
    $('#auth').hidden = true;
    app.closers.forEach((close) => close());
    root = make('div', 'tour');
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-label', 'TechSparx tour');
    root.append(make('div', 'tour-hole'), make('div', 'tour-arrow'), make('div', 'tour-card'));
    root.querySelector('.tour-arrow').innerHTML = '<svg viewBox="0 0 48 48" aria-hidden="true"><path d="M8 24h28M24 10l14 14-14 14"/></svg>';
    document.body.append(root);
    addEventListener('resize', place);
    addEventListener('keydown', keys, true);
    show(-1);
  }

  function finish() {
    if (!root) return;
    try { localStorage.setItem(DONE, 'yes'); localStorage.setItem('seenWelcome2', 'yes'); } catch { /* private window */ }
    removeEventListener('resize', place);
    removeEventListener('keydown', keys, true);
    bob?.cancel();
    const leaving = root;
    root = null;
    leaving.animate([{ opacity: 1 }, { opacity: 0 }], { duration: calm.matches ? 0 : 220, easing: 'ease-in', fill: 'forwards' });
    leaving.style.pointerEvents = 'none';
    setTimeout(() => leaving.remove(), calm.matches ? 0 : 240);
  }

  function keys(event) {
    if (!root) return;
    if (event.key === 'Escape') finish();
    else if (event.key === 'ArrowRight' && step >= 0) show(step + 1);
    else if (event.key === 'ArrowLeft' && step > 0) show(step - 1);
    else return;
    event.preventDefault();
    event.stopImmediatePropagation();
  }

  // The steps whose part of the screen is showing (a small window may hide the side panels).
  const phone = () => matchMedia('(max-width: 820px)').matches;
  const aim = (s) => (phone() && s.phone !== undefined ? s.phone : s.target);
  const visible = () => STEPS.filter((s) => aim(s) && $(aim(s))?.getBoundingClientRect().width > 0);

  function show(n) {
    const steps = visible();
    if (n >= steps.length) { finish(); return; }
    step = n;
    const card = root.querySelector('.tour-card');
    root.classList.toggle('welcome', n < 0);
    if (n < 0) {
      previewFonts();
      const box = make('div');
      picker(box);
      card.replaceChildren(
        make('small', 'tour-step', 'Welcome to TechSparx'),
        make('h2', '', 'Pick your look'),
        make('p', '', 'Choose a UI style and a colour theme. You can change them any time in your Profile, under Account Settings.'),
        box,
        actions(steps.length, 'Start the tour'),
      );
    } else {
      const s = steps[n];
      card.replaceChildren(
        make('small', 'tour-step', `Step ${n + 1} of ${steps.length}`),
        make('h2', '', s.title),
        make('p', '', !app.cloud?.user?.() && s.out ? s.out : s.text),
        actions(steps.length, n === steps.length - 1 ? 'Finish' : 'Next'),
      );
    }
    place();
    card.animate([{ opacity: 0, transform: 'translateY(10px) scale(.97)' }, { opacity: 1, transform: 'none' }],
      { duration: calm.matches ? 0 : 280, easing: 'cubic-bezier(.2, .8, .3, 1)' });
    card.querySelector('.tour-next')?.focus({ preventScroll: true });
  }

  function actions(count, nextLabel) {
    const row = make('div', 'tour-actions');
    const dots = make('span', 'tour-dots');
    for (let i = 0; i < count; i++) dots.append(make('i', i === step ? 'on' : ''));
    row.append(button('Skip', 'tour-skip', finish), dots, button(nextLabel, 'primary tour-next', () => show(step + 1)));
    return row;
  }

  // Puts the bright hole over the part, the card beside it and the arrow between them.
  function place() {
    if (!root) return;
    const hole = root.querySelector('.tour-hole'), arrow = root.querySelector('.tour-arrow'), card = root.querySelector('.tour-card');
    bob?.cancel();
    if (step < 0) {
      Object.assign(hole.style, { left: '50%', top: '50%', width: '0px', height: '0px' });
      arrow.hidden = true;
      Object.assign(card.style, { left: '', top: '' });
      return;
    }
    bob = pointAt(root, $(aim(visible()[step])).getBoundingClientRect());
  }

  // First visit: wait for the opening screen to go, then start.
  function startWhenReady(tries = 0) {
    if (seen() || root) return;
    if (document.getElementById('splash') && tries < 80) { setTimeout(() => startWhenReady(tries + 1), 250); return; }
    start();
  }
  if (!seen()) { $('#welcome').hidden = true; startWhenReady(); }
  app.userHooks.push((user) => { if (user && !seen()) startWhenReady(); });

  $('#welcomeTour')?.addEventListener('click', start);
  return { start, finish };
}
