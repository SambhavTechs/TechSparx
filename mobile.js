// Phones and small tablets: the model library and the part settings become panels that
// slide up from the bottom, so the 3D view gets the whole screen.
//   Library: the + button in the top bar opens it; picking a model closes it.
//   Part settings: when a shape is picked a small bar shows at the bottom; tap it to open.
// Nothing is added to the 3D view itself.

export const SMALL = '(max-width: 820px)';

export function initMobile(app) {
  const { $ } = app;
  const small = matchMedia(SMALL);
  const body = document.body;
  const set = (name, on) => body.classList.toggle(name, on && small.matches);
  const closeAll = () => { set('sheet-library', false); set('sheet-inspector', false); };

  $('#libToggle').addEventListener('click', () => { const open = !body.classList.contains('sheet-library'); closeAll(); set('sheet-library', open); });
  $('#libGrip').addEventListener('click', () => set('sheet-library', false));
  $('#inspGrip').addEventListener('click', () => set('sheet-inspector', !body.classList.contains('sheet-inspector')));

  // Adding something closes the library. Touching the 3D view tucks the sheets away.
  $('#sections').addEventListener('click', (event) => { if (event.target.closest('.item')) set('sheet-library', false); });
  $('#viewport').addEventListener('pointerdown', () => { if (small.matches) closeAll(); }, true);
  app.closers.push(closeAll);
  small.addEventListener('change', () => { if (!small.matches) closeAll(); });

  // Keep the layout right when the phone turns or its browser bars slide away.
  const fit = () => document.documentElement.style.setProperty('--vh', `${(visualViewport?.height ?? innerHeight) / 100}px`);
  fit();
  visualViewport?.addEventListener('resize', fit);
  addEventListener('orientationchange', fit);
}
