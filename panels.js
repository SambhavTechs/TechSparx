// The side panels fold away so the 3D view can use the whole width. The handles on the
// edges of the view (or the [ and ] keys) fold them; the choice is remembered.

const KEY = 'techsparx.panels';
const PANELS = { lib: ['#libCollapse', 'shapes'], insp: ['#inspCollapse', 'properties'] };
let saved = {};
try { saved = JSON.parse(localStorage.getItem(KEY)) || {}; } catch { /* nothing saved */ }

function set(which, closed, remember = true) {
  document.body.classList.toggle(`${which}-closed`, closed);
  const [id, name] = PANELS[which];
  const handle = document.querySelector(id);
  handle.setAttribute('aria-expanded', String(!closed));
  handle.setAttribute('aria-label', `${closed ? 'Show' : 'Hide'} the ${name} panel`);
  if (!remember) return;
  saved[which] = closed;
  try { localStorage.setItem(KEY, JSON.stringify(saved)); } catch { /* private window */ }
}
const flip = (which) => set(which, !document.body.classList.contains(`${which}-closed`));

// Put back last time's choice without the animation.
document.body.classList.add('panels-still');
for (const which of Object.keys(PANELS)) set(which, !!saved[which], false);
requestAnimationFrame(() => requestAnimationFrame(() => document.body.classList.remove('panels-still')));

document.querySelector('#libCollapse').addEventListener('click', () => flip('lib'));
document.querySelector('#inspCollapse').addEventListener('click', () => flip('insp'));
window.addEventListener('keydown', (e) => {
  const which = { '[': 'lib', ']': 'insp' }[e.key];
  if (!which || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
  if (e.target.matches?.('input, textarea, select, [contenteditable]')) return;
  if ([...document.querySelectorAll('.overlay')].some((o) => !o.hidden)) return;
  e.preventDefault();
  flip(which);
});
