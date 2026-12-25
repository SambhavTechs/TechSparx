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

// Temporary bans. banned_until is a time; once it has passed, the ban is simply over.
const MAX_BAN_MINUTES = 366 * 24 * 60;
function banLeft(ms) {
  const minutes = Math.ceil(ms / 60000);
  const d = Math.floor(minutes / 1440), h = Math.floor(minutes % 1440 / 60), m = minutes % 60;
  const part = (n, word) => (n ? `${n} ${word}${n === 1 ? '' : 's'}` : '');
  return [part(d, 'day'), part(h, 'hour'), d ? '' : part(m, 'minute')].filter(Boolean).join(' ');
}
function checkBan(env, user) {
  const left = Number(user?.banned_until || 0) - Date.now();
  if (!(left > 0) || isHead(env, user)) return;
  const problem = new Problem(`This account is banned for another ${banLeft(left)}.${user.ban_reason ? ` Reason: ${user.ban_reason}` : ''}`, 403);
  problem.banned = true;
  throw problem;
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
    { query: 'CREATE TABLE IF NOT EXISTS signups (who text NOT NULL, at bigint NOT NULL)' },
    { query: 'CREATE TABLE IF NOT EXISTS social_results (nonce text PRIMARY KEY, outcome text NOT NULL, expires bigint NOT NULL)' },
    { query: `CREATE TABLE IF NOT EXISTS rooms (
      id text PRIMARY KEY, owner text NOT NULL REFERENCES users(key) ON DELETE CASCADE, name text NOT NULL, created bigint NOT NULL)` },
    // Roles: 'user' (everyone to start), 'beta_tester' (set by an admin), 'admin' (only
    // the usernames in the ADMIN_USERNAME secret; see roleOf).
    { query: "ALTER TABLE users ADD COLUMN IF NOT EXISTS role text NOT NULL DEFAULT 'user'" },
    // uid: a fixed id for friends and direct chats. The username (key) can change when a
    // Google/GitHub/Microsoft account picks its name, so friendships hang on this instead.
    { query: 'ALTER TABLE users ADD COLUMN IF NOT EXISTS uid text' },
    { query: 'ALTER TABLE users ADD COLUMN IF NOT EXISTS last_seen bigint NOT NULL DEFAULT 0' },
    { query: "UPDATE users SET uid = md5(random()::text || key || clock_timestamp()::text) WHERE uid IS NULL" },
    { query: 'CREATE UNIQUE INDEX IF NOT EXISTS users_uid ON users (uid)' },
    { query: `CREATE TABLE IF NOT EXISTS friend_requests (
      id text PRIMARY KEY, sender_id text NOT NULL, receiver_id text NOT NULL,
      status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'declined')),
      created_at bigint NOT NULL, responded_at bigint)` },
    { query: "CREATE UNIQUE INDEX IF NOT EXISTS friend_requests_open ON friend_requests (sender_id, receiver_id) WHERE status = 'pending'" },
    { query: 'CREATE INDEX IF NOT EXISTS friend_requests_receiver ON friend_requests (receiver_id, status)' },
    // One row per pair of friends, the smaller uid first.
    { query: `CREATE TABLE IF NOT EXISTS friendships (
      user_a text NOT NULL, user_b text NOT NULL, created_at bigint NOT NULL,
      PRIMARY KEY (user_a, user_b), CHECK (user_a < user_b))` },
    { query: 'CREATE INDEX IF NOT EXISTS friendships_b ON friendships (user_b)' },
    // Profiles: a short "about me", a banner colour, and the counts behind the badges.
    // build_seconds is sent by the website (time actually spent building); messages and
    // shares are counted by the chat rooms themselves.
    // Friend messages not read yet, so a reply shows even if that chat is not open.
    { query: `CREATE TABLE IF NOT EXISTS dm_unread (
      receiver_id text NOT NULL, sender_id text NOT NULL, count int NOT NULL, last_at bigint NOT NULL,
      PRIMARY KEY (receiver_id, sender_id))` },
    { query: "ALTER TABLE users ADD COLUMN IF NOT EXISTS bio text NOT NULL DEFAULT ''" },
    { query: "ALTER TABLE users ADD COLUMN IF NOT EXISTS banner text NOT NULL DEFAULT ''" },
    { query: 'ALTER TABLE users ADD COLUMN IF NOT EXISTS build_seconds bigint NOT NULL DEFAULT 0' },
    { query: 'ALTER TABLE users ADD COLUMN IF NOT EXISTS build_reported bigint NOT NULL DEFAULT 0' },
    { query: 'ALTER TABLE users ADD COLUMN IF NOT EXISTS messages int NOT NULL DEFAULT 0' },
    { query: 'ALTER TABLE users ADD COLUMN IF NOT EXISTS shares int NOT NULL DEFAULT 0' },
    // Profile photo and banner pictures (base64), served at /img/<uid>/<kind>. avatar_v and
    // banner_v are when each was last changed (0 = none), so their links change with them.
    { query: `CREATE TABLE IF NOT EXISTS user_images (
      uid text NOT NULL, kind text NOT NULL, mime text NOT NULL, data text NOT NULL, updated bigint NOT NULL,
      PRIMARY KEY (uid, kind))` },
    // Game packs waiting to be picked up with a TX-XXXX code: one for each person, for half an hour.
    { query: 'CREATE TABLE IF NOT EXISTS packs (code text PRIMARY KEY, owner text NOT NULL UNIQUE, body text NOT NULL, expires bigint NOT NULL)' },
    { query: 'CREATE TABLE IF NOT EXISTS pack_reads (who text NOT NULL, at bigint NOT NULL)' },
    { query: 'ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_v bigint NOT NULL DEFAULT 0' },
    { query: 'ALTER TABLE users ADD COLUMN IF NOT EXISTS banner_v bigint NOT NULL DEFAULT 0' },
    { query: "ALTER TABLE users ADD COLUMN IF NOT EXISTS effect text NOT NULL DEFAULT ''" },
    // Where an animated GIF is cropped ('x,y,w,r'); still pictures are cropped before upload.
    { query: "ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_crop text NOT NULL DEFAULT ''" },
    { query: "ALTER TABLE users ADD COLUMN IF NOT EXISTS banner_crop text NOT NULL DEFAULT ''" },
    { query: 'ALTER TABLE users ADD COLUMN IF NOT EXISTS banned_until bigint NOT NULL DEFAULT 0' },
    { query: "ALTER TABLE users ADD COLUMN IF NOT EXISTS ban_reason text NOT NULL DEFAULT ''" },
  ]);
  ready = true;
}

