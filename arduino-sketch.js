// Runs Arduino-style sketches inside TechSparx. Sketches come from people, and from projects other people share, so they are
// never handed to the browser to run: this file reads the text, understands a useful part of the language, and carries it
// out step by step. A sketch can only touch the pins, screens and motors it is given (io), and can never hang the page.
//
// Understood: setup() and loop(), your own functions, if / else / for / while / do / switch, arrays, #define, String,
// whole-number division as on a real board, Servo, LiquidCrystal_I2C, Adafruit_SSD1306, Adafruit_NeoPixel and Serial.
// Also let / const / function, for people who know JavaScript.

const TYPES = new Set(['void', 'int', 'long', 'short', 'byte', 'char', 'bool', 'boolean', 'float', 'double', 'word', 'unsigned', 'signed', 'const', 'static', 'volatile', 'String', 'uint8_t', 'uint16_t', 'uint32_t', 'int8_t', 'int16_t', 'int32_t', 'size_t', 'auto', 'let', 'var', 'constexpr']);
const THINGS = new Set(['Servo', 'LiquidCrystal_I2C', 'LiquidCrystal', 'Adafruit_SSD1306', 'Adafruit_NeoPixel']);
const WORDS = { HIGH: 1, LOW: 0, INPUT: 0, OUTPUT: 1, INPUT_PULLUP: 2, true: 1, false: 0, PI: Math.PI, TWO_PI: Math.PI * 2, HALF_PI: Math.PI / 2, NEO_GRB: 0, NEO_KHZ800: 0, WHITE: 1, BLACK: 0, SSD1306_WHITE: 1, SSD1306_BLACK: 0, SSD1306_SWITCHCAPVCC: 2, DEC: 10, HEX: 16, BIN: 2 };
const LONGEST = 24000, FRAME_STEPS = 4000;

export class SketchError extends Error { constructor(message, line) { super(line ? `Line ${line}: ${message}` : message); this.line = line; } }

/* ---------------------------------------------------------------- reading */

const TOKEN = /(\s+|\/\/[^\n]*|\/\*[\s\S]*?\*\/)|(0[xX][\da-fA-F]+[uUlL]*|0[bB][01]+[uUlL]*|(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?[uUlLfF]*)|("(?:\\.|[^"\\\n])*")|('(?:\\.|[^'\\\n])*')|([A-Za-z_]\w*)|(<<=|>>=|&&|\|\||===|!==|==|!=|<=|>=|\+\+|--|\+=|-=|\*=|\/=|%=|&=|\|=|\^=|<<|>>|->|::|[{}()[\];,<>+\-*/%=!&|^~?:.])/y;
const unescape = (s) => s.slice(1, -1).replace(/\\(.)/g, (_, c) => ({ n: '\n', t: '\t', r: '', 0: '' }[c] ?? c));

function tokens(text, line = 1) {
  const out = [];
  TOKEN.lastIndex = 0;
  while (TOKEN.lastIndex < text.length) {
    const m = TOKEN.exec(text);
    if (!m) throw new SketchError('There is a sign here that a sketch cannot use.', line);
    if (m[2]) { const s = m[2].replace(/[uUlL]+$/, ''), hex = /^0[xX]/.test(s), bin = /^0[bB]/.test(s), f = !hex && /[.eEfF]/.test(s); out.push({ t: 'num', v: bin ? parseInt(s.slice(2), 2) : hex ? parseInt(s, 16) : parseFloat(s), f, line }); }
    else if (m[3]) out.push({ t: 'str', v: unescape(m[3]), line });
    else if (m[4]) { const s = unescape(m[4]); out.push({ t: 'chr', v: s.length === 1 ? s.charCodeAt(0) : s, line }); }
    else if (m[5]) out.push({ t: 'id', v: m[5], line });
    else if (m[6]) out.push({ t: 'op', v: m[6], line });
    for (const c of m[0]) if (c === '\n') line++;
  }
  return out;
}
function read(source) {
  if (source.length > LONGEST) throw new SketchError('This sketch is too long.');
  const names = new Map();
  const body = source.replace(/\r/g, '').split('\n').map((text, i) => {
    const d = /^\s*#\s*define\s+(\w+)\s+(.+?)\s*(?:\/\/.*)?$/.exec(text);
    if (d) { names.set(d[1], tokens(d[2], i + 1)); return ''; }
    return /^\s*#/.test(text) ? '' : text;
  }).join('\n');
  const swap = (list, deep = 0) => list.flatMap((t) => (t.t === 'id' && names.has(t.v) && deep < 8 ? swap(names.get(t.v), deep + 1).map((x) => ({ ...x, line: t.line })) : [t]));
  return swap(tokens(body));
}

const LEVEL = { '||': 1, '&&': 2, '|': 3, '^': 4, '&': 5, '==': 6, '!=': 6, '===': 6, '!==': 6, '<': 7, '>': 7, '<=': 7, '>=': 7, '<<': 8, '>>': 8, '+': 9, '-': 9, '*': 10, '/': 10, '%': 10 };
const SETS = new Set(['=', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '<<=', '>>=']);
// What kind of value a built-in gives back: f is a number with decimals, s is text. Everything else is whole.
const GIVES = { sqrt: 'f', sin: 'f', cos: 'f', tan: 'f', pow: 'f', log: 'f', exp: 'f', atan2: 'f', fabs: 'f', radians: 'f', degrees: 'f', String: 's', F: 's', readTemperature: 'f' };
const SAME = new Set(['abs', 'min', 'max', 'constrain', 'sq']);

