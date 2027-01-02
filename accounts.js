// TechSparx accounts and saved projects.
// Self-contained: no outside sign-in service, no keys, no server. Everything is
// kept in this browser's own storage. Passwords are never stored, only a
// salted PBKDF2 fingerprint of them.

import * as THREE from 'three';
import { CLOUD_URL } from './config.js';
import { initAppearance, picker, previewFonts } from './appearance.js';
import { initTour } from './tour.js';

// What this engine can build. The regular editor fills this in (script.js); the new engine keeps
// every setting as it is, so a project loses nothing by being opened there.
const kinds = { param: null, part: null, person: null };
export const useKinds = (known) => Object.assign(kinds, known);

const ROUNDS = 210000;
const SESSION = 'techsparxUser';
const CODE_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';     // no 0/O or 1/I mix-ups
const AUTOSAVE_MS = 20000;

/* ============================================================== storage */

let database = null;

function openDatabase() {
  database ??= new Promise((resolve, reject) => {
    const request = indexedDB.open('techsparx', 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore('users', { keyPath: 'key' });
      request.result.createObjectStore('projects', { keyPath: 'id' }).createIndex('owner', 'owner');
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return database;
}

async function run(store, mode, action) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(store, mode);
    const request = action(transaction.objectStore(store));
    transaction.oncomplete = () => resolve(request?.result);
    transaction.onerror = transaction.onabort = () => reject(transaction.error);
  });
}

const getUser = (key) => run('users', 'readonly', (s) => s.get(key));
const putUser = (user) => run('users', 'readwrite', (s) => s.put(user));
const addUser = (user) => run('users', 'readwrite', (s) => s.add(user));
const projectsOf = (owner) => run('projects', 'readonly', (s) => s.index('owner').getAll(owner));
const getProject = (id) => run('projects', 'readonly', (s) => s.get(id));
const putProject = (project) => run('projects', 'readwrite', (s) => s.put(project));
const dropProject = (id) => run('projects', 'readwrite', (s) => s.delete(id));

/* ============================================================ passwords */

const random = (length) => crypto.getRandomValues(new Uint8Array(length));

async function fingerprint(secret, salt) {
  const material = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: ROUNDS }, material, 256);
  return new Uint8Array(bits);
}

const same = (a, b) => a.length === b.length && a.reduce((diff, v, i) => diff | (v ^ b[i]), 0) === 0;

function newCode() {
  const letters = [...random(12)].map((v) => CODE_LETTERS[v % CODE_LETTERS.length]);
  return [0, 4, 8].map((i) => letters.slice(i, i + 4).join('')).join('-');
}

const plainCode = (code) => code.toUpperCase().replace(/[^A-Z0-9]/g, '');

function checkPassword(password, again) {
  if (password.length < 6) throw new Error('Use at least 6 characters for the password.');
  if (again !== undefined && password !== again) throw new Error('The two passwords do not match.');
}

async function secrets(password) {
  const salt = random(16), recoverySalt = random(16);
  const code = newCode();
  return {
    code,
    fields: {
      salt, hash: await fingerprint(password, salt),
      recoverySalt, recoveryHash: await fingerprint(plainCode(code), recoverySalt),
    },
  };
}

const localAccounts = {
  async create(name, password, again) {
    const display = name.trim();
    if (!/^[A-Za-z0-9_-]{3,20}$/.test(display)) throw new Error('Usernames are 3 to 20 letters, numbers, _ or -.');
    checkPassword(password, again);
    const key = display.toLowerCase();
    if (await getUser(key)) throw new Error('That username is taken on this computer.');
    const { code, fields } = await secrets(password);
    const user = { key, display, created: Date.now(), ...fields };
    await addUser(user);
    return { user, code };
  },
  async signIn(name, password) {
    const user = await getUser(name.trim().toLowerCase());
    if (!user || !same(user.hash, await fingerprint(password, user.salt))) {
      throw new Error('That username and password do not match.');
    }
    return user;
  },
  async recover(name, code, password, again) {
    checkPassword(password, again);
    const user = await getUser(name.trim().toLowerCase());
    if (!user || !same(user.recoveryHash, await fingerprint(plainCode(code), user.recoverySalt))) {
      throw new Error('That username and recovery code do not match.');
    }
    const next = await secrets(password);
    Object.assign(user, next.fields);
    await putUser(user);
    return { user, code: next.code };
  },
  async changePassword(name, current, password, again) {
    const user = await this.signIn(name, current);
    checkPassword(password, again);
    user.salt = random(16);
    user.hash = await fingerprint(password, user.salt);
    await putUser(user);
  },
  async remove(name, password) {
    const user = await this.signIn(name, password);
    for (const project of await projectsOf(user.key)) await dropProject(project.id);
    await run('users', 'readwrite', (s) => s.delete(user.key));
  },
};

