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
    { query: 'ALTER TABLE users ADD COLUMN IF NOT EXISTS has_password boolean NOT NULL DEFAULT true' },
    { query: `CREATE TABLE IF NOT EXISTS identities (
      provider text NOT NULL, subject text NOT NULL, owner text NOT NULL REFERENCES users(key) ON DELETE CASCADE,
      created bigint NOT NULL, PRIMARY KEY (provider, subject))` },
    { query: 'CREATE INDEX IF NOT EXISTS identities_owner ON identities (owner)' },
    { query: 'CREATE TABLE IF NOT EXISTS social_results (nonce text PRIMARY KEY, outcome text NOT NULL, expires bigint NOT NULL)' },
    { query: `CREATE TABLE IF NOT EXISTS rooms (
      id text PRIMARY KEY, owner text NOT NULL REFERENCES users(key) ON DELETE CASCADE, name text NOT NULL, created bigint NOT NULL)` },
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

/* ------------------------------------------------------- "Continue with ..." */

// Each service needs a client ID and secret (see cloud/README.md). Only the ones
// that have both set as Worker secrets show up as buttons. The Worker keeps no
// name, email or picture from them: only the service's own private ID number.
const PROVIDERS = {
  google: {
    label: 'Google', scope: 'openid', extra: { prompt: 'select_account' },
    auth: 'https://accounts.google.com/o/oauth2/v2/auth', token: 'https://oauth2.googleapis.com/token',
    who: async (access) => (await getJson('https://openidconnect.googleapis.com/v1/userinfo', access)).sub,
  },
  github: {
    label: 'GitHub', scope: '',
    auth: 'https://github.com/login/oauth/authorize', token: 'https://github.com/login/oauth/access_token',
    who: async (access) => (await getJson('https://api.github.com/user', access)).id,
  },
  microsoft: {
    label: 'Microsoft', scope: 'openid', extra: { prompt: 'select_account' },
    auth: 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize', token: 'https://login.microsoftonline.com/common/oauth2/v2.0/token',
    who: async (access) => (await getJson('https://graph.microsoft.com/oidc/userinfo', access)).sub,
  },
};

const configured = (env, id) => !!(env[`${id.toUpperCase()}_CLIENT_ID`] && env[`${id.toUpperCase()}_CLIENT_SECRET`]);

async function getJson(url, access) {
  const response = await fetch(url, { headers: { Authorization: `Bearer ${access}`, Accept: 'application/json', 'User-Agent': 'TechSparx' } });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Problem('That service would not say who you are.', 502);
  return data;
}

// Signed notes (so nobody can forge a "link me to this account" request).
async function hmac(env, text) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(env.STATE_SECRET || env.DATABASE_URL || 'techsparx'),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(text)));
}
const pack = async (env, data) => { const body = btoa(JSON.stringify(data)); return `${body}.${await hmac(env, body)}`; };
async function unpack(env, text) {
  const [body, sig] = String(text || '').split('.');
  if (!body || !sig || !same(sig, await hmac(env, body))) throw new Problem('That sign-in link is not valid.', 400);
  let data;
  try { data = JSON.parse(atob(body)); } catch { throw new Problem('That sign-in link is not valid.', 400); }
  if (!(data.exp > Date.now())) throw new Problem('That sign-in took too long. Please try again.', 400);
  return data;
}