function parse(source) {
  const list = read(source), types = [new Map()], funcs = new Map(), globals = [];
  let i = 0;
  const now = () => list[i] ?? { t: 'end', v: 'the end', line: list.at(-1)?.line ?? 1 };
  const is = (v, k = 0) => { const t = list[i + k]; return !!t && t.v === v && (t.t === 'op' || t.t === 'id'); };
  const eat = (v) => { if (!is(v)) throw new SketchError(v === ';' ? `A semicolon ; is missing before "${now().v}".` : `"${v}" was expected, but "${now().v}" is here.`, now().line); i++; };
  const take = (v) => (is(v) ? (i++, true) : false);
  const name = () => { const t = now(); if (t.t !== 'id') throw new SketchError(`A name was expected, but "${t.v}" is here.`, t.line); i++; return t.v; };
  const typeOf = (n) => { for (let k = types.length - 1; k >= 0; k--) if (types[k].has(n)) return types[k].get(n); return /^(TWO_|HALF_)?PI$/.test(n) ? 'f' : 'i'; };
  const startsType = () => now().t === 'id' && (TYPES.has(now().v) || THINGS.has(now().v));
  function type() {
    const words = [];
    while (now().t === 'id' && TYPES.has(now().v)) words.push(list[i++].v);
    if (!words.length && THINGS.has(now().v)) return { thing: list[i++].v, t: 'o' };
    const w = words.filter((x) => !['const', 'static', 'volatile', 'constexpr'].includes(x)), still = words.includes('static'), has = (...x) => x.some((q) => w.includes(q));
    if (w.length && !['let', 'var', 'auto'].includes(w[0])) return { t: has('float', 'double') ? 'f' : has('String') ? 's' : has('bool', 'boolean') ? 'b' : 'i', byte: has('byte', 'uint8_t'), plus: has('unsigned', 'uint16_t', 'uint32_t', 'word', 'size_t'), letters: has('char'), void: has('void'), still };
    return { t: 'any', still };
  }

  /* expressions */
  function primary() {
    const t = now();
    if (t.t === 'num') { i++; return { k: 'num', v: t.v, t: t.f ? 'f' : 'i' }; }
    if (t.t === 'str') { i++; let v = t.v; while (now().t === 'str') v += list[i++].v; return { k: 'num', v, t: 's' }; }
    if (t.t === 'chr') { i++; return { k: 'num', v: t.v, t: 'i', letter: true }; }
    if (take('{')) { const items = []; while (!is('}')) { items.push(assign()); if (!take(',')) break; } eat('}'); return { k: 'list', items, t: 'any' }; }
    if (is('[')) { i++; const items = []; while (!is(']')) { items.push(assign()); if (!take(',')) break; } eat(']'); return { k: 'list', items, t: 'any' }; }
    if (take('(')) {
      if (startsType() && !THINGS.has(now().v)) { const ty = type(); take('*'); if (take(')')) return { k: 'cast', ty, a: unary(), t: ty.t }; throw new SketchError('A bracket ) is missing.', t.line); }
      const e = expression(); eat(')'); return e;
    }
    if (t.t === 'id') {
      if (TYPES.has(t.v) && is('(', 1)) { const ty = type(); eat('('); const a = args(); return ty.t === 's' ? { k: 'call', n: 'String', a, t: 's', line: t.line } : { k: 'cast', ty, a: a[0] ?? { k: 'num', v: 0, t: 'i' }, t: ty.t }; }
      i++;
      if (take('(')) { const a = args(); return { k: 'call', n: t.v, a, t: SAME.has(t.v) ? (a.some((x) => x.t === 'f') ? 'f' : a.some((x) => x.t === 'any') ? 'any' : 'i') : GIVES[t.v] ?? funcs.get(t.v)?.ty.t ?? 'i', line: t.line }; }
      return { k: 'var', n: t.v, t: typeOf(t.v), line: t.line };
    }
    throw new SketchError(`"${t.v}" does not belong here.`, t.line);
  }
  function args() { const a = []; while (!is(')')) { a.push(assign()); if (!take(',')) break; } eat(')'); return a; }
  function postfix() {
    let e = primary();
    for (;;) {
      const line = now().line;
      if (take('[')) { const at = expression(); eat(']'); e = { k: 'idx', a: e, i: at, t: e.t === 's' ? 'i' : e.t, line }; }
      else if (is('.') || is('->')) { i++; const n = name(); if (take('(')) e = { k: 'meth', a: e, n, args: args(), t: n === 'toFloat' ? 'f' : ['substring'].includes(n) ? 's' : 'i', line }; else e = { k: 'prop', a: e, n, t: 'i', line }; }
      else if (is('++') || is('--')) e = { k: 'inc', a: e, by: list[i++].v === '++' ? 1 : -1, after: true, t: e.t, line };
      else return e;
    }
  }
  function unary() {
    const t = now();
    if (t.t === 'op') {
      if (['!', '-', '+', '~'].includes(t.v)) { i++; const a = unary(); return { k: 'un', o: t.v, a, t: t.v === '!' ? 'b' : a.t }; }
      if (t.v === '&' || t.v === '*') { i++; return unary(); }
      if (t.v === '++' || t.v === '--') { i++; const a = unary(); return { k: 'inc', a, by: t.v === '++' ? 1 : -1, t: a.t, line: t.line }; }
    }
    return postfix();
  }
  const wide = (a, b) => (a.t === 's' || b.t === 's' ? 's' : a.t === 'f' || b.t === 'f' ? 'f' : a.t === 'any' || b.t === 'any' ? 'any' : 'i');
  function binary(least) {
    let a = unary();
    for (;;) {
      const t = now(), p = t.t === 'op' ? LEVEL[t.v] : 0;
      if (!p || p < least) return a;
      i++;
      const b = binary(p + 1);
      a = { k: 'bin', o: t.v.replace(/^([=!]=)=$/, '$1'), a, b, t: p <= 2 || p === 6 || p === 7 ? 'b' : wide(a, b), line: t.line };
    }
  }
  function assign() {
    const a = binary(1);
    if (take('?')) { const b = assign(); eat(':'); const c = assign(); return { k: 'cond', q: a, a: b, b: c, t: wide(b, c) }; }
    const t = now();
    if (t.t === 'op' && SETS.has(t.v)) { if (!['var', 'idx'].includes(a.k)) throw new SketchError('Only a variable can be given a value.', t.line); i++; return { k: 'set', o: t.v.slice(0, -1), a, b: assign(), t: a.t, line: t.line }; }
    return a;
  }
  function expression() { let e = assign(); while (take(',')) e = { k: 'both', a: e, b: assign(), t: 'i' }; return e; }

  /* statements */
  function declare(ty, first = null) {
    const out = [];
    do {
      const star = take('*'); take('&');
      const line = now().line, n = first ?? name(); first = null;
      if (ty.thing) { types.at(-1).set(n, 'o'); let a = []; if (take('(')) a = args(); else if (take('=')) { a = [assign()]; } out.push({ k: 'let', n, ty, thing: ty.thing, a, line }); continue; }
      let array = false, size = null;
      while (take('[')) { array = true; if (!is(']')) size = expression(); eat(']'); }
      const real = ty.letters && (array || star) ? { t: 's' } : ty;
      const v = take('=') ? assign() : null;
      types.at(-1).set(n, real.t === 'any' && v ? v.t : real.t);
      out.push({ k: 'let', n, ty: real, array: array && real.t !== 's', size, v, line });
    } while (take(','));
    return out.length > 1 ? { k: 'many', list: out } : out[0];
  }
  function block() { eat('{'); types.push(new Map()); const b = []; while (!is('}')) { if (now().t === 'end') throw new SketchError('A closing bracket } is missing.', now().line); b.push(statement()); } eat('}'); types.pop(); return { k: 'block', b }; }
  function statement() {
    const t = now(), line = t.line;
    if (is('{')) return block();
    if (take(';')) return { k: 'block', b: [] };
    if (t.t === 'id') switch (t.v) {
      case 'if': { i++; eat('('); const q = expression(); eat(')'); const a = statement(), b = take('else') ? statement() : null; return { k: 'if', q, a, b, line }; }
      case 'while': { i++; eat('('); const q = expression(); eat(')'); return { k: 'while', q, a: statement(), line }; }
      case 'do': { i++; const a = statement(); eat('while'); eat('('); const q = expression(); eat(')'); eat(';'); return { k: 'do', q, a, line }; }
      case 'for': {
        i++; eat('('); types.push(new Map());
        const a = is(';') ? null : startsType() ? declare(type()) : { k: 'do1', e: expression(), line }; eat(';');
        const q = is(';') ? null : expression(); eat(';');
        const s = is(')') ? null : expression(); eat(')');
        const body = statement(); types.pop();
        return { k: 'for', a, q, s, body, line };
      }
      case 'switch': {
        i++; eat('('); const q = expression(); eat(')'); eat('{'); const cases = [];
        while (!is('}')) { if (take('case')) { const v = assign(); eat(':'); cases.push({ v, b: [] }); } else if (take('default')) { eat(':'); cases.push({ v: null, b: [] }); } else if (cases.length) cases.at(-1).b.push(statement()); else throw new SketchError('A switch starts with a case.', now().line); }
        eat('}'); return { k: 'switch', q, cases, line };
      }
      case 'break': case 'continue': i++; eat(';'); return { k: t.v, line };
      case 'return': { i++; const e = is(';') ? null : expression(); eat(';'); return { k: 'return', e, line }; }
      default: if (startsType() && !is('(', 1)) { const d = declare(type()); eat(';'); return d; }
    }
    const e = expression(); eat(';'); return { k: 'do1', e, line };
  }

  // names of functions first, so a function can use one that comes later
  for (let k = 0; k < list.length - 2; k++) if (list[k].t === 'id' && (TYPES.has(list[k].v) || list[k].v === 'function') && list[k + 1].t === 'id' && !TYPES.has(list[k + 1].v) && list[k + 2].v === '(' && list[k + 2].t === 'op') funcs.set(list[k + 1].v, { ty: { t: ['float', 'double'].includes(list[k].v) ? 'f' : list[k].v === 'String' ? 's' : list[k].v === 'function' ? 'any' : 'i' } });
  while (i < list.length) {
    if (take(';')) continue;
    const js = take('function'), line = now().line;
    if (!js && !startsType()) throw new SketchError(`"${now().v}" is outside setup() and loop(). Put it inside one of them.`, line);
    const ty = js ? { t: 'any' } : type();
    take('*');
    const n = name();
    if (!ty.thing && is('(')) {
      eat('('); types.push(new Map()); const params = [];
      while (!is(')')) { if (take('void')) break; const p = startsType() ? type() : { t: 'any' }; take('&'); take('*'); const pn = name(); if (take('[')) eat(']'); types.at(-1).set(pn, p.t); params.push({ n: pn, ty: p }); if (!take(',')) break; }
      eat(')');
      if (take(';')) { types.pop(); continue; }          // only announced here, written further down
      const body = block(); types.pop();
      funcs.set(n, { n, ty, params, body });
    } else { globals.push(declare(ty, n)); eat(';'); }
  }
  if (!funcs.get('loop')?.body && !funcs.get('setup')?.body) throw new SketchError('A sketch needs a setup() and a loop().');
  return { funcs, globals };
}

