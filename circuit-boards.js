// What runs on a dev board, and where you write it.
//   Simple   one line per pin: on, off, blink, fade, copy another pin
//   Blocks   WHEN this THEN that, from menus
//   Code     an Arduino-style sketch
// Blocks turn into a sketch, and every sketch is read and carried out by arduino-sketch.js, never by the browser.
// Each board in the project has its own memory: pins, screen, lights, motors and messages. The solver in circuit.js asks
// for the pins on every step, and answers what the pins can feel.

import { BOARDS, isBoard } from './electronics.js';
import { runSketch, checkSketch, blocksToSketch, WHENS, DOS, EXAMPLES } from './arduino-sketch.js';

const DEFAULT_PROGRAM = [{ pin: 13, mode: 'blink', n: 1 }];
const MODES = [['off', 'is off'], ['on', 'is on'], ['blink', 'blinks every (s)'], ['fade', 'fades every (s)'], ['follow', 'copies pin'], ['invert', 'does the opposite of pin']];
const WAYS = [['rules', 'Simple'], ['blocks', 'Blocks'], ['code', 'Code']];
const START_BLOCKS = [{ when: 'always', w: [], do: 'on', d: [13] }, { when: 'always', w: [], do: 'wait', d: [0.5] }, { when: 'always', w: [], do: 'off', d: [13] }, { when: 'always', w: [], do: 'wait', d: [0.5] }];
const LONGEST = 24000;

const wayOf = (obj) => (WAYS.some(([w]) => w === obj.userData.mode) ? obj.userData.mode : 'rules');
const rulesOf = (obj) => (Array.isArray(obj.userData.program) ? obj.userData.program.slice(0, 40) : obj.userData.part.kind === 'arduino' ? DEFAULT_PROGRAM : [{ pin: BOARDS[obj.userData.part.kind].led, mode: 'blink', n: 1 }]);
const startBlocks = (obj) => START_BLOCKS.map((b) => (b.do === 'wait' ? b : { ...b, d: [BOARDS[obj.userData.part.kind].led] }));
const blocksOf = (obj) => (Array.isArray(obj.userData.blocks) ? obj.userData.blocks.filter((b) => b && typeof b === 'object').slice(0, 60) : startBlocks(obj));
const sketchOf = (obj) => (typeof obj.userData.sketch === 'string' ? obj.userData.sketch.slice(0, LONGEST) : EXAMPLES.Blink);

/* ------------------------------------------------------------- the runtime */