const page = (title, text) => new Response(
  `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>TechSparx</title>
<body style="font:18px system-ui,sans-serif;background:#0f1722;color:#e8eef8;display:grid;place-items:center;height:100vh;margin:0;text-align:center">
<div><h1 style="margin:0 0 8px">${title}</h1><p>${text}</p></div><script>setTimeout(()=>window.close(),1200)</script>`,
  { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' } },
);

const finish = (env, nonce, outcome) => sql(env, {
  query: `INSERT INTO social_results (nonce, outcome, expires) VALUES ($1,$2,$3)
          ON CONFLICT (nonce) DO UPDATE SET outcome = $2, expires = $3`,
  params: [nonce, JSON.stringify(outcome), Date.now() + 5 * 60 * 1000],
});

async function newSocialUser(env) {
  for (let tries = 0; tries < 8; tries++) {
    const display = `Maker${String(1000 + (crypto.getRandomValues(new Uint32Array(1))[0] % 9000))}`;
    if (await findUser(env, display)) continue;
    const a = await lock(randomHex(32)), b = await lock(randomHex(32));
    await sql(env, {
      query: 'INSERT INTO users (key, display, salt, hash, rsalt, rhash, created, has_password) VALUES ($1,$2,$3,$4,$5,$6,$7,false)',
      params: [display.toLowerCase(), display, a.salt, a.hash, b.salt, b.hash, Date.now()],
    });
    return { key: display.toLowerCase(), display };
  }
  throw new Problem('Could not make a username. Try again.', 500);
}

async function social(url, env) {
  const [, , step, id] = url.pathname.split('/');
  const provider = PROVIDERS[id || url.searchParams.get('provider')];
  const name = id || url.searchParams.get('provider');
  if (!provider || !configured(env, name)) return page('Not set up', 'This sign-in has not been turned on yet.');
  const redirect = `${url.origin}/social/callback/${name}`;
  const clientId = env[`${name.toUpperCase()}_CLIENT_ID`];

  if (step === 'start') {
    const nonce = url.searchParams.get('nonce') || '';
    if (!/^[0-9a-f]{32}$/.test(nonce)) return page('Oops', 'That sign-in link is not valid.');
    let owner = null;
    const ticket = url.searchParams.get('ticket');
    if (ticket) {
      const note = await unpack(env, ticket);
      if (note.provider !== name) throw new Problem('That sign-in link is not valid.', 400);
      owner = note.owner;
    }
    const state = await pack(env, { p: name, nonce, owner, exp: Date.now() + 10 * 60 * 1000 });
    const params = new URLSearchParams({
      client_id: clientId, redirect_uri: redirect, response_type: 'code', state, ...(provider.scope ? { scope: provider.scope } : {}), ...provider.extra,
    });
    return Response.redirect(`${provider.auth}?${params}`, 302);
  }

  // step === 'callback'
  const note = await unpack(env, url.searchParams.get('state'));
  if (note.p !== name) throw new Problem('That sign-in link is not valid.', 400);
  const fail = async (message) => { await finish(env, note.nonce, { error: message }); return page('Not signed in', message); };
  const code = url.searchParams.get('code');
  if (!code) return fail(`${provider.label} did not sign you in.`);
  try {
    const exchange = await fetch(provider.token, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json', 'User-Agent': 'TechSparx' },
      body: new URLSearchParams({
        client_id: clientId, client_secret: env[`${name.toUpperCase()}_CLIENT_SECRET`], code, redirect_uri: redirect, grant_type: 'authorization_code',
      }),
    });
    const tokens = await exchange.json().catch(() => ({}));
    if (!tokens.access_token) return fail(`${provider.label} would not sign you in.`);
    const subject = String(await provider.who(tokens.access_token));
    if (!subject || subject === 'undefined') return fail(`${provider.label} would not say who you are.`);

    const [found] = await sql(env, { query: 'SELECT owner FROM identities WHERE provider = $1 AND subject = $2', params: [name, subject] });
    if (note.owner) {
      if (found && found.owner !== note.owner) return fail(`That ${provider.label} account is already linked to a different TechSparx account.`);
      if (!found) {
        await sql(env, { query: 'INSERT INTO identities (provider, subject, owner, created) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING', params: [name, subject, note.owner, Date.now()] });
      }
      await finish(env, note.nonce, { linked: name });
      return page('Linked!', `${provider.label} is now linked. You can close this window.`);
    }

    let user, isNew = false;
    if (found) [user] = await sql(env, { query: 'SELECT * FROM users WHERE key = $1', params: [found.owner] });
    if (!user) {
      user = await newSocialUser(env);
      isNew = true;
      await sql(env, { query: 'INSERT INTO identities (provider, subject, owner, created) VALUES ($1,$2,$3,$4)', params: [name, subject, user.key, Date.now()] });
    }
    await finish(env, note.nonce, {
      key: user.key, display: user.display, token: await newSession(env, user.key), isNew, hasPassword: user.has_password !== false && !isNew,
    });
    return page('Signed in!', 'You can close this window and go back to TechSparx.');
  } catch (error) {
    if (!(error instanceof Problem)) console.error(error);
    return fail(error instanceof Problem ? error.message : 'Something went wrong. Please try again.');
  }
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
    return { key: user.key, display: user.display, hasPassword: user.has_password !== false };
  },

  // Which "Continue with ..." buttons this server has been set up for.
  async providers(body, env) {
    return { providers: Object.entries(PROVIDERS).filter(([id]) => configured(env, id)).map(([id, p]) => ({ id, label: p.label })) };
  },

  async identities(body, env, request) {
    const { user } = await signedIn(request, env);
    const rows = await sql(env, { query: 'SELECT provider FROM identities WHERE owner = $1', params: [user.key] });
    return { linked: rows.map((r) => r.provider), hasPassword: user.has_password !== false };
  },

  // A short-lived signed note that says "this pop-up is linking to that account".
  async socialticket(body, env, request) {
    const { user } = await signedIn(request, env);
    const provider = need(body, 'provider');
    if (!PROVIDERS[provider] || !configured(env, provider)) throw new Problem('That sign-in is not set up.', 404);
    return { ticket: await pack(env, { owner: user.key, provider, exp: Date.now() + 5 * 60 * 1000 }) };
  },

  async unlink(body, env, request) {
    const { user } = await signedIn(request, env);
    const provider = need(body, 'provider');
    const rows = await sql(env, { query: 'SELECT provider FROM identities WHERE owner = $1', params: [user.key] });
    if (!rows.some((r) => r.provider === provider)) return {};
    if (user.has_password === false && rows.length < 2) {
      throw new Problem('This is the only way into this account. Link another sign-in first.', 400);
    }
    await sql(env, { query: 'DELETE FROM identities WHERE owner = $1 AND provider = $2', params: [user.key, provider] });
    return {};
  },

  // The website asks "is the pop-up finished?" with a secret it made itself.
  async socialpoll(body, env) {
    const nonce = need(body, 'nonce', /^[0-9a-f]{32}$/);
    const [row] = await sql(env, { query: 'DELETE FROM social_results WHERE nonce = $1 AND expires > $2 RETURNING outcome', params: [nonce, Date.now()] });
    return row ? { done: true, ...JSON.parse(row.outcome) } : { done: false };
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

  /* ---------------- live sharing: a room is one shared project ---------------- */

  async roomcreate(body, env, request) {
    const { user } = await signedIn(request, env);
    if (!env.ROOMS) throw new Problem('Working together is not set up on the server yet.', 501);
    const [{ count }] = await sql(env, { query: 'SELECT count(*)::int AS count FROM rooms WHERE owner = $1', params: [user.key] });
    if (Number(count) >= 20) throw new Problem('You can share 20 projects at once. Stop sharing one first.', 403);
    const id = randomHex(16);
    const name = String(body.name || 'Shared project').trim().slice(0, 60) || 'Shared project';
    await sql(env, { query: 'INSERT INTO rooms (id, owner, name, created) VALUES ($1,$2,$3,$4)', params: [id, user.key, name, Date.now()] });
    return { room: id, name, owner: user.key };
  },

  // A one-minute pass for opening the live connection (browsers cannot send headers there).
  async roomjoin(body, env, request) {
    const { user } = await signedIn(request, env);
    if (!env.ROOMS) throw new Problem('Working together is not set up on the server yet.', 501);
    const [room] = await sql(env, { query: 'SELECT id, owner, name FROM rooms WHERE id = $1', params: [need(body, 'room', /^[0-9a-f]{32}$/)] });
    if (!room) throw new Problem('That invite link no longer works. Ask for a new one.', 404);
    const ticket = await pack(env, { room: room.id, key: user.key, name: user.display, exp: Date.now() + 60 * 1000 });
    return { ticket, name: room.name, owner: room.owner };
  },

  async roomstop(body, env, request) {
    const { user } = await signedIn(request, env);
    const id = need(body, 'room', /^[0-9a-f]{32}$/);
    const [room] = await sql(env, { query: 'SELECT owner FROM rooms WHERE id = $1', params: [id] });
    if (!room) return {};
    if (room.owner !== user.key) throw new Problem('Only the person who started sharing can stop it.', 403);
    await sql(env, { query: 'DELETE FROM rooms WHERE id = $1', params: [id] });
    if (env.ROOMS) await env.ROOMS.get(env.ROOMS.idFromName(id)).fetch('https://room/close', { method: 'POST' });
    return {};
  },

  // For accounts made with Google/GitHub/Microsoft: choose a username and password too.
  async setpassword(body, env, request) {
    const { user } = await signedIn(request, env);
    if (user.has_password !== false) throw new Problem('This account already has a password.', 400);
    const display = need(body, 'name', NAME);
    const proof = need(body, 'proof', PROOF);
    const recovery = need(body, 'recoveryProof', PROOF);
    const key = display.toLowerCase();
    if (key !== user.key && await findUser(env, key)) throw new Problem('That username is already taken.', 409);
    const a = await lock(proof), b = await lock(recovery);
    if (key === user.key) {
      await sql(env, {
        query: 'UPDATE users SET display=$2, salt=$3, hash=$4, rsalt=$5, rhash=$6, has_password=true WHERE key=$1',
        params: [key, display, a.salt, a.hash, b.salt, b.hash],
      });
    } else {
      // One all-or-nothing batch: make the new name, move everything over, drop the old one.
      await sql(env, [
        { query: 'INSERT INTO users (key, display, salt, hash, rsalt, rhash, created, has_password) VALUES ($1,$2,$3,$4,$5,$6,$7,true)',
          params: [key, display, a.salt, a.hash, b.salt, b.hash, Number(user.created)] },
        { query: 'UPDATE sessions SET owner = $2 WHERE owner = $1', params: [user.key, key] },
        { query: 'UPDATE projects SET owner = $2 WHERE owner = $1', params: [user.key, key] },
        { query: 'UPDATE identities SET owner = $2 WHERE owner = $1', params: [user.key, key] },
        { query: 'DELETE FROM users WHERE key = $1', params: [user.key] },
      ]);
    }
    return { key, display };
  },

  async remove(body, env, request) {
    const { user } = await signedIn(request, env);
    if (user.has_password !== false) await check(env, user, need(body, 'proof', PROOF));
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
    const url = new URL(request.url);
    // The pop-up pages are opened by the browser itself, so they carry no Origin.
    if (request.method === 'GET' && url.pathname.startsWith('/social/')) {
      try {
        await prepare(env);
        return await social(url, env);
      } catch (error) {
        if (!(error instanceof Problem)) console.error(error);
        return page('Oops', error instanceof Problem ? error.message : 'Something went wrong. Please try again.');
      }
    }
    // Live sharing: the browser opens a WebSocket with a one-minute pass from roomjoin.
    const live = url.pathname.match(/^\/room\/([0-9a-f]{32})\/ws$/);
    if (live && request.method === 'GET') {
      if (!allowedOrigin(request, env)) return new Response('This website is not allowed to use this server.', { status: 403 });
      if ((request.headers.get('Upgrade') || '').toLowerCase() !== 'websocket') return new Response('Expected a live connection.', { status: 426 });
      if (!env.ROOMS) return new Response('Working together is not set up on the server yet.', { status: 501 });
      let note;
      try { note = await unpack(env, url.searchParams.get('ticket')); } catch { return new Response('Please try joining again.', { status: 401 }); }
      if (note.room !== live[1] || !note.key) return new Response('Please try joining again.', { status: 401 });
      const headers = new Headers(request.headers);
      headers.set('X-TechSparx-User', JSON.stringify({ key: note.key, name: note.name }));
      return env.ROOMS.get(env.ROOMS.idFromName(live[1])).fetch(new Request(request.url, { headers }));
    }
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


/* ============================================================ live sharing */

// One Room (a Cloudflare Durable Object) per shared project. It keeps every
// shape and the chat in its own storage, and passes each change to the others.
// Hibernation keeps it free while nobody is typing or moving things.
const MAX_PEOPLE = 5;
const MAX_SHAPE = 7 * 1024 * 1024;
const COLORS = ['#ff5fa2', '#3ec6ff', '#ffb547', '#7be36b', '#b58cff'];

export class Room {
  constructor(ctx, env) { this.ctx = ctx; this.env = env; }

  open() { return this.ctx.getWebSockets().filter((ws) => ws.readyState === 1); }

  people(except) {
    return this.open().filter((ws) => ws !== except).map((ws) => ws.deserializeAttachment()).filter(Boolean)
      .map(({ key, name, slot, color }) => ({ key, name, slot, color }));
  }

  send(ws, data) { try { ws.send(JSON.stringify(data)); } catch { /* it just left */ } }

  broadcast(data, except) { for (const ws of this.open()) if (ws !== except) this.send(ws, data); }

  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === '/close') {
      for (const ws of this.ctx.getWebSockets()) { this.send(ws, { t: 'closed', reason: 'The owner stopped sharing this project.' }); ws.close(4000, 'stopped'); }
      await this.ctx.storage.deleteAll();
      return new Response('ok');
    }
    const user = JSON.parse(request.headers.get('X-TechSparx-User') || 'null');
    if (!user?.key) return new Response('Who are you?', { status: 401 });
    const { 0: client, 1: server } = new WebSocketPair();
    const here = this.people();
    if (here.length >= MAX_PEOPLE) {
      server.accept();
      server.send(JSON.stringify({ t: 'closed', reason: `This project already has ${MAX_PEOPLE} people working on it. Try again later.` }));
      server.close(4001, 'full');
      return new Response(null, { status: 101, webSocket: client });
    }
    const taken = new Set(here.map((p) => p.slot));
    const slot = [1, 2, 3, 4, 5].find((s) => !taken.has(s));
    const me = { key: user.key, name: String(user.name || 'Builder').slice(0, 20), slot, color: COLORS[slot - 1] };
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment(me);

    const stored = await this.ctx.storage.list({ prefix: 'o:' });
    const shapes = [...stored].map(([k, v]) => ({ id: Number(k.slice(2)), ...v }));
    this.send(server, { t: 'hello', you: me, people: this.people(), shapes, chat: (await this.ctx.storage.get('chat')) ?? [] });
    this.broadcast({ t: 'people', people: this.people() }, server);
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws, raw) {
    const me = ws.deserializeAttachment();
    let msg;
    try { msg = JSON.parse(typeof raw === 'string' ? raw : new TextDecoder().decode(raw)); } catch { return; }
    if (msg.t === 'put') {
      for (const shape of [].concat(msg.shapes || [])) {
        const id = Number(shape.id);
        if (!Number.isSafeInteger(id) || id < 1 || typeof shape.s !== 'object' || !shape.s) continue;
        if (shape.g !== undefined && (typeof shape.g !== 'string' || shape.g.length > MAX_SHAPE)) {
          this.send(ws, { t: 'notice', text: 'One shape is too big to share live.' });
          continue;
        }
        const old = (await this.ctx.storage.get(`o:${id}`)) ?? {};
        const g = shape.g ?? old.g;
        if (!g) continue;                       // nobody has this shape's geometry yet
        await this.ctx.storage.put(`o:${id}`, { g, s: shape.s });
      }
      this.broadcast({ t: 'put', by: me.slot, shapes: msg.shapes }, ws);
    } else if (msg.t === 'del') {
      const ids = [].concat(msg.ids || []).map(Number).filter((n) => Number.isSafeInteger(n) && n > 0).slice(0, 2000);
      if (ids.length) await this.ctx.storage.delete(ids.map((id) => `o:${id}`));
      this.broadcast({ t: 'del', by: me.slot, ids }, ws);
    } else if (msg.t === 'chat') {
      const text = String(msg.text || '').trim().slice(0, 500);
      if (!text) return;
      const line = { name: me.name, color: me.color, slot: me.slot, text, at: Date.now() };
      const chat = ((await this.ctx.storage.get('chat')) ?? []).concat(line).slice(-100);
      await this.ctx.storage.put('chat', chat);
      this.broadcast({ t: 'chat', line });
    }
  }

  webSocketClose(ws) { this.broadcast({ t: 'people', people: this.people(ws) }, ws); }

  webSocketError(ws) { this.broadcast({ t: 'people', people: this.people(ws) }, ws); }
}
