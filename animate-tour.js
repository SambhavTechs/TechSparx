// The first-time tutorial of the Animate screen, in the look of the opening tour (tour.js, "The tour" in style.css).
// It is done, not read: a glowing arrow points at one thing, waits until it has been used, and goes on by itself.
// "Show me" does the step for you. It ends with how to bring the file into the studio you chose.
// It starts the first time Animate opens; the ? button at the top of that screen starts it again.

import { pointAt } from './tour.js';

const DONE = 'techsparx.tour.animate.v1';
const STUDIOS = {
  roblox: { name: 'Roblox Studio', kind: 'fbx', how: ['Choose Import 3D and pick your .FBX file. Set Rig Type to Custom, then import.', 'Open the Animation Editor and click your character.', 'Press the ⋯ button, then Import, then From FBX Animation, and pick the same file.', 'Publish the move to Roblox from the ⋯ menu so your game can play it.'] },
  unity: { name: 'Unity', kind: 'fbx', how: ['Drag the .FBX file into the Project window.', 'Click it. In the Inspector, open the Rig tab, set Animation Type to Generic and press Apply.', 'Open the Animation tab. Every move is a clip in the list.', 'Drag the character into your scene and use the clips in an Animator Controller.'] },
  godot: { name: 'Godot', kind: 'glb', how: ['Drag the .GLB file into the FileSystem dock.', 'Right-click it and choose New Inherited Scene.', 'Click the AnimationPlayer. Every move is in its list.', 'For Walk, Run and Idle, turn on looping in the import settings and press Reimport.'] },
};
const calm = matchMedia('(prefers-reduced-motion: reduce)'), phone = matchMedia('(max-width: 820px)');
const seen = () => { try { return localStorage.getItem(DONE) === 'yes'; } catch { return true; } };