// world: { volt(term), used(term), linked(termA, termB), parts() } as of the last step of the solver
export function makeBoards(world) {
  const memory = new Map();
  let time = 0;
  const fresh = () => ({ pins: new Map(), servos: new Map(), strips: new Map(), ops: null, rows: null, light: true, serial: '', said: -9, run: null, key: null, error: '', from: time });
  const of = (id) => { if (!memory.has(id)) memory.set(id, fresh()); return memory.get(id); };
  const pinIn = (m, n) => { if (!m.pins.has(n)) m.pins.set(n, { mode: 0, level: 0, tone: null }); return m.pins.get(n); };

  function makeIo(p, m) {
    const b = BOARDS[p.kind], terms = new Map(p.terms.filter((t) => t.pin !== undefined).map((t) => [t.pin, t]));
    const term = (n) => terms.get(n), analog = (n) => p.terms.find((t) => t.a !== undefined && t.a === n) ?? term(n);
    const volts = (n) => { const t = term(n), s = pinIn(m, n); return t && world.used(t) ? world.volt(t) : s.mode === 1 ? s.level * b.volts : s.mode === 2 ? b.volts : 0; };
    const near = (kind, names, n) => { const t = analog(n); return t && world.parts().find((q) => q.kind === kind && q.terms.some((x) => names.includes(x.name) && world.linked(t, x))); };
    const constants = { LED_BUILTIN: b.led };
    if (p.kind === 'esp32') Object.assign(constants, { A0: 36, A3: 39, A4: 32, A5: 33, A6: 34, A7: 35 }); else for (const t of p.terms) if (t.a !== undefined) constants[`A${t.a}`] = t.pin;
    return {
      constants,
      pinMode: (n, mode) => { const s = pinIn(m, n); s.mode = mode; if (mode !== 1) { s.level = 0; s.tone = null; } },
      digitalWrite: (n, v) => { const s = pinIn(m, n); s.tone = null; if (s.mode === 1) s.level = v; else s.mode = v ? 2 : 0; },          // as on the real chip: writing HIGH to an input turns on its pull-up
      digitalRead: (n) => (pinIn(m, n).mode === 1 && !world.used(term(n) ?? {}) ? +(pinIn(m, n).level > 0.5) : +(volts(n) > b.volts * 0.5)),
      analogRead: (n) => { const t = analog(n); return t && world.used(t) ? Math.max(0, Math.min(b.top, Math.round(world.volt(t) / b.volts * b.top))) : 0; },
      analogWrite: (n, v) => { const s = pinIn(m, n), t = term(n); s.mode = 1; s.tone = null; s.level = t?.f || !t || p.kind === 'pi4' ? v / 255 : v > 127 ? 1 : 0; },
      tone: (n, f, until) => { const s = pinIn(m, n); s.mode = 1; s.tone = f > 0 ? { f: Math.min(20000, f), until } : null; s.level = f > 0 ? 0.5 : 0; },
      pulseIn: (n) => { const q = near('ultrasonic', ['ECHO'], n); return q && world.fed(q) ? Math.round(q.v.dist * 58) : 0; },
      distance: (n) => { const q = near('ultrasonic', ['ECHO', 'TRIG'], n); return q && world.fed(q) ? q.v.dist : 0; },
      temperature: (n) => { const q = near('tmp36', ['OUT'], n); return q && world.fed(q) ? q.v.temp : 0; },
      servo: (n, angle) => { const s = pinIn(m, n); if (angle === null) { m.servos.delete(n); return; } s.mode = 1; s.level = 0.075; m.servos.set(n, angle); },
      serial: (text) => { m.serial = (m.serial + text).slice(-3000); m.said = time; },
      lcd: (rows, light) => { m.rows = rows.slice(0, 2); m.light = light; },
      oled: (ops) => { m.ops = ops; },
      pixels: (n, list) => { const s = pinIn(m, n); s.mode = 1; m.strips.set(n, list); },
    };
  }

  function level(rule, m, io) {
    const t = time - m.from, n = Math.max(0.05, Number(rule.n) || 1);
    return { on: 1, blink: t % n < n / 2 ? 1 : 0, fade: 0.5 - 0.5 * Math.cos((t * Math.PI * 2) / Math.max(0.2, n)), follow: io?.digitalRead(rule.n), invert: io && !io.digitalRead(rule.n) ? 1 : 0 }[rule.mode] ?? 0;
  }

  // One moment of one board. Gives back what each pin is doing.
  function step(p, on, dt) {
    const way = wayOf(p.obj), text = way === 'rules' ? '' : way === 'blocks' ? blocksToSketch(blocksOf(p.obj), BOARDS[p.kind].top) : sketchOf(p.obj), key = `${way}|${text}`;
    let m = of(p.id);
    if (!on) { if (m.key !== null) { m = fresh(); memory.set(p.id, m); } return { on: false, levels: new Map(), pins: m.pins, m }; }
    if (m.key !== key) { m = fresh(); m.key = key; memory.set(p.id, m); }
    const io = makeIo(p, m);
    if (way === 'rules') { m.pins.clear(); for (const rule of rulesOf(p.obj)) m.pins.set(+rule.pin, { mode: 1, level: level(rule, m, io), tone: null }); } else {
      // the board keeps one set of hands for its whole run; they look things up afresh each time
      m.hands ??= { ...io }; Object.assign(m.hands, io);
      if (!m.run && !m.error) { try { m.run = runSketch(text, m.hands); } catch (error) { m.error = error.message; } }
      if (m.run && dt > 0) { m.run.advance(Math.min(dt, 0.1)); if (m.run.error) m.error = m.run.error.message; }
      for (const s of m.pins.values()) if (s.tone && m.run && m.run.time > s.tone.until) { s.tone = null; s.level = 0; }
    }
    return { on: true, levels: new Map([...m.pins].map(([n, s]) => [n, s.mode === 1 ? s.level : 0])), pins: m.pins, m, talking: time - m.said < 0.12 };
  }

  return { step, tick(dt) { time += dt; }, clear() { memory.clear(); time = 0; }, reset(id) { memory.delete(id); }, get: (id) => memory.get(id) };
}

/* -------------------------------------------------------------- the editor */

