// UI Style and Theme: how TechSparx looks and moves.
//   A UI style changes button shapes, the heading font and the click animation.
//   A theme changes the colours.
// Both are kept in this browser and set as data-ui-style and data-theme on <html>
// (index.html sets them early too, so the page never flashes the wrong look).

export const STYLES = [
  { id: 'cyber-cad', name: 'Cyber CAD', note: 'Cut corners, sharp and techy', font: 'Chakra Petch' },
  { id: 'holo-glass', name: 'Holo Glass', note: 'Rounded see-through glass', font: 'Exo 2' },
  { id: 'industrial-servo', name: 'Industrial Servo', note: 'Chunky machine buttons', font: 'Oxanium' },
  { id: 'neo-blueprint', name: 'Neo Blueprint', note: 'Square drafting lines', font: 'IBM Plex Mono' },
  { id: 'organic-fluid', name: 'Organic Fluid', note: 'Soft round pills', font: 'Nunito' },
];
export const THEMES = [
  { id: 'obsidian-forge', name: 'Obsidian Forge', colors: ['#080c14', '#161e30', '#3ee6ff'] },
  { id: 'studio-alabaster', name: 'Studio Alabaster', colors: ['#e9edf3', '#ffffff', '#0a7fc0'] },
  { id: 'mecha-amber', name: 'Mecha Amber', colors: ['#0d0a06', '#221a10', '#ffb000'] },
  { id: 'bio-luminescent', name: 'Bio-Luminescent', colors: ['#04100e', '#0e2426', '#39ffb0'] },
  { id: 'titanium-monolith', name: 'Titanium Monolith', colors: ['#121417', '#24282d', '#c9d4e0'] },
];
const KEYS = { style: 'techsparx.uiStyle', theme: 'techsparx.theme' };

// Never trust what is stored: only known names are used.
const pick = (list, id) => (list.some((x) => x.id === id) ? id : list[0].id);
const read = (key) => { try { return localStorage.getItem(key); } catch { return null; } };

export const current = () => ({ style: pick(STYLES, read(KEYS.style)), theme: pick(THEMES, read(KEYS.theme)) });

function loadFont(style) {
  const { font } = STYLES.find((s) => s.id === style);
  const id = `font-${style}`;
  if (style === 'cyber-cad' || document.getElementById(id)) return;   // Chakra Petch is always loaded
  document.head.append(Object.assign(document.createElement('link'), {
    id, rel: 'stylesheet',
    href: `https://fonts.googleapis.com/css2?family=${font.replace(/ /g, '+')}:wght@500;600;700&display=swap`,
  }));
}

export function apply(next = {}) {
  const style = pick(STYLES, next.style ?? current().style);
  const theme = pick(THEMES, next.theme ?? current().theme);
  const root = document.documentElement;
  root.dataset.uiStyle = style;
  root.dataset.theme = theme;
  loadFont(style);
  try {
    localStorage.setItem(KEYS.style, style);
    localStorage.setItem(KEYS.theme, theme);
  } catch { /* private window: it still applies for this visit */ }
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', getComputedStyle(root).getPropertyValue('--panel').trim() || '#0f1722');
  document.dispatchEvent(new CustomEvent('techsparx:appearance', { detail: { style, theme } }));
}

/* ------------------------------------------------ click animations */

// One short press animation per style. Only transform and filter change, so the graphics
// card does the work; composite 'add' keeps a button's own transform (like a hover lift).
const PRESS = {
  'cyber-cad': [[{ transform: 'scale(1)' }, { transform: 'scale(.92)', offset: 0.3 }, { transform: 'scale(1.03)', offset: 0.7 }, { transform: 'scale(1)' }], 260, 'cubic-bezier(.3, .7, .3, 1)'],
  'holo-glass': [[{ transform: 'scale(1)', filter: 'brightness(1)' }, { transform: 'scale(.95)', filter: 'brightness(1.7)', offset: 0.35 }, { transform: 'scale(1)', filter: 'brightness(1)' }], 380, 'ease-out'],
  'industrial-servo': [[{ transform: 'translateY(0)' }, { transform: 'translateY(3px)', offset: 0.25 }, { transform: 'translateY(-1px)', offset: 0.65 }, { transform: 'translateY(0)' }], 240, 'cubic-bezier(.5, 0, .2, 1)'],
  'neo-blueprint': [[{ transform: 'scale(1, 1)' }, { transform: 'scale(.94, .9)', offset: 0.4 }, { transform: 'scale(1, 1)' }], 180, 'linear'],
  'organic-fluid': [[{ transform: 'scale(1, 1)' }, { transform: 'scale(.9, 1.08)', offset: 0.25 }, { transform: 'scale(1.05, .95)', offset: 0.55 }, { transform: 'scale(.99, 1.01)', offset: 0.8 }, { transform: 'scale(1, 1)' }], 480, 'ease-out'],
};
const PRESSABLE = 'button, .tool, .action, .tab, .item, .choice';
const calm = matchMedia('(prefers-reduced-motion: reduce)');

export function initAppearance() {
  apply();
  document.addEventListener('pointerdown', (event) => {
    if (calm.matches || event.button !== 0) return;
    const el = event.target.closest?.(PRESSABLE);
    if (!el || el.disabled) return;
    const [frames, duration, easing] = PRESS[document.documentElement.dataset.uiStyle] ?? PRESS['cyber-cad'];
    el.getAnimations?.().forEach((a) => { if (a.id === 'press') a.cancel(); });
    el.animate(frames, { duration, easing, composite: 'add', id: 'press' });
  }, { capture: true, passive: true });
}

/* ------------------------------------------------------- the picker */

const make = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

// Builds the UI Style and Theme chooser into box (Account Settings and the tour use it).
export function picker(box) {
  box.classList.add('look-picker');
  const draw = () => {
    const now = current();
    const styles = make('div', 'look-styles');
    styles.setAttribute('role', 'radiogroup');
    styles.setAttribute('aria-label', 'UI style');
    for (const s of STYLES) {
      const b = make('button', `look-style${s.id === now.style ? ' chosen' : ''}`);
      b.type = 'button';
      b.dataset.look = s.id;
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', String(s.id === now.style));
      const sample = make('i', '', 'Aa');
      sample.style.fontFamily = `"${s.font}", var(--head)`;
      b.append(sample, make('b', '', s.name), make('small', '', s.note));
      b.addEventListener('click', () => apply({ style: s.id }));
      styles.append(b);
    }
    const themes = make('div', 'look-themes');
    themes.setAttribute('role', 'radiogroup');
    themes.setAttribute('aria-label', 'Colour theme');
    for (const t of THEMES) {
      const b = make('button', `look-theme${t.id === now.theme ? ' chosen' : ''}`);
      b.type = 'button';
      b.dataset.theme = t.id;
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', String(t.id === now.theme));
      t.colors.forEach((c, i) => b.style.setProperty(`--s${i}`, c));
      b.append(make('i'), make('span', '', t.name));
      b.addEventListener('click', () => apply({ theme: t.id }));
      themes.append(b);
    }
    box.replaceChildren(make('h4', '', 'UI style'), styles, make('h4', '', 'Colour theme'), themes);
  };
  draw();
  document.addEventListener('techsparx:appearance', draw);
}

// Loads every style's font, so the picker can show them. Called only when a picker opens.
export const previewFonts = () => STYLES.forEach((s) => loadFont(s.id));