export function initAnimateTour(app, stage) {                     // stage: what fight-studio.js lets the tutorial see and do
  const { ui } = stage, find = (s) => ui.querySelector(s), press = (s) => find(s)?.click();
  let root = null, step = 0, from = null, studio = 'roblox', bob = null, won = 0, spot = null;

  // done(now, from): has it been done since the step began? help: does it for them.
  const STEPS = [
    { card: true, title: 'Make your first move', text: 'You will make a punch: pose it, give it anime timing, and save it for your game. Do each step yourself, or press Show me.', next: 'Start' },
    { at: '[data-do="new"]', title: 'Start a new move', text: 'Press New move. Your fighter stands ready, waiting for poses.', done: (n, f) => n.own && n.move !== f.move, help: () => press('[data-do="new"]') },
    { at: '#anFilm', title: 'Go to the wind-up', text: 'This strip is time. Drag along it to about 0.25 seconds, before the red Hit flag.', done: (n) => n.paused && n.u > 0.14 && n.u < 0.37, help: () => stage.seek(0.25) },
    { hand: true, title: 'Pull the fist back', text: 'Grab the glowing dot on the right hand and pull it back behind the body. Let go, and the pose is saved.', done: (n, f) => n.pulls > f.pulls, help: () => stage.pose([0.35, -0.75, -0.55], [0.1, 0.1, 1]) },
    { at: '#anFilm', title: 'Go to the hit', text: 'Your pose is the diamond on the strip. Now drag to the red Hit flag, at 0.5 seconds.', done: (n) => n.paused && n.u > 0.44 && n.u < 0.58, help: () => stage.seek(0.5) },
    { hand: true, title: 'Throw the punch', text: 'Pull the same hand out in front, as far as it goes. The moves in between are filled in for you.', done: (n, f) => n.pulls > f.pulls, help: () => stage.pose([0.05, 0, 1], [-0.1, 0.05, 1]) },
    { at: '[data-preset="Anime"]', ready: () => press('[data-tab="timing"]'), title: 'Give it anime snap', text: 'Press Anime. The wind-up holds, the hit freezes for a moment, and your punch plays.', done: (n, f) => n.clicks.preset > (f.clicks.preset ?? 0), help: () => press('[data-preset="Anime"]') },
    { at: '#anKeys', title: 'Put it on a key', text: 'Press 1. When you play as this person, key 1 now throws your punch.', done: (n, f) => n.clicks.slot > (f.clicks.slot ?? 0), help: () => press('[data-slot="1"]') },
    { card: true, title: 'Where is it going?', text: 'Pick the studio you make games in. You get the right file, and the steps to bring it in.', studios: true, next: 'Next' },
    { at: () => `[data-do="${STUDIOS[studio].kind}"]`, title: 'Save the file', text: () => `Press Export .${STUDIOS[studio].kind.toUpperCase()} for ${STUDIOS[studio].name}. All your moves, timing and gear go in one file. This can take a moment.`, done: (n, f) => n.saves > f.saves, help: () => press(`[data-do="${STUDIOS[studio].kind}"]`) },
    { card: true, title: () => `Bring it into ${STUDIOS[studio].name}`, studios: true, how: true, next: 'Finish' },
  ];
  const say = (v) => (typeof v === 'function' ? v() : v);

  const make = (tag, className, text) => { const n = document.createElement(tag); if (className) n.className = className; if (text !== undefined) n.textContent = text; return n; };
  const button = (label, className, run) => { const b = make('button', `btn ${className}`); b.type = 'button'; b.append(make('span', '', label)); b.addEventListener('click', run); return b; };

  function start() {
    if (root || !stage.now()) return;
    root = make('div', 'tour live'); root.setAttribute('role', 'dialog'); root.setAttribute('aria-label', 'Animate tutorial');
    const arrow = make('div', 'tour-arrow'); arrow.innerHTML = '<svg viewBox="0 0 48 48" aria-hidden="true"><path d="M8 24h28M24 10l14 14-14 14"/></svg>';
    const card = make('div', 'tour-card'); card.setAttribute('aria-live', 'polite');
    root.append(make('div', 'tour-hole'), arrow, card); document.body.append(root); addEventListener('resize', again);
    show(0);
  }
  function finish(remember = true) {
    if (!root) return;
    if (remember) try { localStorage.setItem(DONE, 'yes'); } catch { /* private window */ }
    removeEventListener('resize', again); clearTimeout(won); won = 0; bob?.cancel(); root.remove(); root = null;
  }

  function show(n) {
    if (n >= STEPS.length) { finish(); return; }
    clearTimeout(won); won = 0; step = n; spot = null;
    const s = STEPS[n], card = root.querySelector('.tour-card'), row = make('div', 'tour-actions'), dots = make('span', 'tour-dots');
    s.ready?.(); from = stage.now(); from = { ...from, clicks: { ...from.clicks } };
    for (let i = 0; i < STEPS.length; i++) dots.append(make('i', i === n ? 'on' : ''));
    row.append(button(n === STEPS.length - 1 ? 'Close' : 'Skip', 'tour-skip', () => finish()), dots, s.card ? button(s.next, 'primary tour-next', () => show(n + 1)) : button('Show me', 'accent', s.help));
    const parts = [make('small', 'tour-step', n ? `Step ${n} of ${STEPS.length - 1}` : 'Animate tutorial'), make('h2', '', say(s.title))];
    if (s.text) parts.push(make('p', '', say(s.text)));
    if (s.studios) { const pick = make('div', 'tour-pick'); pick.setAttribute('role', 'group'); pick.setAttribute('aria-label', 'Studio'); for (const [k, v] of Object.entries(STUDIOS)) { const b = make('button', `chip${k === studio ? ' active' : ''}`, v.name); b.type = 'button'; b.setAttribute('aria-pressed', String(k === studio)); b.addEventListener('click', () => { studio = k; show(n); }); pick.append(b); } parts.push(pick); }
    if (s.how) { const list = make('ol', 'tour-how'); for (const line of STUDIOS[studio].how) list.append(make('li', '', line)); parts.push(list); }
    card.replaceChildren(...parts, row); root.classList.toggle('welcome', !!s.card); root.classList.remove('won');
    if (!s.card && !s.hand) find(say(s.at))?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    place();
    card.animate([{ opacity: 0 }, { opacity: 1 }], { duration: calm.matches ? 0 : 240 });
    if (s.card) card.querySelector('.tour-next').focus({ preventScroll: true });
  }

  function place() {
    if (!root) return; const s = STEPS[step]; bob?.cancel(); bob = null;
    if (s.card) { root.querySelector('.tour-arrow').hidden = true; Object.assign(root.querySelector('.tour-hole').style, { left: '50%', top: '50%', width: '0px', height: '0px' }); return; }
    const r = s.hand ? (spot = stage.hand()) : find(say(s.at))?.getBoundingClientRect();
    if (r?.width) bob = pointAt(root, r, s.hand ? (phone.matches ? 'above' : r.away) : null);
  }
  const again = () => place();

  app.frameHooks.push(() => {
    if (!root) return;
    const now = stage.now(); if (!now) { finish(false); return; }
    const s = STEPS[step]; root.classList.toggle('busy', now.held);
    if (s.hand && !now.held && !won) { const r = stage.hand(); if (r && (!spot || Math.abs(r.left - spot.left) + Math.abs(r.top - spot.top) > 4)) place(); }      // the ring stays on the hand as the view turns
    if (s.done && !won && !now.held && s.done(now, from)) {
      const next = step + 1; root.classList.add('won'); root.querySelector('.tour-card h2').textContent = 'Nice!';
      won = setTimeout(() => { if (root) show(next); }, 700);
    }
  });

  return { start, finish, get on() { return !!root; }, first() { if (!seen()) setTimeout(() => { if (!document.querySelector('.tour')) start(); }, 500); } };
}
