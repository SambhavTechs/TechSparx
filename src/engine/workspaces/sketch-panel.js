// The code box of the Electronics Lab: an Arduino-style sketch for the board on the bench. The sketch is read
// and carried out by arduino-sketch.js, never by the browser.
import { EXAMPLES, checkSketch } from '../../../arduino-sketch.js';

const make = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const START = ['Blink', 'Fade an LED'];

export function sketchPanel(holder, lab, changed) {
  const box = make('div', { id: 'labCode' }), title = make('h5', { textContent: 'Arduino program' }), tabs = make('div', { className: 'seg board-ways' }), area = make('textarea', { className: 'board-code', spellcheck: false, maxLength: 24000 }), fault = make('p', { className: 'note bad', hidden: true }), said = make('pre', { className: 'board-serial', hidden: true }), simple = make('p', { className: 'note', textContent: 'Click the Arduino, then choose what each pin does in its settings.' });
  area.setAttribute('aria-label', 'Sketch'); said.setAttribute('aria-label', 'Messages from the board');
  const pick = make('select', {}, make('option', { value: '', textContent: 'Examples' }), ...START.map((n) => make('option', { value: n, textContent: n }))); pick.setAttribute('aria-label', 'Examples');
  const again = make('button', { className: 'btn', type: 'button', onclick: () => { keep(); lab()?.restart(); changed(); } }, make('span', { textContent: 'Restart Sketch' })), code = make('div', {}, area, make('div', { className: 'extra-pair' }, pick, again));
  const ways = ['Simple', 'Code'].map((name, i) => make('button', { className: 'btn', type: 'button', onclick: () => { const w = lab(); if (!w || !!w.sketch === !!i) return; w.mark(); if (i) w.sketch = w.lastSketch || EXAMPLES.Blink; else { w.lastSketch = w.sketch; w.sketch = ''; } w.restart(); changed(); draw(); } }, make('span', { textContent: name }))); tabs.append(...ways);
  const put = (text) => { const w = lab(); if (!w || !text.trim() || text === w.sketch) return; w.mark(); w.sketch = text; w.restart(); changed(); draw(); }, keep = () => put(area.value);
  area.onchange = keep; area.onkeydown = (e) => { e.stopPropagation(); if (e.key === 'Tab' && !e.shiftKey) { e.preventDefault(); area.setRangeText('  ', area.selectionStart, area.selectionEnd, 'end'); } if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); keep(); lab()?.restart(); } }; pick.onchange = () => { if (pick.value) put(EXAMPLES[pick.value]); pick.value = ''; };
  box.append(title, tabs, simple, code, fault, said); holder.after(box);
  function draw() { const w = lab(); box.hidden = !w; if (!w) return; const on = !!w.sketch; ways.forEach((b, i) => b.classList.toggle('active', !!i === on)); simple.hidden = on; code.hidden = !on; holder.parentElement.classList.toggle('wide', on); if (on && document.activeElement !== area && area.value !== w.sketch) area.value = w.sketch; follow(); }
  /** Mistakes and messages, a few times a second. */
  function follow() { const w = lab(); if (!w) return; const text = w.sketch ? (w.code?.error ?? checkSketch(w.sketch))?.message ?? '' : ''; if (fault.textContent !== text) fault.textContent = text; fault.hidden = !text; const words = w.sketch ? w.printed : ''; if (said.textContent !== words) { said.textContent = words; said.scrollTop = said.scrollHeight; } said.hidden = !words; }
  return { draw, follow };
}