/* ---------------------------------------------------------------- running */

const settle = (v, ty) => {
  if (Array.isArray(v) || (v && typeof v === 'object')) return v;
  if (ty.t === 's') return typeof v === 'string' ? v : say(v);
  if (ty.t === 'b') return v ? 1 : 0;
  if (ty.t === 'i') { const n = Math.trunc(Number(v) || 0); return ty.byte ? n & 255 : ty.plus ? n >>> 0 : n | 0; }
  if (ty.t === 'f') return Number(v) || 0;
  return v;
};
const say = (v, places) => (typeof v === 'string' ? v : Number.isInteger(v) && places === undefined ? String(v) : (Number(v) || 0).toFixed(places ?? 2));

// A running sketch. io is everything it may touch: see makeIo in circuit-boards.js.
export function runSketch(source, io) {
  const { funcs, globals } = parse(source), top = { v: new Map(), up: null }, still = new Map(), constants = { ...WORDS, ...io.constants };
  let steps = 0, debt = 0, clock = 0, wait = 0, seed = 12345, failed = null, depth = 0;
  const BREAK = { k: 'break' }, CONTINUE = { k: 'continue' };
  const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const find = (n, env) => { for (let e = env; e; e = e.up) if (e.v.has(n)) return e.v; return null; };

  const thing = (kind, a) => (kind === 'Servo' ? { kind, pin: null, angle: 90 } : kind === 'Adafruit_NeoPixel' ? { kind, n: Math.min(64, a[0] ?? 8), pin: a[1] ?? 6, px: Array.from({ length: Math.min(64, a[0] ?? 8) }, () => 0), bright: 255 } : kind.startsWith('Liquid') ? { kind: 'lcd', x: 0, y: 0, rows: [' '.repeat(16), ' '.repeat(16)], light: true } : { kind: 'oled', x: 0, y: 0, size: 1, ink: 1, ops: [] });
  const write = (o, text) => {
    if (o.kind === 'lcd') { for (const c of text) { if (c === '\n') continue; const r = o.rows[o.y]; if (r !== undefined && o.x >= 0 && o.x < 16) o.rows[o.y] = r.slice(0, o.x) + c + r.slice(o.x + 1); o.x++; } io.lcd?.(o.rows, o.light); } else if (o.ops.length < 400) { for (const part of text.split(/(\n)/)) if (part === '\n') { o.x = 0; o.y += 8 * o.size; } else if (part) { o.ops.push(['t', o.x, o.y, o.size, part.slice(0, 60), o.ink]); o.x += part.length * 6 * o.size; } }
  };
  const METHODS = {
    Servo: { attach: (o, p) => { o.pin = p; io.servo(p, o.angle); return 1; }, write: (o, v) => { o.angle = Math.max(0, Math.min(180, v > 200 ? (v - 544) * 180 / 1856 : v)); if (o.pin !== null) io.servo(o.pin, o.angle); }, writeMicroseconds: (o, v) => METHODS.Servo.write(o, Math.max(201, v)), read: (o) => Math.round(o.angle), attached: (o) => (o.pin !== null ? 1 : 0), detach: (o) => { if (o.pin !== null) io.servo(o.pin, null); o.pin = null; } },
    lcd: { init: () => 0, begin: () => 0, backlight: (o) => { o.light = true; io.lcd?.(o.rows, true); }, noBacklight: (o) => { o.light = false; io.lcd?.(o.rows, false); }, clear: (o) => { o.rows = [' '.repeat(16), ' '.repeat(16)]; o.x = o.y = 0; io.lcd?.(o.rows, o.light); }, home: (o) => { o.x = o.y = 0; }, setCursor: (o, x, y) => { o.x = x | 0; o.y = y | 0; }, print: (o, v, p) => write(o, say(v, p)), println: (o, v, p) => write(o, say(v, p)) },
    oled: {
      begin: () => 1, clearDisplay: (o) => { o.ops = []; o.x = o.y = 0; }, setTextSize: (o, n) => { o.size = Math.max(1, Math.min(8, n | 0)); }, setTextColor: (o, c) => { o.ink = c ? 1 : 0; }, setCursor: (o, x, y) => { o.x = x; o.y = y; }, print: (o, v, p) => write(o, say(v, p)), println: (o, v = '', p) => write(o, `${say(v, p)}\n`), display: (o) => io.oled?.(o.ops.slice()),
      ...Object.fromEntries(['drawPixel', 'drawLine', 'drawRect', 'fillRect', 'drawCircle', 'fillCircle', 'drawRoundRect', 'fillRoundRect', 'drawFastHLine', 'drawFastVLine', 'drawTriangle', 'fillTriangle'].map((n) => [n, (o, ...a) => { if (o.ops.length < 400) o.ops.push([n, ...a.map(Number)]); }])), dim: () => 0, invertDisplay: () => 0, setRotation: () => 0,
    },
    Adafruit_NeoPixel: { begin: () => 0, Color: (o, r, g, b) => ((r & 255) << 16) | ((g & 255) << 8) | (b & 255), setPixelColor: (o, i, r, g, b) => { if (i >= 0 && i < o.n) o.px[i | 0] = g === undefined ? r : ((r & 255) << 16) | ((g & 255) << 8) | (b & 255); }, fill: (o, c = 0) => o.px.fill(c), clear: (o) => o.px.fill(0), setBrightness: (o, b) => { o.bright = b & 255; }, numPixels: (o) => o.n, show: (o) => io.pixels?.(o.pin, o.px.map((c) => [((c >> 16) & 255) * o.bright / 255, ((c >> 8) & 255) * o.bright / 255, (c & 255) * o.bright / 255])) },
    text: { length: (s) => s.length, charAt: (s, i) => s.charCodeAt(i) || 0, toInt: (s) => parseInt(s, 10) || 0, toFloat: (s) => parseFloat(s) || 0, substring: (s, a, b) => s.slice(a, b), indexOf: (s, q) => s.indexOf(typeof q === 'number' ? String.fromCharCode(q) : q), equals: (s, q) => (s === q ? 1 : 0), c_str: (s) => s },
  };
  const spare = { lcd: null, oled: null };                          // for printLCD and printOLED, which need no setting up
  const BUILT = {
    pinMode: (p, m) => io.pinMode(p, m), digitalWrite: (p, v) => io.digitalWrite(p, v ? 1 : 0), digitalRead: (p) => io.digitalRead(p), analogRead: (p) => io.analogRead(p), analogWrite: (p, v) => io.analogWrite(p, Math.max(0, Math.min(255, v))), analogReadResolution: () => 0, ledcAttach: () => 1, ledcWrite: (p, v) => io.analogWrite(p, v),
    millis: () => Math.floor(clock), micros: () => Math.floor(clock * 1000), delay: (ms) => { debt += Math.max(0, ms); }, delayMicroseconds: (us) => { debt += Math.max(0, us) / 1000; }, yield: () => 0,
    map: (x, a, b, c, d) => (b === a ? c : Math.trunc((x - a) * (d - c) / (b - a)) + c), constrain: (x, a, b) => Math.min(b, Math.max(a, x)), min: Math.min, max: Math.max, abs: Math.abs, sq: (x) => x * x, sqrt: Math.sqrt, pow: Math.pow, sin: Math.sin, cos: Math.cos, tan: Math.tan, log: Math.log, exp: Math.exp, atan2: Math.atan2, fabs: Math.abs, round: Math.round, floor: Math.floor, ceil: Math.ceil, radians: (d) => d * Math.PI / 180, degrees: (r) => r * 180 / Math.PI,
    random: (a, b) => (b === undefined ? Math.floor(random() * a) : a + Math.floor(random() * (b - a))), randomSeed: (s) => { seed = (Math.abs(s | 0) % 2147483646) + 1; }, bitRead: (v, b) => (v >> b) & 1,
    tone: (p, f, ms) => io.tone(p, f, ms ? clock + ms : Infinity), noTone: (p) => io.tone(p, 0, 0), pulseIn: (p) => io.pulseIn(p), String: (v = '', p) => say(v, p), F: (v) => v, attachInterrupt: () => 0, digitalPinToInterrupt: (p) => p,
    servoWrite: (p, a) => io.servo(p, Math.max(0, Math.min(180, a))), readDistance: (p) => io.distance?.(p) ?? 0, readTemperature: (p) => io.temperature?.(p) ?? 0,
    printOLED: (v, row = 0) => { const o = (spare.oled ??= thing('Adafruit_SSD1306', [])); o.ops = o.ops.filter((q) => q[2] !== row * 16); o.ops.push(['t', 0, row * 16, 2, say(v).slice(0, 10), 1]); io.oled?.(o.ops.slice()); }, printLCD: (v, row = 0) => { const o = (spare.lcd ??= thing('LiquidCrystal', [])); if (o.rows[row] === undefined) return; o.rows[row] = say(v).padEnd(16).slice(0, 16); io.lcd?.(o.rows, true); },
  };

  function tick(line) { if (++steps > 300000) throw new SketchError('This never finishes. Is a loop missing its end?', line); }
  function place(node, env) {
    if (node.k === 'var') { const m = find(node.n, env); if (!m) throw new SketchError(constants[node.n] !== undefined ? `${node.n} cannot be changed.` : `${node.n} has not been made yet. Write "int ${node.n};" first.`, node.line); const s = m.get(node.n); return { get: () => s.v, set: (v) => (s.v = settle(v, s.ty)) }; }
    const a = ev(node.a, env), at = Math.trunc(ev(node.i, env));
    if (!Array.isArray(a)) throw new SketchError('This is not a list, so it has no [places].', node.line);
    if (at < 0 || at >= a.length) throw new SketchError(`There is no place ${at} in this list. It has ${a.length}, counted from 0.`, node.line);
    return { get: () => a[at], set: (v) => (a[at] = settle(v, a.ty ?? { t: 'any' })) };
  }
  function math(o, a, b, t, line) {
    if (o === '+' && (typeof a === 'string' || typeof b === 'string')) { const s = say(a) + say(b); if (s.length > 2000) throw new SketchError('This text has grown too long.', line); return s; }
    switch (o) {
      case '+': return a + b; case '-': return a - b; case '*': return t === 'i' ? Math.imul(a, b) : a * b;
      case '/': if (t === 'i') { if (!b) throw new SketchError('Nothing can be divided by 0.', line); return Math.trunc(a / b); } return a / b;
      case '%': if (!Math.trunc(b)) throw new SketchError('Nothing can be divided by 0.', line); return a % b;
      case '==': return a === b ? 1 : 0; case '!=': return a !== b ? 1 : 0; case '<': return a < b ? 1 : 0; case '>': return a > b ? 1 : 0; case '<=': return a <= b ? 1 : 0; case '>=': return a >= b ? 1 : 0;
      case '&': return a & b; case '|': return a | b; case '^': return a ^ b; case '<<': return a << b; case '>>': return a >> b; default: return 0;
    }
  }
  function ev(e, env) {
    switch (e.k) {
      case 'num': return e.v;
      case 'var': { const m = find(e.n, env); if (m) return m.get(e.n).v; const c = constants[e.n]; if (c !== undefined) return c; if (e.n === 'Serial' || e.n === 'Wire') return e.n; throw new SketchError(`${e.n} is not known. Is it spelled right, and made before it is used?`, e.line); }
      case 'list': return e.items.map((x) => ev(x, env));
      case 'un': { const v = ev(e.a, env); return e.o === '!' ? (v ? 0 : 1) : e.o === '-' ? -v : e.o === '~' ? ~v : +v; }
      case 'bin': if (e.o === '&&') return ev(e.a, env) && ev(e.b, env) ? 1 : 0; if (e.o === '||') return ev(e.a, env) || ev(e.b, env) ? 1 : 0; return math(e.o, ev(e.a, env), ev(e.b, env), e.t, e.line);
      case 'cond': return ev(e.q, env) ? ev(e.a, env) : ev(e.b, env);
      case 'both': ev(e.a, env); return ev(e.b, env);
      case 'cast': return settle(ev(e.a, env), e.ty);
      case 'set': { const v = ev(e.b, env), p = place(e.a, env); return p.set(e.o ? math(e.o, p.get(), v, e.a.t === 'i' && e.b.t === 'i' ? 'i' : 'f', e.line) : v); }
      case 'inc': { const p = place(e.a, env), was = p.get(), v = p.set(was + e.by); return e.after ? was : v; }
      case 'idx': { const a = ev(e.a, env), at = Math.trunc(ev(e.i, env)); return typeof a === 'string' ? a.charCodeAt(at) || 0 : place(e, env).get(); }
      case 'prop': throw new SketchError(`"${e.n}" is not something this can read.`, e.line);
      case 'call': return call(e, env);
      case 'meth': return method(e, env);
      default: return 0;
    }
  }
  function enter(f, e, env) {
    if (depth > 60) throw new SketchError(`${e.n}() keeps calling itself.`, e.line);
    const inside = { v: new Map(), up: top };
    f.params.forEach((p, k) => inside.v.set(p.n, { v: settle(e.a[k] ? ev(e.a[k], env) : 0, p.ty), ty: p.ty }));
    return inside;
  }
  // A function used for its answer runs right through: any delay inside it is waited for afterwards.
  function call(e, env) {
    tick(e.line);
    const f = funcs.get(e.n);
    if (f?.body) {
      const inside = enter(f, e, env); depth++;
      try { const g = exec(f.body, inside); let r = g.next(); while (!r.done) { debt += r.value; r = g.next(); } return settle(r.value?.k === 'return' ? r.value.v ?? 0 : 0, f.ty); } finally { depth--; }
    }
    const b = Object.hasOwn(BUILT, e.n) ? BUILT[e.n] : null;
    if (!b) throw new SketchError(`${e.n}() is not known here. Check the spelling.`, e.line);
    return b(...e.a.map((x) => ev(x, env))) ?? 0;
  }
  function method(e, env) {
    tick(e.line);
    const o = ev(e.a, env), a = e.args.map((x) => (x.letter && e.n.startsWith('print') ? String.fromCharCode(x.v) : ev(x, env)));
    if (o === 'Serial') { if (e.n === 'print') io.serial(say(a[0] ?? '', a[1] === 16 ? undefined : a[1])); else if (e.n === 'println') io.serial(`${say(a[0] ?? '', a[1] === 16 ? undefined : a[1])}\n`); return 0; }
    if (o === 'Wire') return 0;
    const table = METHODS[typeof o === 'string' ? 'text' : o?.kind], m = table && Object.hasOwn(table, e.n) ? table[e.n] : null;
    if (!m) throw new SketchError(`".${e.n}()" is not known here.`, e.line);
    return m(o, ...a) ?? 0;
  }

  // Statements can wait, so each one is a small generator. What it hands out is how many milliseconds to wait.
  function* exec(s, env) {
    tick(s.line);
    switch (s.k) {
      case 'block': { const inside = { v: new Map(), up: env }; for (const x of s.b) { const r = yield* exec(x, inside); if (r) return r; } return null; }
      case 'many': for (const x of s.list) yield* exec(x, env); return null;
      case 'let': {
        const keep = s.ty.still ? still : null;
        if (keep?.has(s)) { env.v.set(s.n, keep.get(s)); return null; }
        let v;
        if (s.thing) v = thing(s.thing, s.a.map((x) => ev(x, env)).map(Number));
        else if (s.array) { v = s.v ? ev(s.v, env) : []; const n = Math.min(4096, s.size ? Math.trunc(ev(s.size, env)) : v.length); while (v.length < n) v.push(0); v = v.map((x) => settle(x, s.ty)); v.ty = s.ty; }
        else v = s.v ? settle(ev(s.v, env), s.ty) : s.ty.t === 's' ? '' : 0;
        const slot = { v, ty: s.ty }; env.v.set(s.n, slot); keep?.set(s, slot);
        break;
      }
      case 'do1': {
        const f = s.e.k === 'call' ? funcs.get(s.e.n) : null;
        if (f?.body) { const inside = enter(f, s.e, env); depth++; try { yield* exec(f.body, inside); } finally { depth--; } } else ev(s.e, env);
        break;
      }
      case 'if': { const q = ev(s.q, env); if (debt) { const d = debt; debt = 0; yield d; } return q ? yield* exec(s.a, env) : s.b ? yield* exec(s.b, env) : null; }
      case 'while': while (ev(s.q, env)) { const r = yield* exec(s.a, env); if (r === BREAK) break; if (r?.k === 'return') return r; yield 0.02; } break;
      case 'do': do { const r = yield* exec(s.a, env); if (r === BREAK) break; if (r?.k === 'return') return r; yield 0.02; } while (ev(s.q, env)); break;
      case 'for': {
        const inside = { v: new Map(), up: env };
        if (s.a) yield* exec(s.a, inside);
        while (!s.q || ev(s.q, inside)) { const r = yield* exec(s.body, inside); if (r === BREAK) break; if (r?.k === 'return') return r; if (s.s) ev(s.s, inside); yield 0.01; }
        break;
      }
      case 'switch': { const q = ev(s.q, env); let on = s.cases.findIndex((c) => c.v && ev(c.v, env) === q); if (on < 0) on = s.cases.findIndex((c) => !c.v); const inside = { v: new Map(), up: env }; outer: for (let k = on; k >= 0 && k < s.cases.length; k++) for (const x of s.cases[k].b) { const r = yield* exec(x, inside); if (r === BREAK) break outer; if (r) return r; } break; }
      case 'break': return BREAK;
      case 'continue': return CONTINUE;
      case 'return': { const v = s.e ? ev(s.e, env) : 0; return { k: 'return', v }; }
      default: break;
    }
    if (debt) { const d = debt; debt = 0; yield d; }
    return null;
  }
  function* life() {
    for (const g of globals) yield* exec(g, top);
    const setup = funcs.get('setup')?.body, loop = funcs.get('loop')?.body;
    if (setup) yield* exec(setup, { v: new Map(), up: top });
    while (loop) { yield* exec(loop, { v: new Map(), up: top }); yield 0.4; }          // a turn of an empty loop still takes a moment
  }
  const running = life();
  let ended = false;
  return {
    get error() { return failed; }, get time() { return clock; },
    // Carries on for `dt` seconds of the sketch's own time, or until it has done enough for one frame.
    advance(dt) {
      if (failed || ended) return;
      const until = clock + dt * 1000;
      let turns = 0; steps = 0;
      try {
        for (;;) {
          if (wait > until - clock) { wait -= until - clock; clock = until; return; }
          clock += wait; wait = 0;
          const before = steps, r = running.next();
          if (r.done) { ended = true; return; }
          wait = r.value; turns += 1 + steps - before;
          if (turns > FRAME_STEPS) { clock = until; wait = 0; return; }
        }
      } catch (error) { failed = error instanceof SketchError ? error : new SketchError('The sketch stopped.'); if (!(error instanceof SketchError)) console.warn('arduino-sketch.js', error); }
    },
  };
}