/* ======================================================= online accounts */

// With a server address in config.js, accounts and projects live in the online
// database. Without one, everything stays in this browser as before.
const CLOUD = (localStorage.getItem('techsparxCloud') || CLOUD_URL || '').trim().replace(/\/+$/, '');
let cloudToken = null;

// The button just pressed shows a small spinner while the server works on it.
let pressed = null, pressedAt = 0;
if (typeof document !== 'undefined') {
  document.addEventListener('click', (event) => { pressed = event.target.closest?.('button'); pressedAt = performance.now(); }, true);
}

async function call(path, body = {}) {
  const button = pressed && performance.now() - pressedAt < 60 ? pressed : null;
  button?.classList.add('busy');
  try {
    const answer = await send(path, body);
    if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('techsparx:call', { detail: path }));
    return answer;
  } finally {
    button?.classList.remove('busy');
  }
}

async function send(path, body) {
  let response;
  try {
    response = await fetch(`${CLOUD}/${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(cloudToken ? { Authorization: `Bearer ${cloudToken}` } : {}) },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error('Could not reach the TechSparx server. Check your internet and try again.');
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (data.banned) window.dispatchEvent(new CustomEvent('techsparx:banned', { detail: String(data.message) }));
    throw new Error(data.message || 'The server had a problem. Try again.');
  }
  return data;
}

// The server never receives your password, only this one-way fingerprint of it.
async function proofOf(secret, key, kind = 'login') {
  const bits = await fingerprint(secret, new TextEncoder().encode(`techsparx:v1:${kind}:${key}`));
  return [...bits].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const cloudUser = (r) => ({ key: r.key, display: r.display, token: r.token });
const keyOf = (name) => name.trim().toLowerCase();

const cloudAccounts = {
  async create(name, password, again) {
    const display = name.trim();
    if (!/^[A-Za-z0-9_-]{3,20}$/.test(display)) throw new Error('Usernames are 3 to 20 letters, numbers, _ or -.');
    checkPassword(password, again);
    const key = keyOf(display), code = newCode();
    const made = await call('signup', {
      name: display, proof: await proofOf(password, key), recoveryProof: await proofOf(plainCode(code), key, 'recovery'),
    });
    return { user: cloudUser(made), code };
  },
  async signIn(name, password) {
    const key = keyOf(name);
    if (!key || !password) throw new Error('Type your username and password.');
    return cloudUser(await call('signin', { name: key, proof: await proofOf(password, key) }));
  },
  async recover(name, code, password, again) {
    checkPassword(password, again);
    const key = keyOf(name), next = newCode();
    const made = await call('recover', {
      name: key, recoveryProof: await proofOf(plainCode(code), key, 'recovery'), proof: await proofOf(password, key),
      newRecoveryProof: await proofOf(plainCode(next), key, 'recovery'),
    });
    return { user: cloudUser(made), code: next };
  },
  async setPassword(name, password, again) {
    const display = name.trim();
    if (!/^[A-Za-z0-9_-]{3,20}$/.test(display)) throw new Error('Usernames are 3 to 20 letters, numbers, _ or -.');
    checkPassword(password, again);
    const key = keyOf(display), code = newCode();
    const made = await call('setpassword', {
      name: display, proof: await proofOf(password, key), recoveryProof: await proofOf(plainCode(code), key, 'recovery'),
    });
    return { user: { key: made.key, display: made.display, token: cloudToken, hasPassword: true }, code };
  },
  async changePassword(name, current, password, again) {
    checkPassword(password, again);
    const key = keyOf(name);
    await call('password', { proof: await proofOf(current, key), newProof: await proofOf(password, key) });
  },
  async remove(name, password) {
    await call('remove', { proof: await proofOf(password, keyOf(name)) });
  },
};

export const accounts = CLOUD ? cloudAccounts : localAccounts;
export const isOnline = !!CLOUD;

/* ============================================================= projects */

const ATTRIBUTES = ['position', 'normal', 'color'];

const packGeometry = (g) => Object.fromEntries(ATTRIBUTES.map((n) => [n, new Float32Array(g.attributes[n].array)]));

function unpackGeometry(data) {
  const g = new THREE.BufferGeometry();
  const length = data.position?.length;
  for (const name of ATTRIBUTES) {
    const array = data[name];
    if (!(array instanceof Float32Array) || !length || length % 9 || array.length !== length) {
      throw new Error('The project file is damaged.');
    }
    g.setAttribute(name, new THREE.BufferAttribute(new Float32Array(array), 3));
  }
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}

const packParts = (parts) => parts?.map((p) => ({
  geometry: packGeometry(p.geometry), matrix: p.matrix, userData: p.userData, parts: packParts(p.parts),
})) ?? null;

const unpackParts = (parts) => parts?.map((p) => ({
  geometry: unpackGeometry(p.geometry), matrix: p.matrix, userData: cleanData(p.userData), parts: unpackParts(p.parts),
})) ?? null;

function cleanData(data) {
  const clean = { ...data };
  if (clean.param && kinds.param && !kinds.param(clean.param.kind)) clean.param = null;
  if (clean.part && kinds.part && !kinds.part(clean.part.kind)) clean.part = null;
  if (clean.person && kinds.person && !kinds.person(clean.person.kind)) clean.person = null;
  if (clean.fixture && !['door', 'window'].includes(clean.fixture.type)) clean.fixture = clean.mount = null;
  return clean;
}

export function packWorld(app) {
  app.beforePack?.();
  return app.world.children.map((o) => ({
    geometry: packGeometry(o.geometry),
    position: o.position.toArray(), quaternion: o.quaternion.toArray(), scale: o.scale.toArray(),
    userData: structuredClone(o.userData),
    parts: packParts(o.parts),
  }));
}

export function unpackWorld(app, items) {
  // Read everything first, so a bad file cannot leave the scene half loaded.
  const ready = items.map((item) => ({
    ...item, geometry: unpackGeometry(item.geometry), parts: unpackParts(item.parts), userData: cleanData(item.userData),
  }));
  app.pushUndo();
  app.clearWorld();
  for (const item of ready) {
    const obj = app.addObject(item.geometry, String(item.userData.name ?? 'Shape'));
    Object.assign(obj.userData, item.userData);
    obj.parts = item.parts;
    obj.position.fromArray(item.position);
    obj.quaternion.fromArray(item.quaternion);
    obj.scale.fromArray(item.scale);
    app.applyLook(obj);
    obj.updateMatrixWorld();
  }
  app.state.nextId = 1 + Math.max(0, ...ready.map((i) => i.userData.id || 0));
  app.state.gapCount = Math.max(0, ...ready.flatMap((i) => (i.userData.gaps ?? []).map((g) => g.order || 0)));
  app.afterOpen?.();
}

// Project files are plain text; number lists are stored as base64.
function toText(value) {
  return JSON.stringify(value, (key, v) => {
    if (!(v instanceof Float32Array)) return v;
    const bytes = new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
    let text = '';
    for (let i = 0; i < bytes.length; i += 32768) text += String.fromCharCode(...bytes.subarray(i, i + 32768));
    return { f32: btoa(text) };
  });
}

function fromText(text) {
  return JSON.parse(text, (key, v) => {
    if (typeof v?.f32 !== 'string') return v;
    const bytes = Uint8Array.from(atob(v.f32), (c) => c.charCodeAt(0));
    return new Float32Array(bytes.buffer);
  });
}

// Online projects are gzipped (prefix "gz:") so big machines fit; older plain ones still open.
export async function squeeze(text) {
  if (typeof CompressionStream === 'undefined') return text;
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'));
  const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
  let raw = '';
  for (let i = 0; i < bytes.length; i += 32768) raw += String.fromCharCode(...bytes.subarray(i, i + 32768));
  return 'gz:' + btoa(raw);
}

export async function unsqueeze(text) {
  if (!text.startsWith('gz:')) return text;
  const bytes = Uint8Array.from(atob(text.slice(3)), (c) => c.charCodeAt(0));
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(stream).text();
}

// A small picture is enough for the project card.
function shrinkPicture(url) {
  if (!url) return Promise.resolve(url);
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, 360 / Math.max(img.width, img.height));
      const c = Object.assign(document.createElement('canvas'), {
        width: Math.max(1, Math.round(img.width * scale)), height: Math.max(1, Math.round(img.height * scale)),
      });
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      resolve(c.toDataURL('image/webp', 0.8));
    };
    img.onerror = () => resolve(url);
    img.src = url;
  });
}

const store = CLOUD ? {
  list: async () => (await call('projects')).projects,
  get: async (id) => {
    const found = await call('open', { id });
    return { id: found.id, name: found.name, saved: found.saved, items: fromText(await unsqueeze(found.body)).items };
  },
  put: async (p) => call('save', {
    id: p.id, name: p.name, thumbnail: await shrinkPicture(p.thumbnail),
    body: await squeeze(toText({ format: 'techsparx', version: 1, name: p.name, items: p.items })),
  }),
  drop: (id) => call('erase', { id }),
} : {
  list: (owner) => projectsOf(owner),
  get: getProject,
  put: putProject,
  drop: dropProject,
};

// Live sharing sends one shape at a time: its geometry (zipped) and its settings.
export const encodeShape = (o) => squeeze(toText({ geometry: packGeometry(o.geometry), parts: packParts(o.parts) }));
export async function decodeShape(text) {
  const data = fromText(await unsqueeze(text));
  return { geometry: unpackGeometry(data.geometry), parts: unpackParts(data.parts) };
}
export const cleanShapeData = (data) => cleanData(data);

export const projectText = (app, name) => toText({ format: 'techsparx', version: 1, name, items: packWorld(app) });

export function openText(app, text) {
  let data;
  try { data = fromText(text); } catch { throw new Error('That is not a TechSparx project file.'); }
  if (data?.format !== 'techsparx' || !Array.isArray(data.items)) throw new Error('That is not a TechSparx project file.');
  unpackWorld(app, data.items);
  return String(data.name ?? 'Imported project');
}

/* ================================================================== UI */

// UI Style and Theme, and the first-time tour (appearance.js, tour.js).
function initLookAndTour(app) {
  initAppearance();
  const section = document.createElement('section');
  section.className = 'look-section';
  const heading = document.createElement('h3');
  heading.textContent = 'UI Style & Theme';
  const box = document.createElement('div');
  picker(box);
  const replay = Object.assign(document.createElement('button'), { type: 'button', className: 'btn wide', id: 'replayTourBtn' });
  replay.append(Object.assign(document.createElement('span'), { textContent: 'Replay Tutorial' }));
  section.append(heading, box, replay);
  document.querySelector('#signedIn').append(section);
  const tour = initTour(app);
  replay.addEventListener('click', () => tour.start());
  return section;
}

export function initAccounts(app) {
  const { $, $$ } = app;
  let user = null;
  let current = null;                 // { id, name } of the open saved project
  let savedRevision = app.revision;
  let mode = 'signin';

  app.isDirty = () => app.world.children.length > 0 && app.revision !== savedRevision;

  // Shared with live sharing (collab.js).
  app.userHooks = [];
  initLookAndTour(app);
  app.cloud = {
    online: !!CLOUD, url: CLOUD, call,
    user: () => user,
    signIn: (note) => { openAccount(); if (note) message('#authMessage', note, true); },
    openAccount: () => openAccount(),
    projectName: () => current?.name ?? null,
    forgetProject: () => { current = null; },   // so autosave never writes a shared scene into your own project
  };
  const markSaved = () => { savedRevision = app.revision; };

  const message = (id, text, good = false) => {
    const el = $(id);
    el.textContent = text;
    el.classList.toggle('good', good);
  };

  // Runs a slow action once, showing any problem under the form.
  let working = false;

  async function attempt(target, action) {
    if (working) return;
    working = true;
    const buttons = $$('#auth button:not(#authClose), #projects button:not(#projectsClose)');   // closing never waits
    buttons.forEach((b) => { b.disabled = true; });
    message(target, 'Working...', true);
    const before = $(target).textContent;
    try {
      await action();
      if ($(target).textContent === before) message(target, '');
    } catch (error) {
      if (error?.name !== 'Error') console.error(error);
      message(target, error?.name === 'Error' ? error.message
        : 'This browser would not save. Private windows and full storage can cause that.');
    } finally {
      working = false;
      buttons.forEach((b) => { b.disabled = false; });
    }
  }

  function setUser(next, remember) {
    if (next?.key !== user?.key) current = null;
    user = next;
    cloudToken = user?.token ?? null;
    if (remember !== undefined) {
      localStorage.removeItem(SESSION);
      sessionStorage.removeItem(SESSION);
      const saved = CLOUD ? JSON.stringify({ key: user?.key, display: user?.display, token: user?.token }) : user?.key;
      if (user) (remember ? localStorage : sessionStorage).setItem(SESSION, saved);
    }
    app.userHooks.forEach((hook) => hook(user));
    $('#accountLabel').textContent = user ? user.display : 'Sign In';
    $('#avatar').hidden = !user;
    $('#accountBtn').dataset.tip = user && CLOUD ? 'Your profile, badges and account settings.' : 'Make a TechSparx account or sign in. You can also build without one.';
    $('#avatar').textContent = user ? user.display[0].toUpperCase() : '';
    document.querySelector('#accountBtn svg').parentElement.hidden = !!user;
  }

  // An eye in every password box, to check what you typed. Boxes go back to hidden
  // whenever the window changes page, is closed or a form is cleared.
  const EYE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.600-7 10-7 10 7 10 7-3.600 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/><path class="slash" d="M4 4l16 16"/></svg>';
  const eyes = $$('#auth input[type="password"]').map((input) => {
    const wrap = Object.assign(document.createElement('span'), { className: 'pw-wrap' });
    const button = Object.assign(document.createElement('button'), { type: 'button', className: 'pw-eye', innerHTML: EYE });
    input.replaceWith(wrap);
    wrap.append(input, button);
    const set = (seen) => {
      input.type = seen ? 'text' : 'password';
      button.classList.toggle('seen', seen);
      button.setAttribute('aria-label', seen ? 'Hide password' : 'Show password');
      button.title = seen ? 'Hide password' : 'Show password';
    };
    set(false);
    input.spellcheck = false;
    input.autocapitalize = 'off';
    button.addEventListener('click', (event) => {
      event.preventDefault();
      set(input.type === 'password');
      input.focus();
    });
    input.form?.addEventListener('reset', () => set(false));
    return set;
  });
  const hidePasswords = () => eyes.forEach((set) => set(false));

  function show(next) {
    hidePasswords();
    mode = next;
    $('#authForm').hidden = !['signin', 'create', 'recover'].includes(mode);
    $('#signedIn').hidden = mode !== 'account';
    $('#codeStep').hidden = mode !== 'code';
    $('#authTabs').hidden = !['signin', 'create'].includes(mode);
    $$('#authTabs .tab').forEach((t) => t.classList.toggle('active', t.dataset.mode === mode));
    $('#authTitle').textContent = {
      signin: 'Welcome back', create: 'Create your account', recover: 'Reset your password',
      account: user?.display ?? '', code: 'Keep this recovery code',
    }[mode];
    $('#againRow').hidden = mode === 'signin';
    $('#codeRow').hidden = mode !== 'recover';
    $('#createNote').hidden = mode !== 'create';
    $('#passwordLabel').textContent = mode === 'recover' ? 'New password' : 'Password';
    $('#password').autocomplete = mode === 'signin' ? 'current-password' : 'new-password';
    $('#authSubmit span').textContent = { signin: 'Sign in', create: 'Create account', recover: 'Set new password' }[mode] ?? '';
    $('#forgotLink').hidden = mode !== 'signin';
    $('#backLink').hidden = mode !== 'recover';
    message('#authMessage', '');
    drawSocial();
  }

  /* ------------------------------------------- Google / GitHub / Microsoft */

  let services = [];            // buttons the server has been set up for
  let linked = [];              // services linked to the signed-in account
  let socialBusy = false;

  const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const hex32 = () => [...random(16)].map((b) => b.toString(16).padStart(2, '0')).join('');

  const LOGOS = {
    google: '<svg viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>',
    github: '<svg viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27s1.36.09 2 .27c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8z"/></svg>',
    microsoft: '<svg viewBox="0 0 21 21" aria-hidden="true"><path fill="#F25022" d="M0 0h10v10H0z"/><path fill="#7FBA00" d="M11 0h10v10H11z"/><path fill="#00A4EF" d="M0 11h10v10H0z"/><path fill="#FFB900" d="M11 11h10v10H11z"/></svg>',
  };

  function drawSocial() {
    const signingIn = ['signin', 'create'].includes(mode);
    $('#socialBox').hidden = !(signingIn && services.length);
    $('#socialButtons').replaceChildren(...services.map((s) => {
      const b = Object.assign(document.createElement('button'), { type: 'button', className: 'btn wide social' });
      b.innerHTML = LOGOS[s.id] ?? '';
      b.append(Object.assign(document.createElement('span'), { textContent: `Continue with ${s.label}` }));
      b.addEventListener('click', () => useService(s));
      return b;
    }));
    const account = mode === 'account';
    $('#linkBox').hidden = !(account && services.length);
    $('#passwordBox').hidden = user?.hasPassword === false;
    $('#setPasswordBox').hidden = !(account && user?.hasPassword === false);
    if (account && user && !$('#spName').value) $('#spName').placeholder = user.display;
    $('#deletePasswordRow').hidden = user?.hasPassword === false;
    $('#linkList').replaceChildren(...services.map((s) => {
      const row = Object.assign(document.createElement('div'), { className: 'link-row' });
      const on = linked.includes(s.id);
      const name = Object.assign(document.createElement('span'), { textContent: `${s.label}${on ? ' (linked)' : ''}` });
      const b = Object.assign(document.createElement('button'), {
        type: 'button', className: on ? 'btn' : 'btn accent', textContent: on ? 'Unlink' : 'Link',
      });
      b.addEventListener('click', () => (on ? unlinkService(s) : useService(s)));
      row.append(name, b);
      return row;
    }));
  }

  // The sign-in happens in a small pop-up so your unsaved work stays put.
  async function useService(service) {
    if (socialBusy) return;
    socialBusy = true;
    const linking = !!user;
    const popup = window.open('', 'techsparxSocial', 'width=520,height=700');
    try {
      if (!popup) throw new Error('Your browser blocked the pop-up. Allow pop-ups for this site and try again.');
      message('#authMessage', `Waiting for ${service.label}...`, true);
      const nonce = hex32();
      const ticket = linking ? (await call('socialticket', { provider: service.id })).ticket : '';
      popup.location = `${CLOUD}/social/start?${new URLSearchParams({ provider: service.id, nonce, ticket })}`;
      let result = null;
      for (let waited = 0; !result && waited < 5 * 60 * 1000; waited += 1500) {
        await pause(1500);
        const closed = popup.closed;
        const r = await call('socialpoll', { nonce });
        if (r.done) result = r;
        else if (closed) throw new Error('Sign-in was cancelled.');
      }
      if (!result) throw new Error('That took too long. Please try again.');
      popup.close();
      if (result.error) throw new Error(result.error);
      if (result.linked) {
        linked = (await call('identities')).linked;
        message('#authMessage', `${service.label} is linked.`, true);
        drawSocial();
      } else {
        setUser({ key: result.key, display: result.display, token: result.token, hasPassword: result.hasPassword }, $('#remember').checked);
        closeAccount();
        app.toast(result.isNew ? `Welcome! Your username is ${result.display}` : `Signed in as ${result.display}`);
      }
    } catch (error) {
      try { popup?.close(); } catch { /* already closed */ }
      message('#authMessage', error?.name === 'Error' ? error.message : 'Sign-in did not work. Try again.');
    } finally {
      socialBusy = false;
    }
  }

  async function unlinkService(service) {
    try {
      await call('unlink', { provider: service.id });
      linked = linked.filter((id) => id !== service.id);
      message('#authMessage', `${service.label} is unlinked.`, true);
      drawSocial();
    } catch (error) {
      message('#authMessage', error.message);
    }
  }

  if (CLOUD) {
    call('providers').then((r) => { services = r.providers ?? []; drawSocial(); }).catch(() => {});
  }

  function openAccount() {
    if (user) previewFonts();
    $('#authForm').reset();
    $('#passwordForm').reset();
    $('#deletePassword').value = '';
    $$('#signedIn details').forEach((d) => { d.open = false; });
    show(user ? 'account' : 'signin');
    if (user && CLOUD) {
      call('identities').then((r) => { linked = r.linked; user.hasPassword = r.hasPassword; drawSocial(); }).catch(() => {});
    }
    $('#auth').hidden = false;
    if (!user) $('#username').focus();
  }

  const closeAccount = () => {
    hidePasswords();
    $('#auth').hidden = true;
    $('#recoveryCode').textContent = '';
    $('#authForm').reset();
  };

  function showCode(code) {
    $('#recoveryCode').textContent = code;
    show('code');
  }

  $('#authForm').addEventListener('submit', (event) => {
    event.preventDefault();
    const name = $('#username').value, password = $('#password').value, again = $('#again').value;
    const remember = $('#remember').checked;
    attempt('#authMessage', async () => {
      if (mode === 'signin') {
        setUser(await accounts.signIn(name, password), remember);
        closeAccount();
        app.toast(`Signed in as ${user.display}`);
      } else {
        const made = mode === 'create'
          ? await accounts.create(name, password, again)
          : await accounts.recover(name, $('#codeInput').value, password, again);
        setUser(made.user, remember);
        $('#authForm').reset();
        showCode(made.code);
      }
    });
  });

  $('#authTabs').addEventListener('click', (e) => { if (e.target.dataset.mode) show(e.target.dataset.mode); });
  $('#forgotLink').addEventListener('click', () => show('recover'));
  $('#backLink').addEventListener('click', () => show('signin'));
  $('#codeDone').addEventListener('click', closeAccount);
  $('#authClose').addEventListener('click', closeAccount);
  // Signed in, your name opens your profile card; Account Settings on it leads to the rest.
  $('#accountBtn').addEventListener('click', () => (user && CLOUD && app.profile ? app.profile.open() : openAccount()));
  $('#signOutBtn').addEventListener('click', () => {
    if (CLOUD && cloudToken) call('signout').catch(() => {});
    setUser(null, false);
    closeAccount();
    app.toast('Signed out');
  });
  $('#myProjectsBtn').addEventListener('click', () => { closeAccount(); openProjects(); });
  $('#setPasswordForm').addEventListener('submit', (event) => {
    event.preventDefault();
    attempt('#authMessage', async () => {
      const made = await accounts.setPassword($('#spName').value, $('#spPassword').value, $('#spAgain').value);
      setUser(made.user, localStorage.getItem(SESSION) !== null);
      $('#setPasswordForm').reset();
      showCode(made.code);
    });
  });
  $('#passwordForm').addEventListener('submit', (event) => {
    event.preventDefault();
    attempt('#authMessage', async () => {
      await accounts.changePassword(user.display, $('#oldPassword').value, $('#newPassword').value, $('#newAgain').value);
      $('#passwordForm').reset();
      message('#authMessage', 'Password changed.', true);
    });
  });
  $('#deleteAccountBtn').addEventListener('click', () => attempt('#authMessage', async () => {
    if (user.hasPassword === false) await call('remove');
    else await accounts.remove(user.display, $('#deletePassword').value);
    setUser(null, false);
    closeAccount();
    app.toast('Account and its saved projects deleted');
  }));

  /* ---------------------------------------------------------- projects */

  const defaultName = () => `My project ${new Date().toLocaleDateString()}`;

  async function save(name) {
    if (!app.world.children.length) throw new Error('Add a shape before saving.');
    const id = current?.id ?? crypto.randomUUID();
    const revision = app.revision;
    const project = {
      id, owner: user.key, name: name.trim() || defaultName(), saved: Date.now(),
      thumbnail: app.sceneThumbnail(), items: packWorld(app),
    };
    await store.put(project);
    current = { id, name: project.name };
    savedRevision = revision;
  }

  function card(project) {
    const el = document.createElement('div');
    el.className = 'project';
    const image = Object.assign(document.createElement('img'), { src: project.thumbnail, alt: '' });
    const title = Object.assign(document.createElement('b'), { textContent: project.name });
    const when = Object.assign(document.createElement('small'), { textContent: new Date(project.saved).toLocaleString() });
    const open = Object.assign(document.createElement('button'), { className: 'btn wide accent', textContent: 'Open' });
    const remove = Object.assign(document.createElement('button'), { className: 'link danger', textContent: 'Delete' });
    open.addEventListener('click', () => attempt('#projectMessage', async () => {
      if (app.isDirty() && open.dataset.sure !== 'yes') {
        open.dataset.sure = 'yes';
        open.textContent = 'Unsaved work! Open anyway';
        return;
      }
      const found = await store.get(project.id);
      if (!found || (found.owner && found.owner !== user.key)) throw new Error('That project is no longer there.');
      unpackWorld(app, found.items);
      current = { id: found.id, name: found.name };
      markSaved();
      closeProjects();
      app.toast(`Opened ${found.name}`);
    }));
    remove.addEventListener('click', () => {
      if (remove.dataset.sure !== 'yes') {
        remove.dataset.sure = 'yes';
        remove.textContent = 'Press again to delete';
        return;
      }
      attempt('#projectMessage', async () => {
        await store.drop(project.id);
        if (current?.id === project.id) current = null;
        await listProjects();
      });
    });
    el.append(image, title, when, open, remove);
    return el;
  }

  async function listProjects() {
    const list = $('#projectList');
    list.replaceChildren();
    if (!user) return;
    const found = (await store.list(user.key)).sort((a, b) => b.saved - a.saved);
    list.append(...found.map(card));
    if (!found.length) list.append(Object.assign(document.createElement('p'), { className: 'note', textContent: 'Nothing saved yet.' }));
  }

  function openProjects() {
    $('#projects').hidden = false;
    $('#guestSave').hidden = !!user;
    $('#saveForm').hidden = !user;
    $('#projectList').hidden = !user;
    $('#newCopyBtn').hidden = !current;
    $('#projectName').value = current?.name ?? defaultName();
    message('#projectMessage', '');
    attempt('#projectMessage', listProjects);
  }

  const closeProjects = () => { $('#projects').hidden = true; };

  async function quickSave() {
    if (!user || !current) { openProjects(); return; }
    try {
      await save(current.name);
      app.toast(`Saved ${current.name}`);
    } catch (error) {
      app.toast(error.name === 'Error' ? error.message : 'This browser would not save.');
    }
  }

  $('#saveForm').addEventListener('submit', (event) => {
    event.preventDefault();
    attempt('#projectMessage', async () => {
      await save($('#projectName').value);
      $('#newCopyBtn').hidden = false;
      await listProjects();
      message('#projectMessage', 'Saved. It now saves itself while you work.', true);
    });
  });
  $('#newCopyBtn').addEventListener('click', () => {
    current = null;
    $('#newCopyBtn').hidden = true;
    $('#projectName').value = defaultName();
    $('#projectName').select();
  });
  $('#projectsClose').addEventListener('click', closeProjects);
  $('#projectsBtn').addEventListener('click', openProjects);
  $('#saveBtn').addEventListener('click', quickSave);
  $('#guestSignIn').addEventListener('click', () => { closeProjects(); openAccount(); });
  $('#fileSaveBtn').addEventListener('click', () => {
    if (!app.world.children.length) return message('#projectMessage', 'Add a shape before saving.');
    const name = current?.name ?? 'my-creation';
    app.saveFile(projectText(app, name), `${name.replace(/[^\w -]+/g, '-')}.techsparx`, 'application/json');
    markSaved();
    return message('#projectMessage', 'Saved to your downloads.', true);
  });
  $('#fileOpenBtn').addEventListener('click', () => $('#projectFile').click());
  $('#projectFile').addEventListener('change', (event) => {
    const file = event.target.files[0];
    event.target.value = '';
    if (!file) return;
    attempt('#projectMessage', async () => {
      const name = openText(app, await file.text());
      current = null;
      closeProjects();
      app.toast(`Opened ${name}`);
    });
  });

  // A project that has been saved once keeps itself up to date.
  setInterval(() => {
    if (user && current && app.isDirty() && !app.isBusy()) {
      save(current.name).catch((error) => console.warn('Could not autosave', error));
    }
  }, AUTOSAVE_MS);

  window.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      if ($('#auth').hidden) quickSave();
    }
  });

  if (CLOUD) {
    $('#createNote').textContent += ' Your account is saved online, so it works on any computer.';
    const where = [...document.querySelectorAll('#auth .note')].find((n) => /only in this browser/.test(n.textContent));
    if (where) where.textContent = 'Your account and projects are saved online. Sign in on any computer to find them.';
  }

  app.closers.push(closeAccount, closeProjects);

  // The promo video: offered only in Account Settings, so only to someone signed in.
  let promo = null;
  const closePromo = () => { promo?.remove(); promo = null; };      // removing the frame stops its sound too
  function openPromo() {
    if (!user || promo) return;
    closeAccount();
    promo = document.createElement('div');
    promo.className = 'overlay promo-overlay';
    promo.innerHTML = `<div class="promo-card" role="dialog" aria-label="TechSparx promo video">
      <button type="button" class="close" aria-label="Close">×</button>
      <iframe src="promo-video/index.html#u=${encodeURIComponent(user.key)}" title="TechSparx promo video" allow="autoplay; web-share"></iframe></div>`;
    promo.addEventListener('click', (e) => { if (e.target === promo || e.target.closest('.close')) closePromo(); });
    document.body.append(promo);
  }
  const promoBtn = document.createElement('button');
  promoBtn.type = 'button';
  promoBtn.className = 'btn wide';
  promoBtn.id = 'promoBtn';
  promoBtn.innerHTML = '<span>▶ Play Promo Video</span>';
  promoBtn.addEventListener('click', openPromo);
  $('#myProjectsBtn').after(promoBtn);
  app.closers.push(closePromo);
  app.userHooks.push((now) => { if (!now) closePromo(); });
  window.addEventListener('message', (e) => {
    if (e.origin === location.origin && e.data === 'techsparx:promo-close') closePromo();
  });
  app.saveProject = () => save(current?.name ?? defaultName());
  app.quickSave = quickSave;

  // A banned account is signed out on screen. The saved sign-in is kept, so they are
  // back in by themselves once the ban is over.
  window.addEventListener('techsparx:banned', (event) => {
    if (user) setUser(null);
    openAccount();
    message('#authMessage', event.detail);
  });

  const remembered = sessionStorage.getItem(SESSION) ?? localStorage.getItem(SESSION);
  if (remembered && CLOUD) {
    try {
      const old = JSON.parse(remembered);
      cloudToken = old.token;
      call('me').then((me) => setUser({ ...old, key: me.key, display: me.display, hasPassword: me.hasPassword })).catch((error) => {
        cloudToken = null;
        // Only forget the sign-in if the server said it ran out; a bad connection keeps it.
        if (/sign in/i.test(error.message)) { localStorage.removeItem(SESSION); sessionStorage.removeItem(SESSION); }
      });
    } catch { localStorage.removeItem(SESSION); sessionStorage.removeItem(SESSION); }
  } else if (remembered) getUser(remembered).then((found) => { if (found) setUser(found); }).catch(() => {});
}
