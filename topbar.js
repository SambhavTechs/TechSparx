// Keeps the top bar on the screen. It is measured, not guessed from the window's width, because an account name, live
// friends or a new button can make it longer at any time. When it is too long it tightens a step at a time:
// 1 icons only for Save, Projects and Share, 2 also Undo, Redo and the logo, 3 also the account, 4 the view switch
// scrolls. Export never leaves the screen. Phones have a layout of their own in style.css.

const bar = document.querySelector('#topbar'), button = document.querySelector('#moreBtn'), menu = document.querySelector('#moreMenu'), phone = matchMedia('(max-width: 820px)');

function fit() {
  if (phone.matches) { delete bar.dataset.tight; return; }
  if (!bar.clientWidth) return;                                   // hidden for now, by the Workshop for one
  for (let step = 0; step <= 4; step++) { bar.dataset.tight = step; if (bar.scrollWidth <= bar.clientWidth) return; }
}
let due = 0;
const later = () => { cancelAnimationFrame(due); due = requestAnimationFrame(fit); };
new ResizeObserver(later).observe(bar);
new MutationObserver(later).observe(bar, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['hidden'] });
document.fonts?.ready.then(later);
fit();

const show = (open) => { menu.hidden = !open; button.setAttribute('aria-expanded', String(open)); };
button.addEventListener('click', () => show(menu.hidden));
document.addEventListener('click', (e) => { if (!e.target.closest('#moreBtn')) show(false); });
window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !menu.hidden) { show(false); button.focus(); } });