// Looks a sketch over without running it. Gives back the first mistake, or null.
export function checkSketch(source) { try { parse(source); return null; } catch (error) { return error instanceof SketchError ? error : new SketchError('This sketch could not be read.'); } }

/* ----------------------------------------------------------- visual blocks */

// Each block: [id, what it says, its boxes]. A box is a kind (pin, apin, num, text) with a starting value.
export const WHENS = [
  ['always', 'Always', []], ['high', 'If pin is on', [['pin', 2]]], ['low', 'If pin is off', [['pin', 2]]], ['above', 'If sensor is above', [['apin', 0], ['num', 512]]], ['below', 'If sensor is below', [['apin', 0], ['num', 512]]], ['near', 'If something is nearer than (cm)', [['pin', 9], ['num', 20]]],
];
export const DOS = [
  ['on', 'Turn pin on', [['pin', 13]]], ['off', 'Turn pin off', [['pin', 13]]], ['flip', 'Flip pin', [['pin', 13]]], ['level', 'Set pin power (0 to 255)', [['pin', 9], ['num', 128]]], ['copy', 'Power follows sensor', [['pin', 9], ['apin', 0]]], ['servo', 'Turn servo to (degrees)', [['pin', 9], ['num', 90]]], ['aim', 'Servo follows sensor', [['pin', 9], ['apin', 0]]],
  ['note', 'Play note (Hz)', [['pin', 8], ['num', 440]]], ['quiet', 'Stop note', [['pin', 8]]], ['oled', 'Write on OLED', [['text', 'Hello']]], ['show', 'Show sensor on OLED', [['apin', 0]]], ['lcd', 'Write on LCD', [['text', 'Hello']]], ['wait', 'Wait (seconds)', [['num', 0.5]]],
];
const n = (v, top = 1e6) => Math.max(0, Math.min(top, Number(v) || 0)), quoted = (s) => JSON.stringify(String(s ?? '').slice(0, 40)).replace(/[^\x20-\x7e]/g, '?');