export function initBoardEditor(app, boards) {
  const { $, state } = app, holder = $('#boardEditor'), panel = $('#circuitPanel');
  const make = (tag, cls = '', text = '') => Object.assign(document.createElement(tag), { className: cls, textContent: text });
  const button = (label, tip, run, cls = 'btn') => { const b = make('button', cls); b.type = 'button'; b.dataset.tip = tip; b.append(make('span', '', label)); b.addEventListener('click', run); return b; };
  const choice = (label, list, value, change) => { const s = make('select'); s.setAttribute('aria-label', label); for (const [v, t] of list) s.add(new Option(t, v, false, String(v) === String(value))); s.addEventListener('change', () => change(s.value)); return s; };
  const title = make('h5'), tabs = make('div', 'seg board-ways'), body = make('div'), said = make('pre', 'board-serial'), fault = make('p', 'note bad');
  holder.replaceChildren(title, tabs, body, fault, said); said.hidden = fault.hidden = true; said.setAttribute('aria-label', 'Messages from the board');
  for (const [way, name] of WAYS) { const b = button(name, { rules: 'One line for each pin.', blocks: 'WHEN this happens, THEN do that.', code: 'Write a real Arduino-style sketch.' }[way], () => commit({ mode: way })); b.dataset.way = way; tabs.append(b); }

  let lastRead = [null, null];
  const read = (text) => { if (lastRead[0] !== text) lastRead = [text, checkSketch(text)]; return lastRead[1]; };
  const board = () => (isBoard(state.selected?.userData.part?.kind) ? state.selected : null);
  let shown = null;
  function commit(change) {
    const obj = board(); if (!obj) return;
    const before = app.snapshot(); Object.assign(obj.userData, change); app.pushUndo(before); boards.reset(obj.userData.id); shown = null; draw();
  }

  function drawRules(obj, pins) {
    const program = rulesOf(obj), list = make('div'); list.id = 'boardRules';
    const put = (next) => commit({ program: next });
    program.forEach((rule, i) => {
      const row = make('div', 'rule'), other = rule.mode === 'follow' || rule.mode === 'invert', set = (x) => put(program.map((r, k) => (k === i ? { ...r, ...x } : r)));
      const n = Object.assign(make('input'), { type: 'number', value: rule.n ?? 1, min: other ? 0 : 0.2, max: other ? 99 : 20, step: other ? 1 : 0.1 }); n.setAttribute('aria-label', other ? 'Which pin' : 'Seconds');
      n.hidden = !['blink', 'fade', 'follow', 'invert'].includes(rule.mode); n.addEventListener('change', () => set({ n: +n.value || 1 }));
      row.append(choice('Pin', pins.map(([v, t]) => [v, `Pin ${t}`]), rule.pin, (v) => set({ pin: +v })), choice('What it does', MODES, rule.mode, (v) => set({ mode: v, n: v === 'follow' || v === 'invert' ? 2 : 1 })), n, Object.assign(button('✕', 'Remove this line', () => put(program.filter((_, k) => k !== i)), 'link danger')));
      list.append(row);
    });
    const add = button('Add a line', 'Adds another pin.', () => { const used = new Set(program.map((r) => r.pin)), free = pins.find(([v]) => v > 1 && !used.has(v)); if (free) put([...program, { pin: free[0], mode: 'on', n: 1 }]); else app.toast('Every pin already has a line.'); }, 'btn wide');
    body.replaceChildren(list, add);
  }

  function drawBlocks(obj, pins, feelers) {
    const blocks = blocksOf(obj), put = (next) => commit({ blocks: next });
    const field = (type, value, change) => {
      if (type === 'pin') return choice('Pin', pins.map(([v, t]) => [v, `Pin ${t}`]), value, (v) => change(+v));
      if (type === 'apin') return choice('Sensor pin', feelers, value, (v) => change(+v));
      const i = Object.assign(make('input'), { type: type === 'num' ? 'number' : 'text', value: value ?? '', maxLength: 40, step: 'any' }); i.setAttribute('aria-label', type === 'num' ? 'Number' : 'Words'); i.addEventListener('change', () => change(type === 'num' ? +i.value || 0 : i.value)); return i;
    };
    const line = (word, menu, kind, args, set) => {
      const d = make('div', 'block-line'), spec = menu.find(([k]) => k === kind) ?? menu[0];
      d.append(make('b', '', word), choice(word, menu.map(([k, t]) => [k, t]), spec[0], (k) => set(k, (menu.find(([x]) => x === k)[2]).map(([type, first]) => (type === 'pin' && !pins.some(([v]) => v === first) ? pins[0]?.[0] : type === 'apin' && !feelers.some(([v]) => v === first) ? feelers[0]?.[0] ?? 0 : first)))));
      spec[2].forEach(([type], i) => d.append(field(type, args?.[i], (v) => { const next = [...(args ?? [])]; next[i] = v; set(spec[0], next); })));
      return d;
    };
    const list = blocks.map((b, i) => {
      const card = make('div', 'block'), set = (x) => put(blocks.map((q, k) => (k === i ? { ...q, ...x } : q)));
      const swap = () => { const next = [...blocks]; [next[i - 1], next[i]] = [next[i], next[i - 1]]; put(next); }, tools = make('div', 'block-tools');
      if (i) tools.append(button('↑', 'Do this one earlier', swap, 'link')); tools.append(button('✕', 'Remove this block', () => put(blocks.filter((_, k) => k !== i)), 'link danger'));
      card.append(line('When', WHENS, b.when, b.w, (when, w) => set({ when, w })), line('Then', DOS, b.do, b.d, (d, args) => set({ do: d, d: args })), tools); return card;
    });
    const row = make('div', 'extra-pair');
    row.append(button('Add Block', 'Blocks run from top to bottom, over and over.', () => put([...blocks, { when: 'always', w: [], do: 'on', d: [BOARDS[obj.userData.part.kind].led] }])), button('See as Code', 'Turns these blocks into a sketch you can edit.', () => commit({ sketch: blocksToSketch(blocks, BOARDS[obj.userData.part.kind].top), mode: 'code' })));
    body.replaceChildren(...list, row);
  }

  function drawCode(obj) {
    const area = make('textarea', 'board-code'); area.value = sketchOf(obj); area.spellcheck = false; area.maxLength = LONGEST; area.setAttribute('aria-label', 'Sketch');
    const keep = () => { if (area.value !== sketchOf(obj) && board() === obj) commit({ sketch: area.value }); };
    area.addEventListener('change', keep);
    area.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Tab' && !e.shiftKey) { e.preventDefault(); area.setRangeText('  ', area.selectionStart, area.selectionEnd, 'end'); } if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { keep(); app.circuit.restart(); } });
    const row = make('div', 'extra-pair'), pick = choice('Examples', [['', 'Examples'], ...Object.keys(EXAMPLES).map((n) => [n, n])], '', (n) => { if (n) commit({ sketch: EXAMPLES[n] }); });
    row.append(pick, button('Restart Sketch', 'Starts the sketch again from the top, like the reset button on the board. Ctrl+Enter does it too.', () => { keep(); boards.reset(obj.userData.id); if (!app.circuit.running) app.circuit.run(); }));
    body.replaceChildren(area, row);
  }

  function draw() {
    const obj = board(); holder.hidden = !obj || panel.hidden;
    panel.classList.toggle('wide', !holder.hidden && wayOf(obj) !== 'rules');
    if (!obj) { shown = null; return; }
    const way = wayOf(obj), kind = obj.userData.part.kind, key = `${obj.userData.id}|${kind}|${way}|${JSON.stringify(way === 'rules' ? rulesOf(obj) : way === 'blocks' ? blocksOf(obj) : sketchOf(obj))}`;
    if (key === shown) return;
    shown = key; title.textContent = `${obj.userData.name}: program`;
    tabs.querySelectorAll('button').forEach((b) => b.classList.toggle('active', b.dataset.way === way));
    const terms = BOARDS[kind].pins(), pins = terms.filter((t) => t.pin !== undefined).map((t) => [t.pin, t.name.replace(/^D(?=\d)/, '')]).sort((a, b) => a[0] - b[0]);
    const feelers = kind === 'esp32' ? terms.filter((t) => t.pin >= 32).map((t) => [t.pin, t.name]) : terms.filter((t) => t.a !== undefined).map((t) => [t.a, t.name]);
    if (way === 'rules') drawRules(obj, pins); else if (way === 'blocks') drawBlocks(obj, pins, feelers); else drawCode(obj);
    follow();
  }
  // messages and mistakes, refreshed a few times a second
  function follow() {
    const obj = board(); if (!obj || holder.hidden) return;
    const m = boards.get(obj.userData.id), way = wayOf(obj);
    const wrong = way === 'rules' ? '' : m?.error || (way === 'code' && !m?.run ? read(sketchOf(obj)) : '') || '', text = typeof wrong === 'string' ? wrong : wrong.message ?? '';
    if (fault.textContent !== text) fault.textContent = text; fault.hidden = !text;
    const words = way === 'rules' ? '' : m?.serial ?? '', end = said.scrollTop + said.clientHeight >= said.scrollHeight - 8;
    if (said.textContent !== words) { said.textContent = words; if (end) said.scrollTop = said.scrollHeight; } said.hidden = !words;
  }
  app.refreshHooks.push(draw);
  return { draw, follow };
}
