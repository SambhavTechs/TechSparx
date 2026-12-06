// TechSparx cloud accounts: a small Cloudflare Worker that talks to Neon Postgres.
//
// The database password lives only in this Worker as a secret named DATABASE_URL.
// The website never sees it. The browser also never sends a real password: it
// sends a one-way fingerprint (made with 210,000 rounds of PBKDF2), and this
// Worker stores a salted hash of that fingerprint.
//
// Setup is in cloud/README.md. No npm packages are needed: it uses Neon's
// built-in SQL-over-HTTP address.

const NAME = /^[A-Za-z0-9_-]{3,20}$/;
const PROOF = /^[0-9a-f]{64}$/;
const SESSION_MS = 30 * 24 * 3600 * 1000;
const MAX_PROJECT_BYTES = 6 * 1024 * 1024;
const MAX_PROJECTS = 50;
const MAX_FAILS = 6;
const LOCK_MS = 60 * 1000;

const DEFAULT_ORIGINS = ['https://sambhavtechs.github.io'];
const LOCAL_ORIGIN = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;

class Problem extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}

/* ------------------------------------------------------------------ database */

async function sql(env, statements) {
  if (!env.DATABASE_URL) throw new Problem('The server is missing its DATABASE_URL secret.', 500);
  const host = new URL(env.DATABASE_URL.replace(/^postgres(ql)?:/, 'https:')).host;
  const batch = Array.isArray(statements);
  const response = await fetch(`https://${host}/sql`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Neon-Connection-String': env.DATABASE_URL },
    body: JSON.stringify(batch ? { queries: statements } : statements),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    console.error('database error', response.status, data.message);
    throw new Problem('The database could not do that. Try again in a moment.', 502);
  }
  return batch ? data.results.map((r) => r.rows) : data.rows;
}

let ready = false;
async function prepare(env) {
  if (ready) return;
  await sql(env, [
    { query: `CREATE TABLE IF NOT EXISTS users (
      key text PRIMARY KEY, display text NOT NULL,
      salt text NOT NULL, hash text NOT NULL, rsalt text NOT NULL, rhash text NOT NULL,
      created bigint NOT NULL, fails int NOT NULL DEFAULT 0, locked_until bigint NOT NULL DEFAULT 0)` },
    { query: `CREATE TABLE IF NOT EXISTS sessions (
      token_hash text PRIMARY KEY, owner text NOT NULL REFERENCES users(key) ON DELETE CASCADE, expires bigint NOT NULL)` },
    { query: `CREATE TABLE IF NOT EXISTS projects (
      id text PRIMARY KEY, owner text NOT NULL REFERENCES users(key) ON DELETE CASCADE,
      name text NOT NULL, saved bigint NOT NULL, thumbnail text NOT NULL, body text NOT NULL)` },
    { query: 'CREATE INDEX IF NOT EXISTS projects_owner ON projects (owner)' },
  ]);
  ready = true;
}

/* -------------------------------------------------------------------- crypto */

const hex = (bytes) => [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');
const randomHex = (n) => hex(crypto.getRandomValues(new Uint8Array(n)));
const sha256 = async (text) => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));