// The same program as a sketch, so anyone can see how their blocks look in code.
export function blocksToSketch(blocks, top = 1023) {
  const outputs = new Set(), inputs = new Set(), lines = [];
  for (const b of blocks.slice(0, 60)) {
    const [w0, w1] = b.w ?? [], [d0, d1] = b.d ?? [], pin = n(d0, 99) | 0;
    if (b.when === 'high' || b.when === 'low') inputs.add(n(w0, 99) | 0);
    if (['on', 'off', 'flip', 'level', 'copy'].includes(b.do)) outputs.add(pin);
    const when = { always: '', high: `digitalRead(${n(w0, 99) | 0}) == HIGH`, low: `digitalRead(${n(w0, 99) | 0}) == LOW`, above: `analogRead(${n(w0, 99) | 0}) > ${n(w1) | 0}`, below: `analogRead(${n(w0, 99) | 0}) < ${n(w1) | 0}`, near: `readDistance(${n(w0, 99) | 0}) < ${n(w1)}` }[b.when] ?? '';
    const act = { on: `digitalWrite(${pin}, HIGH);`, off: `digitalWrite(${pin}, LOW);`, flip: `digitalWrite(${pin}, !digitalRead(${pin}));`, level: `analogWrite(${pin}, ${n(d1, 255) | 0});`, copy: `analogWrite(${pin}, map(analogRead(${n(d1, 99) | 0}), 0, ${top}, 0, 255));`, servo: `servoWrite(${pin}, ${n(d1, 180) | 0});`, aim: `servoWrite(${pin}, map(analogRead(${n(d1, 99) | 0}), 0, ${top}, 0, 180));`, note: `tone(${pin}, ${n(d1, 20000) | 0});`, quiet: `noTone(${pin});`, oled: `printOLED(${quoted(d0)});`, show: `printOLED(analogRead(${pin}));`, lcd: `printLCD(${quoted(d0)});`, wait: `delay(${Math.round(n(d0, 3600) * 1000)});` }[b.do];
    if (act) lines.push(when ? `  if (${when}) { ${act} }` : `  ${act}`);
  }
  const setup = [...[...outputs].map((p) => `  pinMode(${p}, OUTPUT);`), ...[...inputs].filter((p) => !outputs.has(p)).map((p) => `  pinMode(${p}, INPUT);`)];
  return `void setup() {\n${setup.join('\n')}${setup.length ? '\n' : ''}}\n\nvoid loop() {\n${lines.join('\n')}${lines.length ? '\n' : ''}}\n`;
}