/* --------------------------------------------------------------------- roles */

const ROLES = ['user', 'beta_tester', 'admin']; // what can be given; only the head admin gives or takes 'admin'
const UID = /^[0-9a-f]{32}$/;
const ONLINE_MS = 90 * 1000;                    // seen within this long = online
const MAX_BUILD_REPORT = 600;                   // seconds of building one report can add
const MAX_BIO = 190;
// Profile effects (the animations on a profile card, made in profile-effects.js).
const EFFECTS = ['', 'lightning', 'fire', 'water', 'ice', 'earth', 'wind', 'matrix', 'circuit', 'hologram', 'plasma', 'galaxy', 'cybergrid'];
// Largest pictures, in bytes. The page shrinks photos itself; animated GIFs are kept as they are.
const IMAGE_LIMITS = { avatar: 1024 * 1024, banner: 3 * 1024 * 1024 };

// Checks the first bytes too, so only real pictures are stored.
function looksLike(mime, base64) {
  const head = [...atob(base64.slice(0, 24))].map((c) => c.charCodeAt(0));
  const starts = (...b) => b.every((x, i) => head[i] === x);
  if (mime === 'image/png') return starts(0x89, 0x50, 0x4e, 0x47);
  if (mime === 'image/jpeg') return starts(0xff, 0xd8, 0xff);
  if (mime === 'image/gif') return starts(0x47, 0x49, 0x46, 0x38);
  if (mime === 'image/webp') return starts(0x52, 0x49, 0x46, 0x46) && String.fromCharCode(...head.slice(8, 12)) === 'WEBP';
  return false;
}
// ADMIN_USERNAME (a Worker secret or variable) names the head admins, comma separated.
// They are admins nobody can change, ban or remove. Other admins are chosen by a head
// admin in the admin panel (stored role 'admin'), and only a head admin can remove them.
const adminNames = (env) => (env.ADMIN_USERNAME || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
const isHead = (env, user) => !!user && adminNames(env).includes(user.key);
function roleOf(env, user) {
  if (isHead(env, user) || user.role === 'admin') return 'admin';
  return user.role === 'beta_tester' ? 'beta_tester' : 'user';
}
// Use in any route: await allow(env, user, 'admin') or allow(env, user, 'beta').
function allow(env, user, what) {
  const role = roleOf(env, user);
  const ok = what === 'admin' ? role === 'admin' : role === 'admin' || role === 'beta_tester';
  if (!ok) throw new Problem(what === 'admin' ? 'Only admins can do that.' : 'That is only for beta testers for now.', 403);
}

const pairOf = (a, b) => (a < b ? [a, b] : [b, a]);
const person = (env, row, now = Date.now()) => ({
  uid: row.uid, name: row.display, role: roleOf(env, row), head: isHead(env, row),
  online: Number(row.last_seen) > now - ONLINE_MS, lastSeen: Number(row.last_seen) || 0, avatarV: Number(row.avatar_v) || 0, avatarCrop: row.avatar_crop || '',
});

async function areFriends(env, a, b) {
  const [x, y] = pairOf(a, b);
  const [row] = await sql(env, { query: 'SELECT 1 FROM friendships WHERE user_a = $1 AND user_b = $2', params: [x, y] });
  return !!row;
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
      'Access-Control-Max-Age': '7200',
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
  checkBan(env, await findUser(env, key));
  const token = randomHex(32);
  const now = Date.now();
  await sql(env, [
    { query: 'DELETE FROM sessions WHERE expires < $1', params: [now] },
    { query: 'INSERT INTO sessions (token_hash, owner, expires) VALUES ($1, $2, $3)', params: [await sha256(token), key, now + SESSION_MS] },
  ]);
  return token;
}

// Stops a script making accounts without end. One internet connection (a whole school
// can share one) may make this many an hour. Only a scrambled form of its address is kept.
const SIGNUPS_AN_HOUR = 40;
async function limitSignups(env, request) {
  const address = request.headers.get('CF-Connecting-IP');
  if (!address) return;
  const who = await sha256(`${address} ${env.DATABASE_URL}`);
  const now = Date.now();
  const [, , [row]] = await sql(env, [
    { query: 'DELETE FROM signups WHERE at < $1', params: [now - 60 * 60 * 1000] },
    { query: 'INSERT INTO signups (who, at) VALUES ($1, $2)', params: [who, now] },
    { query: 'SELECT count(*)::int AS n FROM signups WHERE who = $1', params: [who] },
  ]);
  if (Number(row.n) > SIGNUPS_AN_HOUR) throw new Problem('Too many new accounts from here. Try again in an hour.', 429);
}

async function signedIn(request, env) {
  const token = (request.headers.get('Authorization') || '').replace(/^Bearer /, '');
  if (!/^[0-9a-f]{64}$/.test(token)) throw new Problem('Please sign in again.', 401);
  const [row] = await sql(env, {
    query: `SELECT u.* FROM sessions s JOIN users u ON u.key = s.owner WHERE s.token_hash = $1 AND s.expires > $2`,
    params: [await sha256(token), Date.now()],
  });
  if (!row) throw new Problem('Your sign-in ran out. Please sign in again.', 401);
  checkBan(env, row);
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
      query: 'INSERT INTO users (key, display, salt, hash, rsalt, rhash, created, has_password, uid) VALUES ($1,$2,$3,$4,$5,$6,$7,false,$8)',
      params: [display.toLowerCase(), display, a.salt, a.hash, b.salt, b.hash, Date.now(), randomHex(16)],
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
  async signup(body, env, request) {
    const display = need(body, 'name', NAME);
    const proof = need(body, 'proof', PROOF);
    const recovery = need(body, 'recoveryProof', PROOF);
    const key = display.toLowerCase();
    if (await findUser(env, key)) throw new Problem('That username is already taken.', 409);
    await limitSignups(env, request);
    const a = await lock(proof), b = await lock(recovery);
    await sql(env, {
      query: 'INSERT INTO users (key, display, salt, hash, rsalt, rhash, created, uid) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)',
      params: [key, display, a.salt, a.hash, b.salt, b.hash, Date.now(), randomHex(16)],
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
    const role = roleOf(env, user);
    // Keep the stored role in step with ADMIN_USERNAME (someone taken off it is a user again).
    const head = isHead(env, user);
    const stored = head ? 'head_admin' : user.role === 'head_admin' ? 'user' : user.role;
    await sql(env, { query: 'UPDATE users SET last_seen = $2, role = $3 WHERE key = $1', params: [user.key, Date.now(), stored] });
    return { key: user.key, display: user.display, hasPassword: user.has_password !== false, uid: user.uid, role: head ? 'admin' : roleOf(env, { ...user, role: stored }), head, avatarV: Number(user.avatar_v) || 0, avatarCrop: user.avatar_crop || '' };
  },

  /* ------------------------------------------------- friends and presence */

  // Sent every so often while TechSparx is open: marks you online, counts new requests.
  async ping(body, env, request) {
    const { user } = await signedIn(request, env);
    const [, [{ count }], unread] = await sql(env, [
      { query: 'UPDATE users SET last_seen = $2 WHERE key = $1', params: [user.key, Date.now()] },
      { query: "SELECT count(*)::int AS count FROM friend_requests WHERE receiver_id = $1 AND status = 'pending'", params: [user.uid] },
      { query: 'SELECT m.sender_id, m.count, m.last_at, u.display FROM dm_unread m JOIN users u ON u.uid = m.sender_id WHERE m.receiver_id = $1', params: [user.uid] },
    ]);
    return {
      requests: Number(count), role: roleOf(env, user),
      unread: unread.map((r) => ({ uid: r.sender_id, name: r.display, count: Number(r.count), at: Number(r.last_at) })),
    };
  },

  async friends(body, env, request) {
    const { user } = await signedIn(request, env);
    const me = user.uid;
    const [friends, incoming, outgoing] = await sql(env, [
      { query: `SELECT u.uid, u.key, u.display, u.role, u.last_seen, u.avatar_v, u.avatar_crop, f.created_at FROM friendships f
                JOIN users u ON u.uid = CASE WHEN f.user_a = $1 THEN f.user_b ELSE f.user_a END
                WHERE f.user_a = $1 OR f.user_b = $1 ORDER BY lower(u.display)`, params: [me] },
      { query: `SELECT r.id, r.created_at, u.uid, u.key, u.display, u.role, u.last_seen, u.avatar_v, u.avatar_crop FROM friend_requests r
                JOIN users u ON u.uid = r.sender_id WHERE r.receiver_id = $1 AND r.status = 'pending' ORDER BY r.created_at DESC`, params: [me] },
      { query: `SELECT r.id, r.created_at, u.uid, u.key, u.display, u.role, u.last_seen, u.avatar_v, u.avatar_crop FROM friend_requests r
                JOIN users u ON u.uid = r.receiver_id WHERE r.sender_id = $1 AND r.status = 'pending' ORDER BY r.created_at DESC`, params: [me] },
    ]);
    const now = Date.now();
    const request_ = (r) => ({ id: r.id, at: Number(r.created_at), user: person(env, r, now) });
    return {
      friends: friends.map((r) => ({ ...person(env, r, now), since: Number(r.created_at) })),
      incoming: incoming.map(request_), outgoing: outgoing.map(request_),
    };
  },

  // Find people by the start of their username.
  async friendsearch(body, env, request) {
    const { user } = await signedIn(request, env);
    const q = String(body.q || '').trim().toLowerCase();
    if (!/^[a-z0-9_-]{3,20}$/.test(q)) return { users: [] };
    const rows = await sql(env, {
      query: "SELECT uid, key, display, role, last_seen, avatar_v, avatar_crop FROM users WHERE key LIKE $1 AND uid <> $2 ORDER BY key = $3 DESC, key LIMIT 12",
      params: [`${q.replace(/[\\%_]/g, '\\$&')}%`, user.uid, q],
    });
    return { users: rows.map((r) => person(env, r)) };
  },

  async friendrequest(body, env, request) {
    const { user } = await signedIn(request, env);
    const to = need(body, 'to', UID);
    if (to === user.uid) throw new Problem('That is you!');
    const [target] = await sql(env, { query: 'SELECT uid, display FROM users WHERE uid = $1', params: [to] });
    if (!target) throw new Problem('That person could not be found.', 404);
    if (await areFriends(env, user.uid, to)) throw new Problem(`You and ${target.display} are already friends.`, 409);
    const now = Date.now();
    // They already asked you: asking back means yes.
    const [theirs] = await sql(env, {
      query: "SELECT id FROM friend_requests WHERE sender_id = $1 AND receiver_id = $2 AND status = 'pending'", params: [to, user.uid],
    });
    if (theirs) {
      const [a, b] = pairOf(user.uid, to);
      await sql(env, [
        { query: "UPDATE friend_requests SET status = 'accepted', responded_at = $2 WHERE id = $1", params: [theirs.id, now] },
        { query: 'INSERT INTO friendships (user_a, user_b, created_at) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING', params: [a, b, now] },
      ]);
      return { friends: true };
    }
    const [{ open, recent }] = await sql(env, {
      query: `SELECT count(*) FILTER (WHERE status = 'pending')::int AS open,
                     count(*) FILTER (WHERE status = 'declined' AND receiver_id = $2 AND responded_at > $3)::int AS recent
              FROM friend_requests WHERE sender_id = $1`,
      params: [user.uid, to, now - 24 * 3600 * 1000],
    });
    if (Number(recent)) throw new Problem(`${target.display} said no recently. Try again tomorrow.`, 429);
    if (Number(open) >= 30) throw new Problem('You have 30 requests waiting already. Cancel some first.', 429);
    await sql(env, {
      query: `INSERT INTO friend_requests (id, sender_id, receiver_id, status, created_at) VALUES ($1,$2,$3,'pending',$4)
              ON CONFLICT (sender_id, receiver_id) WHERE status = 'pending' DO NOTHING`,
      params: [randomHex(16), user.uid, to, now],
    });
    return { sent: true };
  },

  async friendrespond(body, env, request) {
    const { user } = await signedIn(request, env);
    const id = need(body, 'id', UID);
    const [row] = await sql(env, {
      query: "SELECT sender_id FROM friend_requests WHERE id = $1 AND receiver_id = $2 AND status = 'pending'", params: [id, user.uid],
    });
    if (!row) throw new Problem('That request is no longer there.', 404);
    const now = Date.now();
    if (body.accept === true) {
      const [a, b] = pairOf(user.uid, row.sender_id);
      await sql(env, [
        { query: "UPDATE friend_requests SET status = 'accepted', responded_at = $2 WHERE id = $1", params: [id, now] },
        { query: 'INSERT INTO friendships (user_a, user_b, created_at) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING', params: [a, b, now] },
      ]);
    } else {
      await sql(env, { query: "UPDATE friend_requests SET status = 'declined', responded_at = $2 WHERE id = $1", params: [id, now] });
    }
    return {};
  },

  async friendcancel(body, env, request) {
    const { user } = await signedIn(request, env);
    await sql(env, {
      query: "DELETE FROM friend_requests WHERE id = $1 AND sender_id = $2 AND status = 'pending'", params: [need(body, 'id', UID), user.uid],
    });
    return {};
  },

  async unfriend(body, env, request) {
    const { user } = await signedIn(request, env);
    const [a, b] = pairOf(user.uid, need(body, 'uid', UID));
    await sql(env, [
      { query: 'DELETE FROM friendships WHERE user_a = $1 AND user_b = $2', params: [a, b] },
      { query: 'DELETE FROM dm_unread WHERE (receiver_id = $1 AND sender_id = $2) OR (receiver_id = $2 AND sender_id = $1)', params: [a, b] },
    ]);
    return {};
  },

  // A one-minute pass into the direct chat with a friend. It is a Room like a shared
  // project's, named after the two of you, so the same chat and history are used.
  async dmjoin(body, env, request) {
    const { user } = await signedIn(request, env);
    if (!env.ROOMS) throw new Problem('Chat is not set up on the server yet.', 501);
    const friend = need(body, 'friend', UID);
    const [them] = await sql(env, { query: 'SELECT uid, display FROM users WHERE uid = $1', params: [friend] });
    if (!them || !(await areFriends(env, user.uid, friend))) throw new Problem('You can only chat with your friends.', 403);
    const room = `dm_${pairOf(user.uid, friend).join('_')}`;
    const ticket = await pack(env, { room, key: user.key, name: user.display, dm: true, from: user.uid, to: friend, exp: Date.now() + 60 * 1000 });
    return { ticket, room, name: them.display };
  },

  // The chat with this friend is on screen: nothing from them is waiting any more.
  async dmread(body, env, request) {
    const { user } = await signedIn(request, env);
    await sql(env, { query: 'DELETE FROM dm_unread WHERE receiver_id = $1 AND sender_id = $2', params: [user.uid, need(body, 'friend', UID)] });
    return {};
  },

  /* -------------------------------------------------------------- profiles */

  // The website adds up the time someone is really building (the tab in front, and
  // used in the last couple of minutes) and sends it every few minutes. The server
  // never counts more time than has passed since the last report.
  async buildtime(body, env, request) {
    const { user } = await signedIn(request, env);
    const seconds = Math.max(0, Math.min(MAX_BUILD_REPORT, Math.floor(Number(body.seconds) || 0)));
    const now = Date.now();
    const [row] = await sql(env, {
      query: `UPDATE users SET build_seconds = build_seconds + LEAST($2::bigint, GREATEST(0, ($3::bigint - build_reported) / 1000 + 5)),
                build_reported = $3, last_seen = $3 WHERE key = $1 RETURNING build_seconds`,
      params: [user.key, seconds, now],
    });
    return { buildSeconds: Number(row?.build_seconds) || 0 };
  },

  // Anyone signed in can look at anyone's profile card, like on Discord.
  async profile(body, env, request) {
    const { user } = await signedIn(request, env);
    const uid = body.uid === undefined ? user.uid : need(body, 'uid', UID);
    const [row] = await sql(env, {
      query: `SELECT u.uid, u.display, u.role, u.key, u.created, u.last_seen, u.bio, u.banner, u.banner_v, u.avatar_v, u.avatar_crop, u.banner_crop, u.effect, u.build_seconds, u.messages, u.shares,
                (SELECT count(*)::int FROM friendships f WHERE f.user_a = u.uid OR f.user_b = u.uid) AS friends
              FROM users u WHERE u.uid = $1`,
      params: [uid],
    });
    if (!row) throw new Problem('That person could not be found.', 404);
    return {
      ...person(env, row), created: Number(row.created), bio: row.bio || '', banner: row.banner || '',
      bannerV: Number(row.banner_v) || 0, bannerCrop: row.banner_crop || '', effect: row.effect || '',
      me: row.uid === user.uid, friend: row.uid !== user.uid && await areFriends(env, user.uid, row.uid),
      stats: {
        buildSeconds: Number(row.build_seconds) || 0, messages: Number(row.messages) || 0,
        shares: Number(row.shares) || 0, friends: Number(row.friends) || 0,
      },
    };
  },

  async profileedit(body, env, request) {
    const { user } = await signedIn(request, env);
    const bio = String(body.bio ?? user.bio ?? '').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, '').trim().slice(0, MAX_BIO);
    const banner = String(body.banner ?? user.banner ?? '');
    if (banner && !/^#[0-9a-f]{6}$/i.test(banner)) throw new Problem('Pick one of the banner colours.');
    const effect = body.effect === undefined ? user.effect || '' : String(body.effect);
    if (!EFFECTS.includes(effect)) throw new Problem('Pick one of the profile effects.');
    await sql(env, { query: 'UPDATE users SET bio = $2, banner = $3, effect = $4 WHERE key = $1', params: [user.key, bio, banner.toLowerCase(), effect] });
    return { bio, banner: banner.toLowerCase(), effect };
  },

  // A new profile photo or banner picture (a data: link), or none (data empty).
  async profileimage(body, env, request) {
    const { user } = await signedIn(request, env);
    const kind = need(body, 'kind', /^(avatar|banner)$/);
    const column = kind === 'avatar' ? 'avatar_v' : 'banner_v';
    const cropColumn = kind === 'avatar' ? 'avatar_crop' : 'banner_crop';
    // A GIF's crop: left, top and width as parts of the picture (0 to 1), and its height / width.
    const crop = String(body.crop ?? '');
    if (crop && !/^\d?\.?\d{1,6},\d?\.?\d{1,6},\d?\.?\d{1,6},\d{1,3}(\.\d{1,6})?$/.test(crop)) throw new Problem('That crop could not be used.');
    const data = String(body.data ?? '');
    if (!data) {
      await sql(env, [
        { query: 'DELETE FROM user_images WHERE uid = $1 AND kind = $2', params: [user.uid, kind] },
        { query: `UPDATE users SET ${column} = 0, ${cropColumn} = '' WHERE key = $1`, params: [user.key] },
      ]);
      return { [`${kind}V`]: 0 };
    }
    const m = data.match(/^data:(image\/(?:png|jpeg|gif|webp));base64,([A-Za-z0-9+/]+={0,2})$/);
    if (!m) throw new Problem('Use a PNG, JPG, WebP or GIF picture.');
    if (Math.floor(m[2].length * 3 / 4) > IMAGE_LIMITS[kind]) {
      throw new Problem(`That picture is too big. The most is ${IMAGE_LIMITS[kind] / 1024 / 1024} MB.`, 413);
    }
    if (!looksLike(m[1], m[2])) throw new Problem('That file is not really a picture.');
    const now = Date.now();
    await sql(env, [
      { query: `INSERT INTO user_images (uid, kind, mime, data, updated) VALUES ($1,$2,$3,$4,$5)
                ON CONFLICT (uid, kind) DO UPDATE SET mime = $3, data = $4, updated = $5`, params: [user.uid, kind, m[1], m[2], now] },
      { query: `UPDATE users SET ${column} = $2, ${cropColumn} = $3 WHERE key = $1`, params: [user.key, now, crop] },
    ]);
    return { [`${kind}V`]: now, [`${kind}Crop`]: crop };
  },

  // Admins can take down someone's photo and banner picture.
  // The scapes' code, for everyone, signed in or not. It is not on the website or on
  // GitHub: deploy.ps1 uploads it beside this file as pack.js.
  async scapecode() {
    const { default: code } = await import('./pack.js');
    return { code };
  },

  async adminclearimages(body, env, request) {
    const { user } = await signedIn(request, env);
    allow(env, user, 'admin');
    const uid = need(body, 'uid', UID);
    const [target] = await sql(env, { query: 'SELECT key FROM users WHERE uid = $1', params: [uid] });
    if (isHead(env, target) && !isHead(env, user)) throw new Problem('Only the head admin can do that to the head admin.', 403);
    await sql(env, [
      { query: 'DELETE FROM user_images WHERE uid = $1', params: [uid] },
      { query: "UPDATE users SET avatar_v = 0, banner_v = 0, avatar_crop = '', banner_crop = '' WHERE uid = $1", params: [uid] },
    ]);
    return {};
  },

  /* ----------------------------------------------------------------- admin */

  async adminusers(body, env, request) {
    const { user } = await signedIn(request, env);
    allow(env, user, 'admin');
    const q = String(body.q || '').trim().toLowerCase().slice(0, 20);
    const rows = await sql(env, q
      ? { query: 'SELECT key, uid, display, role, created, last_seen, avatar_v, avatar_crop, banned_until, ban_reason FROM users WHERE key LIKE $1 ORDER BY key LIMIT 50', params: [`${q.replace(/[\\%_]/g, '\\$&')}%`] }
      : { query: 'SELECT key, uid, display, role, created, last_seen, avatar_v, avatar_crop, banned_until, ban_reason FROM users ORDER BY last_seen DESC, created DESC LIMIT 50', params: [] });
    return { users: rows.map((r) => ({ ...person(env, r), key: r.key, created: Number(r.created), bannedUntil: Number(r.banned_until) || 0, banReason: r.ban_reason || '' })) };
  },

  // Bans someone for a number of minutes, or lifts their ban (minutes: 0).
  async adminban(body, env, request) {
    const { user } = await signedIn(request, env);
    allow(env, user, 'admin');
    const minutes = body.minutes;
    if (!Number.isSafeInteger(minutes) || minutes < 0 || minutes > MAX_BAN_MINUTES) throw new Problem('Pick a ban between 1 minute and 1 year.');
    const target = await findUser(env, need(body, 'key'));
    if (!target) throw new Problem('That account could not be found.', 404);
    if (isHead(env, target)) throw new Problem('Nobody can ban the head admin.', 403);
    if (roleOf(env, target) === 'admin' && !isHead(env, user)) throw new Problem('Only the head admin can ban an admin.', 403);
    const until = minutes ? Date.now() + minutes * 60000 : 0;
    const reason = minutes ? String(body.reason ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 200) : '';
    await sql(env, { query: 'UPDATE users SET banned_until = $2, ban_reason = $3 WHERE key = $1', params: [target.key, until, reason] });
    return { key: target.key, bannedUntil: until };
  },

  async adminrole(body, env, request) {
    const { user } = await signedIn(request, env);
    allow(env, user, 'admin');
    const role = need(body, 'role');
    if (!ROLES.includes(role)) throw new Problem('Roles that can be given are user, beta_tester and admin.');
    const target = await findUser(env, need(body, 'key'));
    if (!target) throw new Problem('That account could not be found.', 404);
    if (isHead(env, target)) throw new Problem('Nobody can change the head admin.', 403);
    if ((role === 'admin' || roleOf(env, target) === 'admin') && !isHead(env, user)) throw new Problem('Only the head admin can make or remove admins.', 403);
    await sql(env, { query: 'UPDATE users SET role = $2 WHERE key = $1', params: [target.key, role] });
    return { key: target.key, role };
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
      // The uid, role and friends stay with the account.
      await sql(env, [
        { query: `INSERT INTO users (key, display, salt, hash, rsalt, rhash, created, has_password, role, last_seen,
                    bio, banner, build_seconds, build_reported, messages, shares, avatar_v, banner_v, effect, avatar_crop, banner_crop)
                  VALUES ($1,$2,$3,$4,$5,$6,$7,true,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20)`,
          params: [key, display, a.salt, a.hash, b.salt, b.hash, Number(user.created), user.role || 'user', Number(user.last_seen) || 0,
            user.bio || '', user.banner || '', Number(user.build_seconds) || 0, Number(user.build_reported) || 0,
            Number(user.messages) || 0, Number(user.shares) || 0, Number(user.avatar_v) || 0, Number(user.banner_v) || 0, user.effect || '',
            user.avatar_crop || '', user.banner_crop || ''] },
        { query: 'UPDATE sessions SET owner = $2 WHERE owner = $1', params: [user.key, key] },
        { query: 'UPDATE projects SET owner = $2 WHERE owner = $1', params: [user.key, key] },
        { query: 'UPDATE identities SET owner = $2 WHERE owner = $1', params: [user.key, key] },
        { query: 'UPDATE rooms SET owner = $2 WHERE owner = $1', params: [user.key, key] },
        { query: 'DELETE FROM users WHERE key = $1', params: [user.key] },
        { query: 'UPDATE users SET uid = $2 WHERE key = $1', params: [key, user.uid] },
      ]);
    }
    return { key, display };
  },

  async remove(body, env, request) {
    const { user } = await signedIn(request, env);
    if (user.has_password !== false) await check(env, user, need(body, 'proof', PROOF));
    await sql(env, [
      { query: 'DELETE FROM friend_requests WHERE sender_id = $1 OR receiver_id = $1', params: [user.uid] },
      { query: 'DELETE FROM friendships WHERE user_a = $1 OR user_b = $1', params: [user.uid] },
      { query: 'DELETE FROM dm_unread WHERE receiver_id = $1 OR sender_id = $1', params: [user.uid] },
      { query: 'DELETE FROM user_images WHERE uid = $1', params: [user.uid] },
      { query: 'DELETE FROM users WHERE key = $1', params: [user.key] },
    ]);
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

  // Keeps a build for half an hour under a short code (see GET /pack/ below).
  async packput(body, env, request) {
    const { user } = await signedIn(request, env);
    const text = need(body, 'body');
    if (text.length > MAX_PACK) throw new Problem('That build is too big to sync.', 413);
    let data;
    try { data = JSON.parse(text); } catch { throw new Problem('Missing or invalid body.'); }
    if (!data || data.v !== 1 || !Array.isArray(data.parts)) throw new Problem('Missing or invalid body.');
    const code = `TX-${[...crypto.getRandomValues(new Uint8Array(4))].map((n) => PACK_LETTERS[n % 32]).join('')}`, now = Date.now();
    const [, [row]] = await sql(env, [
      { query: 'DELETE FROM packs WHERE expires < $1 OR owner = $2', params: [now, user.key] },
      { query: 'INSERT INTO packs (code, owner, body, expires) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING RETURNING code', params: [code, user.key, text, now + PACK_MS] },
    ]);
    if (!row) throw new Problem('That code was taken. Please try again.', 409);
    return { code: row.code };
  },

  async erase(body, env, request) {
    const { user } = await signedIn(request, env);
    await sql(env, { query: 'DELETE FROM projects WHERE id = $1 AND owner = $2', params: [need(body, 'id'), user.key] });
    return {};
  },
};

const PACK_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', PACK_MS = 30 * 60 * 1000, MAX_PACK = 4 * 1024 * 1024;
const PACK_READS = 40;                          // tries one internet address gets every ten minutes, so codes cannot be guessed

// Another editor fetches a build by its code. It is not a browser page, so it carries no Origin.
async function readPack(code, env, request) {
  const now = Date.now(), who = await sha256(`${request.headers.get('CF-Connecting-IP') || 'unknown'} ${env.DATABASE_URL}`);
  const [, , [tries]] = await sql(env, [
    { query: 'DELETE FROM pack_reads WHERE at < $1', params: [now - 10 * 60 * 1000] },
    { query: 'INSERT INTO pack_reads (who, at) VALUES ($1, $2)', params: [who, now] },
    { query: 'SELECT count(*)::int AS n FROM pack_reads WHERE who = $1', params: [who] },
  ]);
  if (Number(tries.n) > PACK_READS) return new Response('Too many tries. Wait ten minutes.', { status: 429 });
  const [row] = await sql(env, { query: 'SELECT body FROM packs WHERE code = $1 AND expires > $2', params: [code, now] });
  if (!row) return new Response('That code has run out. Make a new one in TechSparx.', { status: 404 });
  return new Response(row.body, { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
}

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
    // Profile photos and banners: plain pictures anyone can load, cached for good
    // (the page adds ?v=<when it changed> so a new picture gets a new link).
    const picture = url.pathname.match(/^\/img\/([0-9a-f]{32})\/(avatar|banner)$/);
    if (picture && request.method === 'GET') {
      try {
        await prepare(env);
        const [row] = await sql(env, { query: 'SELECT mime, data FROM user_images WHERE uid = $1 AND kind = $2', params: [picture[1], picture[2]] });
        if (!row) return new Response('No picture.', { status: 404, headers: { 'Cache-Control': 'public, max-age=60' } });
        const bytes = Uint8Array.from(atob(row.data), (c) => c.charCodeAt(0));
        return new Response(bytes, {
          headers: {
            'Content-Type': row.mime, 'Cache-Control': 'public, max-age=31536000, immutable',
            'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'",
            'Cross-Origin-Resource-Policy': 'cross-origin', 'Access-Control-Allow-Origin': '*',
          },
        });
      } catch (error) {
        console.error(error);
        return new Response('Could not load the picture.', { status: 500 });
      }
    }
    const packed = url.pathname.match(/^\/pack\/(TX-[A-HJ-NP-Z2-9]{4})$/);
    if (packed && request.method === 'GET') {
      try { await prepare(env); return await readPack(packed[1], env, request); } catch (error) { console.error(error); return new Response('Could not load that build.', { status: 500 }); }
    }
    // Live sharing: the browser opens a WebSocket with a one-minute pass from roomjoin.
    // A shared project's room, or a direct chat between two friends (dm_<uid>_<uid>).
    const live = url.pathname.match(/^\/room\/([0-9a-f]{32}|dm_[0-9a-f]{32}_[0-9a-f]{32})\/ws$/);
    if (live && request.method === 'GET') {
      if (!allowedOrigin(request, env)) return new Response('This website is not allowed to use this server.', { status: 403 });
      if ((request.headers.get('Upgrade') || '').toLowerCase() !== 'websocket') return new Response('Expected a live connection.', { status: 426 });
      if (!env.ROOMS) return new Response('Working together is not set up on the server yet.', { status: 501 });
      let note;
      try { note = await unpack(env, url.searchParams.get('ticket')); } catch { return new Response('Please try joining again.', { status: 401 }); }
      if (note.room !== live[1] || !note.key) return new Response('Please try joining again.', { status: 401 });
      const headers = new Headers(request.headers);
      headers.set('X-TechSparx-User', JSON.stringify({ key: note.key, name: note.name, dm: !!note.dm, from: note.from, to: note.to }));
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
      if (error instanceof Problem) return reply({ message: error.message, ...(error.banned ? { banned: true } : {}) }, error.status, origin);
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

  // Adds one to a profile count (messages or shares) for these usernames. Runs in the
  // background, so a slow database never holds up the chat.
  bump(column, keys) {
    if (!['messages', 'shares'].includes(column) || !keys.length) return;
    const job = (async () => {
      try {
        await prepare(this.env);
        await sql(this.env, { query: `UPDATE users SET ${column} = ${column} + 1 WHERE key = ANY(string_to_array($1, ','))`, params: [keys.join(',')] });
      } catch (error) { console.error('profile count', error); }
    })();
    this.ctx.waitUntil?.(job);
    return job;
  }

  // Someone banned while connected is put out at their next message. Asked of the
  // database at most every 15 seconds per person.
  async banned(key) {
    this.bans ??= new Map();
    const now = Date.now();
    let known = this.bans.get(key);
    if (!known || now - known.checked > 15000) {
      try {
        await prepare(this.env);
        const [row] = await sql(this.env, { query: 'SELECT banned_until FROM users WHERE key = $1', params: [key] });
        known = { until: Number(row?.banned_until) || 0, checked: now };
        this.bans.set(key, known);
      } catch (error) { console.error('ban check', error); return false; }
    }
    return known.until > now && !adminNames(this.env).includes(key);
  }

  async markUnread(from, to, at) {
    try {
      await prepare(this.env);
      await sql(this.env, {
        query: `INSERT INTO dm_unread (receiver_id, sender_id, count, last_at) VALUES ($1,$2,1,$3)
                ON CONFLICT (receiver_id, sender_id) DO UPDATE SET count = dm_unread.count + 1, last_at = $3`,
        params: [to, from, at],
      });
    } catch (error) { console.error('unread message', error); }
  }

  // Building together: everyone in a shared project with at least one other person gets
  // it counted once (per shared project) for their profile badges.
  async creditShare() {
    const keys = [...new Set(this.people().map((p) => p.key))];
    if (keys.length < 2) return;
    const credited = (await this.ctx.storage.get('credited')) ?? [];
    const fresh = keys.filter((k) => !credited.includes(k));
    if (!fresh.length) return;
    await this.ctx.storage.put('credited', credited.concat(fresh).slice(-200));
    this.bump('shares', fresh);
  }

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
    // A direct chat (dm) is the same kind of room, used only for chat: the two friends,
    // each in up to a couple of browser tabs, and no shapes.
    const dm = !!user.dm;
    const here = this.people();
    if (here.length >= MAX_PEOPLE) {
      server.accept();
      server.send(JSON.stringify({ t: 'closed', reason: dm ? 'This chat is open in too many tabs.' : `This project already has ${MAX_PEOPLE} people working on it. Try again later.` }));
      server.close(4001, 'full');
      return new Response(null, { status: 101, webSocket: client });
    }
    const taken = new Set(here.map((p) => p.slot));
    const slot = [1, 2, 3, 4, 5].find((s) => !taken.has(s));
    // In a dm the same person keeps one colour in every tab.
    const twin = dm && here.find((p) => p.key === user.key);
    const color = twin ? twin.color : dm ? COLORS[here.some((p) => p.color === COLORS[0]) ? 1 : 0] : COLORS[slot - 1];
    const me = { key: user.key, name: String(user.name || 'Builder').slice(0, 20), slot, color, dm, from: user.from, to: user.to };
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment(me);

    const stored = dm ? [] : await this.ctx.storage.list({ prefix: 'o:' });
    const shapes = [...stored].map(([k, v]) => ({ id: Number(k.slice(2)), ...v }));
    this.send(server, { t: 'hello', voice: true, you: me, people: this.people(), shapes, chat: (await this.ctx.storage.get('chat')) ?? [] });
    this.broadcast({ t: 'people', people: this.people() }, server);
    if (!dm) await this.creditShare();
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws, raw) {
    const me = ws.deserializeAttachment();
    let msg;
    try { msg = JSON.parse(typeof raw === 'string' ? raw : new TextDecoder().decode(raw)); } catch { return; }
    if (me && await this.banned(me.key)) {
      this.send(ws, { t: 'closed', reason: 'This account is banned for now.' });
      ws.close(4003, 'banned');
      return;
    }
    // Voice calls: introductions between browsers, passed on and never saved. The name is
    // the signed-in one, whatever the sender wrote.
    if (msg.t === 'rtc') {
      const d = msg.d;
      if (!me || !d || typeof d !== 'object' || Array.isArray(d) || JSON.stringify(d).length > 65536) return;
      this.broadcast({ t: 'rtc', d: { ...d, name: me.name } }, ws);
      return;
    }
    if (me?.dm && msg.t !== 'chat') return;          // direct chats carry no shapes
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
      const line = { key: me.key, name: me.name, color: me.color, slot: me.slot, text, at: Date.now() };
      const chat = ((await this.ctx.storage.get('chat')) ?? []).concat(line).slice(-100);
      await this.ctx.storage.put('chat', chat);
      // Saved before it is passed on, so a friend who reads it at once can clear it.
      if (me.dm && me.to) await this.markUnread(me.from, me.to, line.at);      this.broadcast({ t: 'chat', line });
      // Badges count real messages: a burst of spam only counts one every 2 seconds.
      this.counted ??= new Map();
      if (!(this.counted.get(me.key) > line.at - 2000)) {
        this.counted.set(me.key, line.at);
        this.bump('messages', [me.key]);
      }
    }
  }

  webSocketClose(ws) { this.broadcast({ t: 'people', people: this.people(ws) }, ws); }

  webSocketError(ws) { this.broadcast({ t: 'people', people: this.people(ws) }, ws); }
}