function same(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function lock(proof) {
  const salt = randomHex(16);
  return { salt, hash: await sha256(salt + proof) };
}

/* ------------------------------------------------------------------- helpers */

function allowedOrigin(request, env) {
  const origin = request.headers.get('Origin') || '';
  const extra = (env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
  return DEFAULT_ORIGINS.includes(origin) || extra.includes(origin) || LOCAL_ORIGIN.test(origin) ? origin : null;
}

const reply = (body, status, origin) => new Response(status === 204 ? null : JSON.stringify(body), {
  status,
  headers: {
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store',
    ...(origin ? {
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Headers': 'Authorization, Content-Type',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      Vary: 'Origin',
    } : {}),
  },
});

function need(body, field, pattern) {
  const value = body[field];
  if (typeof value !== 'string' || (pattern && !pattern.test(value))) throw new Problem(`Missing or invalid ${field}.`);
  return value;
}

async function findUser(env, name) {
  const key = String(name).trim().toLowerCase();
  const [user] = await sql(env, { query: 'SELECT * FROM users WHERE key = $1', params: [key] });
  return user;
}

// Checks a fingerprint against the stored hash, counting wrong guesses.
async function check(env, user, proof, which = 'hash') {
  const now = Date.now();
  if (user && Number(user.locked_until) > now) throw new Problem('Too many tries. Wait a minute and try again.', 429);
  const salt = which === 'hash' ? user?.salt : user?.rsalt;
  const stored = which === 'hash' ? user?.hash : user?.rhash;
  const good = user && same(await sha256(salt + proof), stored);
  if (good) {
    if (user.fails) await sql(env, { query: 'UPDATE users SET fails = 0 WHERE key = $1', params: [user.key] });
    return;
  }
  if (user) {
    const fails = Number(user.fails) + 1;
    await sql(env, {
      query: 'UPDATE users SET fails = $2, locked_until = $3 WHERE key = $1',
      params: [user.key, fails >= MAX_FAILS ? 0 : fails, fails >= MAX_FAILS ? now + LOCK_MS : 0],
    });
  }
  throw new Problem('That username and password do not match.', 401);
}

async function newSession(env, key) {
  const token = randomHex(32);
  const now = Date.now();
  await sql(env, [
    { query: 'DELETE FROM sessions WHERE expires < $1', params: [now] },
    { query: 'INSERT INTO sessions (token_hash, owner, expires) VALUES ($1, $2, $3)', params: [await sha256(token), key, now + SESSION_MS] },
  ]);
  return token;
}

async function signedIn(request, env) {
  const token = (request.headers.get('Authorization') || '').replace(/^Bearer /, '');
  if (!/^[0-9a-f]{64}$/.test(token)) throw new Problem('Please sign in again.', 401);
  const [row] = await sql(env, {
    query: `SELECT u.* FROM sessions s JOIN users u ON u.key = s.owner WHERE s.token_hash = $1 AND s.expires > $2`,
    params: [await sha256(token), Date.now()],
  });
  if (!row) throw new Problem('Your sign-in ran out. Please sign in again.', 401);
  return { user: row, hash: await sha256(token) };
}

/* -------------------------------------------------------------------- routes */

const ROUTES = {
  async signup(body, env) {
    const display = need(body, 'name', NAME);
    const proof = need(body, 'proof', PROOF);
    const recovery = need(body, 'recoveryProof', PROOF);
    const key = display.toLowerCase();
    if (await findUser(env, key)) throw new Problem('That username is already taken.', 409);
    const a = await lock(proof), b = await lock(recovery);
    await sql(env, {
      query: 'INSERT INTO users (key, display, salt, hash, rsalt, rhash, created) VALUES ($1,$2,$3,$4,$5,$6,$7)',
      params: [key, display, a.salt, a.hash, b.salt, b.hash, Date.now()],
    });
    return { key, display, token: await newSession(env, key) };
  },

  async signin(body, env) {
    const user = await findUser(env, need(body, 'name'));
    await check(env, user, need(body, 'proof', PROOF));
    return { key: user.key, display: user.display, token: await newSession(env, user.key) };
  },

  async recover(body, env) {
    const user = await findUser(env, need(body, 'name'));
    try { await check(env, user, need(body, 'recoveryProof', PROOF), 'rhash'); }
    catch (error) { throw error.status === 401 ? new Problem('That username and recovery code do not match.', 401) : error; }
    const a = await lock(need(body, 'proof', PROOF)), b = await lock(need(body, 'newRecoveryProof', PROOF));
    await sql(env, [
      { query: 'UPDATE users SET salt=$2, hash=$3, rsalt=$4, rhash=$5 WHERE key=$1', params: [user.key, a.salt, a.hash, b.salt, b.hash] },
      { query: 'DELETE FROM sessions WHERE owner = $1', params: [user.key] },
    ]);
    return { key: user.key, display: user.display, token: await newSession(env, user.key) };
  },

  async me(body, env, request) {
    const { user } = await signedIn(request, env);
    return { key: user.key, display: user.display };
  },

  async signout(body, env, request) {
    const { hash } = await signedIn(request, env);
    await sql(env, { query: 'DELETE FROM sessions WHERE token_hash = $1', params: [hash] });
    return {};
  },

  async password(body, env, request) {
    const { user, hash } = await signedIn(request, env);
    await check(env, user, need(body, 'proof', PROOF));
    const a = await lock(need(body, 'newProof', PROOF));
    await sql(env, [
      { query: 'UPDATE users SET salt=$2, hash=$3 WHERE key=$1', params: [user.key, a.salt, a.hash] },
      { query: 'DELETE FROM sessions WHERE owner = $1 AND token_hash <> $2', params: [user.key, hash] },
    ]);
    return {};
  },

  async remove(body, env, request) {
    const { user } = await signedIn(request, env);
    await check(env, user, need(body, 'proof', PROOF));
    await sql(env, { query: 'DELETE FROM users WHERE key = $1', params: [user.key] });
    return {};
  },

  async projects(body, env, request) {
    const { user } = await signedIn(request, env);
    return {
      projects: await sql(env, {
        query: 'SELECT id, name, saved, thumbnail FROM projects WHERE owner = $1 ORDER BY saved DESC', params: [user.key],
      }).then((rows) => rows.map((r) => ({ ...r, saved: Number(r.saved) }))),
    };
  },

  async open(body, env, request) {
    const { user } = await signedIn(request, env);
    const [row] = await sql(env, {
      query: 'SELECT id, name, saved, body FROM projects WHERE id = $1 AND owner = $2', params: [need(body, 'id'), user.key],
    });
    if (!row) throw new Problem('That project is no longer there.', 404);
    return { id: row.id, name: row.name, saved: Number(row.saved), body: row.body };
  },

  async save(body, env, request) {
    const { user } = await signedIn(request, env);
    const id = need(body, 'id', /^[0-9a-fA-F-]{8,64}$/);
    const name = need(body, 'name').slice(0, 80);
    const thumbnail = need(body, 'thumbnail', /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]*$/);
    const text = need(body, 'body');
    if (text.length > MAX_PROJECT_BYTES || thumbnail.length > 400000) throw new Problem('That project is too big to save online.', 413);
    const [owned] = await sql(env, { query: 'SELECT owner FROM projects WHERE id = $1', params: [id] });
    if (owned && owned.owner !== user.key) throw new Problem('That project is not yours.', 403);
    if (!owned) {
      const [{ count }] = await sql(env, { query: 'SELECT count(*)::int AS count FROM projects WHERE owner = $1', params: [user.key] });
      if (Number(count) >= MAX_PROJECTS) throw new Problem(`You can keep ${MAX_PROJECTS} projects online. Delete one first.`, 403);
    }
    const saved = Date.now();
    await sql(env, {
      query: `INSERT INTO projects (id, owner, name, saved, thumbnail, body) VALUES ($1,$2,$3,$4,$5,$6)
              ON CONFLICT (id) DO UPDATE SET name=$3, saved=$4, thumbnail=$5, body=$6 WHERE projects.owner = $2`,
      params: [id, user.key, name, saved, thumbnail, text],
    });
    return { id, name, saved };
  },

  async erase(body, env, request) {
    const { user } = await signedIn(request, env);
    await sql(env, { query: 'DELETE FROM projects WHERE id = $1 AND owner = $2', params: [need(body, 'id'), user.key] });
    return {};
  },
};

export default {
  async fetch(request, env) {
    const origin = allowedOrigin(request, env);
    if (request.method === 'OPTIONS') return reply({}, 204, origin);
    if (!origin) return reply({ message: 'This website is not allowed to use this server.' }, 403, null);
    const route = ROUTES[new URL(request.url).pathname.replace(/^\/+/, '')];
    if (request.method !== 'POST' || !route) return reply({ message: 'Not found.' }, 404, origin);
    try {
      const body = await request.json().catch(() => ({}));
      await prepare(env);
      return reply(await route(body && typeof body === 'object' ? body : {}, env, request), 200, origin);
    } catch (error) {
      if (error instanceof Problem) return reply({ message: error.message }, error.status, origin);
      console.error(error);
      return reply({ message: 'Something went wrong on the server.' }, 500, origin);
    }
  },
};