export const EXAMPLES = {
  Blink: 'void setup() {\n  pinMode(LED_BUILTIN, OUTPUT);\n}\n\nvoid loop() {\n  digitalWrite(LED_BUILTIN, HIGH);\n  delay(500);\n  digitalWrite(LED_BUILTIN, LOW);\n  delay(500);\n}\n',
  'Fade an LED': '// LED and resistor on pin 9\nint led = 9;\n\nvoid setup() {\n  pinMode(led, OUTPUT);\n}\n\nvoid loop() {\n  for (int level = 0; level <= 255; level += 5) {\n    analogWrite(led, level);\n    delay(20);\n  }\n  for (int level = 255; level >= 0; level -= 5) {\n    analogWrite(led, level);\n    delay(20);\n  }\n}\n',
  'Servo and knob': '#include <Servo.h>\n// Servo signal on pin 9, potentiometer wiper on A0\nServo arm;\n\nvoid setup() {\n  arm.attach(9);\n}\n\nvoid loop() {\n  int turn = analogRead(A0);\n  arm.write(map(turn, 0, 1023, 0, 180));\n  delay(15);\n}\n',
  'Distance on a screen': '#include <Adafruit_SSD1306.h>\n// Distance sensor: TRIG 9, ECHO 10. OLED: SDA and SCL\nAdafruit_SSD1306 display(128, 64, &Wire, -1);\nconst int TRIG = 9;\nconst int ECHO = 10;\n\nvoid setup() {\n  Serial.begin(9600);\n  pinMode(TRIG, OUTPUT);\n  pinMode(ECHO, INPUT);\n  display.begin(SSD1306_SWITCHCAPVCC, 0x3C);\n}\n\nvoid loop() {\n  digitalWrite(TRIG, HIGH);\n  delayMicroseconds(10);\n  digitalWrite(TRIG, LOW);\n  float cm = pulseIn(ECHO, HIGH) / 58.0;\n\n  display.clearDisplay();\n  display.setTextColor(WHITE);\n  display.setTextSize(1);\n  display.println("Distance");\n  display.setTextSize(3);\n  display.print(cm, 1);\n  display.fillRect(0, 54, constrain(cm, 0, 128), 8, WHITE);\n  display.display();\n  Serial.println(cm);\n  delay(100);\n}\n',
  'Rainbow lights': '#include <Adafruit_NeoPixel.h>\n// RGB strip DIN on pin 6\nAdafruit_NeoPixel strip(8, 6, NEO_GRB + NEO_KHZ800);\nint step = 0;\n\nint wave(int at) {\n  return 127 + 127 * sin(at * 0.0245);\n}\n\nvoid setup() {\n  strip.begin();\n  strip.setBrightness(120);\n}\n\nvoid loop() {\n  for (int i = 0; i < strip.numPixels(); i++) {\n    int at = step + i * 24;\n    strip.setPixelColor(i, wave(at), wave(at + 85), wave(at + 170));\n  }\n  strip.show();\n  step += 4;\n  delay(25);\n}\n',
};
